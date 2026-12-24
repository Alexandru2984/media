use lettre::Address;

pub const MINIMUM_PASSWORD_CHARACTERS: usize = 12;
pub const MAXIMUM_PASSWORD_BYTES: usize = 72;
pub const MAXIMUM_EMAIL_BYTES_FOR_TOKEN_STORAGE: usize = 190;
pub const MAXIMUM_EMAIL_BYTES: usize = 254;
pub const MINIMUM_USERNAME_CHARACTERS: usize = 3;
pub const MAXIMUM_USERNAME_CHARACTERS: usize = 32;
pub const MAXIMUM_BIO_CHARACTERS: usize = 240;
pub const MAXIMUM_POST_CHARACTERS: usize = 500;
pub const MAXIMUM_IMAGE_ALT_CHARACTERS: usize = 300;
pub const MAXIMUM_COMMENT_CHARACTERS: usize = 500;
pub const MAXIMUM_MESSAGE_CHARACTERS: usize = 2_000;
pub const MAXIMUM_SEARCH_CHARACTERS: usize = 64;

pub fn password_is_valid(password: &str) -> bool {
    let character_count = password.chars().count();
    character_count >= MINIMUM_PASSWORD_CHARACTERS && password.len() <= MAXIMUM_PASSWORD_BYTES
}

const PREDICTABLE_PASSWORD_CORES: [&str; 22] = [
    "",
    "abc",
    "abcdef",
    "abcdefghijkl",
    "admin",
    "administrator",
    "bineaivenit",
    "changeme",
    "facebook",
    "iloveyou",
    "instagram",
    "letmein",
    "media",
    "parola",
    "parolamea",
    "passw0rd",
    "password",
    "qwerty",
    "qwertyuiop",
    "romania",
    "teiubesc",
    "welcome",
];

/// Length alone accepts `aaaaaaaaaaaa` and `Password2026!`. These rules reject
/// only guesses that need no knowledge beyond the public account.
pub fn password_is_strong(password: &str, username: &str, email: &str) -> bool {
    let lowered = password.to_lowercase();
    let distinct = lowered.chars().collect::<std::collections::HashSet<_>>();
    let core = lowered.trim_matches(|character: char| !character.is_alphabetic());
    let halves = core.split_at_checked(core.len() / 2);
    let mailbox = email.split('@').next().unwrap_or_default();
    distinct.len() >= 5
        && !PREDICTABLE_PASSWORD_CORES.contains(&core)
        && !halves.is_some_and(|(first, last)| {
            first == last && PREDICTABLE_PASSWORD_CORES.contains(&first)
        })
        && ![username, mailbox].iter().any(|identity| {
            let identity = identity.to_lowercase();
            identity.chars().count() >= 4
                && lowered.contains(&identity)
                && lowered
                    .replace(&identity, "")
                    .chars()
                    .filter(|character| character.is_alphabetic())
                    .count()
                    < 6
        })
}

pub fn password_is_safe_to_verify(password: &str) -> bool {
    !password.is_empty() && password.len() <= MAXIMUM_PASSWORD_BYTES
}

pub fn email_is_valid(email: &str) -> bool {
    !email.is_empty() && email.len() <= MAXIMUM_EMAIL_BYTES && email.parse::<Address>().is_ok()
}

pub fn email_change_address_is_valid(email: &str) -> bool {
    email.len() <= MAXIMUM_EMAIL_BYTES_FOR_TOKEN_STORAGE && email_is_valid(email)
}

pub fn bounded_text_is_valid(value: &str, minimum: usize, maximum: usize) -> bool {
    let trimmed = value.trim();
    let length = trimmed.chars().count();
    length >= minimum
        && length <= maximum
        && !trimmed
            .chars()
            .any(|character| character.is_control() && !matches!(character, '\n' | '\t'))
}

pub fn image_alt_is_valid(value: &str) -> bool {
    let value = value.trim();
    value.chars().count() <= MAXIMUM_IMAGE_ALT_CHARACTERS && !value.chars().any(char::is_control)
}

const RESERVED_USERNAMES: [&str; 17] = [
    "admin",
    "administrator",
    "anonim",
    "api",
    "contact",
    "echipa",
    "help",
    "media",
    "mod",
    "moderator",
    "moderare",
    "official",
    "oficial",
    "root",
    "security",
    "suport",
    "support",
];

