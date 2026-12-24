use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

// Database-only model. Deliberately not serializable: responses must opt in to
// safe fields instead of accidentally exposing password_hash or internal flags.
#[derive(Debug, sqlx::FromRow)]
pub struct User {
    pub id: String,
    pub username: String,
    pub email: String,
    pub password_hash: String,
    pub email_verified: Option<i64>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub is_private: bool,
    pub role: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreateUser {
    pub username: String,
    pub email: String,
    pub password: String,
    pub bio: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct LoginUser {
    pub email: String,
    pub password: String,
    /// Second factor, sent after the server asks for it.
    pub code: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Post {
    pub id: String,
    pub user_id: String,
    pub content: String,
    pub image_url: Option<String>,
    pub image_alt: Option<String>,
    pub content_warning: Option<String>,
    pub likes_count: i64,
    pub comments_count: i64,
    pub quoted_post_id: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub edited_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreatePost {
    pub content: String,
    pub image_url: Option<String>,
    pub image_alt: Option<String>,
    pub content_warning: Option<String>,
    pub quoted_post_id: Option<String>,
    pub poll: Option<CreatePoll>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreatePoll {
    pub options: Vec<String>,
    pub duration_hours: i64,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Comment {
    pub id: String,
    pub post_id: String,
    pub user_id: String,
    pub parent_id: Option<String>,
    pub content: String,
    pub likes_count: i64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub edited_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreateComment {
    pub content: String,
    pub parent_id: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UpdateUser {
    pub username: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub profile_details: Option<crate::profile_details::ProfileDetailsInput>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UpdatePrivacy {
    pub is_private: bool,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ChangePassword {
    pub old_password: String,
    pub new_password: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct ChangeEmail {
    pub new_email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct ExportAccountData {
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct DeleteAccount {
    pub password: String,
    pub confirmation: String,
}

#[derive(Debug, Deserialize)]
pub struct OneTimeTokenRequest {
    pub token: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UpdatePost {
    pub content: String,
    pub image_url: Option<String>,
    pub image_alt: Option<String>,
    pub content_warning: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct UpdateComment {
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct Message {
    pub id: String,
    pub sender_id: String,
    pub receiver_id: String,
    pub content: String,
    pub read: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct CreateMessage {
    pub receiver_id: String,
    pub content: String,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct MessageWithUser {
    pub id: String,
    pub sender_id: String,
    pub receiver_id: String,
    pub content: String,
    pub read: bool,
    pub created_at: DateTime<Utc>,
    pub sender_username: String,
    pub sender_avatar: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct UserProfile {
    pub id: String,
    pub username: String,
    pub display_name: Option<String>,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub posts_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct ProfileDetail {
    pub id: String,
    pub username: String,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub display_name: Option<String>,
    pub pronouns: Option<String>,
    pub location: Option<String>,
    pub website_url: Option<String>,
    pub posts_count: i64,
    pub followers_count: i64,
    pub following_count: i64,
    pub is_following: bool,
    pub follow_request_pending: bool,
    pub is_blocked: bool,
    pub is_muted: bool,
    pub is_private: bool,
    pub can_view_content: bool,
    pub can_message: bool,
    pub pending_follow_requests_count: i64,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct ConnectionProfile {
    pub id: String,
    pub username: String,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub posts_count: i64,
    pub is_following: bool,
    pub follow_request_pending: bool,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize, sqlx::FromRow)]
pub struct FollowRequestProfile {
    pub id: String,
    pub username: String,
    pub bio: Option<String>,
    pub avatar_url: Option<String>,
    pub posts_count: i64,
    pub is_following: bool,
    pub is_private: bool,
    pub requested_at: DateTime<Utc>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PostWithUser {
    pub id: String,
    pub content: String,
    pub image_url: Option<String>,
    pub image_alt: Option<String>,
    pub content_warning: Option<String>,
    pub likes_count: i64,
    pub comments_count: i64,
    pub created_at: DateTime<Utc>,
    pub edited_at: Option<DateTime<Utc>>,
    pub user: UserProfile,
    pub my_reaction: Option<String>,
    pub reactions: Vec<ReactionCount>,
    pub poll: Option<Poll>,
    pub quoted: Option<QuotedPost>,
    pub quote_unavailable: bool,
    pub is_liked: bool,
    pub is_saved: bool,
    pub is_pinned: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ReactionCount {
    pub reaction: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct PollOption {
    pub position: i64,
    pub label: String,
    /// Hidden until the viewer votes, the poll closes, or for its author.
    pub votes: Option<i64>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Poll {
    pub ends_at: DateTime<Utc>,
    pub is_closed: bool,
    pub total_votes: i64,
    pub my_vote: Option<i64>,
    pub options: Vec<PollOption>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct QuotedPost {
    pub id: String,
    pub content: String,
    pub image_url: Option<String>,
    pub image_alt: Option<String>,
    pub content_warning: Option<String>,
    pub created_at: DateTime<Utc>,
    pub user_id: String,
    pub username: String,
    pub display_name: Option<String>,
    pub avatar_url: Option<String>,
}
