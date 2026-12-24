//! Every post that leaves the API is selected here, so audience rules exist once.
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::Json,
};
use chrono::{DateTime, Duration, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{query_as, query_scalar, MySql, MySqlPool, QueryBuilder};
use std::collections::HashMap;
use uuid::Uuid;

use crate::{
    handlers::{get_current_user, profile_content_is_visible},
    models::{Poll, PollOption, PostWithUser, QuotedPost, ReactionCount, UserProfile},
    pagination::{bounded_pagination, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET},
    validation::search_query_is_valid,
};

/// `LIKE` compares with the column collation, so `masina` also finds `mașină`.
fn escape_like(term: &str) -> String {
    term.replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_")
}

fn contains_pattern(term: &str) -> String {
    format!("%{}%", escape_like(term))
}

const TRENDING_DAYS: i64 = 7;
const POPULAR_DAYS: i64 = 14;

pub(crate) fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "feed query failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

#[derive(sqlx::FromRow)]
struct PostRow {
    id: String,
    content: String,
    image_url: Option<String>,
    image_alt: Option<String>,
    content_warning: Option<String>,
    likes_count: i64,
    comments_count: i64,
    created_at: DateTime<Utc>,
    edited_at: Option<DateTime<Utc>>,
    quoted_post_id: Option<String>,
    user_id: String,
    username: String,
    display_name: Option<String>,
    bio: Option<String>,
    avatar_url: Option<String>,
    user_posts_count: i64,
    user_created_at: DateTime<Utc>,
    my_reaction: Option<String>,
    is_saved: bool,
    is_pinned: bool,
}

/// Whether posts from muted accounts are left out. Lists honour mutes; opening
/// one post or one profile is a deliberate choice and does not.
#[derive(Clone, Copy, Eq, PartialEq)]
pub(crate) enum Mutes {
    Hide,
    Show,
}

/// Selects posts as `p` with their author as `u`. Append joins, then call
/// `push_audience`, then add ` AND …` conditions and ordering.
pub(crate) fn posts_query(viewer: Option<&str>) -> QueryBuilder<MySql> {
    let mut statement = QueryBuilder::new(
        "SELECT p.id, p.content, p.image_url, p.image_alt, p.content_warning,
                p.likes_count, p.comments_count, p.created_at, p.edited_at, p.quoted_post_id,
                u.id AS user_id, u.username, details.display_name, u.bio, u.avatar_url,
                (SELECT COUNT(*) FROM posts authored WHERE authored.user_id = u.id) AS user_posts_count,
                u.created_at AS user_created_at,
                current_like.reaction AS my_reaction,
                (current_save.user_id IS NOT NULL) AS is_saved,
                EXISTS(
                    SELECT 1 FROM profile_pins pin
                    WHERE pin.user_id = p.user_id AND pin.post_id = p.id
                ) AS is_pinned
         FROM posts p
         INNER JOIN users u ON u.id = p.user_id
         LEFT JOIN profile_details details ON details.user_id = u.id
         LEFT JOIN likes current_like ON current_like.post_id = p.id AND current_like.user_id = ",
    );
    statement
        .push_bind(viewer.map(str::to_owned))
        .push(" LEFT JOIN saved_posts current_save ON current_save.post_id = p.id AND current_save.user_id = ")
        .push_bind(viewer.map(str::to_owned));
    statement
}

/// Starts the WHERE clause with blocks, personal hides, privacy and mutes.
pub(crate) fn push_audience(
    statement: &mut QueryBuilder<MySql>,
    viewer: Option<&str>,
    mutes: Mutes,
) {
    let Some(viewer) = viewer else {
        statement.push(" WHERE u.is_private = 0");
        return;
    };
    statement
        .push(
            " WHERE NOT EXISTS(
                SELECT 1 FROM user_blocks block_pair
                WHERE (block_pair.blocker_id = ",
        )
        .push_bind(viewer.to_owned())
        .push(" AND block_pair.blocked_id = u.id) OR (block_pair.blocker_id = u.id AND block_pair.blocked_id = ")
        .push_bind(viewer.to_owned())
        .push(
            ")) AND NOT EXISTS(
                SELECT 1 FROM hidden_posts hidden
                WHERE hidden.post_id = p.id AND hidden.user_id = ",
        )
        .push_bind(viewer.to_owned())
        .push(") AND (u.is_private = 0 OR u.id = ")
        .push_bind(viewer.to_owned())
        .push(
            " OR EXISTS(
                SELECT 1 FROM follows private_follow
                WHERE private_follow.followed_id = u.id AND private_follow.follower_id = ",
        )
        .push_bind(viewer.to_owned())
        .push("))");
    if mutes == Mutes::Hide {
        statement
            .push(
                " AND NOT EXISTS(
                    SELECT 1 FROM user_mutes mute_pair
                    WHERE mute_pair.muted_id = u.id AND mute_pair.muter_id = ",
            )
            .push_bind(viewer.to_owned())
            .push(")");
    }
}

fn push_identifiers<'a>(
    statement: &mut QueryBuilder<MySql>,
    identifiers: impl IntoIterator<Item = &'a str>,
) {
    statement.push("(");
    let mut list = statement.separated(", ");
    for identifier in identifiers {
        list.push_bind(identifier.to_owned());
    }
    statement.push(")");
}

/// Runs a query built with `posts_query` and attaches reactions, polls and quotes
/// with one bounded query each, independent of the number of posts.
pub(crate) async fn fetch_posts(
    pool: &MySqlPool,
    viewer: Option<&str>,
    mut statement: QueryBuilder<MySql>,
) -> Result<Vec<PostWithUser>, StatusCode> {
    let rows = statement
        .build_query_as::<PostRow>()
        .fetch_all(pool)
        .await
        .map_err(internal)?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }

    let mut reactions = reaction_counts(pool, rows.iter().map(|row| row.id.as_str())).await?;
    let mut polls = polls(pool, viewer, &rows).await?;
    let mut quotes = quotes(pool, viewer, &rows).await?;

    Ok(rows
        .into_iter()
        .map(|row| {
            let quoted = row
                .quoted_post_id
                .as_deref()
                .and_then(|id| quotes.get_mut(id).cloned());
            PostWithUser {
                reactions: reactions.remove(&row.id).unwrap_or_default(),
                poll: polls.remove(&row.id),
                quote_unavailable: row.quoted_post_id.is_some() && quoted.is_none(),
                quoted,
                id: row.id,
                content: row.content,
                image_url: row.image_url,
                image_alt: row.image_alt,
                content_warning: row.content_warning,
                likes_count: row.likes_count,
                comments_count: row.comments_count,
                created_at: row.created_at,
                edited_at: row.edited_at,
                user: UserProfile {
                    id: row.user_id,
                    username: row.username,
                    display_name: row.display_name,
                    bio: row.bio,
                    avatar_url: row.avatar_url,
                    posts_count: row.user_posts_count,
                    created_at: row.user_created_at,
                },
                is_liked: row.my_reaction.is_some(),
                my_reaction: row.my_reaction,
                is_saved: row.is_saved,
                is_pinned: row.is_pinned,
            }
        })
        .collect())
}