/// Usernames identify people in mentions and links, so they are limited to
/// characters that cannot be confused with each other. Any script is welcome in
/// the separate display name.
pub fn username_is_valid(username: &str) -> bool {
    let bytes = username.as_bytes();
    (MINIMUM_USERNAME_CHARACTERS..=MAXIMUM_USERNAME_CHARACTERS).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'.'))
        && bytes[0].is_ascii_alphanumeric()
        && !username.ends_with('.')
        && !username.contains("..")
        && !RESERVED_USERNAMES
            .iter()
            .any(|reserved| username.eq_ignore_ascii_case(reserved))
}

/// Characters that are invisible or reorder their neighbours. Zero-width
/// joiners stay allowed because emoji and several scripts need them.
pub fn contains_deceptive_characters(value: &str) -> bool {
    value.chars().any(|character| {
        matches!(
            character,
            '\u{00AD}' | '\u{034F}' | '\u{061C}' | '\u{115F}' | '\u{1160}' | '\u{17B4}'
                | '\u{17B5}' | '\u{180E}' | '\u{200B}' | '\u{200E}' | '\u{200F}'
                | '\u{2028}'..='\u{202E}' | '\u{2060}'..='\u{206F}' | '\u{2800}' | '\u{3164}'
                | '\u{FEFF}' | '\u{FFA0}' | '\u{E0000}'..='\u{E007F}'
        )
    })
}

pub fn has_visible_character(value: &str) -> bool {
    value.chars().any(|character| {
        !character.is_whitespace()
            && !matches!(character, '\u{200C}' | '\u{200D}' | '\u{FE00}'..='\u{FE0F}')
    })
}

pub fn search_query_is_valid(query: &str) -> bool {
    query == query.trim()
        && bounded_text_is_valid(query, 2, MAXIMUM_SEARCH_CHARACTERS)
        && !query
            .chars()
            .any(|character| matches!(character, '\n' | '\t'))
}

pub fn stored_image_path_is_valid(path: &str, expected_prefix: &str) -> bool {
    path.len() <= 512
        && path.starts_with(expected_prefix)
        && !path.contains("..")
        && path
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'-' | b'.'))
}

pub fn stored_image_path_belongs_to_user(
    path: &str,
    expected_prefix: &str,
    filename_prefix: &str,
) -> bool {
    stored_image_path_is_valid(path, expected_prefix)
        && path.strip_prefix(expected_prefix).is_some_and(|filename| {
            !filename.contains('/') && filename.starts_with(filename_prefix)
        })
}

pub fn one_time_token_is_valid(token: &str) -> bool {
    token.len() == crate::tokens::ONE_TIME_TOKEN_LENGTH
        && token.bytes().all(|byte| byte.is_ascii_alphanumeric())
}

#[cfg(test)]
mod tests {
    #[test]
    fn validates_plain_image_descriptions_by_unicode_characters() {
        assert!(super::image_alt_is_valid(&"📷".repeat(300)));
        assert!(!super::image_alt_is_valid(&"📷".repeat(301)));
        assert!(super::image_alt_is_valid(
            "Un afiș cu textul <Salut> și \"cărți\"."
        ));
        assert!(super::image_alt_is_valid(""));
        assert!(!super::image_alt_is_valid("ascuns\0aici"));
        assert!(!super::image_alt_is_valid("două\nrânduri"));
    }
    use super::{
        bounded_text_is_valid, contains_deceptive_characters, email_change_address_is_valid,
        email_is_valid, has_visible_character, one_time_token_is_valid, password_is_safe_to_verify,
        password_is_strong, password_is_valid, search_query_is_valid,
        stored_image_path_belongs_to_user, stored_image_path_is_valid, username_is_valid,
        MAXIMUM_PASSWORD_BYTES, MINIMUM_PASSWORD_CHARACTERS,
    };

    #[test]
    fn rejects_short_passwords() {
        assert!(!password_is_valid(
            &"a".repeat(MINIMUM_PASSWORD_CHARACTERS - 1)
        ));
    }

    #[test]
    fn accepts_long_passphrases() {
        assert!(password_is_valid("o fraza lunga si memorabila"));
    }

    #[test]
    fn rejects_passwords_bcrypt_would_truncate() {
        assert!(!password_is_valid(&"a".repeat(MAXIMUM_PASSWORD_BYTES + 1)));
        assert!(!password_is_safe_to_verify(
            &"a".repeat(MAXIMUM_PASSWORD_BYTES + 1)
        ));
        assert!(!password_is_safe_to_verify(""));
        assert!(password_is_safe_to_verify("legacy-password"));
    }

