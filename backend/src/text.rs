//! Tokens inside member text. `frontend/app/src/utils/postText.js` applies the
//! same rules when it renders links.
const MAXIMUM_TOKENS: usize = 10;

fn opens_token(previous: Option<char>) -> bool {
    previous.is_none_or(|character| {
        character.is_whitespace()
            || matches!(character, '(' | '[' | '{' | ',' | ';' | ':' | '!' | '?')
    })
}

fn is_tag_character(character: char) -> bool {
    character.is_alphanumeric() || character == '_' || matches!(character, '\u{0300}'..='\u{036F}')
}

fn tokens(text: &str, marker: char, accepts: fn(char) -> bool) -> Vec<&str> {
    let mut found = Vec::new();
    let mut previous = None;
    let mut skip_until = 0;
    for (index, character) in text.char_indices() {
        if index >= skip_until && character == marker && opens_token(previous) {
            let rest = &text[index + marker.len_utf8()..];
            let end = rest
                .find(|character| !accepts(character))
                .unwrap_or(rest.len());
            skip_until = index + marker.len_utf8() + end;
            found.push(&rest[..end]);
        }
        previous = Some(character);
    }
    found
}

/// Lowercase tags without `#`, unique, at most ten.
pub(crate) fn hashtags(text: &str) -> Vec<String> {
    let mut tags: Vec<String> = Vec::new();
    for token in tokens(text, '#', is_tag_character) {
        let length = token.chars().count();
        if !(2..=32).contains(&length) || !token.chars().next().is_some_and(char::is_alphabetic) {
            continue;
        }
        let tag = token.to_lowercase();
        if tag.chars().count() <= 32 && !tags.contains(&tag) {
            tags.push(tag);
        }
        if tags.len() == MAXIMUM_TOKENS {
            break;
        }
    }
    tags
}

/// Lowercase usernames without `@`, unique, at most ten.
pub(crate) fn mentions(text: &str) -> Vec<String> {
    let mut names: Vec<String> = Vec::new();
    for token in tokens(text, '@', |character| {
        character.is_ascii_alphanumeric() || matches!(character, '_' | '.')
    }) {
        // A sentence may end right after the name.
        let name = token.trim_end_matches('.').to_ascii_lowercase();
        if crate::validation::username_is_valid(&name) && !names.contains(&name) {
            names.push(name);
        }
        if names.len() == MAXIMUM_TOKENS {
            break;
        }
    }
    names
}

#[cfg(test)]
mod tests {
    use super::{hashtags, mentions};

    #[test]
    fn hashtags_follow_word_boundaries() {
        assert_eq!(
            hashtags("#Rust și #mașină, (#rust) a#b https://x.ro/#ancora #1nu #a #cărți_2026!"),
            ["rust", "mașină", "cărți_2026"]
        );
        assert!(hashtags(&format!("#{}", "a".repeat(33))).is_empty());
        let many: String = (0..30).map(|index| format!("#tag{index} ")).collect();
        assert_eq!(hashtags(&many).len(), 10);
    }

    #[test]
    fn mentions_match_usernames_only() {
        assert_eq!(
            mentions("Salut @Ana.Pop, @ana.pop. și (@mihai_1)! ana@example.com @x @@dublu @admin"),
            ["ana.pop", "mihai_1"]
        );
    }
}
