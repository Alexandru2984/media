//! Optional second factor: RFC 6238 codes with single use, plus recovery codes.
use anyhow::{bail, Context, Result};
use axum::{
    extract::State,
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    ChaCha20Poly1305, Key, Nonce,
};
use chrono::Utc;
use hmac::{Hmac, Mac};
use rand::{rngs::OsRng, Rng, RngCore};
use serde::Deserialize;
use serde_json::{json, Value};
use sha1::Sha1;
use sqlx::{query, query_as, query_scalar, MySqlPool};

use crate::{
    auth::get_authenticated_session,
    handlers::{note_credential_check, reauthenticate_user},
    limits::credential_attempt_allowed,
    security_events::{record_security_event, SecurityEventKind},
    tokens::hash_one_time_token,
};

const KEY_VARIABLE: &str = "ACCOUNT_SECRET_KEY";
const SECRET_BYTES: usize = 20;
const NONCE_BYTES: usize = 12;
const STEP_SECONDS: i64 = 30;
const RECOVERY_CODES: usize = 10;
const RECOVERY_CODE_CHARACTERS: usize = 10;
const ALPHABET: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/// `None` keeps the feature off; a malformed key must stop the service instead.
fn encryption_key() -> Result<Option<[u8; 32]>> {
    let Ok(value) = std::env::var(KEY_VARIABLE) else {
        return Ok(None);
    };
    if value.is_empty() {
        return Ok(None);
    }
    if value.len() != 64 || !value.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        bail!("{KEY_VARIABLE} must contain 64 hexadecimal characters");
    }
    let mut key = [0; 32];
    for (index, byte) in key.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&value[index * 2..index * 2 + 2], 16)
            .context("invalid account secret key")?;
    }
    Ok(Some(key))
}

pub fn validate_configuration() -> Result<()> {
    if encryption_key()?.is_none() {
        tracing::warn!("{KEY_VARIABLE} is not configured; new two-factor enrolment is unavailable");
    }
    Ok(())
}

fn cipher() -> Result<ChaCha20Poly1305, StatusCode> {
    let key = encryption_key()
        .ok()
        .flatten()
        .ok_or(StatusCode::SERVICE_UNAVAILABLE)?;
    Ok(ChaCha20Poly1305::new(Key::from_slice(&key)))
}

/// The account id is authenticated, so a stored secret cannot be moved to
/// another account.
fn seal(cipher: &ChaCha20Poly1305, user_id: &str, secret: &[u8]) -> Result<Vec<u8>, StatusCode> {
    let mut nonce = [0; NONCE_BYTES];
    OsRng.fill_bytes(&mut nonce);
    let sealed = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: secret,
                aad: user_id.as_bytes(),
            },
        )
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    Ok([nonce.as_slice(), &sealed].concat())
}

fn open(cipher: &ChaCha20Poly1305, user_id: &str, stored: &[u8]) -> Result<Vec<u8>, StatusCode> {
    let (nonce, sealed) = stored
        .split_at_checked(NONCE_BYTES)
        .ok_or(StatusCode::INTERNAL_SERVER_ERROR)?;
    cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: sealed,
                aad: user_id.as_bytes(),
            },
        )
        .map_err(|_| {
            tracing::error!("stored two-factor secret cannot be decrypted with the current key");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}

fn base32(bytes: &[u8]) -> String {
    let mut output = String::new();
    let (mut buffer, mut bits) = (0_u32, 0);
    for byte in bytes {
        buffer = (buffer << 8) | u32::from(*byte);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            output.push(char::from(ALPHABET[(buffer >> bits) as usize & 31]));
        }
    }
    if bits > 0 {
        output.push(char::from(ALPHABET[(buffer << (5 - bits)) as usize & 31]));
    }
    output
}

fn code_at(secret: &[u8], step: i64) -> String {
    let mut mac = <Hmac<Sha1> as Mac>::new_from_slice(secret).expect("HMAC accepts any key length");
    mac.update(&step.to_be_bytes());
    let digest = mac.finalize().into_bytes();
    let offset = usize::from(digest[19] & 15);
    let value = u32::from_be_bytes([
        digest[offset] & 127,
        digest[offset + 1],
        digest[offset + 2],
        digest[offset + 3],
    ]);
    format!("{:06}", value % 1_000_000)
}

