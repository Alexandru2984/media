//! What moderation decisions do: notices, content removal, suspensions, appeals.
use axum::{
    extract::{Path, Request, State},
    http::{HeaderMap, Method, StatusCode},
    middleware::Next,
    response::{Json, Response},
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, MySql, MySqlPool, Transaction};
use uuid::Uuid;

use crate::{
    auth::get_authenticated_session,
    comments::remove_comment,
    events::{publish, Signal},
    handlers::get_current_user,
    upload_lifecycle::mark_post_upload_deleting,
    validation::bounded_text_is_valid,
};

const MAXIMUM_TEXT_CHARACTERS: usize = 1_000;
const MAXIMUM_SUSPENSION_DAYS: i64 = 365;

fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "moderation enforcement failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

/// Optional consequences of a resolved report.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Enforcement {
    #[serde(default)]
    pub(crate) remove_content: bool,
    pub(crate) suspend_days: Option<i64>,
    /// Shown to the affected member, unlike the internal resolution note.
    pub(crate) message: Option<String>,
}

impl Enforcement {
    pub(crate) fn is_empty(&self) -> bool {
        !self.remove_content && self.suspend_days.is_none() && self.message.is_none()
    }

    pub(crate) fn is_valid(&self, target_type: &str) -> bool {
        self.is_empty()
            || (self
                .message
                .as_deref()
                .is_some_and(|message| bounded_text_is_valid(message, 1, MAXIMUM_TEXT_CHARACTERS))
                && self
                    .suspend_days
                    .is_none_or(|days| (1..=MAXIMUM_SUSPENSION_DAYS).contains(&days))
                && !(self.remove_content && target_type == "user"))
    }

    fn audit_action(&self) -> &'static str {
        if self.suspend_days.is_some() {
            "user_suspended"
        } else if self.remove_content {
            "content_removed"
        } else {
            "user_warned"
        }
    }
}

pub(crate) struct Decision<'a> {
    pub(crate) report_id: &'a str,
    pub(crate) moderator_id: &'a str,
    pub(crate) moderator_role: &'a str,
    pub(crate) member_id: &'a str,
}

#[derive(sqlx::FromRow)]
struct ReportedTarget {
    target_type: String,
    target_post_id: Option<String>,
    target_comment_id: Option<String>,
    reason: String,
    excerpt: Option<String>,
}

pub(crate) struct Applied {
    pub(crate) audit_action: &'static str,
    /// Image of a removed post, deleted from disk after the commit.
    pub(crate) removed_image: Option<String>,
}

