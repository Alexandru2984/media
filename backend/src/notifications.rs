use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, MySql, MySqlPool, QueryBuilder, Transaction};
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    events::{publish, Signal},
    handlers::get_current_user,
    pagination::{bounded_pagination, MAXIMUM_PAGE_SIZE},
};

const MAXIMUM_NOTIFICATIONS_PER_ACCOUNT: i64 = 500;

// Listing, badges and read-state mutations share the same block/mute boundary.
// Every query using this fragment first binds the authenticated recipient.
const VISIBLE_NOTIFICATION: &str = "
    AND NOT EXISTS (
        SELECT 1 FROM user_blocks block_pair
        WHERE (block_pair.blocker_id = n.recipient_id AND block_pair.blocked_id = n.actor_id)
           OR (block_pair.blocker_id = n.actor_id AND block_pair.blocked_id = n.recipient_id)
    )
    AND NOT EXISTS (
        SELECT 1 FROM user_mutes mute_pair
        WHERE mute_pair.muter_id = n.recipient_id AND mute_pair.muted_id = n.actor_id
    )";

#[derive(Debug, PartialEq)]
struct InboxFilter<'a> {
    status: &'a str,
    category: &'a str,
}

impl<'a> InboxFilter<'a> {
    fn parse(params: &'a HashMap<String, String>) -> Result<Self, StatusCode> {
        let status = params.get("status").map(String::as_str).unwrap_or("all");
        let category = params.get("category").map(String::as_str).unwrap_or("all");
        if !matches!(status, "all" | "unread" | "read")
            || !matches!(
                category,
                "all" | "follows" | "likes" | "comments" | "mentions"
            )
        {
            return Err(StatusCode::BAD_REQUEST);
        }
        Ok(Self { status, category })
    }

    fn apply(&self, query: &mut QueryBuilder<MySql>) {
        match self.status {
            "unread" => {
                query.push(" AND n.read_at IS NULL");
            }
            "read" => {
                query.push(" AND n.read_at IS NOT NULL");
            }
            _ => {}
        }
        match self.category {
            "follows" => {
                query.push(" AND n.kind IN ('follow_request', 'follow_accepted', 'new_follower')");
            }
            "likes" => {
                query.push(" AND n.kind IN ('post_like', 'comment_like')");
            }
            "comments" => {
                query.push(" AND n.kind IN ('post_comment', 'comment_reply')");
            }
            "mentions" => {
                query.push(" AND n.kind IN ('mention', 'post_quote')");
            }
            _ => {}
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum NotificationKind {
    FollowRequest,
    FollowAccepted,
    NewFollower,
    PostLike,
    PostComment,
    PostQuote,
    CommentReply,
    CommentLike,
    Mention,
}

/// What a notification points at; it also decides which repeats are merged.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Subject<'a> {
    Account,
    Post(&'a str),
    Comment {
        post_id: &'a str,
        comment_id: &'a str,
    },
}

impl<'a> Subject<'a> {
    fn post_id(self) -> Option<&'a str> {
        match self {
            Self::Account => None,
            Self::Post(post_id) | Self::Comment { post_id, .. } => Some(post_id),
        }
    }

    fn comment_id(self) -> Option<&'a str> {
        match self {
            Self::Comment { comment_id, .. } => Some(comment_id),
            Self::Account | Self::Post(_) => None,
        }
    }
}

impl NotificationKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::FollowRequest => "follow_request",
            Self::FollowAccepted => "follow_accepted",
            Self::NewFollower => "new_follower",
            Self::PostLike => "post_like",
            Self::PostComment => "post_comment",
            Self::PostQuote => "post_quote",
            Self::CommentReply => "comment_reply",
            Self::CommentLike => "comment_like",
            Self::Mention => "mention",
        }
    }

    fn accepts(self, subject: Subject) -> bool {
        match self {
            Self::FollowRequest | Self::FollowAccepted | Self::NewFollower => {
                matches!(subject, Subject::Account)
            }
            Self::PostLike | Self::PostQuote => matches!(subject, Subject::Post(_)),
            Self::PostComment | Self::CommentReply | Self::CommentLike => {
                matches!(subject, Subject::Comment { .. })
            }
            Self::Mention => !matches!(subject, Subject::Account),
        }
    }
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize, sqlx::FromRow)]
#[serde(deny_unknown_fields)]
pub(crate) struct NotificationPreferences {
    follow_requests: bool,
    follow_acceptances: bool,
    new_followers: bool,
    post_likes: bool,
    post_comments: bool,
    // Absent in requests from clients that predate these switches.
    #[serde(default)]
    comment_replies: Option<bool>,
    #[serde(default)]
    mentions: Option<bool>,
}

