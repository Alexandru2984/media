-- Additive. The TOTP secret is encrypted with a key that is not in the database.
CREATE TABLE two_factor_credentials (
    user_id VARCHAR(36) PRIMARY KEY NOT NULL,
    secret_ciphertext VARBINARY(128) NOT NULL,
    last_used_step BIGINT NOT NULL DEFAULT 0,
    enabled_at TIMESTAMP(6) NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT fk_two_factor_user FOREIGN KEY (user_id)
        REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE two_factor_recovery_codes (
    user_id VARCHAR(36) NOT NULL,
    code_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    PRIMARY KEY (user_id, code_hash),
    CONSTRAINT fk_two_factor_recovery_user FOREIGN KEY (user_id)
        REFERENCES two_factor_credentials(user_id) ON DELETE CASCADE
);
