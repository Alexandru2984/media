-- Additive: threads, mentions, hashtags, polls, quotes and reactions. A prior
-- binary ignores the new columns and keeps writing valid rows.
ALTER TABLE posts
    ADD COLUMN edited_at TIMESTAMP(6) NULL,
    ADD COLUMN quoted_post_id VARCHAR(36) NULL,
    ADD INDEX idx_posts_quoted (quoted_post_id),
    ADD INDEX idx_posts_user_created (user_id, created_at),
    ADD CONSTRAINT fk_posts_quoted FOREIGN KEY (quoted_post_id)
        REFERENCES posts(id) ON DELETE SET NULL;

ALTER TABLE comments
    MODIFY COLUMN created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    ADD COLUMN parent_id VARCHAR(36) NULL,
    ADD COLUMN likes_count BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN edited_at TIMESTAMP(6) NULL,
    ADD INDEX idx_comments_thread (post_id, parent_id, created_at, id),
    ADD INDEX idx_comments_user_created (user_id, created_at),
    ADD CONSTRAINT fk_comments_parent FOREIGN KEY (parent_id)
        REFERENCES comments(id) ON DELETE CASCADE;

ALTER TABLE likes
    ADD COLUMN reaction VARCHAR(16) NOT NULL DEFAULT 'love',
    ADD CONSTRAINT chk_likes_reaction
        CHECK (reaction IN ('love', 'laugh', 'wow', 'sad', 'clap', 'fire'));

CREATE TABLE comment_likes (
    comment_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (comment_id, user_id),
    INDEX idx_comment_likes_user (user_id, created_at),
    CONSTRAINT fk_comment_likes_comment FOREIGN KEY (comment_id)
        REFERENCES comments(id) ON DELETE CASCADE,
    CONSTRAINT fk_comment_likes_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
);

-- The default collation ignores case and diacritics, so #Mașină finds #masina.
CREATE TABLE post_hashtags (
    post_id VARCHAR(36) NOT NULL,
    tag VARCHAR(32) NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (post_id, tag),
    INDEX idx_post_hashtags_tag (tag, created_at),
    INDEX idx_post_hashtags_created (created_at),
    CONSTRAINT fk_post_hashtags_post FOREIGN KEY (post_id)
        REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE post_polls (
    post_id VARCHAR(36) PRIMARY KEY NOT NULL,
    ends_at TIMESTAMP(6) NOT NULL,
    CONSTRAINT fk_post_polls_post FOREIGN KEY (post_id)
        REFERENCES posts(id) ON DELETE CASCADE
);

CREATE TABLE post_poll_options (
    post_id VARCHAR(36) NOT NULL,
    position TINYINT NOT NULL,
    label VARCHAR(80) NOT NULL,
    PRIMARY KEY (post_id, position),
    CONSTRAINT fk_post_poll_options_poll FOREIGN KEY (post_id)
        REFERENCES post_polls(post_id) ON DELETE CASCADE,
    CONSTRAINT chk_post_poll_options_position CHECK (position BETWEEN 0 AND 3)
);

CREATE TABLE post_poll_votes (
    post_id VARCHAR(36) NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    position TINYINT NOT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (post_id, user_id),
    INDEX idx_post_poll_votes_option (post_id, position),
    INDEX idx_post_poll_votes_user (user_id, created_at),
    CONSTRAINT fk_post_poll_votes_option FOREIGN KEY (post_id, position)
        REFERENCES post_poll_options(post_id, position) ON DELETE CASCADE,
    CONSTRAINT fk_post_poll_votes_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
);

ALTER TABLE notifications
    ADD COLUMN comment_id VARCHAR(36) NULL,
    ADD INDEX idx_notifications_comment (comment_id),
    ADD CONSTRAINT fk_notifications_comment FOREIGN KEY (comment_id)
        REFERENCES comments(id) ON DELETE CASCADE,
    DROP CONSTRAINT chk_notifications_kind,
    DROP CONSTRAINT chk_notifications_post_shape,
    ADD CONSTRAINT chk_notifications_kind CHECK (
        kind IN ('follow_request', 'follow_accepted', 'new_follower', 'post_like',
                 'post_comment', 'comment_reply', 'comment_like', 'mention', 'post_quote')
    ),
    ADD CONSTRAINT chk_notifications_post_shape CHECK (
        (kind IN ('follow_request', 'follow_accepted', 'new_follower')
            AND post_id IS NULL AND comment_id IS NULL)
        OR (kind IN ('post_like', 'post_quote')
            AND post_id IS NOT NULL AND comment_id IS NULL)
        OR (kind IN ('comment_reply', 'comment_like')
            AND post_id IS NOT NULL AND comment_id IS NOT NULL)
        OR (kind IN ('mention', 'post_comment') AND post_id IS NOT NULL)
    );

ALTER TABLE notification_preferences
    ADD COLUMN notify_mentions BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN notify_comment_replies BOOLEAN NOT NULL DEFAULT TRUE;