pub(crate) async fn reaction_counts<'a>(
    pool: &MySqlPool,
    posts: impl IntoIterator<Item = &'a str>,
) -> Result<HashMap<String, Vec<ReactionCount>>, StatusCode> {
    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT post_id, reaction, COUNT(*) AS count FROM likes WHERE post_id IN ",
    );
    push_identifiers(&mut statement, posts);
    statement.push(" GROUP BY post_id, reaction ORDER BY count DESC, reaction ASC");
    let rows = statement
        .build_query_as::<(String, String, i64)>()
        .fetch_all(pool)
        .await
        .map_err(internal)?;
    let mut grouped: HashMap<String, Vec<ReactionCount>> = HashMap::new();
    for (post_id, reaction, count) in rows {
        grouped
            .entry(post_id)
            .or_default()
            .push(ReactionCount { reaction, count });
    }
    Ok(grouped)
}

#[derive(sqlx::FromRow)]
struct PollRow {
    post_id: String,
    ends_at: DateTime<Utc>,
    position: i8,
    label: String,
    votes: i64,
    my_vote: Option<i8>,
}

async fn polls(
    pool: &MySqlPool,
    viewer: Option<&str>,
    posts: &[PostRow],
) -> Result<HashMap<String, Poll>, StatusCode> {
    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT poll.post_id, poll.ends_at, choice.position, choice.label,
                (SELECT COUNT(*) FROM post_poll_votes vote
                 WHERE vote.post_id = choice.post_id AND vote.position = choice.position) AS votes,
                own.position AS my_vote
         FROM post_polls poll
         INNER JOIN post_poll_options choice ON choice.post_id = poll.post_id
         LEFT JOIN post_poll_votes own ON own.post_id = poll.post_id AND own.user_id = ",
    );
    statement
        .push_bind(viewer.map(str::to_owned))
        .push(" WHERE poll.post_id IN ");
    push_identifiers(&mut statement, posts.iter().map(|post| post.id.as_str()));
    statement.push(" ORDER BY poll.post_id, choice.position");
    let rows = statement
        .build_query_as::<PollRow>()
        .fetch_all(pool)
        .await
        .map_err(internal)?;

    let now = Utc::now();
    let mut grouped: HashMap<String, Poll> = HashMap::new();
    for row in rows {
        let owned = posts
            .iter()
            .any(|post| post.id == row.post_id && viewer == Some(post.user_id.as_str()));
        let poll = grouped.entry(row.post_id).or_insert_with(|| Poll {
            ends_at: row.ends_at,
            is_closed: row.ends_at <= now,
            total_votes: 0,
            my_vote: row.my_vote.map(i64::from),
            options: Vec::new(),
        });
        // Early results would steer people who have not voted yet.
        let visible = poll.is_closed || poll.my_vote.is_some() || owned;
        poll.total_votes += row.votes;
        poll.options.push(PollOption {
            position: i64::from(row.position),
            label: row.label,
            votes: visible.then_some(row.votes),
        });
    }
    Ok(grouped)
}

