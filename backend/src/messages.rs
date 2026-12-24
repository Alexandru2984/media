use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, MySql, MySqlPool, QueryBuilder, Transaction};
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    events::{publish, Signal},
    handlers::{blocked_pair_exists, get_current_user},
    models::{CreateMessage, Message, MessageWithUser},
    pagination::{bounded_pagination, MAXIMUM_PAGE_SIZE},
    validation::{bounded_text_is_valid, MAXIMUM_MESSAGE_CHARACTERS},
};

const MAXIMUM_CONVERSATION_OFFSET: i64 = 1_000;
const MAXIMUM_MESSAGES_PER_MINUTE: i64 = 30;
const MAXIMUM_MESSAGES_PER_DAY: i64 = 1_000;
const MAXIMUM_NEW_CONVERSATIONS_PER_DAY: i64 = 20;

fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "direct message operation failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

#[derive(sqlx::FromRow)]
struct ConversationRow {
    peer_id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
    last_content: String,
    last_sender_id: String,
    last_at: DateTime<Utc>,
    unread_count: i64,
}

#[derive(Serialize)]
struct Peer {
    id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct Conversation {
    user: Peer,
    last_message: String,
    last_message_is_mine: bool,
    last_message_at: DateTime<Utc>,
    unread_count: i64,
}

#[derive(Debug, Deserialize)]
pub(crate) struct MessagePolicy {
    message_policy: String,
}

fn message_policy_is_valid(policy: &str) -> bool {
    matches!(policy, "everyone" | "following" | "nobody")
}

/// SQL predicate: may `sender` write to the `users` row aliased `u`? A person
/// who wrote first can always be answered, whatever their setting is.
pub(crate) const CAN_MESSAGE: &str = "(
    COALESCE((SELECT message_policy FROM user_settings WHERE user_id = u.id), 'everyone') = 'everyone'
    OR (
        COALESCE((SELECT message_policy FROM user_settings WHERE user_id = u.id), 'everyone') = 'following'
        AND EXISTS(SELECT 1 FROM follows WHERE follower_id = u.id AND followed_id = ?)
    )
    OR EXISTS(SELECT 1 FROM messages WHERE sender_id = u.id AND receiver_id = ?)
)";

pub async fn list_conversations(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<Conversation>>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let (limit, offset) =
        bounded_pagination(&params, 20, MAXIMUM_PAGE_SIZE, MAXIMUM_CONVERSATION_OFFSET)?;
    let rows = query_as::<_, ConversationRow>(
        "WITH mine AS (
             SELECT id, sender_id, content, created_at,
                    IF(sender_id = ?, receiver_id, sender_id) AS peer_id,
                    (receiver_id = ? AND `read` = 0) AS is_unread
             FROM messages
             WHERE sender_id = ? OR receiver_id = ?
         ), ranked AS (
             SELECT mine.*,
                    ROW_NUMBER() OVER (PARTITION BY peer_id ORDER BY created_at DESC, id DESC) AS position,
                    SUM(is_unread) OVER (PARTITION BY peer_id) AS unread_count
             FROM mine
         )
         SELECT peer.id AS peer_id, peer.username, details.display_name, peer.avatar_url,
                ranked.content AS last_content, ranked.sender_id AS last_sender_id,
                ranked.created_at AS last_at,
                CAST(ranked.unread_count AS SIGNED) AS unread_count
         FROM ranked
         INNER JOIN users peer ON peer.id = ranked.peer_id
         LEFT JOIN profile_details details ON details.user_id = peer.id
         WHERE ranked.position = 1
           AND NOT EXISTS(
               SELECT 1 FROM user_blocks block_pair
               WHERE (block_pair.blocker_id = ? AND block_pair.blocked_id = peer.id)
                  OR (block_pair.blocker_id = peer.id AND block_pair.blocked_id = ?)
           )
         ORDER BY ranked.created_at DESC, peer.id ASC
         LIMIT ? OFFSET ?",
    )
    .bind(&user_id)
    .bind(&user_id)
    .bind(&user_id)
    .bind(&user_id)
    .bind(&user_id)
    .bind(&user_id)
    .bind(limit)
    .bind(offset)
    .fetch_all(&pool)
    .await
    .map_err(internal)?;

    Ok(Json(
        rows.into_iter()
            .map(|row| Conversation {
                last_message_is_mine: row.last_sender_id == user_id,
                user: Peer {
                    id: row.peer_id,
                    username: row.username,
                    display_name: row.display_name,
                    avatar_url: row.avatar_url,
                },
                last_message: row.last_content,
                last_message_at: row.last_at,
                unread_count: row.unread_count,
            })
            .collect(),
    ))
}

