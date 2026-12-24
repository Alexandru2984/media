-- Additive: decisions that act on content or accounts, and one appeal each.
CREATE TABLE moderation_notices (
    id VARCHAR(36) PRIMARY KEY NOT NULL,
    user_id VARCHAR(36) NOT NULL,
    report_reference VARCHAR(36) NOT NULL,
    moderator_id VARCHAR(36) NULL,
    target_type VARCHAR(16) NOT NULL,
    reason VARCHAR(32) NOT NULL,
    excerpt VARCHAR(500) NULL,
    message VARCHAR(1000) NOT NULL,
    content_removed BOOLEAN NOT NULL DEFAULT FALSE,
    suspended_until TIMESTAMP(6) NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    seen_at TIMESTAMP(6) NULL,
    appeal_text VARCHAR(1000) NULL,
    appealed_at TIMESTAMP(6) NULL,
    appeal_status VARCHAR(16) NULL,
    appeal_note VARCHAR(1000) NULL,
    appeal_decided_at TIMESTAMP(6) NULL,
    INDEX idx_moderation_notices_user (user_id, created_at),
    INDEX idx_moderation_notices_suspension (user_id, suspended_until),
    INDEX idx_moderation_notices_appeals (appeal_status, appealed_at),
    CONSTRAINT fk_moderation_notices_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE,
    CONSTRAINT fk_moderation_notices_moderator FOREIGN KEY (moderator_id)
        REFERENCES users(id) ON DELETE SET NULL,
    CONSTRAINT chk_moderation_notices_appeal CHECK (
        (appeal_status IS NULL AND appeal_text IS NULL)
        OR (appeal_status IN ('pending', 'accepted', 'rejected') AND appeal_text IS NOT NULL)
    )
);

ALTER TABLE moderation_audit_events
    DROP CONSTRAINT chk_moderation_audit_action,
    DROP CONSTRAINT chk_moderation_audit_previous_status,
    ADD CONSTRAINT chk_moderation_audit_action CHECK (
        action IN ('report_claimed', 'report_released', 'report_resolved', 'report_dismissed',
                   'content_removed', 'user_warned', 'user_suspended',
                   'appeal_accepted', 'appeal_rejected')
    ),
    ADD CONSTRAINT chk_moderation_audit_previous_status CHECK (
        previous_status IN ('open', 'reviewing', 'resolved', 'dismissed')
    );
