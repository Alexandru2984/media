use axum::{
    extract::DefaultBodyLimit,
    http::HeaderValue,
    middleware,
    routing::{delete, get, post, put},
    Router,
};
use sqlx::MySqlPool;

use crate::{
    comments, enforcement, events, feed, handlers, health, media, messages, moderation,
    notifications, posts, profile_pins, public_pages, safety, saved_collections, security,
    two_factor,
};

pub fn create_routes(pool: MySqlPool, expected_origin: HeaderValue) -> Router {
    let media_routes = media::routes(pool.clone(), "uploads");
    let api_routes = Router::new()
        // Operational health routes expose no dependency detail.
        .route("/health/live", get(health::live))
        .route("/health/ready", get(health::ready))
        // Auth routes
        .route("/auth/register", post(handlers::register))
        .route("/auth/login", post(handlers::login))
        .route("/auth/logout", post(handlers::logout))
        .route("/auth/me", get(handlers::me))
        .route(
            "/auth/sessions",
            get(handlers::list_sessions).delete(handlers::revoke_other_sessions),
        )
        .route("/auth/sessions/:id", delete(handlers::revoke_session))
        .route("/auth/security-events", get(handlers::list_security_events))
        .route(
            "/auth/send-verification",
            post(handlers::send_verification_email),
        )
        .route("/auth/verify-email", post(handlers::verify_email))
        .route("/auth/forgot-password", post(handlers::forgot_password))
        .route("/auth/reset-password", post(handlers::reset_password))
        .route(
            "/auth/two-factor",
            get(two_factor::status).delete(two_factor::disable),
        )
        .route("/auth/two-factor/setup", post(two_factor::begin_setup))
        .route("/auth/two-factor/enable", post(two_factor::enable))
        .route(
            "/auth/two-factor/recovery-codes",
            post(two_factor::regenerate_recovery_codes),
        )
        .route("/users/me/notices", get(enforcement::list_notices))
        .route(
            "/users/me/notices/:id/appeal",
            post(enforcement::appeal_notice),
        )
        .route("/moderation/appeals", get(moderation::list_appeals))
        .route(
            "/moderation/appeals/:id/decision",
            put(moderation::decide_appeal),
        )
        // User routes
        .route("/users/:id", get(handlers::get_profile))
        .route(
            "/users/by-username/:username",
            get(handlers::get_profile_by_username),
        )
        .route("/users/lookup", get(feed::lookup_people))
        .route("/users/suggestions", get(feed::suggested_people))
        // Discovery
        .route("/explore/tags", get(feed::trending_tags))
        .route("/explore/posts", get(feed::popular_posts))
        .route(
            "/posts/:id/reaction",
            put(posts::react_to_post).delete(posts::remove_reaction),
        )
        .route("/posts/:id/poll/vote", post(posts::vote_in_poll))
        .route("/comments/:id/replies", get(comments::get_replies))
        .route("/comments/:id/like", post(comments::like_comment))
        .route(
            "/users/:id/follow",
            put(handlers::follow_user).delete(handlers::unfollow_user),
        )
        .route(
            "/users/:id/block",
            put(handlers::block_user).delete(handlers::unblock_user),
        )
        .route(
            "/users/:id/mute",
            put(safety::mute_user).delete(safety::unmute_user),
        )
        .route("/users/:id/followers", get(handlers::get_followers))
        .route("/users/:id/following", get(handlers::get_following))
        .route("/users/me/privacy", put(handlers::update_privacy))
        .route(
            "/users/me/notification-preferences",
            get(notifications::get_notification_preferences)
                .put(notifications::update_notification_preferences),
        )
        .route("/users/me/mutes", get(safety::list_muted_users))
        .route(
            "/users/me/follow-requests",
            get(handlers::get_follow_requests),
        )
        .route(
            "/users/me/follow-requests/:id",
            put(handlers::accept_follow_request).delete(handlers::reject_follow_request),
        )
        .route("/users/me", delete(handlers::delete_account))
        .route("/users/me/export", post(handlers::export_account_data))
        .route("/users/me/profile", put(handlers::update_profile))
        .route(
            "/users/me/avatar",
            post(handlers::upload_avatar).layer(DefaultBodyLimit::max(6 * 1024 * 1024)),
        )
        .route("/users/me/change-password", post(handlers::change_password))
        .route("/users/me/change-email", post(handlers::change_email))
        .route(
            "/users/verify-email-change",
            post(handlers::verify_email_change),
        )
        .route("/users/:id/posts", get(feed::get_user_posts))
        .route("/users/:id/pinned-post", get(profile_pins::get_pin))
        // Post routes
        .route("/posts", get(feed::get_posts))
        .route("/posts", post(posts::create_post))
        .route("/feed/following", get(feed::get_following_feed))
        .route("/saved-posts", get(feed::get_saved_posts))
        .route(
            "/saved-collections",
            get(saved_collections::list).post(saved_collections::create),
        )
        .route(
            "/saved-collections/:id",
            put(saved_collections::rename).delete(saved_collections::delete),
        )
        .route(
            "/saved-posts/:id/collection",
            put(saved_collections::assign),
        )
        .route("/hidden-posts", get(safety::list_hidden_posts))
        .route(
            "/posts/upload-image",
            post(handlers::upload_post_image).layer(DefaultBodyLimit::max(11 * 1024 * 1024)),
        )
        .route(
            "/posts/:id",
            get(feed::get_post)
                .put(posts::update_post)
                .delete(handlers::delete_post),
        )
        .route("/posts/:id/like", post(posts::like_post))
        .route(
            "/posts/:id/pin",
            put(profile_pins::pin).delete(profile_pins::unpin),
        )
        .route("/posts/:id/save", post(handlers::save_post))
        .route(
            "/posts/:id/hide",
            put(safety::hide_post).delete(safety::unhide_post),
        )
        // Reporter-private trust and safety controls. No moderation data is
        // exposed until a real privileged role model exists.
        .route(
            "/reports",
            get(safety::list_reports).post(safety::create_report),
        )
        .route("/reports/:id", delete(safety::withdraw_report))
        // Least-privilege moderation. Role grants are intentionally offline;
        // every mutation also requires a fresh password confirmation.
        .route("/moderation/reports", get(moderation::list_reports))
        .route("/moderation/audit", get(moderation::list_audit_events))
        .route(
            "/moderation/role-audit",
            get(moderation::list_role_audit_events),
        )
        .route(
            "/moderation/reports/:id/claim",
            put(moderation::claim_report),
        )
        .route(
            "/moderation/reports/:id/release",
            put(moderation::release_report),
        )
        .route(
            "/moderation/reports/:id/decision",
            put(moderation::decide_report),
        )
        // Private in-app notifications
        .route("/notifications", get(notifications::list_notifications))
        .route(
            "/notifications/unread-count",
            get(notifications::unread_notification_count),
        )
        .route(
            "/notifications/read-all",
            put(notifications::mark_all_notifications_read),
        )
        .route(
            "/notifications/:id/read",
            put(notifications::mark_notification_read),
        )
        .route(
            "/notifications/:id/unread",
            put(notifications::mark_notification_unread),
        )
        .route(
            "/notifications/:id",
            delete(notifications::delete_notification),
        )
        // Comment routes
        .route("/posts/:id/comments", get(comments::get_comments))
        .route("/posts/:id/comments", post(comments::create_comment))
        .route("/comments/:id", put(comments::update_comment))
        .route("/comments/:id", delete(comments::delete_comment))
        // Message routes
        .route(
            "/messages",
            get(messages::get_messages).post(messages::send_message),
        )
        .route("/messages/unread-count", get(messages::unread_count))
        .route("/messages/:id", delete(messages::delete_message))
        .route("/conversations", get(messages::list_conversations))
        .route(
            "/users/me/message-policy",
            get(messages::get_policy).put(messages::update_policy),
        )
        .route(
            "/users/me/search-indexing",
            get(public_pages::get_search_indexing).put(public_pages::update_search_indexing),
        )
        // Content-free live hints; clients re-read authorized endpoints.
        .route("/events", get(events::stream))
        // Discovery routes
        .route("/search", get(feed::search))
        // Nginx exposes this only as an internal auth subrequest for post media.
        .route("/media/post-access", get(handlers::authorize_post_media))
        .with_state(pool.clone())
        .layer(middleware::from_fn_with_state(
            pool.clone(),
            enforcement::enforce_account_standing,
        ))
        .layer(middleware::from_fn_with_state(
            expected_origin,
            security::enforce_same_origin,
        ))
        .layer(middleware::from_fn(security::api_response_policy))
        .layer(middleware::from_fn(security::request_observability));

    let public_routes = Router::new()
        .route("/post/:id", get(public_pages::post_page))
        .route("/profile/:id", get(public_pages::profile_page))
        .route("/u/:username", get(public_pages::username_page))
        .route(
            "/sitemap-community.xml",
            get(public_pages::community_sitemap),
        )
        .with_state(pool)
        .layer(middleware::from_fn(security::api_response_policy))
        .layer(middleware::from_fn(security::request_observability));

    Router::new()
        .merge(public_routes)
        .merge(media_routes)
        .nest("/api", api_routes)
}
