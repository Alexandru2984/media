//! Writes to posts: publishing, editing, reactions and poll votes.
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chrono::{DateTime, Duration, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, MySql, MySqlPool, QueryBuilder, Transaction};
use uuid::Uuid;

use crate::{
    events::{publish, Signal},
    feed::{internal, reaction_counts, visible_post_for_viewer},
    handlers::{
        begin_post_interaction, get_current_user, lock_accounts, normalized_content_warning,
        normalized_image_alt, remove_unreferenced_post_upload,
    },
    limits::{enforce_creation_budget, Creation},
    models::{CreatePoll, CreatePost, Poll, Post, PostWithUser, UpdatePost},
    notifications::{delete_notification_event, upsert_notification, NotificationKind, Subject},
    text::{hashtags, mentions},
    upload_lifecycle::{claim_post_upload, mark_post_upload_deleting},
    validation::{
        bounded_text_is_valid, stored_image_path_belongs_to_user, MAXIMUM_POST_CHARACTERS,
    },
};

const MAXIMUM_POLL_OPTION_CHARACTERS: usize = 80;
const MAXIMUM_POLL_HOURS: i64 = 7 * 24;

/// Account ids for mentioned usernames, without the author. Read before the
/// transaction so every involved account can then be locked in one order.
pub(crate) async fn resolve_mentions<'e>(
    executor: impl sqlx::Executor<'e, Database = MySql>,
    author_id: &str,
    names: Vec<String>,
) -> Result<Vec<String>, StatusCode> {
    if names.is_empty() {
        return Ok(Vec::new());
    }
    let mut statement = QueryBuilder::<MySql>::new("SELECT id FROM users WHERE id <> ");
    statement
        .push_bind(author_id.to_owned())
        .push(" AND username IN (");
    let mut list = statement.separated(", ");
    for name in names {
        list.push_bind(name);
    }
    statement.push(") ORDER BY id");
    statement
        .build_query_scalar::<String>()
        .fetch_all(executor)
        .await
        .map_err(internal)
}

/// Notifies only people who may open the post, so a mention never reveals
/// private content. Returns who was notified. The caller holds their locks.
pub(crate) async fn notify_mentions(
    transaction: &mut Transaction<'_, MySql>,
    actor_id: &str,
    post_author_id: &str,
    mentioned: &[String],
    subject: Subject<'_>,
) -> Result<Vec<String>, StatusCode> {
    let mut notified = Vec::new();
    for account in mentioned {
        let can_open: bool = query_scalar(
            "SELECT (author.is_private = 0 OR author.id = ?
                     OR EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = author.id))
                AND NOT EXISTS(
                    SELECT 1 FROM user_blocks
                    WHERE (blocker_id = ? AND blocked_id IN (author.id, ?))
                       OR (blocked_id = ? AND blocker_id IN (author.id, ?))
                )
             FROM users author WHERE author.id = ?",
        )
        .bind(account)
        .bind(account)
        .bind(account)
        .bind(actor_id)
        .bind(account)
        .bind(actor_id)
        .bind(post_author_id)
        .fetch_one(&mut **transaction)
        .await
        .map_err(internal)?;
        if can_open {
            upsert_notification(
                transaction,
                account,
                actor_id,
                NotificationKind::Mention,
                subject,
            )
            .await?;
            notified.push(account.clone());
        }
    }
    Ok(notified)
}

async fn store_hashtags(
    transaction: &mut Transaction<'_, MySql>,
    post_id: &str,
    content: &str,
    created_at: DateTime<Utc>,
) -> Result<(), StatusCode> {
    query("DELETE FROM post_hashtags WHERE post_id = ?")
        .bind(post_id)
        .execute(&mut **transaction)
        .await
        .map_err(internal)?;
    for tag in hashtags(content) {
        // Tags that differ only by diacritics share one row.
        query("INSERT IGNORE INTO post_hashtags (post_id, tag, created_at) VALUES (?, ?, ?)")
            .bind(post_id)
            .bind(tag)
            .bind(created_at)
            .execute(&mut **transaction)
            .await
            .map_err(internal)?;
    }
    Ok(())
}