pub async fn unread_count(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let count: i64 = query_scalar(
        "SELECT COUNT(*) FROM messages m
         WHERE m.receiver_id = ? AND m.`read` = 0
           AND NOT EXISTS(
               SELECT 1 FROM user_blocks block_pair
               WHERE (block_pair.blocker_id = m.receiver_id AND block_pair.blocked_id = m.sender_id)
                  OR (block_pair.blocker_id = m.sender_id AND block_pair.blocked_id = m.receiver_id)
           )",
    )
    .bind(&user_id)
    .fetch_one(&pool)
    .await
    .map_err(internal)?;
    Ok(Json(json!({ "count": count })))
}

fn message_cursor<'a>(
    params: &'a HashMap<String, String>,
    name: &str,
) -> Result<Option<&'a str>, StatusCode> {
    params
        .get(name)
        .map(|value| {
            Uuid::parse_str(value)
                .map(|_| value.as_str())
                .map_err(|_| StatusCode::BAD_REQUEST)
        })
        .transpose()
}

/// Returns one page in chronological order: the newest messages by default,
/// older ones with `before`, or newer ones with `after`.
pub async fn get_messages(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<MessageWithUser>>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let other_user_id = params.get("user_id").ok_or(StatusCode::BAD_REQUEST)?;
    if Uuid::parse_str(other_user_id).is_err() || other_user_id == &user_id {
        return Err(StatusCode::BAD_REQUEST);
    }
    let (limit, _) = bounded_pagination(&params, 30, MAXIMUM_PAGE_SIZE, 0)?;
    let before = message_cursor(&params, "before")?;
    let after = message_cursor(&params, "after")?;
    if before.is_some() && after.is_some() {
        return Err(StatusCode::BAD_REQUEST);
    }
    if blocked_pair_exists(&pool, &user_id, other_user_id).await? {
        return Err(StatusCode::FORBIDDEN);
    }

    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT m.id, m.sender_id, m.receiver_id, m.content, m.`read`, m.created_at,
                sender.username AS sender_username, sender.avatar_url AS sender_avatar
         FROM messages m
         INNER JOIN users sender ON sender.id = m.sender_id
         WHERE ((m.sender_id = ",
    );
    statement
        .push_bind(&user_id)
        .push(" AND m.receiver_id = ")
        .push_bind(other_user_id)
        .push(") OR (m.sender_id = ")
        .push_bind(other_user_id)
        .push(" AND m.receiver_id = ")
        .push_bind(&user_id)
        .push("))");
    if let Some((cursor, comparison)) = before
        .map(|cursor| (cursor, "<"))
        .or(after.map(|cursor| (cursor, ">")))
    {
        // The cursor must belong to this conversation, otherwise its position
        // would leak through the size of the returned page.
        let position: DateTime<Utc> = query_scalar(
            "SELECT created_at FROM messages
             WHERE id = ? AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))",
        )
        .bind(cursor)
        .bind(&user_id)
        .bind(other_user_id)
        .bind(other_user_id)
        .bind(&user_id)
        .fetch_optional(&pool)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
        statement
            .push(format!(" AND (m.created_at, m.id) {comparison} ("))
            .push_bind(position)
            .push(", ")
            .push_bind(cursor)
            .push(")");
    }
    let direction = if after.is_some() { "ASC" } else { "DESC" };
    statement
        .push(format!(
            " ORDER BY m.created_at {direction}, m.id {direction} LIMIT "
        ))
        .push_bind(limit);
    let mut messages = statement
        .build_query_as::<MessageWithUser>()
        .fetch_all(&pool)
        .await
        .map_err(internal)?;
    if after.is_none() {
        messages.reverse();
    }

    let read = query(
        "UPDATE messages SET `read` = 1 WHERE receiver_id = ? AND sender_id = ? AND `read` = 0",
    )
    .bind(&user_id)
    .bind(other_user_id)
    .execute(&pool)
    .await
    .map_err(internal)?;
    if read.rows_affected() > 0 {
        // Refreshes the reader's other tabs and the sender's read receipts.
        publish(&user_id, Signal::Messages);
        publish(other_user_id, Signal::Messages);
    }

    Ok(Json(messages))
}