    #[test]
    fn counts_unicode_characters_and_bytes_safely() {
        assert!(password_is_valid("parolă sigură 2026"));
        assert!(!password_is_valid(&"🔐".repeat(19)));
    }

    #[test]
    fn validates_email_addresses_for_storage() {
        assert!(email_is_valid("alex@example.com"));
        assert!(!email_is_valid("not an email"));
        assert!(!email_change_address_is_valid(&format!(
            "{}@example.com",
            "a".repeat(180)
        )));
    }

    #[test]
    fn email_change_tokens_cannot_contain_sql_wildcards() {
        assert!(one_time_token_is_valid(&"a".repeat(48)));
        assert!(!one_time_token_is_valid(&"a".repeat(32)));
        assert!(!one_time_token_is_valid("%"));
        assert!(!one_time_token_is_valid(&format!("{}%", "a".repeat(47))));
    }

    #[test]
    fn usernames_are_unambiguous_and_mentionable() {
        for valid in ["Alex_2026", "ana.pop", "x1y", &"a".repeat(32)] {
            assert!(username_is_valid(valid), "{valid}");
        }
        for invalid in [
            "ab",
            " ana",
            "ana pop",
            "ana\u{200B}",
            "\u{0430}na",
            "ană",
            "_ana",
            ".ana",
            "ana.",
            "ana..pop",
            "ana@pop",
            "Admin",
            "SUPORT",
            &"a".repeat(33),
        ] {
            assert!(!username_is_valid(invalid), "{invalid}");
        }
    }

    #[test]
    fn deceptive_characters_are_detected_without_breaking_emoji() {
        for value in [
            "ana\u{202E}",
            "\u{200B}",
            "\u{2066}x",
            "a\u{3164}",
            "\u{FEFF}Ana",
        ] {
            assert!(contains_deceptive_characters(value));
        }
        for value in ["Ana Ștefan", "👩\u{200D}💻 Mara", "نور", "❤\u{FE0F}"] {
            assert!(!contains_deceptive_characters(value));
            assert!(has_visible_character(value));
        }
        assert!(!has_visible_character("\u{200D} \u{FE0F}"));
    }

    #[test]
    fn predictable_passwords_are_rejected() {
        for weak in [
            "aaaaaaaaaaaa",
            "ababababab12",
            "123456789012",
            "Password2026!",
            "!!parola1234",
            "parolaparola1",
            "ana.popescu12",
            "Ana.Popescu2026!",
            "ana.popescu ana.popescu",
            "2026 ana.popescu",
            "mailbox12345",
        ] {
            assert!(
                !password_is_strong(weak, "ana.popescu", "mailbox@example.com"),
                "{weak}"
            );
        }
        for strong in [
            "o fraza lunga si memorabila",
            "parolă sigură 2026",
            "V7#kq9!zLm2p",
            "ana.popescu merge la munte",
        ] {
            assert!(
                password_is_strong(strong, "ana.popescu", "mailbox@example.com"),
                "{strong}"
            );
        }
    }

    #[test]
    fn validates_user_content_boundaries() {
        assert!(bounded_text_is_valid("Mesaj valid", 1, 20));
        assert!(!bounded_text_is_valid("   ", 1, 20));
        assert!(!bounded_text_is_valid("mesaj\0ascuns", 1, 20));
        assert!(search_query_is_valid("rust web"));
        assert!(!search_query_is_valid("r"));
        assert!(!search_query_is_valid("rust\nweb"));
    }

    #[test]
    fn accepts_only_server_managed_image_paths() {
        assert!(stored_image_path_is_valid(
            "/uploads/posts/post_user_uuid.webp",
            "/uploads/posts/"
        ));
        assert!(!stored_image_path_is_valid(
            "https://tracker.example/image.png",
            "/uploads/posts/"
        ));
        assert!(!stored_image_path_is_valid(
            "/uploads/posts/../avatars/file.png",
            "/uploads/posts/"
        ));
        assert!(stored_image_path_belongs_to_user(
            "/uploads/posts/post_user-1_uuid.webp",
            "/uploads/posts/",
            "post_user-1_"
        ));
        assert!(!stored_image_path_belongs_to_user(
            "/uploads/posts/post_user-2_uuid.webp",
            "/uploads/posts/",
            "post_user-1_"
        ));
    }
}