impl Default for NotificationPreferences {
    fn default() -> Self {
        Self {
            follow_requests: true,
            follow_acceptances: true,
            new_followers: true,
            post_likes: true,
            post_comments: true,
            comment_replies: Some(true),
            mentions: Some(true),
        }
    }
}

impl NotificationPreferences {
    fn allows(self, kind: NotificationKind) -> bool {
        match kind {
            NotificationKind::FollowRequest => self.follow_requests,
            NotificationKind::FollowAccepted => self.follow_acceptances,
            NotificationKind::NewFollower => self.new_followers,
            NotificationKind::PostLike | NotificationKind::CommentLike => self.post_likes,
            NotificationKind::PostComment => self.post_comments,
            NotificationKind::CommentReply => self.comment_replies.unwrap_or(true),
            NotificationKind::Mention | NotificationKind::PostQuote => {
                self.mentions.unwrap_or(true)
            }
        }
    }
}

async fn effective_notification_preferences(
    transaction: &mut Transaction<'_, MySql>,
    user_id: &str,
) -> Result<NotificationPreferences, StatusCode> {
    query_as::<_, NotificationPreferences>(
        "SELECT
            COALESCE(preference.notify_follow_requests, TRUE) AS follow_requests,
            COALESCE(preference.notify_follow_acceptances, TRUE) AS follow_acceptances,
            COALESCE(preference.notify_new_followers, TRUE) AS new_followers,
            COALESCE(preference.notify_post_likes, TRUE) AS post_likes,
            COALESCE(preference.notify_post_comments, TRUE) AS post_comments,
            COALESCE(preference.notify_comment_replies, TRUE) AS comment_replies,
            COALESCE(preference.notify_mentions, TRUE) AS mentions
         FROM users recipient_user
         LEFT JOIN notification_preferences preference
            ON preference.user_id = recipient_user.id
         WHERE recipient_user.id = ?",
    )
    .bind(user_id)
    .fetch_optional(&mut **transaction)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "failed to load notification preferences");
        StatusCode::INTERNAL_SERVER_ERROR
    })?
    .ok_or(StatusCode::INTERNAL_SERVER_ERROR)
}

fn notification_event_key(
    kind: NotificationKind,
    actor_id: &str,
    subject: Subject,
) -> Result<String, StatusCode> {
    if !kind.accepts(subject) {
        return Err(StatusCode::INTERNAL_SERVER_ERROR);
    }

    // One entry per person and post: it moves to their newest comment.
    let target = match kind {
        NotificationKind::PostComment => subject.post_id(),
        _ => subject.comment_id().or(subject.post_id()),
    };
    Ok(match target {
        Some(target) => format!("{}:{actor_id}:{target}", kind.as_str()),
        None => format!("{}:{actor_id}", kind.as_str()),
    })
}

/// The caller must hold the recipient user's row lock. This makes the hard cap
/// deterministic even when several interactions arrive concurrently.
pub(crate) async fn upsert_notification(
    transaction: &mut Transaction<'_, MySql>,
    recipient_id: &str,
    actor_id: &str,
    kind: NotificationKind,
    subject: Subject<'_>,
) -> Result<(), StatusCode> {
    if recipient_id == actor_id {
        return Ok(());
    }

    let preferences = effective_notification_preferences(transaction, recipient_id).await?;
    if !preferences.allows(kind) {
        return Ok(());
    }

    let actor_is_muted: bool = query_scalar(
        "SELECT EXISTS(
            SELECT 1 FROM user_mutes WHERE muter_id = ? AND muted_id = ?
         )",
    )
    .bind(recipient_id)
    .bind(actor_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "failed to evaluate notification mute policy");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    if actor_is_muted {
        return Ok(());
    }

    let event_key = notification_event_key(kind, actor_id, subject)?;
    query(
        "INSERT INTO notifications
            (id, recipient_id, actor_id, kind, post_id, comment_id, event_key, read_at, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
         ON DUPLICATE KEY UPDATE
            created_at = VALUES(created_at),
            read_at = NULL,
            post_id = VALUES(post_id),
            comment_id = VALUES(comment_id)",
    )
    .bind(Uuid::new_v4().to_string())
    .bind(recipient_id)
    .bind(actor_id)
    .bind(kind.as_str())
    .bind(subject.post_id())
    .bind(subject.comment_id())
    .bind(event_key)
    .bind(Utc::now())
    .execute(&mut **transaction)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "failed to store notification");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;

    let count: i64 = query_scalar("SELECT COUNT(*) FROM notifications WHERE recipient_id = ?")
        .bind(recipient_id)
        .fetch_one(&mut **transaction)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to count notification retention");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    let excess = count.saturating_sub(MAXIMUM_NOTIFICATIONS_PER_ACCOUNT);
    if excess > 0 {
        query(
            "DELETE FROM notifications
             WHERE recipient_id = ?
             ORDER BY created_at ASC, id ASC
             LIMIT ?",
        )
        .bind(recipient_id)
        .bind(excess)
        .execute(&mut **transaction)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to enforce notification retention");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    }

    Ok(())
}

