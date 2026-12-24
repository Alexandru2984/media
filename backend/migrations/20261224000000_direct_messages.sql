-- Additive. Microsecond ordering keeps message cursors stable; the settings row
-- is optional and its absence means the defaults below.
ALTER TABLE messages
    MODIFY COLUMN created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    ADD INDEX idx_messages_received (receiver_id, `read`, sender_id),
    ADD INDEX idx_messages_sender_created (sender_id, created_at);

CREATE TABLE user_settings (
    user_id VARCHAR(36) PRIMARY KEY NOT NULL,
    message_policy VARCHAR(16) NOT NULL DEFAULT 'everyone',
    search_indexing BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT fk_user_settings_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT chk_user_settings_message_policy
        CHECK (message_policy IN ('everyone', 'following', 'nobody')),
    CONSTRAINT chk_user_settings_search_indexing CHECK (search_indexing IN (FALSE, TRUE))
);