async fn quotes(
    pool: &MySqlPool,
    viewer: Option<&str>,
    posts: &[PostRow],
) -> Result<HashMap<String, QuotedPost>, StatusCode> {
    let identifiers: Vec<&str> = posts
        .iter()
        .filter_map(|post| post.quoted_post_id.as_deref())
        .collect();
    if identifiers.is_empty() {
        return Ok(HashMap::new());
    }
    // A quote never widens the audience of the original post.
    let mut statement = posts_query(viewer);
    push_audience(&mut statement, viewer, Mutes::Hide);
    statement.push(" AND p.id IN ");
    push_identifiers(&mut statement, identifiers);
    let rows = statement
        .build_query_as::<PostRow>()
        .fetch_all(pool)
        .await
        .map_err(internal)?;
    Ok(rows
        .into_iter()
        .map(|row| {
            (
                row.id.clone(),
                QuotedPost {
                    id: row.id,
                    content: row.content,
                    image_url: row.image_url,
                    image_alt: row.image_alt,
                    content_warning: row.content_warning,
                    created_at: row.created_at,
                    user_id: row.user_id,
                    username: row.username,
                    display_name: row.display_name,
                    avatar_url: row.avatar_url,
                },
            )
        })
        .collect())
}

pub(crate) async fn visible_post_for_viewer(
    pool: &MySqlPool,
    viewer: Option<&str>,
    post_id: &str,
) -> Result<Option<PostWithUser>, StatusCode> {
    let mut statement = posts_query(viewer);
    push_audience(&mut statement, viewer, Mutes::Show);
    statement
        .push(" AND p.id = ")
        .push_bind(post_id.to_owned())
        .push(" LIMIT 1");
    Ok(fetch_posts(pool, viewer, statement).await?.pop())
}

pub(crate) async fn visible_post(
    pool: &MySqlPool,
    headers: &HeaderMap,
    post_id: &str,
) -> Result<Option<PostWithUser>, StatusCode> {
    let viewer = get_current_user(pool, headers).await.ok();
    visible_post_for_viewer(pool, viewer.as_deref(), post_id).await
}

pub async fn get_post(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
) -> Result<Json<PostWithUser>, StatusCode> {
    if Uuid::parse_str(&post_id).is_err() {
        return Err(StatusCode::NOT_FOUND);
    }
    visible_post(&pool, &headers, &post_id)
        .await?
        .map(Json)
        .ok_or(StatusCode::NOT_FOUND)
}