/// Trimmed, distinct options and the closing time.
fn validated_poll(poll: &CreatePoll) -> Result<(Vec<String>, Duration), StatusCode> {
    let options: Vec<String> = poll
        .options
        .iter()
        .map(|option| option.trim().to_owned())
        .collect();
    let distinct: std::collections::HashSet<String> =
        options.iter().map(|option| option.to_lowercase()).collect();
    if !(2..=4).contains(&options.len())
        || distinct.len() != options.len()
        || !(1..=MAXIMUM_POLL_HOURS).contains(&poll.duration_hours)
        || options.iter().any(|option| {
            !bounded_text_is_valid(option, 1, MAXIMUM_POLL_OPTION_CHARACTERS)
                || option.contains(['\n', '\t'])
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    Ok((options, Duration::hours(poll.duration_hours)))
}

pub async fn create_post(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<CreatePost>,
) -> Result<Json<PostWithUser>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let content = payload.content.trim();
    let image_filename_prefix = format!("post_{user_id}_");
    if !bounded_text_is_valid(content, 1, MAXIMUM_POST_CHARACTERS)
        || payload.image_url.as_deref().is_some_and(|path| {
            !stored_image_path_belongs_to_user(path, "/uploads/posts/", &image_filename_prefix)
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let image_alt =
        normalized_image_alt(payload.image_url.as_deref(), payload.image_alt.as_deref())?;
    let content_warning = normalized_content_warning(payload.content_warning.as_deref())?;
    let poll = payload.poll.as_ref().map(validated_poll).transpose()?;
    let quoted_author = match payload.quoted_post_id.as_deref() {
        Some(quoted_post_id) => {
            let quoted = visible_post_for_viewer(&pool, Some(&user_id), quoted_post_id)
                .await?
                .ok_or(StatusCode::NOT_FOUND)?;
            let is_private: bool = query_scalar("SELECT (is_private <> 0) FROM users WHERE id = ?")
                .bind(&quoted.user.id)
                .fetch_one(&pool)
                .await
                .map_err(internal)?;
            // Followers of a private account may read, not republish.
            if is_private && quoted.user.id != user_id {
                return Err(StatusCode::FORBIDDEN);
            }
            Some(quoted.user.id)
        }
        None => None,
    };
    let mentioned = resolve_mentions(&pool, &user_id, mentions(content)).await?;

    let post_id = Uuid::new_v4().to_string();
    let now = Utc::now();
    let mut accounts = mentioned.clone();
    accounts.push(user_id.clone());
    accounts.extend(quoted_author.clone());
    let mut transaction = pool.begin().await.map_err(internal)?;
    lock_accounts(&mut transaction, &accounts).await?;
    enforce_creation_budget(&mut transaction, &user_id, Creation::Post).await?;

    query(
        "INSERT INTO posts (id, user_id, content, image_url, image_alt, content_warning,
                            quoted_post_id, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&post_id)
    .bind(&user_id)
    .bind(content)
    .bind(&payload.image_url)
    .bind(&image_alt)
    .bind(&content_warning)
    .bind(&payload.quoted_post_id)
    .bind(now)
    .bind(now)
    .execute(&mut *transaction)
    .await
    .map_err(|error| match error.as_database_error() {
        // The quoted post was deleted after it was checked.
        Some(database) if database.is_foreign_key_violation() => StatusCode::NOT_FOUND,
        _ => internal(error),
    })?;
    if let Some(image_url) = payload.image_url.as_deref() {
        let claimed = claim_post_upload(&mut transaction, &user_id, image_url, &post_id)
            .await
            .map_err(|error| {
                tracing::error!(error = %error, "failed to claim post upload");
                StatusCode::INTERNAL_SERVER_ERROR
            })?;
        if !claimed {
            return Err(StatusCode::BAD_REQUEST);
        }
    }
    store_hashtags(&mut transaction, &post_id, content, now).await?;
    if let Some((options, duration)) = poll {
        query("INSERT INTO post_polls (post_id, ends_at) VALUES (?, ?)")
            .bind(&post_id)
            .bind(now + duration)
            .execute(&mut *transaction)
            .await
            .map_err(internal)?;
        for (position, label) in (0_i8..).zip(options) {
            query("INSERT INTO post_poll_options (post_id, position, label) VALUES (?, ?, ?)")
                .bind(&post_id)
                .bind(position)
                .bind(label)
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
        }
    }

    let mut notified = Vec::new();
    if let Some(quoted_author) = quoted_author.filter(|author| *author != user_id) {
        upsert_notification(
            &mut transaction,
            &quoted_author,
            &user_id,
            NotificationKind::PostQuote,
            Subject::Post(&post_id),
        )
        .await?;
        notified.push(quoted_author);
    }
    let mentioned: Vec<String> = mentioned
        .into_iter()
        .filter(|account| !notified.contains(account))
        .collect();
    notified.extend(
        notify_mentions(
            &mut transaction,
            &user_id,
            &user_id,
            &mentioned,
            Subject::Post(&post_id),
        )
        .await?,
    );
    transaction.commit().await.map_err(internal)?;
    for account in &notified {
        publish(account, Signal::Notifications);
    }
    visible_post_for_viewer(&pool, Some(&user_id), &post_id)
        .await?
        .map(Json)
        .ok_or(StatusCode::INTERNAL_SERVER_ERROR)
}

pub async fn update_post(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdatePost>,
) -> Result<Json<PostWithUser>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let content = payload.content.trim();
    let image_filename_prefix = format!("post_{user_id}_");
    if !bounded_text_is_valid(content, 1, MAXIMUM_POST_CHARACTERS)
        || payload.image_url.as_deref().is_some_and(|path| {
            !stored_image_path_belongs_to_user(path, "/uploads/posts/", &image_filename_prefix)
        })
    {
        return Err(StatusCode::BAD_REQUEST);
    }
    let mentioned = resolve_mentions(&pool, &user_id, mentions(content)).await?;
    let mut accounts = mentioned.clone();
    accounts.push(user_id.clone());

    let now = Utc::now();
    let mut transaction = pool.begin().await.map_err(internal)?;
    lock_accounts(&mut transaction, &accounts).await?;
    let post = query_as::<_, Post>("SELECT * FROM posts WHERE id = ? FOR UPDATE")
        .bind(&post_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    if post.user_id != user_id {
        return Err(StatusCode::FORBIDDEN);
    }
    let content_warning = normalized_content_warning(
        payload
            .content_warning
            .as_deref()
            .or(post.content_warning.as_deref()),
    )?;
    let previous_image_url = post.image_url.clone();
    // Older clients omit this field. Preserve it only for the same image;
    // an explicit empty string clears it and a replacement gets a fresh value.
    let description = if payload.image_alt.is_none() && post.image_url == payload.image_url {
        post.image_alt.as_deref()
    } else {
        payload.image_alt.as_deref()
    };
    let image_alt = normalized_image_alt(payload.image_url.as_deref(), description)?;
    let changed = post.content != content
        || post.image_url != payload.image_url
        || post.image_alt != image_alt
        || post.content_warning != content_warning;

    if previous_image_url != payload.image_url {
        // Distinguish an explicit replacement description from old clients
        // that know only image_url. The compatibility trigger sees NULL as
        // the old value while the final pair is written in this transaction.
        query("UPDATE posts SET image_alt = NULL WHERE id = ?")
            .bind(&post_id)
            .execute(&mut *transaction)
            .await
            .map_err(internal)?;
        if let Some(previous_image_url) = previous_image_url.as_deref() {
            mark_post_upload_deleting(&mut transaction, &post_id, previous_image_url)
                .await
                .map_err(|error| {
                    tracing::error!(error = %error, "failed to release previous post upload");
                    StatusCode::INTERNAL_SERVER_ERROR
                })?;
        }
    }

    let mut notified = Vec::new();
    if changed {
        query(
            "UPDATE posts SET content = ?, image_url = ?, image_alt = ?, content_warning = ?,
                              updated_at = ?, edited_at = ?
             WHERE id = ?",
        )
        .bind(content)
        .bind(&payload.image_url)
        .bind(&image_alt)
        .bind(&content_warning)
        .bind(now)
        .bind(now)
        .bind(&post_id)
        .execute(&mut *transaction)
        .await
        .map_err(internal)?;
        // The original date keeps an edited old post from trending again.
        store_hashtags(&mut transaction, &post_id, content, post.created_at).await?;
        let known = resolve_mentions(&mut *transaction, &user_id, mentions(&post.content)).await?;
        let added: Vec<String> = mentioned
            .into_iter()
            .filter(|account| !known.contains(account))
            .collect();
        notified = notify_mentions(
            &mut transaction,
            &user_id,
            &user_id,
            &added,
            Subject::Post(&post_id),
        )
        .await?;
    }

    if previous_image_url != payload.image_url {
        if let Some(image_url) = payload.image_url.as_deref() {
            let claimed = claim_post_upload(&mut transaction, &user_id, image_url, &post_id)
                .await
                .map_err(|error| {
                    tracing::error!(error = %error, "failed to claim replacement post upload");
                    StatusCode::INTERNAL_SERVER_ERROR
                })?;
            if !claimed {
                return Err(StatusCode::BAD_REQUEST);
            }
        }
    }
    transaction.commit().await.map_err(internal)?;
    for account in &notified {
        publish(account, Signal::Notifications);
    }
    if previous_image_url != payload.image_url {
        remove_unreferenced_post_upload(&pool, previous_image_url.as_deref(), &user_id).await;
    }
    visible_post_for_viewer(&pool, Some(&user_id), &post_id)
        .await?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

const REACTIONS: [&str; 6] = ["love", "laugh", "wow", "sad", "clap", "fire"];

#[derive(Deserialize)]
pub struct ReactionInput {
    reaction: String,
}

enum ReactionChange {
    /// The original like button: adds `love` or removes whatever is there.
    Toggle,
    Set(String),
    Remove,
}

async fn change_reaction(
    pool: &MySqlPool,
    headers: &HeaderMap,
    post_id: &str,
    change: ReactionChange,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(pool, headers).await?;
    let (mut transaction, post_author_id) =
        begin_post_interaction(pool, &user_id, post_id, &[]).await?;
    let current: Option<String> =
        query_scalar("SELECT reaction FROM likes WHERE post_id = ? AND user_id = ?")
            .bind(post_id)
            .bind(&user_id)
            .fetch_optional(&mut *transaction)
            .await
            .map_err(internal)?;
    let wanted = match change {
        ReactionChange::Toggle if current.is_none() => Some("love".to_owned()),
        ReactionChange::Toggle | ReactionChange::Remove => None,
        ReactionChange::Set(reaction) => Some(reaction),
    };

    match (&current, &wanted) {
        (None, Some(reaction)) => {
            query("INSERT INTO likes (id, post_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?, ?)")
                .bind(Uuid::new_v4().to_string())
                .bind(post_id)
                .bind(&user_id)
                .bind(reaction)
                .bind(Utc::now())
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
            query("UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?")
                .bind(post_id)
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
            upsert_notification(
                &mut transaction,
                &post_author_id,
                &user_id,
                NotificationKind::PostLike,
                Subject::Post(post_id),
            )
            .await?;
        }
        (Some(_), None) => {
            query("DELETE FROM likes WHERE post_id = ? AND user_id = ?")
                .bind(post_id)
                .bind(&user_id)
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
            query("UPDATE posts SET likes_count = GREATEST(likes_count - 1, 0) WHERE id = ?")
                .bind(post_id)
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
            delete_notification_event(
                &mut transaction,
                &post_author_id,
                &user_id,
                NotificationKind::PostLike,
                Subject::Post(post_id),
            )
            .await?;
        }
        (Some(previous), Some(reaction)) if previous != reaction => {
            query("UPDATE likes SET reaction = ? WHERE post_id = ? AND user_id = ?")
                .bind(reaction)
                .bind(post_id)
                .bind(&user_id)
                .execute(&mut *transaction)
                .await
                .map_err(internal)?;
        }
        _ => {}
    }
    let likes_count: i64 = query_scalar("SELECT likes_count FROM posts WHERE id = ?")
        .bind(post_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(internal)?;
    transaction.commit().await.map_err(internal)?;
    if current.is_some() != wanted.is_some() {
        publish(&post_author_id, Signal::Notifications);
    }
    let reactions = reaction_counts(pool, [post_id])
        .await?
        .remove(post_id)
        .unwrap_or_default();
    Ok(Json(json!({
        "liked": wanted.is_some(),
        "likes_count": likes_count,
        "my_reaction": wanted,
        "reactions": reactions,
    })))
}

pub async fn like_post(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    change_reaction(&pool, &headers, &post_id, ReactionChange::Toggle).await
}

pub async fn react_to_post(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<ReactionInput>,
) -> Result<Json<Value>, StatusCode> {
    if !REACTIONS.contains(&payload.reaction.as_str()) {
        return Err(StatusCode::BAD_REQUEST);
    }
    change_reaction(
        &pool,
        &headers,
        &post_id,
        ReactionChange::Set(payload.reaction),
    )
    .await
}

pub async fn remove_reaction(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    change_reaction(&pool, &headers, &post_id, ReactionChange::Remove).await
}

#[derive(Deserialize)]
pub struct PollVote {
    position: i8,
}

/// One final vote per person, because results become visible afterwards.
pub async fn vote_in_poll(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<PollVote>,
) -> Result<Json<Poll>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let (mut transaction, _) = begin_post_interaction(&pool, &user_id, &post_id, &[]).await?;
    let ends_at: DateTime<Utc> = query_scalar(
        "SELECT poll.ends_at FROM post_polls poll
         INNER JOIN post_poll_options choice ON choice.post_id = poll.post_id
         WHERE poll.post_id = ? AND choice.position = ?",
    )
    .bind(&post_id)
    .bind(payload.position)
    .fetch_optional(&mut *transaction)
    .await
    .map_err(internal)?
    .ok_or(StatusCode::NOT_FOUND)?;
    let now = Utc::now();
    if ends_at <= now {
        return Err(StatusCode::GONE);
    }
    query(
        "INSERT INTO post_poll_votes (post_id, user_id, position, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(&post_id)
    .bind(&user_id)
    .bind(payload.position)
    .bind(now)
    .execute(&mut *transaction)
    .await
    .map_err(|error| match error.as_database_error() {
        Some(database) if database.is_unique_violation() => StatusCode::CONFLICT,
        _ => internal(error),
    })?;
    transaction.commit().await.map_err(internal)?;
    visible_post_for_viewer(&pool, Some(&user_id), &post_id)
        .await?
        .and_then(|post| post.poll)
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

#[cfg(test)]
mod tests {
    use super::validated_poll;
    use crate::models::CreatePoll;

    #[test]
    fn polls_need_distinct_bounded_options_and_a_deadline() {
        let poll = |options: &[&str], duration_hours| CreatePoll {
            options: options.iter().map(|option| (*option).to_owned()).collect(),
            duration_hours,
        };
        let (options, _) = validated_poll(&poll(&[" Da ", "Nu"], 24)).unwrap();
        assert_eq!(options, ["Da", "Nu"]);
        for invalid in [
            poll(&["Da"], 24),
            poll(&["Da", "da "], 24),
            poll(&["Da", " "], 24),
            poll(&["a", "b", "c", "d", "e"], 24),
            poll(&["Da", "Nu"], 0),
            poll(&["Da", "Nu"], 169),
            poll(&["Da", "Nu\nPoate"], 24),
            poll(&["Da", &"x".repeat(81)], 24),
        ] {
            assert!(validated_poll(&invalid).is_err());
        }
    }
}