async fn enforce_sending_budget(
    transaction: &mut Transaction<'_, MySql>,
    sender_id: &str,
    receiver_id: &str,
) -> Result<(), StatusCode> {
    let now = Utc::now();
    let (last_minute, last_day): (i64, i64) = query_as(
        "SELECT CAST(COALESCE(SUM(created_at >= ?), 0) AS SIGNED), COUNT(*)
         FROM messages WHERE sender_id = ? AND created_at >= ?",
    )
    .bind(now - Duration::minutes(1))
    .bind(sender_id)
    .bind(now - Duration::days(1))
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    if last_minute >= MAXIMUM_MESSAGES_PER_MINUTE || last_day >= MAXIMUM_MESSAGES_PER_DAY {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }

    let known: bool = query_scalar(
        "SELECT EXISTS(
            SELECT 1 FROM messages
            WHERE (sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?)
         )",
    )
    .bind(sender_id)
    .bind(receiver_id)
    .bind(receiver_id)
    .bind(sender_id)
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    if known {
        return Ok(());
    }
    let opened_today: i64 = query_scalar(
        "SELECT COUNT(*) FROM (
             SELECT receiver_id FROM messages WHERE sender_id = ?
             GROUP BY receiver_id HAVING MIN(created_at) >= ?
         ) AS opened",
    )
    .bind(sender_id)
    .bind(now - Duration::days(1))
    .fetch_one(&mut **transaction)
    .await
    .map_err(internal)?;
    if opened_today >= MAXIMUM_NEW_CONVERSATIONS_PER_DAY {
        return Err(StatusCode::TOO_MANY_REQUESTS);
    }
    Ok(())
}