fn push_page(statement: &mut QueryBuilder<MySql>, order: &'static str, limit: i64, offset: i64) {
    statement
        .push(" ORDER BY ")
        .push(order)
        .push(" LIMIT ")
        .push_bind(limit)
        .push(" OFFSET ")
        .push_bind(offset);
}

const NEWEST_FIRST: &str = "p.created_at DESC, p.id DESC";

pub async fn get_posts(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<PostWithUser>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await.ok();
    let (limit, offset) =
        bounded_pagination(&params, 10, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let mut statement = posts_query(viewer.as_deref());
    push_audience(&mut statement, viewer.as_deref(), Mutes::Hide);
    push_page(&mut statement, NEWEST_FIRST, limit, offset);
    Ok(Json(
        fetch_posts(&pool, viewer.as_deref(), statement).await?,
    ))
}

pub async fn get_following_feed(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<PostWithUser>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await?;
    let (limit, offset) =
        bounded_pagination(&params, 10, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let mut statement = posts_query(Some(&viewer));
    statement
        .push(" INNER JOIN follows relationship ON relationship.followed_id = p.user_id AND relationship.follower_id = ")
        .push_bind(viewer.clone());
    push_audience(&mut statement, Some(&viewer), Mutes::Hide);
    push_page(&mut statement, NEWEST_FIRST, limit, offset);
    Ok(Json(fetch_posts(&pool, Some(&viewer), statement).await?))
}

pub async fn get_user_posts(
    State(pool): State<MySqlPool>,
    Path(user_id): Path<String>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<PostWithUser>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await.ok();
    if Uuid::parse_str(&user_id).is_err() {
        return Err(StatusCode::NOT_FOUND);
    }
    if !profile_content_is_visible(&pool, viewer.as_deref(), &user_id).await? {
        return Ok(Json(Vec::new()));
    }
    let (limit, offset) =
        bounded_pagination(&params, 50, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let mut statement = posts_query(viewer.as_deref());
    push_audience(&mut statement, viewer.as_deref(), Mutes::Show);
    match params.get("media").map(String::as_str) {
        None | Some("false") => {}
        Some("true") => {
            statement.push(" AND p.image_url IS NOT NULL");
        }
        Some(_) => return Err(StatusCode::BAD_REQUEST),
    }
    statement.push(" AND p.user_id = ").push_bind(user_id);
    push_page(&mut statement, NEWEST_FIRST, limit, offset);
    Ok(Json(
        fetch_posts(&pool, viewer.as_deref(), statement).await?,
    ))
}

#[derive(Serialize)]
pub(crate) struct SavedPostWithCollection {
    #[serde(flatten)]
    post: PostWithUser,
    collection_id: Option<String>,
}

pub async fn get_saved_posts(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<SavedPostWithCollection>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await?;
    let (limit, offset) =
        bounded_pagination(&params, 10, MAXIMUM_PAGE_SIZE, MAXIMUM_STANDARD_OFFSET)?;
    let mut statement = posts_query(Some(&viewer));
    statement
        .push(" INNER JOIN saved_posts saved ON saved.post_id = p.id AND saved.user_id = ")
        .push_bind(viewer.clone())
        .push(
            " LEFT JOIN saved_collection_posts assignment
                ON assignment.user_id = saved.user_id AND assignment.post_id = saved.post_id",
        );
    push_audience(&mut statement, Some(&viewer), Mutes::Hide);
    match params.get("collection_id").map(String::as_str) {
        None => {}
        Some("unfiled") => {
            statement.push(" AND assignment.collection_id IS NULL");
        }
        Some(value) => {
            let collection_id = Uuid::parse_str(value)
                .map_err(|_| StatusCode::BAD_REQUEST)?
                .to_string();
            let owned: i64 =
                query_scalar("SELECT COUNT(*) FROM saved_collections WHERE id = ? AND user_id = ?")
                    .bind(&collection_id)
                    .bind(&viewer)
                    .fetch_one(&pool)
                    .await
                    .map_err(internal)?;
            if owned == 0 {
                return Err(StatusCode::NOT_FOUND);
            }
            statement
                .push(" AND assignment.collection_id = ")
                .push_bind(collection_id);
        }
    }
    push_page(
        &mut statement,
        "saved.created_at DESC, saved.post_id DESC",
        limit,
        offset,
    );
    let posts = fetch_posts(&pool, Some(&viewer), statement).await?;
    if posts.is_empty() {
        return Ok(Json(Vec::new()));
    }

    let mut statement = QueryBuilder::<MySql>::new(
        "SELECT post_id, collection_id FROM saved_collection_posts WHERE user_id = ",
    );
    statement.push_bind(viewer).push(" AND post_id IN ");
    push_identifiers(&mut statement, posts.iter().map(|post| post.id.as_str()));
    let mut collections: HashMap<String, String> = statement
        .build_query_as::<(String, String)>()
        .fetch_all(&pool)
        .await
        .map_err(internal)?
        .into_iter()
        .collect();
    Ok(Json(
        posts
            .into_iter()
            .map(|post| SavedPostWithCollection {
                collection_id: collections.remove(&post.id),
                post,
            })
            .collect(),
    ))
}

pub async fn search(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await?;
    let term = params
        .get("q")
        .map(|value| value.trim())
        .filter(|value| search_query_is_valid(value))
        .ok_or(StatusCode::BAD_REQUEST)?;
    let tag = term.strip_prefix('#').filter(|_| {
        // Only a term that is exactly one hashtag uses the tag index.
        crate::text::hashtags(term).len() == 1 && !term.contains(char::is_whitespace)
    });

    let users = if tag.is_some() {
        Vec::new()
    } else {
        let name = term.strip_prefix('@').unwrap_or(term);
        query_as::<_, UserProfile>(
            "SELECT u.id, u.username, details.display_name, u.bio, u.avatar_url,
                    (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS posts_count,
                    u.created_at
             FROM users u
             LEFT JOIN profile_details details ON details.user_id = u.id
             WHERE (u.username LIKE ? OR details.display_name LIKE ?)
               AND NOT EXISTS(
                   SELECT 1 FROM user_blocks block_pair
                   WHERE (block_pair.blocker_id = ? AND block_pair.blocked_id = u.id)
                      OR (block_pair.blocker_id = u.id AND block_pair.blocked_id = ?)
               )
               AND NOT EXISTS(
                   SELECT 1 FROM user_mutes mute_pair
                   WHERE mute_pair.muter_id = ? AND mute_pair.muted_id = u.id
               )
             ORDER BY (u.username = ?) DESC, u.username ASC
             LIMIT 12",
        )
        .bind(contains_pattern(name))
        .bind(contains_pattern(name))
        .bind(&viewer)
        .bind(&viewer)
        .bind(&viewer)
        .bind(name)
        .fetch_all(&pool)
        .await
        .map_err(internal)?
    };

    let mut statement = posts_query(Some(&viewer));
    push_audience(&mut statement, Some(&viewer), Mutes::Hide);
    match tag {
        Some(tag) => statement
            .push(" AND EXISTS(SELECT 1 FROM post_hashtags hashtag WHERE hashtag.post_id = p.id AND hashtag.tag = ")
            .push_bind(tag.to_lowercase())
            .push(")"),
        None => statement
            .push(" AND p.content LIKE ")
            .push_bind(contains_pattern(term)),
    };
    push_page(&mut statement, NEWEST_FIRST, 20, 0);
    let posts = fetch_posts(&pool, Some(&viewer), statement).await?;

    Ok(Json(
        json!({ "query": term, "users": users, "posts": posts }),
    ))
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct TrendingTag {
    tag: String,
    posts_count: i64,
}

/// Ranked by distinct public authors, so one account cannot make a trend.
pub async fn trending_tags(
    State(pool): State<MySqlPool>,
) -> Result<Json<Vec<TrendingTag>>, StatusCode> {
    query_as::<_, TrendingTag>(
        "SELECT MIN(hashtag.tag) AS tag, COUNT(*) AS posts_count
         FROM post_hashtags hashtag
         INNER JOIN posts p ON p.id = hashtag.post_id
         INNER JOIN users u ON u.id = p.user_id
         WHERE hashtag.created_at >= ? AND u.is_private = 0
         GROUP BY hashtag.tag
         ORDER BY COUNT(DISTINCT p.user_id) DESC, posts_count DESC, tag ASC
         LIMIT 10",
    )
    .bind(Utc::now() - Duration::days(TRENDING_DAYS))
    .fetch_all(&pool)
    .await
    .map(Json)
    .map_err(internal)
}

pub async fn popular_posts(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<PostWithUser>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await.ok();
    let (limit, offset) = bounded_pagination(&params, 10, MAXIMUM_PAGE_SIZE, 500)?;
    let mut statement = posts_query(viewer.as_deref());
    push_audience(&mut statement, viewer.as_deref(), Mutes::Hide);
    statement
        .push(" AND p.created_at >= ")
        .push_bind(Utc::now() - Duration::days(POPULAR_DAYS));
    push_page(
        &mut statement,
        "(1 + p.likes_count + 2 * p.comments_count)
            / POW(2 + GREATEST(TIMESTAMPDIFF(HOUR, p.created_at, UTC_TIMESTAMP()), 0), 1.2) DESC,
         p.created_at DESC, p.id DESC",
        limit,
        offset,
    );
    Ok(Json(
        fetch_posts(&pool, viewer.as_deref(), statement).await?,
    ))
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct SuggestedPerson {
    id: String,
    username: String,
    display_name: Option<String>,
    bio: Option<String>,
    avatar_url: Option<String>,
    is_private: bool,
    followers_count: i64,
    mutual_count: i64,
}

/// People followed by the accounts you follow, then well-followed accounts.
pub async fn suggested_people(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Vec<SuggestedPerson>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await?;
    query_as::<_, SuggestedPerson>(
        "SELECT u.id, u.username, details.display_name, u.bio, u.avatar_url,
                (u.is_private <> 0) AS is_private,
                (SELECT COUNT(*) FROM follows WHERE followed_id = u.id) AS followers_count,
                (SELECT COUNT(*) FROM follows mine
                 INNER JOIN follows theirs ON theirs.follower_id = mine.followed_id
                 WHERE mine.follower_id = ? AND theirs.followed_id = u.id) AS mutual_count
         FROM users u
         LEFT JOIN profile_details details ON details.user_id = u.id
         WHERE u.id <> ?
           AND NOT EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = u.id)
           AND NOT EXISTS(SELECT 1 FROM follow_requests WHERE requester_id = ? AND target_id = u.id)
           AND NOT EXISTS(SELECT 1 FROM user_mutes WHERE muter_id = ? AND muted_id = u.id)
           AND NOT EXISTS(
               SELECT 1 FROM user_blocks
               WHERE (blocker_id = ? AND blocked_id = u.id) OR (blocker_id = u.id AND blocked_id = ?)
           )
         ORDER BY mutual_count DESC, followers_count DESC, u.created_at DESC, u.id ASC
         LIMIT 8",
    )
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .fetch_all(&pool)
    .await
    .map(Json)
    .map_err(internal)
}

#[derive(Serialize, sqlx::FromRow)]
pub(crate) struct PersonMatch {
    id: String,
    username: String,
    display_name: Option<String>,
    avatar_url: Option<String>,
}

/// Prefix matches for @mentions and new conversations.
pub async fn lookup_people(
    State(pool): State<MySqlPool>,
    Query(params): Query<HashMap<String, String>>,
    headers: HeaderMap,
) -> Result<Json<Vec<PersonMatch>>, StatusCode> {
    let viewer = get_current_user(&pool, &headers).await?;
    let term = params
        .get("q")
        .map(|value| value.trim().trim_start_matches('@'))
        .filter(|value| !value.is_empty() && value.chars().count() <= 32)
        .ok_or(StatusCode::BAD_REQUEST)?;
    let pattern = format!("{}%", escape_like(term));
    query_as::<_, PersonMatch>(
        "SELECT u.id, u.username, details.display_name, u.avatar_url
         FROM users u
         LEFT JOIN profile_details details ON details.user_id = u.id
         WHERE (u.username LIKE ? OR details.display_name LIKE ?)
           AND u.id <> ?
           AND NOT EXISTS(
               SELECT 1 FROM user_blocks
               WHERE (blocker_id = ? AND blocked_id = u.id) OR (blocker_id = u.id AND blocked_id = ?)
           )
         ORDER BY EXISTS(SELECT 1 FROM follows WHERE follower_id = ? AND followed_id = u.id) DESC,
                  u.username ASC
         LIMIT 6",
    )
    .bind(&pattern)
    .bind(&pattern)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .bind(&viewer)
    .fetch_all(&pool)
    .await
    .map(Json)
    .map_err(internal)
}
