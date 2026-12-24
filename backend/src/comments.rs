//! One-level comment threads: a reply to a reply joins the same thread.
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, MySql, MySqlPool, QueryBuilder};
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    events::{publish, Signal},
    feed::internal,
    handlers::{begin_post_interaction, get_current_user, user_content_access},
    limits::{enforce_creation_budget, Creation},
    models::{CreateComment, UpdateComment},
    notifications::{delete_notification_event, upsert_notification, NotificationKind, Subject},
    pagination::{bounded_pagination, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET},
    posts::{notify_mentions, resolve_mentions},
    text::mentions,
    validation::{bounded_text_is_valid, MAXIMUM_COMMENT_CHARACTERS},
};

const REPLIES_IN_PREVIEW: i64 = 3;

#[derive(sqlx::FromRow)]
struct CommentRow {
    id: String,
    post_id: String,
    parent_id: Option<String>,
    content: String,
    created_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
    likes_count: i64,
    replies_count: i64,
    is_liked: bool,
    user_id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
    post_author_id: String,
}

#[derive(Serialize)]
struct CommentAuthor {
    id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

#[derive(Serialize)]
pub(crate) struct CommentResponse {
    id: String,
    post_id: String,
    parent_id: Option<String>,
    content: String,
    created_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
    likes_count: i64,
    replies_count: i64,
    is_liked: bool,
    is_post_author: bool,
    can_delete: bool,
    user: CommentAuthor,
    replies: Vec<CommentResponse>,
}

impl CommentRow {
    fn into_response(self, viewer: Option<&str>) -> CommentResponse {
        CommentResponse {
            is_post_author: self.user_id == self.post_author_id,
            can_delete: viewer
                .is_some_and(|viewer| viewer == self.user_id || viewer == self.post_author_id),
            id: self.id,
            post_id: self.post_id,
            parent_id: self.parent_id,
            content: self.content,
            created_at: self.created_at,
            edited_at: self.edited_at,
            likes_count: self.likes_count,
            replies_count: self.replies_count,
            is_liked: self.is_liked,
            user: CommentAuthor {
                id: self.user_id,
                username: self.username,
                display_name: self.display_name,
                avatar_url: self.avatar_url,
            },
            replies: Vec::new(),
        }
    }
}

/// Hides comments between blocked accounts and from muted ones.
fn push_visible_author(statement: &mut QueryBuilder<MySql>, alias: &str, viewer: Option<&str>) {
    let Some(viewer) = viewer else { return };
    statement
        .push(" AND NOT EXISTS(SELECT 1 FROM user_blocks block_pair WHERE (block_pair.blocker_id = ")
        .push_bind(viewer.to_owned())
        .push(format!(" AND block_pair.blocked_id = {alias}.user_id) OR (block_pair.blocker_id = {alias}.user_id AND block_pair.blocked_id = "))
        .push_bind(viewer.to_owned())
        .push(")) AND NOT EXISTS(SELECT 1 FROM user_mutes mute_pair WHERE mute_pair.muter_id = ")
        .push_bind(viewer.to_owned())
        .push(format!(" AND mute_pair.muted_id = {alias}.user_id)"));
}

/// Selects comments as `c`; the caller continues after `WHERE TRUE`.
fn push_comments(statement: &mut QueryBuilder<MySql>, viewer: Option<&str>) {
    statement.push(
        "SELECT c.id, c.post_id, c.parent_id, c.content, c.created_at, c.edited_at, c.likes_count,
                (SELECT COUNT(*) FROM comments reply WHERE reply.parent_id = c.id",
    );
    push_visible_author(statement, "reply", viewer);
    statement
        .push(
            ") AS replies_count,
                (own_like.user_id IS NOT NULL) AS is_liked,
                u.id AS user_id, u.username, details.display_name, u.avatar_url,
                p.user_id AS post_author_id
             FROM comments c
             INNER JOIN posts p ON p.id = c.post_id
             INNER JOIN users u ON u.id = c.user_id
             LEFT JOIN profile_details details ON details.user_id = u.id
             LEFT JOIN comment_likes own_like ON own_like.comment_id = c.id AND own_like.user_id = ",
        )
        .push_bind(viewer.map(str::to_owned))
        .push(" WHERE TRUE");
    push_visible_author(statement, "c", viewer);
}

async fn fetch(
    pool: &MySqlPool,
    mut statement: QueryBuilder<MySql>,
) -> Result<Vec<CommentRow>, StatusCode> {
    statement
        .build_query_as::<CommentRow>()
        .fetch_all(pool)
        .await
        .map_err(internal)
}

async fn require_visible_post(
    pool: &MySqlPool,
    viewer: Option<&str>,
    post_id: &str,
) -> Result<(), StatusCode> {
    let author_id: String = query_scalar("SELECT user_id FROM posts WHERE id = ?")
        .bind(post_id)
        .fetch_optional(pool)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    let access = user_content_access(pool, viewer, &author_id)
        .await?
        .ok_or(StatusCode::NOT_FOUND)?;
    if access.viewer_blocks || access.blocked_by {
        return Err(StatusCode::NOT_FOUND);
    }
    if !access.can_view(viewer == Some(author_id.as_str())) {
        return Err(StatusCode::FORBIDDEN);
    }
    Ok(())
}

/// Top-level comments, oldest first by default, each with its first replies.
pub async fn get_comments(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<CommentResponse>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await.ok();
    let viewer = viewer.as_deref();
    let (limit, offset) =
        bounded_pagination(&params, 20, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let order = match params.get("sort").map(String::as_str) {
        None | Some("oldest") => " ORDER BY c.created_at ASC, c.id ASC LIMIT ",
        Some("newest") => " ORDER BY c.created_at DESC, c.id DESC LIMIT ",
        Some("top") => " ORDER BY c.likes_count DESC, c.created_at ASC, c.id ASC LIMIT ",
        Some(_) => return Err(StatusCode::BAD_REQUEST),
    };
    require_visible_post(&pool, viewer, &post_id).await?;

    let mut statement = QueryBuilder::new("");
    push_comments(&mut statement, viewer);
    statement
        .push(" AND c.parent_id IS NULL AND c.post_id = ")
        .push_bind(post_id)
        .push(order)
        .push_bind(limit)
        .push(" OFFSET ")
        .push_bind(offset);
    let mut threads: Vec<CommentResponse> = fetch(&pool, statement)
        .await?
        .into_iter()
        .map(|row| row.into_response(viewer))
        .collect();

    let parents: Vec<String> = threads
        .iter()
        .filter(|thread| thread.replies_count > 0)
        .map(|thread| thread.id.clone())
        .collect();
    if !parents.is_empty() {
        let mut statement = QueryBuilder::new(
            "SELECT * FROM (
                SELECT visible.*, ROW_NUMBER() OVER (
                    PARTITION BY visible.parent_id ORDER BY visible.created_at ASC, visible.id ASC
                ) AS thread_position FROM (",
        );
        push_comments(&mut statement, viewer);
        statement.push(" AND c.parent_id IN (");
        let mut list = statement.separated(", ");
        for parent in &parents {
            list.push_bind(parent.clone());
        }
        statement.push(")");
        statement
            .push(") visible) ranked WHERE thread_position <= ")
            .push_bind(REPLIES_IN_PREVIEW)
            .push(" ORDER BY created_at ASC, id ASC");
        let mut grouped: HashMap<String, Vec<CommentResponse>> = HashMap::new();
        for reply in fetch(&pool, statement).await? {
            if let Some(parent) = reply.parent_id.clone() {
                grouped
                    .entry(parent)
                    .or_default()
                    .push(reply.into_response(viewer));
            }
        }
        for thread in &mut threads {
            thread.replies = grouped.remove(&thread.id).unwrap_or_default();
        }
    }
    Ok(Json(threads))
}

pub async fn get_replies(
    State(pool): State<MySqlPool>,
    Path(comment_id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<CommentResponse>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await.ok();
    let viewer = viewer.as_deref();
    let (limit, offset) =
        bounded_pagination(&params, 20, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let post_id: String = query_scalar("SELECT post_id FROM comments WHERE id = ?")
        .bind(&comment_id)
        .fetch_optional(&pool)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    require_visible_post(&pool, viewer, &post_id).await?;
    let mut statement = QueryBuilder::new("");
    push_comments(&mut statement, viewer);
    statement
        .push(" AND c.parent_id = ")
        .push_bind(comment_id)
        .push(" ORDER BY c.created_at ASC, c.id ASC LIMIT ")
        .push_bind(limit)
        .push(" OFFSET ")
        .push_bind(offset);
    Ok(Json(
        fetch(&pool, statement)
            .await?
            .into_iter()
            .map(|row| row.into_response(viewer))
            .collect(),
    ))
}

async fn single_comment(
    pool: &MySqlPool,
    viewer: &str,
    comment_id: &str,
) -> Result<Json<CommentResponse>, StatusCode> {
    let mut statement = QueryBuilder::new("");
    push_comments(&mut statement, Some(viewer));
    statement
        .push(" AND c.id = ")
        .push_bind(comment_id.to_owned());
    fetch(pool, statement)
        .await?
        .pop()
        .map(|row| Json(row.into_response(Some(viewer))))
        .ok_or(StatusCode::NOT_FOUND)
}

#[derive(sqlx::FromRow)]
struct CommentPlace {
    post_id: String,
    parent_id: Option<String>,
    user_id: String,
    content: String,
}

async fn comment_place<'e>(
    executor: impl sqlx::Executor<'e, Database = MySql>,
    comment_id: &str,
) -> Result<CommentPlace, StatusCode> {
    query_as("SELECT post_id, parent_id, user_id, content FROM comments WHERE id = ?")
        .bind(comment_id)
        .fetch_optional(executor)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)
}

pub async fn create_comment(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<CreateComment>,
) -> Result<Json<CommentResponse>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let content = payload.content.trim();
    if !bounded_text_is_valid(content, 1, MAXIMUM_COMMENT_CHARACTERS) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let answered = match payload.parent_id.as_deref() {
        Some(parent_id) => {
            let place = comment_place(&pool, parent_id).await?;
            if place.post_id != post_id {
                return Err(StatusCode::BAD_REQUEST);
            }
            Some(place)
        }
        None => None,
    };
    let mentioned = resolve_mentions(&pool, &user_id, mentions(content)).await?;
    let mut accounts = mentioned.clone();
    accounts.extend(answered.as_ref().map(|place| place.user_id.clone()));

    let (mut transaction, post_author_id) =
        begin_post_interaction(&pool, &user_id, &post_id, &accounts).await?;
    enforce_creation_budget(&mut transaction, &user_id, Creation::Comment).await?;

    let root_id = match (&answered, payload.parent_id.as_deref()) {
        (Some(place), Some(parent_id)) => {
            // The thread may have been deleted before the locks were taken.
            comment_place(&mut *transaction, parent_id).await?;
            Some(place.parent_id.as_deref().unwrap_or(parent_id))
        }
        _ => None,
    };
    let comment_id = Uuid::new_v4().to_string();
    let now = Utc::now();
    query(
        "INSERT INTO comments (id, post_id, user_id, parent_id, content, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&comment_id)
    .bind(&post_id)
    .bind(&user_id)
    .bind(root_id)
    .bind(content)
    .bind(now)
    .bind(now)
    .execute(&mut *transaction)
    .await
    .map_err(internal)?;
    query("UPDATE posts SET comments_count = comments_count + 1 WHERE id = ?")
        .bind(&post_id)
        .execute(&mut *transaction)
        .await
        .map_err(internal)?;

    // Each person hears about one comment once, for the most specific reason.
    let mut notified = Vec::new();
    if let Some(place) = &answered {
        if place.user_id != user_id {
            upsert_notification(
                &mut transaction,
                &place.user_id,
                &user_id,
                NotificationKind::CommentReply,
                Subject::Comment {
                    post_id: &post_id,
                    comment_id: &comment_id,
                },
            )
            .await?;
            notified.push(place.user_id.clone());
        }
    }
    if !notified.contains(&post_author_id) {
        upsert_notification(
            &mut transaction,
            &post_author_id,
            &user_id,
            NotificationKind::PostComment,
            Subject::Post(&post_id),
        )
        .await?;
        notified.push(post_author_id.clone());
    }
    let mentioned: Vec<String> = mentioned
        .into_iter()
        .filter(|account| !notified.contains(account))
        .collect();
    notified.extend(
        notify_mentions(
            &mut transaction,
            &user_id,
            &post_author_id,
            &mentioned,
            Subject::Comment {
                post_id: &post_id,
                comment_id: &comment_id,
            },
        )
        .await?,
    );
    transaction.commit().await.map_err(internal)?;
    for account in &notified {
        publish(account, Signal::Notifications);
    }

    single_comment(&pool, &user_id, &comment_id).await
}

pub async fn update_comment(
    State(pool): State<MySqlPool>,
    Path(comment_id): Path<String>,
    headers: HeaderMap,
    Json(payload): Json<UpdateComment>,
) -> Result<Json<CommentResponse>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let content = payload.content.trim();
    if !bounded_text_is_valid(content, 1, MAXIMUM_COMMENT_CHARACTERS) {
        return Err(StatusCode::BAD_REQUEST);
    }
    let place = comment_place(&pool, &comment_id).await?;
    if place.user_id != user_id {
        return Err(StatusCode::FORBIDDEN);
    }
    let mentioned = resolve_mentions(&pool, &user_id, mentions(content)).await?;
    // Losing access to the post also ends editing in it; deleting stays possible.
    let (mut transaction, post_author_id) =
        begin_post_interaction(&pool, &user_id, &place.post_id, &mentioned).await?;
    let previous = comment_place(&mut *transaction, &comment_id).await?;
    if previous.content == content {
        transaction.commit().await.map_err(internal)?;
        return single_comment(&pool, &user_id, &comment_id).await;
    }
    let now = Utc::now();
    query("UPDATE comments SET content = ?, updated_at = ?, edited_at = ? WHERE id = ?")
        .bind(content)
        .bind(now)
        .bind(now)
        .bind(&comment_id)
        .execute(&mut *transaction)
        .await
        .map_err(internal)?;
    let known = resolve_mentions(&mut *transaction, &user_id, mentions(&previous.content)).await?;
    let added: Vec<String> = mentioned
        .into_iter()
        .filter(|account| !known.contains(account) && *account != post_author_id)
        .collect();
    let notified = notify_mentions(
        &mut transaction,
        &user_id,
        &post_author_id,
        &added,
        Subject::Comment {
            post_id: &place.post_id,
            comment_id: &comment_id,
        },
    )
    .await?;
    transaction.commit().await.map_err(internal)?;
    for account in &notified {
        publish(account, Signal::Notifications);
    }
    single_comment(&pool, &user_id, &comment_id).await
}

/// The comment's author and the post's author can remove it with its replies.
pub async fn delete_comment(
    State(pool): State<MySqlPool>,
    Path(comment_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let place = comment_place(&pool, &comment_id).await?;
    let mut transaction = pool.begin().await.map_err(internal)?;
    // Post before comment, like every other writer of the denormalized counter.
    let post_author_id: String = query_scalar("SELECT user_id FROM posts WHERE id = ? FOR UPDATE")
        .bind(&place.post_id)
        .fetch_optional(&mut *transaction)
        .await
        .map_err(internal)?
        .ok_or(StatusCode::NOT_FOUND)?;
    if place.user_id != user_id && post_author_id != user_id {
        return Err(StatusCode::FORBIDDEN);
    }
    remove_comment(&mut transaction, &comment_id, &place.post_id).await?;
    transaction.commit().await.map_err(internal)?;
    publish(&post_author_id, Signal::Notifications);
    Ok(Json(json!({ "success": true })))
}

/// Deletes a thread branch and keeps the post counter and notifications exact.
/// The caller holds the post's row lock and has authorized the removal.
pub(crate) async fn remove_comment(
    transaction: &mut sqlx::Transaction<'_, MySql>,
    comment_id: &str,
    post_id: &str,
) -> Result<(), StatusCode> {
    let authors: Vec<String> =
        query_scalar("SELECT user_id FROM comments WHERE id = ? OR parent_id = ?")
            .bind(comment_id)
            .bind(comment_id)
            .fetch_all(&mut **transaction)
            .await
            .map_err(internal)?;
    if authors.is_empty() {
        return Err(StatusCode::NOT_FOUND);
    }
    query("DELETE FROM comments WHERE id = ?")
        .bind(comment_id)
        .execute(&mut **transaction)
        .await
        .map_err(internal)?;
    query("UPDATE posts SET comments_count = GREATEST(comments_count - ?, 0) WHERE id = ?")
        .bind(i64::try_from(authors.len()).unwrap_or(i64::MAX))
        .bind(post_id)
        .execute(&mut **transaction)
        .await
        .map_err(internal)?;
    let post_author_id: String = query_scalar("SELECT user_id FROM posts WHERE id = ?")
        .bind(post_id)
        .fetch_one(&mut **transaction)
        .await
        .map_err(internal)?;
    for author in authors
        .iter()
        .collect::<std::collections::BTreeSet<&String>>()
    {
        let remaining: i64 =
            query_scalar("SELECT COUNT(*) FROM comments WHERE post_id = ? AND user_id = ?")
                .bind(post_id)
                .bind(author)
                .fetch_one(&mut **transaction)
                .await
                .map_err(internal)?;
        if remaining == 0 {
            delete_notification_event(
                transaction,
                &post_author_id,
                author,
                NotificationKind::PostComment,
                Subject::Post(post_id),
            )
            .await?;
        }
    }
    Ok(())
}

pub async fn like_comment(
    State(pool): State<MySqlPool>,
    Path(comment_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let place = comment_place(&pool, &comment_id).await?;
    let (mut transaction, _) = begin_post_interaction(
        &pool,
        &user_id,
        &place.post_id,
        std::slice::from_ref(&place.user_id),
    )
    .await?;
    comment_place(&mut *transaction, &comment_id).await?;
    let removed = query("DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?")
        .bind(&comment_id)
        .bind(&user_id)
        .execute(&mut *transaction)
        .await
        .map_err(internal)?
        .rows_affected();
    let liked = removed == 0;
    let subject = Subject::Comment {
        post_id: &place.post_id,
        comment_id: &comment_id,
    };
    if liked {
        query("INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)")
            .bind(&comment_id)
            .bind(&user_id)
            .bind(Utc::now())
            .execute(&mut *transaction)
            .await
            .map_err(internal)?;
        upsert_notification(
            &mut transaction,
            &place.user_id,
            &user_id,
            NotificationKind::CommentLike,
            subject,
        )
        .await?;
    } else {
        delete_notification_event(
            &mut transaction,
            &place.user_id,
            &user_id,
            NotificationKind::CommentLike,
            subject,
        )
        .await?;
    }
    query("UPDATE comments SET likes_count = GREATEST(likes_count + ?, 0) WHERE id = ?")
        .bind(if liked { 1_i64 } else { -1 })
        .bind(&comment_id)
        .execute(&mut *transaction)
        .await
        .map_err(internal)?;
    let likes_count: i64 = query_scalar("SELECT likes_count FROM comments WHERE id = ?")
        .bind(&comment_id)
        .fetch_one(&mut *transaction)
        .await
        .map_err(internal)?;
    transaction.commit().await.map_err(internal)?;
    publish(&place.user_id, Signal::Notifications);
    Ok(Json(json!({ "liked": liked, "likes_count": likes_count })))
}