pub async fn send_message(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<CreateMessage>,
) -> Result<Json<Message>, StatusCode> {
    let sender_id = get_current_user(&pool, &headers).await?;
    let content = payload.content.trim();
    if !bounded_text_is_valid(content, 1, MAXIMUM_MESSAGE_CHARACTERS)
        || Uuid::parse_str(&payload.receiver_id).is_err()
        || payload.receiver_id == sender_id
    {
        return Err(StatusCode::BAD_REQUEST);
    }

    let mut transaction = pool.begin().await.map_err(internal)?;
    let locked_users =
        query_scalar::<_, String>("SELECT id FROM users WHERE id IN (?, ?) ORDER BY id FOR UPDATE")
            .bind(&sender_id)
            .bind(&payload.receiver_id)
            .fetch_all(&mut *transaction)
            .await
            .map_err(internal)?;
    if locked_users.len() != 2 {
        return Err(StatusCode::NOT_FOUND);
    }
    let allowed: bool = query_scalar(sqlx::AssertSqlSafe(format!(
        "SELECT {CAN_MESSAGE} AND NOT EXISTS(
             SELECT 1 FROM user_blocks
             WHERE (blocker_id = ? AND blocked_id = u.id)
                OR (blocker_id = u.id AND blocked_id = ?)
         )
         FROM users u WHERE u.id = ?"
    )))
    .bind(&sender_id)
    .bind(&sender_id)
    .bind(&sender_id)
    .bind(&sender_id)
    .bind(&payload.receiver_id)
    .fetch_one(&mut *transaction)
    .await
    .map_err(internal)?;
    if !allowed {
        return Err(StatusCode::FORBIDDEN);
    }
    enforce_sending_budget(&mut transaction, &sender_id, &payload.receiver_id).await?;

    let message_id = Uuid::new_v4().to_string();
    query(
        "INSERT INTO messages (id, sender_id, receiver_id, content, created_at)
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&message_id)
    .bind(&sender_id)
    .bind(&payload.receiver_id)
    .bind(content)
    .bind(Utc::now())
    .execute(&mut *transaction)
    .await
    .map_err(internal)?;
    let message = query_as::<_, Message>("SELECT * FROM messages WHERE id = ?")
        .bind(&message_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(internal)?;
    transaction.commit().await.map_err(internal)?;

    publish(&payload.receiver_id, Signal::Messages);
    publish(&sender_id, Signal::Messages);
    Ok(Json(message))
}

/// The sender can withdraw a message for both participants.
pub async fn delete_message(
    State(pool): State<MySqlPool>,
    Path(message_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    if Uuid::parse_str(&message_id).is_err() {
        return Err(StatusCode::BAD_REQUEST);
    }
    let receiver_id: String =
        query_scalar("SELECT receiver_id FROM messages WHERE id = ? AND sender_id = ?")
            .bind(&message_id)
            .bind(&user_id)
            .fetch_optional(&pool)
            .await
            .map_err(internal)?
            .ok_or(StatusCode::NOT_FOUND)?;
    query("DELETE FROM messages WHERE id = ? AND sender_id = ?")
        .bind(&message_id)
        .bind(&user_id)
        .execute(&pool)
        .await
        .map_err(internal)?;
    publish(&receiver_id, Signal::Messages);
    publish(&user_id, Signal::Messages);
    Ok(Json(json!({ "deleted": true })))
}

pub async fn get_policy(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let policy: Option<String> =
        query_scalar("SELECT message_policy FROM user_settings WHERE user_id = ?")
            .bind(&user_id)
            .fetch_optional(&pool)
            .await
            .map_err(internal)?;
    Ok(Json(
        json!({ "message_policy": policy.as_deref().unwrap_or("everyone") }),
    ))
}

pub async fn update_policy(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<MessagePolicy>,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    if !message_policy_is_valid(&payload.message_policy) {
        return Err(StatusCode::BAD_REQUEST);
    }
    query(
        "INSERT INTO user_settings (user_id, message_policy, updated_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE message_policy = VALUES(message_policy), updated_at = VALUES(updated_at)",
    )
    .bind(&user_id)
    .bind(&payload.message_policy)
    .bind(Utc::now())
    .execute(&pool)
    .await
    .map_err(internal)?;
    Ok(Json(json!({ "message_policy": payload.message_policy })))
}

#[cfg(test)]
mod tests {
    use super::{message_cursor, message_policy_is_valid};
    use std::collections::HashMap;

    #[test]
    fn message_policies_are_allowlisted() {
        for policy in ["everyone", "following", "nobody"] {
            assert!(message_policy_is_valid(policy));
        }
        for policy in ["", "Everyone", "followers", "all"] {
            assert!(!message_policy_is_valid(policy));
        }
    }

    #[test]
    fn message_cursors_must_be_identifiers() {
        let params = HashMap::from([("before".to_owned(), "1 OR 1=1".to_owned())]);
        assert!(message_cursor(&params, "before").is_err());
        assert_eq!(message_cursor(&params, "after").unwrap(), None);
    }
}