/// Accepts the previous and next step for clock drift.
fn matching_step(secret: &[u8], code: &str, now: i64) -> Option<i64> {
    let current = now / STEP_SECONDS;
    let mut matched = None;
    for step in [current - 1, current, current + 1] {
        let difference = code_at(secret, step)
            .bytes()
            .zip(code.bytes())
            .fold(0, |difference, (left, right)| difference | (left ^ right));
        if difference == 0 && code.len() == 6 {
            matched = Some(step);
        }
    }
    matched
}

fn normalized_code(code: &str) -> String {
    code.chars()
        .filter(|character| !matches!(character, ' ' | '-'))
        .collect::<String>()
        .to_ascii_uppercase()
}

fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "two-factor storage failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

pub(crate) async fn is_enabled(pool: &MySqlPool, user_id: &str) -> Result<bool, StatusCode> {
    query_scalar(
        "SELECT EXISTS(
            SELECT 1 FROM two_factor_credentials WHERE user_id = ? AND enabled_at IS NOT NULL
         )",
    )
    .bind(user_id)
    .fetch_one(pool)
    .await
    .map_err(internal)
}

/// Consumes a current code or a recovery code. Each works once, also when two
/// requests race.
pub(crate) async fn consume_code(
    pool: &MySqlPool,
    user_id: &str,
    code: &str,
) -> Result<bool, StatusCode> {
    let code = normalized_code(code);
    if code.len() == RECOVERY_CODE_CHARACTERS {
        let used =
            query("DELETE FROM two_factor_recovery_codes WHERE user_id = ? AND code_hash = ?")
                .bind(user_id)
                .bind(hash_one_time_token(&code))
                .execute(pool)
                .await
                .map_err(internal)?
                .rows_affected()
                == 1;
        if used {
            record_security_event(pool, user_id, SecurityEventKind::RecoveryCodeUsed).await;
        }
        return Ok(used);
    }
    if code.len() != 6 || !code.bytes().all(|byte| byte.is_ascii_digit()) {
        return Ok(false);
    }
    let stored: Vec<u8> =
        query_scalar("SELECT secret_ciphertext FROM two_factor_credentials WHERE user_id = ?")
            .bind(user_id)
            .fetch_optional(pool)
            .await
            .map_err(internal)?
            .ok_or(StatusCode::CONFLICT)?;
    let secret = open(&cipher()?, user_id, &stored)?;
    let Some(step) = matching_step(&secret, &code, Utc::now().timestamp()) else {
        return Ok(false);
    };
    let consumed = query(
        "UPDATE two_factor_credentials SET last_used_step = ?
         WHERE user_id = ? AND last_used_step < ?",
    )
    .bind(step)
    .bind(user_id)
    .bind(step)
    .execute(pool)
    .await
    .map_err(internal)?;
    Ok(consumed.rows_affected() == 1)
}

fn recovery_codes() -> Vec<String> {
    (0..RECOVERY_CODES)
        .map(|_| {
            (0..RECOVERY_CODE_CHARACTERS)
                .map(|_| char::from(ALPHABET[OsRng.gen_range(0..ALPHABET.len())]))
                .collect()
        })
        .collect()
}

async fn replace_recovery_codes(
    transaction: &mut sqlx::Transaction<'_, sqlx::MySql>,
    user_id: &str,
) -> Result<Vec<String>, StatusCode> {
    query("DELETE FROM two_factor_recovery_codes WHERE user_id = ?")
        .bind(user_id)
        .execute(&mut **transaction)
        .await
        .map_err(internal)?;
    let codes = recovery_codes();
    for code in &codes {
        query("INSERT INTO two_factor_recovery_codes (user_id, code_hash) VALUES (?, ?)")
            .bind(user_id)
            .bind(hash_one_time_token(code))
            .execute(&mut **transaction)
            .await
            .map_err(internal)?;
    }
    Ok(codes
        .iter()
        .map(|code| format!("{}-{}", &code[..5], &code[5..]))
        .collect())
}

/// One SVG path for a dark-on-light code; the client never receives markup.
fn qr_path(uri: &str) -> Result<(String, i32), StatusCode> {
    let code = qrcodegen::QrCode::encode_text(uri, qrcodegen::QrCodeEcc::Medium)
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    let mut path = String::new();
    for y in 0..code.size() {
        for x in 0..code.size() {
            if code.get_module(x, y) {
                path.push_str(&format!("M{x} {y}h1v1h-1z"));
            }
        }
    }
    Ok((path, code.size()))
}

#[derive(Deserialize)]
pub struct PasswordInput {
    password: String,
}

#[derive(Deserialize)]
pub struct CodeInput {
    code: String,
}