/// Runs inside the decision's transaction, with both accounts already locked.
pub(crate) async fn apply(
    transaction: &mut Transaction<'_, MySql>,
    decision: &Decision<'_>,
    enforcement: &Enforcement,
) -> Result<Applied, StatusCode> {
    let target = query_as::<_, ReportedTarget>(
        "SELECT target_type, target_post_id, target_comment_id, reason,
                LEFT(target_excerpt_snapshot, 500) AS excerpt
         FROM content_reports WHERE id = ?",
    )
    .bind(decision.report_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    if !enforcement.is_valid(&target.target_type) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let role: String = query_scalar("SELECT role FROM users WHERE id = ?")
        .bind(decision.member_id)
        .fetch_optional(&mut **transaction)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::GONE)?;
    // Staff accounts are handled by an administrator, administrators by nobody.
    if role == "admin" || (role != "user" && decision.moderator_role != "admin") {
        return Err(StatusCode::FORBIDDEN);
    }

    let mut removed_image = None;
    let mut content_removed = false;
    if enforcement.remove_content {
        if let Some(comment_id) = &target.target_comment_id {
            let post_id: String = query_scalar("SELECT post_id FROM comments WHERE id = ?")
                .bind(comment_id)
                .fetch_one(&mut **transaction)
                .await
                .map_err(internal)?;
            query("SELECT id FROM posts WHERE id = ? FOR UPDATE")
                .bind(&post_id)
                .fetch_all(&mut **transaction)
                .await
                .map_err(internal)?;
            remove_comment(transaction, comment_id, &post_id).await?;
            content_removed = true;
        } else if let Some(post_id) = &target.target_post_id {
            removed_image = query_scalar::<_, Option<String>>(
                "SELECT image_url FROM posts WHERE id = ? FOR UPDATE",
            )
            .bind(post_id)
            .fetch_optional(&mut **transaction)
            .await
            .map_err(internal)?
            .flatten();
            if let Some(image_url) = removed_image.as_deref() {
                mark_post_upload_deleting(transaction, post_id, image_url)
                    .await
                    .map_err(|error| {
                        tracing::error!(error = %error, "failed to release removed post upload");
                        StatusCode::INTERNAL_SERVER_ERROR
                    })?;
            }
            query("DELETE FROM posts WHERE id = ?")
                .bind(post_id)
                .execute(&mut **transaction)
                .await
                .map_err(internal)?;
            content_removed = true;
        }
        // Otherwise the author already deleted it; the notice still says why.
    }

    let now = Utc::now();
    query(
        "INSERT INTO moderation_notices
            (id, user_id, report_reference, moderator_id, target_type, reason, excerpt, message,
             content_removed, suspended_until, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(decision.member_id)
    .bind(decision.report_id)
    .bind(decision.moderator_id)
    .bind(&target.target_type)
    .bind(&target.reason)
    .bind(&target.excerpt)
    .bind(
        enforcement
            .message
            .as_deref()
            .map(str::trim)
            .unwrap_or_default(),
    )
    .bind(content_removed)
    .bind(
        enforcement
            .suspend_days
            .map(|days| now + Duration::days(days)),
    )
    .bind(now)
    .execute(&mut **transaction)
    .await
    .map_err(internal)?;
    Ok(Applied {
        audit_action: enforcement.audit_action(),
        removed_image,
    })
}

pub(crate) async fn suspended_until(
    pool: &MySqlPool,
    user_id: &str,
) -> Result<Option<DateTime<Utc>>, StatusCode> {
    query_scalar::<_, Option<DateTime<Utc>>>(
        "SELECT MAX(suspended_until) FROM moderation_notices
         WHERE user_id = ? AND suspended_until > ?",
    )
    .bind(user_id)
    .bind(Utc::now())
    .fetch_one(pool)
    .await
    .map_err(internal)
}

/// A suspended member keeps access to their data, safety tools and account
/// controls, and may remove things. Everything else that writes is refused, so
/// a new endpoint is covered without being listed here.
fn allowed_while_suspended(method: &Method, path: &str) -> bool {
    if matches!(
        *method,
        Method::GET | Method::HEAD | Method::OPTIONS | Method::DELETE
    ) {
        return true;
    }
    let path = path.strip_prefix("/api").unwrap_or(path);
    let segments: Vec<&str> = path.trim_matches('/').split('/').collect();
    matches!(
        segments.as_slice(),
        ["auth" | "notifications", ..]
            | ["users", "verify-email-change"]
            | [
                "users",
                "me",
                "export"
                    | "privacy"
                    | "change-password"
                    | "change-email"
                    | "notification-preferences"
                    | "message-policy"
                    | "search-indexing"
                    | "notices",
                ..
            ]
            | ["users", _, "block" | "mute"]
            | ["posts", _, "hide"]
    )
}

pub async fn enforce_account_standing(
    State(pool): State<MySqlPool>,
    request: Request,
    next: Next,
) -> Result<Response, StatusCode> {
    if !allowed_while_suspended(request.method(), request.uri().path()) {
        // Anonymous requests continue to the endpoint's own authentication.
        if let Ok(session) = get_authenticated_session(&pool, request.headers()).await {
            if suspended_until(&pool, &session.user_id).await?.is_some() {
                return Err(StatusCode::FORBIDDEN);
            }
        }
    }
    Ok(next.run(request).await)
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct Notice {
    id: String,
    target_type: String,
    reason: String,
    excerpt: Option<String>,
    message: String,
    content_removed: bool,
    suspended_until: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    seen_at: Option<DateTime<Utc>>,
    appeal_text: Option<String>,
    appeal_status: Option<String>,
    appeal_note: Option<String>,
    appeal_decided_at: Option<DateTime<Utc>>,
}

const NOTICE_COLUMNS: &str = "id, target_type, reason, excerpt, message, content_removed,
    suspended_until, created_at, seen_at, appeal_text, appeal_status, appeal_note, appeal_decided_at";

pub(crate) async fn notices_of<'e>(
    executor: impl sqlx::Executor<'e, Database = MySql>,
    user_id: &str,
) -> Result<Vec<Notice>, StatusCode> {
    query_as(sqlx::AssertSqlSafe(format!(
        "SELECT {NOTICE_COLUMNS} FROM moderation_notices
         WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 200"
    )))
    .bind(user_id)
    .fetch_all(executor)
    .await
    .map_err(internal)
}

pub(crate) async fn unseen_notices(pool: &MySqlPool, user_id: &str) -> Result<i64, StatusCode> {
    query_scalar("SELECT COUNT(*) FROM moderation_notices WHERE user_id = ? AND seen_at IS NULL")
        .bind(user_id)
        .fetch_one(pool)
        .await
        .map_err(internal)
}

pub async fn list_notices(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Vec<Notice>>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let notices = notices_of(&pool, &user_id).await?;
    query("UPDATE moderation_notices SET seen_at = ? WHERE user_id = ? AND seen_at IS NULL")
        .bind(Utc::now())
        .bind(&user_id)
        .execute(&pool)
        .await
        .map_err(internal)?;
    Ok(Json(notices))
}

#[derive(Deserialize)]
pub struct AppealInput {
    text: String,
}

/// One appeal per notice; the text cannot change while it is being read.
pub async fn appeal_notice(
    State(pool): State<MySqlPool>,
    Path(notice_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<AppealInput>,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let text = payload.text.trim();
    if !bounded_text_is_valid(text, 1, MAXIMUM_TEXT_CHARACTERS) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let updated = query(
        "UPDATE moderation_notices SET appeal_text = ?, appeal_status = 'pending', appealed_at = ?
         WHERE id = ? AND user_id = ? AND appeal_status IS NULL",
    )
    .bind(text)
    .bind(Utc::now())
    .bind(&notice_id)
    .bind(&user_id)
    .execute(&pool)
    .await
    .map_err(internal)?;
    if updated.rows_affected() == 1 {
        return Ok(Json(json!({ "appeal_status": "pending" })));
    }
    let exists: bool = query_scalar(
        "SELECT EXISTS(SELECT 1 FROM moderation_notices WHERE id = ? AND user_id = ?)",
    )
    .bind(&notice_id)
    .bind(&user_id)
    .fetch_one(&pool)
    .await
    .map_err(internal)?;
    Err(if exists {
        StatusCode::CONFLICT
    } else {
        StatusCode::NOT_FOUND
    })
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct Appeal {
    id: String,
    username: String,
    target_type: String,
    reason: String,
    excerpt: Option<String>,
    message: String,
    content_removed: bool,
    suspended_until: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    appeal_text: String,
    appealed_at: DateTime<Utc>,
    decided_by_me: bool,
}

pub(crate) async fn pending_appeals(
    pool: &MySqlPool,
    moderator_id: &str,
    limit: i64,
    offset: i64,
) -> Result<Vec<Appeal>, StatusCode> {
    query_as(
        "SELECT notice.id, member.username, notice.target_type, notice.reason, notice.excerpt,
                notice.message, notice.content_removed, notice.suspended_until, notice.created_at,
                notice.appeal_text, notice.appealed_at,
                COALESCE(notice.moderator_id = ?, FALSE) AS decided_by_me
         FROM moderation_notices notice
         INNER JOIN users member ON member.id = notice.user_id
         WHERE notice.appeal_status = 'pending' AND notice.user_id <> ?
         ORDER BY notice.appealed_at ASC, notice.id ASC
         LIMIT ? OFFSET ?",
    )
    .bind(moderator_id)
    .bind(moderator_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(pool)
    .await
    .map_err(internal)
}

#[derive(sqlx::FromRow)]
struct LockedAppeal {
    user_id: String,
    report_reference: String,
    moderator_id: Option<String>,
    appeal_status: Option<String>,
}

/// Accepting lifts the suspension. Removed content is gone and is not restored.
/// Returns the report reference for the audit trail.
pub(crate) async fn decide_appeal(
    transaction: &mut Transaction<'_, MySql>,
    notice_id: &str,
    moderator_id: &str,
    moderator_role: &str,
    accept: bool,
    note: &str,
) -> Result<(String, String), StatusCode> {
    let appeal = query_as::<_, LockedAppeal>(
        "SELECT user_id, report_reference, moderator_id, appeal_status
         FROM moderation_notices WHERE id = ? FOR UPDATE",
    )
    .bind(notice_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(internal)?
    .ok_or(StatusCode::NOT_FOUND)?;
    if appeal.appeal_status.as_deref() != Some("pending") {
        return Err(StatusCode::CONFLICT);
    }
    // A second person reviews the decision; an administrator may be alone.
    if appeal.user_id == moderator_id
        || (appeal.moderator_id.as_deref() == Some(moderator_id) && moderator_role != "admin")
    {
        return Err(StatusCode::FORBIDDEN);
    }
    query(
        "UPDATE moderation_notices
         SET appeal_status = ?, appeal_note = ?, appeal_decided_at = ?, seen_at = NULL,
             suspended_until = IF(?, NULL, suspended_until)
         WHERE id = ?",
    )
    .bind(if accept { "accepted" } else { "rejected" })
    .bind(note)
    .bind(Utc::now())
    .bind(accept)
    .bind(notice_id)
    .execute(&mut **transaction)
    .await
    .map_err(internal)?;
    Ok((appeal.report_reference, appeal.user_id))
}

pub(crate) fn notify_member(user_id: &str) {
    publish(user_id, Signal::Notifications);
}

#[cfg(test)]
mod tests {
    use super::{allowed_while_suspended, Enforcement};
    use axum::http::Method;

    #[test]
    fn suspension_blocks_publishing_but_not_account_or_safety_controls() {
        for path in [
            "/api/posts",
            "/posts/upload-image",
            "/posts/x/like",
            "/posts/x/comments",
            "/messages",
            "/users/x/follow",
            "/users/me/profile",
            "/users/me/avatar",
            "/an-endpoint-added-later",
        ] {
            assert!(!allowed_while_suspended(&Method::POST, path), "{path}");
            assert!(allowed_while_suspended(&Method::GET, path));
            assert!(allowed_while_suspended(&Method::DELETE, path));
        }
        for path in [
            "/api/auth/logout",
            "/users/me/export",
            "/users/me/notices/x/appeal",
            "/users/x/block",
            "/posts/x/hide",
            "/notifications/x/read",
        ] {
            assert!(allowed_while_suspended(&Method::PUT, path), "{path}");
        }
    }

    #[test]
    fn enforcement_needs_an_explanation_and_a_bounded_duration() {
        let enforcement = |remove_content, suspend_days, message: Option<&str>| Enforcement {
            remove_content,
            suspend_days,
            message: message.map(str::to_owned),
        };
        assert!(enforcement(false, None, None).is_valid("post"));
        assert!(enforcement(true, None, Some("Motiv")).is_valid("post"));
        assert!(enforcement(false, Some(7), Some("Motiv")).is_valid("user"));
        assert!(!enforcement(true, None, None).is_valid("post"));
        assert!(!enforcement(true, None, Some("Motiv")).is_valid("user"));
        assert!(!enforcement(false, Some(0), Some("Motiv")).is_valid("user"));
        assert!(!enforcement(false, Some(366), Some("Motiv")).is_valid("user"));
        assert!(!enforcement(false, None, Some("  ")).is_valid("user"));
    }
}