pub(crate) async fn delete_notification_event(
    transaction: &mut Transaction<'_, MySql>,
    recipient_id: &str,
    actor_id: &str,
    kind: NotificationKind,
    subject: Subject<'_>,
) -> Result<(), StatusCode> {
    let event_key = notification_event_key(kind, actor_id, subject)?;
    query("DELETE FROM notifications WHERE recipient_id = ? AND event_key = ?")
        .bind(recipient_id)
        .bind(event_key)
        .execute(&mut **transaction)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to remove notification");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok(())
}

#[derive(sqlx::FromRow)]
struct NotificationRow {
    id: String,
    kind: String,
    post_id: Option<String>,
    comment_id: Option<String>,
    excerpt: Option<String>,
    is_read: bool,
    created_at: DateTime<Utc>,
    actor_id: String,
    actor_username: String,
    actor_display_name: Option<String>,
    actor_avatar_url: Option<String>,
}

#[derive(Serialize)]
struct NotificationActor {
    id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct NotificationResponse {
    id: String,
    kind: String,
    post_id: Option<String>,
    comment_id: Option<String>,
    /// Start of the comment that caused the notification.
    excerpt: Option<String>,
    is_read: bool,
    created_at: DateTime<Utc>,
    actor: NotificationActor,
}

pub async fn get_notification_preferences(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<NotificationPreferences>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let preferences = query_as::<_, NotificationPreferences>(
        "SELECT
            COALESCE(preference.notify_follow_requests, TRUE) AS follow_requests,
            COALESCE(preference.notify_follow_acceptances, TRUE) AS follow_acceptances,
            COALESCE(preference.notify_new_followers, TRUE) AS new_followers,
            COALESCE(preference.notify_post_likes, TRUE) AS post_likes,
            COALESCE(preference.notify_post_comments, TRUE) AS post_comments,
            COALESCE(preference.notify_comment_replies, TRUE) AS comment_replies,
            COALESCE(preference.notify_mentions, TRUE) AS mentions
         FROM users recipient_user
         LEFT JOIN notification_preferences preference
            ON preference.user_id = recipient_user.id
         WHERE recipient_user.id = ?",
    )
    .bind(&user_id)
    .fetch_one(&pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "failed to fetch notification preferences");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    Ok(Json(preferences))
}

pub async fn update_notification_preferences(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<NotificationPreferences>,
) -> Result<Json<NotificationPreferences>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    query(
        "INSERT INTO notification_preferences
            (user_id, notify_follow_requests, notify_follow_acceptances,
             notify_new_followers, notify_post_likes, notify_post_comments,
             notify_comment_replies, notify_mentions, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, TRUE), COALESCE(?, TRUE), ?)
         ON DUPLICATE KEY UPDATE
            notify_follow_requests = VALUES(notify_follow_requests),
            notify_follow_acceptances = VALUES(notify_follow_acceptances),
            notify_new_followers = VALUES(notify_new_followers),
            notify_post_likes = VALUES(notify_post_likes),
            notify_post_comments = VALUES(notify_post_comments),
            notify_comment_replies = COALESCE(?, notify_comment_replies),
            notify_mentions = COALESCE(?, notify_mentions),
            updated_at = VALUES(updated_at)",
    )
    .bind(&user_id)
    .bind(payload.follow_requests)
    .bind(payload.follow_acceptances)
    .bind(payload.new_followers)
    .bind(payload.post_likes)
    .bind(payload.post_comments)
    .bind(payload.comment_replies)
    .bind(payload.mentions)
    .bind(Utc::now())
    .bind(payload.comment_replies)
    .bind(payload.mentions)
    .execute(&pool)
    .await
    .map_err(|error| {
        tracing::error!(error = %error, "failed to update notification preferences");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    // Re-read: switches unknown to the client keep their stored value.
    get_notification_preferences(State(pool), headers).await
}

pub async fn list_notifications(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<NotificationResponse>>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let (limit, offset) = bounded_pagination(
        &params,
        20,
        MAXIMUM_PAGE_SIZE,
        MAXIMUM_NOTIFICATIONS_PER_ACCOUNT,
    )?;

    let filter = InboxFilter::parse(&params)?;
    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT n.id, n.kind, n.post_id, n.comment_id,
                CASE WHEN n.kind IN ('post_comment', 'comment_reply', 'mention')
                     THEN LEFT(source.content, 120) END AS excerpt,
                (n.read_at IS NOT NULL) AS is_read,
                n.created_at, actor.id AS actor_id,
                actor.username AS actor_username,
                details.display_name AS actor_display_name,
                actor.avatar_url AS actor_avatar_url
         FROM notifications n
         INNER JOIN users actor ON actor.id = n.actor_id
         LEFT JOIN profile_details details ON details.user_id = actor.id
         LEFT JOIN comments source ON source.id = n.comment_id
         WHERE n.recipient_id = ",
    );
    statement.push_bind(&user_id).push(VISIBLE_NOTIFICATION);
    filter.apply(&mut statement);
    statement
        .push(" ORDER BY n.created_at DESC, n.id DESC LIMIT ")
        .push_bind(limit)
        .push(" OFFSET ")
        .push_bind(offset);
    let rows = statement
        .build_query_as::<NotificationRow>()
        .fetch_all(&pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to fetch notifications");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;

    Ok(Json(
        rows.into_iter()
            .map(|row| NotificationResponse {
                id: row.id,
                kind: row.kind,
                post_id: row.post_id,
                comment_id: row.comment_id,
                excerpt: row.excerpt,
                is_read: row.is_read,
                created_at: row.created_at,
                actor: NotificationActor {
                    id: row.actor_id,
                    username: row.actor_username,
                    display_name: row.actor_display_name,
                    avatar_url: row.actor_avatar_url,
                },
            })
            .collect(),
    ))
}

pub async fn unread_notification_count(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT COUNT(*) FROM notifications n WHERE n.read_at IS NULL AND n.recipient_id = ",
    );
    statement.push_bind(&user_id).push(VISIBLE_NOTIFICATION);
    let count = statement
        .build_query_scalar::<i64>()
        .fetch_one(&pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to count unread notifications");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    Ok(Json(json!({ "count": count })))
}

pub async fn mark_notification_read(
    State(pool): State<MySqlPool>,
    Path(notification_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    set_notification_read(&pool, &headers, &notification_id, true).await
}

pub async fn mark_notification_unread(
    State(pool): State<MySqlPool>,
    Path(notification_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    set_notification_read(&pool, &headers, &notification_id, false).await
}

async fn set_notification_read(
    pool: &MySqlPool,
    headers: &HeaderMap,
    notification_id: &str,
    read: bool,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(pool, headers).await?;
    if Uuid::parse_str(notification_id).is_err() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mut statement = QueryBuilder::<MySql>::new("UPDATE notifications n SET read_at = IF(");
    statement
        .push_bind(read)
        .push(", COALESCE(n.read_at, ")
        .push_bind(Utc::now())
        .push("), NULL) WHERE n.id = ")
        .push_bind(notification_id)
        .push(" AND n.recipient_id = ")
        .push_bind(&user_id)
        .push(VISIBLE_NOTIFICATION);
    let updated = statement.build().execute(pool).await.map_err(|error| {
        tracing::error!(error = %error, "failed to update notification read state");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    if updated.rows_affected() != 1 {
        return Err(StatusCode::NOT_FOUND);
    }
    publish(&user_id, Signal::Notifications);
    Ok(Json(json!({ "read": read })))
}

pub async fn mark_all_notifications_read(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let mut statement = QueryBuilder::<MySql>::new("UPDATE notifications n SET read_at = ");
    statement
        .push_bind(Utc::now())
        .push(" WHERE n.read_at IS NULL AND n.recipient_id = ")
        .push_bind(&user_id)
        .push(VISIBLE_NOTIFICATION);
    let updated = statement.build().execute(&pool).await.map_err(|error| {
        tracing::error!(error = %error, "failed to mark all notifications read");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    publish(&user_id, Signal::Notifications);
    Ok(Json(json!({ "updated": updated.rows_affected() })))
}

pub async fn delete_notification(
    State(pool): State<MySqlPool>,
    Path(notification_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    if Uuid::parse_str(&notification_id).is_err() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let user_id = get_current_user(&pool, &headers).await?;
    let deleted = query("DELETE FROM notifications WHERE id = ? AND recipient_id = ?")
        .bind(&notification_id)
        .bind(&user_id)
        .execute(&pool)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, "failed to delete notification");
            StatusCode::INTERNAL_SERVER_ERROR
        })?;
    if deleted.rows_affected() != 1 {
        return Err(StatusCode::NOT_FOUND);
    }
    Ok(Json(json!({ "deleted": true })))
}

#[cfg(test)]
mod tests {
    use super::{
        notification_event_key, InboxFilter, NotificationKind, NotificationPreferences, Subject,
    };
    use serde_json::json;
    use std::collections::HashMap;

    #[test]
    fn inbox_filters_accept_only_known_values() {
        assert_eq!(
            InboxFilter::parse(&HashMap::new()).unwrap(),
            InboxFilter {
                status: "all",
                category: "all"
            }
        );
        for status in ["all", "read", "unread"] {
            for category in ["all", "follows", "likes", "comments", "mentions"] {
                let params = HashMap::from([
                    ("status".into(), status.into()),
                    ("category".into(), category.into()),
                ]);
                assert!(InboxFilter::parse(&params).is_ok());
            }
        }
        for key in ["status", "category"] {
            for invalid in ["", "ALL", "post_like", "unread OR 1=1", "all\0"] {
                assert_eq!(
                    InboxFilter::parse(&HashMap::from([(key.into(), invalid.into())])),
                    Err(axum::http::StatusCode::BAD_REQUEST)
                );
            }
        }
    }

    #[test]
    fn event_keys_group_repeated_interactions() {
        let comment = Subject::Comment {
            post_id: "post",
            comment_id: "comment",
        };
        for (kind, subject, expected) in [
            (
                NotificationKind::FollowRequest,
                Subject::Account,
                "follow_request:actor",
            ),
            (
                NotificationKind::PostLike,
                Subject::Post("post"),
                "post_like:actor:post",
            ),
            (
                NotificationKind::PostComment,
                comment,
                "post_comment:actor:post",
            ),
            (
                NotificationKind::CommentReply,
                comment,
                "comment_reply:actor:comment",
            ),
            (
                NotificationKind::Mention,
                Subject::Post("post"),
                "mention:actor:post",
            ),
            (NotificationKind::Mention, comment, "mention:actor:comment"),
        ] {
            assert_eq!(
                notification_event_key(kind, "actor", subject).unwrap(),
                expected
            );
        }
    }

    #[test]
    fn event_shape_must_match_kind() {
        for (kind, subject) in [
            (NotificationKind::PostComment, Subject::Account),
            (NotificationKind::Mention, Subject::Account),
            (NotificationKind::CommentLike, Subject::Post("post")),
            (NotificationKind::NewFollower, Subject::Post("post")),
        ] {
            assert!(notification_event_key(kind, "actor", subject).is_err());
        }
    }

    #[test]
    fn notification_preferences_default_to_every_category_enabled() {
        let preferences = NotificationPreferences::default();
        assert!(preferences.allows(NotificationKind::FollowRequest));
        assert!(preferences.allows(NotificationKind::FollowAccepted));
        assert!(preferences.allows(NotificationKind::NewFollower));
        assert!(preferences.allows(NotificationKind::PostLike));
        assert!(preferences.allows(NotificationKind::PostComment));
    }

    #[test]
    fn notification_preferences_map_each_kind_independently() {
        let preferences = NotificationPreferences {
            follow_requests: false,
            follow_acceptances: true,
            new_followers: false,
            post_likes: true,
            post_comments: false,
            comment_replies: Some(true),
            mentions: Some(false),
        };
        assert!(preferences.allows(NotificationKind::CommentReply));
        assert!(!preferences.allows(NotificationKind::Mention));
        assert!(!preferences.allows(NotificationKind::PostQuote));
        assert!(!preferences.allows(NotificationKind::FollowRequest));
        assert!(preferences.allows(NotificationKind::FollowAccepted));
        assert!(!preferences.allows(NotificationKind::NewFollower));
        assert!(preferences.allows(NotificationKind::PostLike));
        assert!(!preferences.allows(NotificationKind::PostComment));
    }

    #[test]
    fn notification_preference_payload_is_complete_and_strict() {
        assert!(serde_json::from_value::<NotificationPreferences>(json!({
            "follow_requests": true,
            "follow_acceptances": true,
            "new_followers": true,
            "post_likes": false,
            "post_comments": false
        }))
        .is_ok());
        assert!(serde_json::from_value::<NotificationPreferences>(json!({
            "follow_requests": true
        }))
        .is_err());
        assert!(serde_json::from_value::<NotificationPreferences>(json!({
            "follow_requests": true,
            "follow_acceptances": true,
            "new_followers": true,
            "post_likes": true,
            "post_comments": true,
            "email_digest": true
        }))
        .is_err());
    }
}
