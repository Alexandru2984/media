//! Account-aware limits that a proxy cannot apply because it only sees IPs.
use axum::http::StatusCode;
use chrono::{Duration as Span, Utc};
use sqlx::{query, query_as, query_scalar, AssertSqlSafe, MySql, Transaction};
use std::{
    collections::HashMap,
    sync::{LazyLock, Mutex, MutexGuard},
    time::{Duration, Instant},
};

/// Bounds online guessing against one account from any number of addresses,
/// while keeping a lockout short: only failures count, a successful reset
/// clears them, and existing sessions are never affected.
const MAXIMUM_FAILURES: u32 = 20;
const FAILURE_WINDOW: Duration = Duration::from_secs(15 * 60);
const MAXIMUM_TRACKED_ACCOUNTS: usize = 50_000;

struct Failures {
    count: u32,
    window_started: Instant,
}

static FAILURES: LazyLock<Mutex<HashMap<String, Failures>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

fn failures() -> MutexGuard<'static, HashMap<String, Failures>> {
    FAILURES
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Unknown addresses are tracked exactly like accounts, so throttling does not
/// reveal which ones exist.
pub(crate) fn credential_attempt_allowed(key: &str) -> Result<(), StatusCode> {
    let blocked = failures().get(key).is_some_and(|entry| {
        entry.window_started.elapsed() < FAILURE_WINDOW && entry.count >= MAXIMUM_FAILURES
    });
    if blocked {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    Ok(())
}

/// Returns true when this failure is the one that starts a lockout.
pub(crate) fn record_credential_failure(key: &str) -> bool {
    let mut entries = failures();
    if entries.len() >= MAXIMUM_TRACKED_ACCOUNTS && !entries.contains_key(key) {
        entries.retain(|_, entry| entry.window_started.elapsed() < FAILURE_WINDOW);
        if entries.len() >= MAXIMUM_TRACKED_ACCOUNTS {
            // Forget the oldest window instead of growing without a bound.
            let oldest = entries
                .iter()
                .min_by_key(|(_, entry)| entry.window_started)
                .map(|(key, _)| key.clone());
            if let Some(oldest) = oldest {
                entries.remove(&oldest);
            }
        }
    }
    let entry = entries.entry(key.to_owned()).or_insert(Failures {
        count: 0,
        window_started: Instant::now(),
    });
    if entry.window_started.elapsed() >= FAILURE_WINDOW {
        *entry = Failures {
            count: 0,
            window_started: Instant::now(),
        };
    }
    entry.count = entry.count.saturating_add(1);
    entry.count == MAXIMUM_FAILURES
}

pub(crate) fn clear_credential_failures(key: &str) {
    failures().remove(key);
}

fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "account limit evaluation failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum EmailToken {
    Verification,
    PasswordReset,
    EmailChange,
}

impl EmailToken {
    pub(crate) const fn as_str(self) -> &'static str {
        match self {
            Self::Verification => "verification",
            Self::PasswordReset => "password_reset",
            Self::EmailChange => "email_change",
        }
    }
}

const MAXIMUM_EMAILS_PER_HOUR: i64 = 3;
const MAXIMUM_EMAILS_PER_DAY: i64 = 8;

/// The caller holds the account row lock, so concurrent requests cannot exceed
/// the budget. Rows older than a day are dropped to bound the table.
pub(crate) async fn email_budget_allows(
    transaction: &mut Transaction<'_, MySql>,
    user_id: &str,
    kind: EmailToken,
) -> Result<bool, StatusCode> {
    let now = Utc::now();
    query("DELETE FROM email_tokens WHERE user_id = ? AND expires_at < ? AND created_at < ?")
        .bind(user_id)
        .bind(now)
        .bind(now - Span::days(1))
        .execute(&mut **transaction)
        .await
        .map_err(internal)?;
    let (last_hour, last_day): (i64, i64) = query_as(
        "SELECT CAST(COALESCE(SUM(created_at >= ?), 0) AS SIGNED), COUNT(*)
         FROM email_tokens
         WHERE user_id = ? AND token_type = ? AND created_at >= ?",
    )
    .bind(now - Span::hours(1))
    .bind(user_id)
    .bind(kind.as_str())
    .bind(now - Span::days(1))
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    Ok(last_hour < MAXIMUM_EMAILS_PER_HOUR && last_day < MAXIMUM_EMAILS_PER_DAY)
}

#[derive(Clone, Copy, Debug)]
pub(crate) enum Creation {
    Post,
    Comment,
}

/// Locks the author's row, then checks how much they published recently.
pub(crate) async fn enforce_creation_budget(
    transaction: &mut Transaction<'_, MySql>,
    user_id: &str,
    creation: Creation,
) -> Result<(), StatusCode> {
    let (table, per_minute, per_day) = match creation {
        Creation::Post => ("posts", 10_i64, 100_i64),
        Creation::Comment => ("comments", 20, 500),
    };
    query_scalar::<_, String>("SELECT id FROM users WHERE id = ? FOR UPDATE")
        .bind(user_id)
        .fetch_optional(&mut **transaction)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let now = Utc::now();
    // The table name comes only from the match above.
    let (last_minute, last_day): (i64, i64) = query_as(AssertSqlSafe(format!(
        "SELECT CAST(COALESCE(SUM(created_at >= ?), 0) AS SIGNED), COUNT(*)
         FROM {table} WHERE user_id = ? AND created_at >= ?"
    )))
    .bind(now - Span::minutes(1))
    .bind(user_id)
    .bind(now - Span::days(1))
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    if last_minute >= per_minute || last_day >= per_day {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        clear_credential_failures, credential_attempt_allowed, record_credential_failure,
        MAXIMUM_FAILURES,
    };

    #[test]
    fn repeated_failures_block_only_the_affected_account() {
        for attempt in 1..=MAXIMUM_FAILURES {
            assert!(credential_attempt_allowed("limit-victim").is_ok());
            assert_eq!(
                record_credential_failure("limit-victim"),
                attempt == MAXIMUM_FAILURES
            );
        }
        assert!(credential_attempt_allowed("limit-victim").is_err());
        assert!(credential_attempt_allowed("limit-neighbour").is_ok());
        clear_credential_failures("limit-victim");
        assert!(credential_attempt_allowed("limit-victim").is_ok());
    }
}