#[derive(Deserialize)]
pub struct PasswordAndCode {
    password: String,
    code: String,
}

pub async fn status(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let session = get_authenticated_session(&pool, &headers).await?;
    let recovery_codes_left: i64 =
        query_scalar("SELECT COUNT(*) FROM two_factor_recovery_codes WHERE user_id = ?")
            .bind(&session.user_id)
            .fetch_one(&pool)
            .await
            .map_err(internal)?;
    Ok(Json(json!({
        "available": encryption_key().ok().flatten().is_some(),
        "enabled": is_enabled(&pool, &session.user_id).await?,
        "recovery_codes_left": recovery_codes_left,
    })))
}

/// Starts or restarts enrolment. Nothing changes at sign-in until a code from
/// the new secret is confirmed.
pub async fn begin_setup(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<PasswordInput>,
) -> Result<Json<Value>, StatusCode> {
    let cipher = cipher()?;
    let session = get_authenticated_session(&pool, &headers).await?;
    let user = reauthenticate_user(&pool, &session.user_id, &payload.password).await?;
    let mut secret = [0; SECRET_BYTES];
    OsRng.fill_bytes(&mut secret);
    let stored = query(
        "INSERT INTO two_factor_credentials (user_id, secret_ciphertext) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE
            secret_ciphertext = IF(enabled_at IS NULL, VALUES(secret_ciphertext), secret_ciphertext)",
    )
    .bind(&user.id)
    .bind(seal(&cipher, &user.id, &secret)?)
    .execute(&pool)
    .await
    .map_err(internal)?;
    if stored.rows_affected() == 0 || is_enabled(&pool, &user.id).await? {
        return Err(StatusCode::CONFLICT);
    }
    let encoded = base32(&secret);
    let label = url::form_urlencoded::byte_serialize(user.username.as_bytes()).collect::<String>();
    let uri = format!(
        "otpauth://totp/Media:{label}?secret={encoded}&issuer=Media&algorithm=SHA1&digits=6&period=30"
    );
    let (path, size) = qr_path(&uri)?;
    Ok(Json(json!({
        "secret": encoded,
        "uri": uri,
        "qr": { "path": path, "size": size },
    })))
}

pub async fn enable(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<CodeInput>,
) -> Result<Json<Value>, StatusCode> {
    let session = get_authenticated_session(&pool, &headers).await?;
    credential_attempt_allowed(&session.user_id)?;
    if is_enabled(&pool, &session.user_id).await? {
        return Err(StatusCode::CONFLICT);
    }
    let valid = consume_code(&pool, &session.user_id, &payload.code).await?;
    note_credential_check(&pool, &session.user_id, valid).await;
    if !valid {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    let mut transaction = pool.begin().await.map_err(internal)?;
    let enabled = query(
        "UPDATE two_factor_credentials SET enabled_at = ? WHERE user_id = ? AND enabled_at IS NULL",
    )
    .bind(Utc::now())
    .bind(&session.user_id)
    .execute(&mut *transaction)
    .await
    .map_err(internal)?;
    if enabled.rows_affected() != 1 {
        return Err(StatusCode::CONFLICT);
    }
    let codes = replace_recovery_codes(&mut transaction, &session.user_id).await?;
    // Sessions opened with only a password do not outlive the stronger setting.
    query(
        "UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND id <> ? AND revoked_at IS NULL",
    )
    .bind(Utc::now())
    .bind(&session.user_id)
    .bind(&session.session_id)
    .execute(&mut *transaction)
    .await
    .map_err(internal)?;
    transaction.commit().await.map_err(internal)?;
    record_security_event(&pool, &session.user_id, SecurityEventKind::TwoFactorEnabled).await;
    Ok(Json(json!({ "enabled": true, "recovery_codes": codes })))
}

async fn require_both_factors(
    pool: &MySqlPool,
    headers: &HeaderMap,
    payload: &PasswordAndCode,
) -> Result<String, StatusCode> {
    let session = get_authenticated_session(pool, headers).await?;
    if !is_enabled(pool, &session.user_id).await? {
        return Err(StatusCode::CONFLICT);
    }
    reauthenticate_user(pool, &session.user_id, &payload.password).await?;
    let valid = consume_code(pool, &session.user_id, &payload.code).await?;
    note_credential_check(pool, &session.user_id, valid).await;
    if !valid {
        return Err(StatusCode::UNPROCESSABLE_ENTITY);
    }
    Ok(session.user_id)
}

pub async fn disable(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<PasswordAndCode>,
) -> Result<Json<Value>, StatusCode> {
    let user_id = require_both_factors(&pool, &headers, &payload).await?;
    query("DELETE FROM two_factor_credentials WHERE user_id = ?")
        .bind(&user_id)
        .execute(&pool)
        .await
        .map_err(internal)?;
    record_security_event(&pool, &user_id, SecurityEventKind::TwoFactorDisabled).await;
    Ok(Json(json!({ "enabled": false })))
}

pub async fn regenerate_recovery_codes(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<PasswordAndCode>,
) -> Result<Json<Value>, StatusCode> {
    let user_id = require_both_factors(&pool, &headers, &payload).await?;
    let mut transaction = pool.begin().await.map_err(internal)?;
    let codes = replace_recovery_codes(&mut transaction, &user_id).await?;
    transaction.commit().await.map_err(internal)?;
    record_security_event(&pool, &user_id, SecurityEventKind::RecoveryCodesReplaced).await;
    Ok(Json(json!({ "recovery_codes": codes })))
}

#[derive(serde::Serialize, sqlx::FromRow)]
pub(crate) struct ExportTwoFactor {
    enabled_at: Option<chrono::DateTime<Utc>>,
    recovery_codes_left: i64,
}

/// Reports the setting for an account export, never the secret or the codes.
pub(crate) async fn export_state(
    transaction: &mut sqlx::Transaction<'_, sqlx::MySql>,
    user_id: &str,
) -> Result<Option<ExportTwoFactor>, StatusCode> {
    query_as(
        "SELECT credential.enabled_at,
                (SELECT COUNT(*) FROM two_factor_recovery_codes code
                 WHERE code.user_id = credential.user_id) AS recovery_codes_left
         FROM two_factor_credentials credential
         WHERE credential.user_id = ? AND credential.enabled_at IS NOT NULL",
    )
    .bind(user_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(internal)
}

#[cfg(test)]
mod tests {
    use super::*;

    const RFC_SECRET: &[u8] = b"12345678901234567890";

    #[test]
    fn codes_match_the_rfc_6238_vectors() {
        // Appendix B lists eight digits; six-digit codes are their suffix.
        for (time, code) in [
            (59, "287082"),
            (1_111_111_109, "081804"),
            (1_111_111_111, "050471"),
            (1_234_567_890, "005924"),
            (2_000_000_000, "279037"),
            (20_000_000_000, "353130"),
        ] {
            assert_eq!(code_at(RFC_SECRET, time / STEP_SECONDS), code);
            assert_eq!(
                matching_step(RFC_SECRET, code, time),
                Some(time / STEP_SECONDS)
            );
            assert!(matching_step(RFC_SECRET, code, time + 90).is_none());
        }
        assert!(matching_step(RFC_SECRET, "", 59).is_none());
        assert!(matching_step(RFC_SECRET, "2870", 59).is_none());
    }

    #[test]
    fn base32_matches_rfc_4648() {
        for (plain, encoded) in [
            ("f", "MY"),
            ("fo", "MZXQ"),
            ("foo", "MZXW6"),
            ("foob", "MZXW6YQ"),
            ("fooba", "MZXW6YTB"),
            ("foobar", "MZXW6YTBOI"),
        ] {
            assert_eq!(base32(plain.as_bytes()), encoded);
        }
    }

    #[test]
    fn secrets_are_bound_to_their_account_and_key() {
        let cipher = ChaCha20Poly1305::new(Key::from_slice(&[7; 32]));
        let sealed = seal(&cipher, "account", b"secret").unwrap();
        assert_eq!(open(&cipher, "account", &sealed).unwrap(), b"secret");
        assert!(open(&cipher, "other", &sealed).is_err());
        let other = ChaCha20Poly1305::new(Key::from_slice(&[8; 32]));
        assert!(open(&other, "account", &sealed).is_err());
        assert!(open(&cipher, "account", &sealed[..5]).is_err());
        assert_ne!(sealed, seal(&cipher, "account", b"secret").unwrap());
    }

    #[test]
    fn recovery_codes_are_unique_and_tolerate_formatting() {
        let codes = recovery_codes();
        let unique: std::collections::HashSet<_> = codes.iter().collect();
        assert_eq!(unique.len(), RECOVERY_CODES);
        assert_eq!(normalized_code("abcde-fghij"), "ABCDEFGHIJ");
        assert_eq!(normalized_code("123 456"), "123456");
    }
}
