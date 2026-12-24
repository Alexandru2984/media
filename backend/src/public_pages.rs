//! Server-rendered permalinks, and what search engines may do with them.
use axum::{
    extract::{Path, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{Html, IntoResponse, Json, Redirect, Response},
};
use chrono::{DateTime, SecondsFormat, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{query, query_as, query_scalar, AssertSqlSafe, MySqlPool};
use uuid::Uuid;

use crate::{
    feed::visible_post,
    handlers::{get_current_user, visible_profile},
    models::{PostWithUser, ProfileDetail},
};

const DEFAULT_SHELL_PATH: &str = "/var/lib/media/frontend-current/index.html";
const SITE_URL: &str = "https://media.micutu.com";
const DEFAULT_SOCIAL_IMAGE: &str = "https://media.micutu.com/og/media-social-preview.png";
const ROOT_START: &str = "<!--media-app-root-start-->";
const ROOT_END: &str = "<!--media-app-root-end-->";

const NOT_INDEXED: &str = "noindex, nofollow, noarchive";
const INDEXED: &str = "index, follow, max-image-preview:large";
const SITEMAP_PROFILES: i64 = 5_000;
const SITEMAP_POSTS: i64 = 20_000;
/// An author who asked for indexing, is public and is not suspended. Binds the
/// current time once.
const INDEXABLE_AUTHOR: &str = "setting.search_indexing = TRUE AND author.is_private = FALSE
    AND NOT EXISTS (SELECT 1 FROM moderation_notices notice
                    WHERE notice.user_id = author.id AND notice.suspended_until > ?)";

fn robots(indexable: bool) -> &'static str {
    if indexable {
        INDEXED
    } else {
        NOT_INDEXED
    }
}

fn escape_html(value: &str) -> String {
    let mut escaped = String::with_capacity(value.len());
    for character in value.chars() {
        match character {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&#39;"),
            _ => escaped.push(character),
        }
    }
    escaped
}

fn condensed_text(value: &str, maximum_characters: usize) -> String {
    let condensed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if condensed.chars().count() <= maximum_characters {
        return condensed;
    }

    let shortened = condensed
        .chars()
        .take(maximum_characters.saturating_sub(1))
        .collect::<String>();
    format!("{}…", shortened.trim_end())
}

fn absolute_post_image(image_url: Option<&str>) -> Option<String> {
    image_url
        .filter(|path| {
            path.starts_with("/uploads/posts/")
                && path.len() <= 512
                && !path.contains("..")
                && !path.contains('\\')
                && path.bytes().all(|byte| {
                    byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'-' | b'.')
                })
        })
        .map(|path| format!("{SITE_URL}{path}"))
}

fn safe_avatar_path(avatar_url: Option<&str>) -> Option<&str> {
    avatar_url.filter(|path| {
        path.starts_with("/uploads/avatars/")
            && path.len() <= 512
            && !path.contains("..")
            && !path.contains('\\')
            && path.bytes().all(|byte| {
                byte.is_ascii_alphanumeric() || matches!(byte, b'/' | b'_' | b'-' | b'.')
            })
    })
}

fn replace_tag_with_attribute(
    html: &mut String,
    tag: &str,
    attribute: &str,
    value: &str,
    replacement: &str,
) -> Result<(), &'static str> {
    let marker = format!(r#"{attribute}="{value}""#);
    let marker_index = html.find(&marker).ok_or("metadata marker is missing")?;
    let tag_start = html[..marker_index]
        .rfind(&format!("<{tag}"))
        .ok_or("metadata tag start is missing")?;
    let tag_end = html[marker_index..]
        .find('>')
        .map(|offset| marker_index + offset + 1)
        .ok_or("metadata tag end is missing")?;
    html.replace_range(tag_start..tag_end, replacement);
    Ok(())
}

fn replace_enclosed_element(
    html: &mut String,
    opening_marker: &str,
    closing_marker: &str,
    replacement: &str,
) -> Result<(), &'static str> {
    let start = html
        .find(opening_marker)
        .ok_or("element start is missing")?;
    let end = html[start..]
        .find(closing_marker)
        .map(|offset| start + offset + closing_marker.len())
        .ok_or("element end is missing")?;
    html.replace_range(start..end, replacement);
    Ok(())
}

fn json_for_html(value: &Value) -> Result<String, serde_json::Error> {
    serde_json::to_string(value).map(|serialized| {
        serialized
            .replace('&', "\\u0026")
            .replace('<', "\\u003c")
            .replace('>', "\\u003e")
    })
}

fn warning_label(post: &PostWithUser) -> Option<&str> {
    post.content_warning.as_deref()
}

fn render_post_shell(
    shell: &str,
    post: &PostWithUser,
    indexable: bool,
) -> Result<String, &'static str> {
    let canonical_url = format!("{SITE_URL}/post/{}", post.id);
    let author = post
        .user
        .display_name
        .as_deref()
        .unwrap_or(&post.user.username);
    let excerpt = condensed_text(&post.content, 60);
    let title = if warning_label(post).is_none() && !excerpt.is_empty() {
        format!("{author}: {excerpt} — Media")
    } else {
        format!("Postare de {author} — Media")
    };
    let warning = warning_label(post);
    let description = warning
        .map(|label| format!("Avertisment: {label}. Deschide postarea pentru a citi conținutul."))
        .unwrap_or_else(|| condensed_text(&post.content, 180));
    let social_image = absolute_post_image(post.image_url.as_deref().filter(|_| warning.is_none()))
        .unwrap_or_else(|| DEFAULT_SOCIAL_IMAGE.to_owned());
    let escaped_title = escape_html(&title);
    let escaped_description = escape_html(&description);
    let escaped_canonical = escape_html(&canonical_url);
    let escaped_social_image = escape_html(&social_image);
    let escaped_author = escape_html(author);
    let escaped_username = escape_html(&post.user.username);
    let escaped_content = escape_html(&post.content);
    let image_description = post
        .image_alt
        .as_deref()
        .filter(|value| warning.is_none() && !value.trim().is_empty())
        .map(str::to_owned)
        .unwrap_or_else(|| {
            if warning.is_some() {
                "Media — conținut cu avertisment".to_owned()
            } else {
                format!("Imagine publicată de {}", post.user.username)
            }
        });
    let escaped_image_description = escape_html(&image_description);

    let published_at = post.created_at.to_rfc3339_opts(SecondsFormat::Secs, true);
    let displayed_at = post.created_at.format("%d.%m.%Y, %H:%M UTC").to_string();
    let mut html = shell.to_owned();

    replace_enclosed_element(
        &mut html,
        "<title>",
        "</title>",
        &format!("<title>{escaped_title}</title>"),
    )?;
    for (attribute, key, content) in [
        ("name", "description", escaped_description.as_str()),
        ("name", "robots", robots(indexable)),
        ("property", "og:type", "article"),
        ("property", "og:url", escaped_canonical.as_str()),
        ("property", "og:title", escaped_title.as_str()),
        ("property", "og:description", escaped_description.as_str()),
        ("property", "og:image", escaped_social_image.as_str()),
        (
            "property",
            "og:image:secure_url",
            escaped_social_image.as_str(),
        ),
        (
            "property",
            "og:image:alt",
            escaped_image_description.as_str(),
        ),
        ("name", "twitter:title", escaped_title.as_str()),
        ("name", "twitter:description", escaped_description.as_str()),
        ("name", "twitter:image", escaped_social_image.as_str()),
        (
            "name",
            "twitter:image:alt",
            escaped_image_description.as_str(),
        ),
    ] {
        replace_tag_with_attribute(
            &mut html,
            "meta",
            attribute,
            key,
            &format!(
                r#"<meta {attribute}="{}" content="{content}" />"#,
                escape_html(key)
            ),
        )?;
    }
    for (language, label) in [
        (None, "canonical"),
        (Some("ro-RO"), "alternate"),
        (Some("x-default"), "alternate"),
    ] {
        let marker_attribute = language.map(|_| "hreflang").unwrap_or("rel");
        let marker_value = language.unwrap_or(label);
        let language_attribute = language
            .map(|value| format!(r#" hreflang="{}""#, escape_html(value)))
            .unwrap_or_default();
        replace_tag_with_attribute(
            &mut html,
            "link",
            marker_attribute,
            marker_value,
            &format!(r#"<link rel="{label}"{language_attribute} href="{escaped_canonical}" />"#),
        )?;
    }

    let mut structured_data = json!({
        "@context": "https://schema.org",
        "@type": "DiscussionForumPosting",
        "headline": title,
        "articleBody": if warning.is_some() { &description } else { &post.content },
        "datePublished": published_at,
        "url": canonical_url,
        "inLanguage": "ro-RO",
        "author": {
            "@type": "Person",
            "name": author,
            "alternateName": format!("@{}", post.user.username),
            "url": format!("{SITE_URL}/profile/{}", post.user.id),
        },
        "interactionStatistic": [
            { "@type": "InteractionCounter", "interactionType": "https://schema.org/LikeAction", "userInteractionCount": post.likes_count.max(0) },
            { "@type": "InteractionCounter", "interactionType": "https://schema.org/CommentAction", "userInteractionCount": post.comments_count.max(0) },
        ],
        "isPartOf": {
            "@type": "WebSite",
            "name": "Media",
            "url": format!("{SITE_URL}/"),
        },
    });
    if let Some(object) = structured_data.as_object_mut() {
        object.insert("image".to_owned(), Value::String(social_image));
    }
    let structured_data = json_for_html(&structured_data).map_err(|_| "structured data failed")?;
    replace_enclosed_element(
        &mut html,
        "<script id=\"page-structured-data\"",
        "</script>",
        &format!(
            "<script id=\"page-structured-data\" type=\"application/ld+json\">{structured_data}</script>"
        ),
    )?;

    let image = post
        .image_url
        .as_deref()
        .and_then(|path| {
            absolute_post_image(Some(path)).map(|_| {
                format!(
                    r#"<img class="post-media" src="{}" alt="{}" loading="{}" />"#,
                    escape_html(path),
                    escape_html(post.image_alt.as_deref().unwrap_or("Imagine publicată")),
                    if warning.is_some() { "lazy" } else { "eager" },
                )
            })
        })
        .unwrap_or_default();
    let body = format!(r#"<p class="post-content">{escaped_content}</p>{image}"#);
    let body = if let Some(label) = warning {
        format!(
            r#"<details class="post-warning"><summary>Avertisment: {}</summary>{body}</details>"#,
            escape_html(label)
        )
    } else {
        body
    };
    let static_root = format!(
        r#"{ROOT_START}<div id="root">
  <main class="post-detail-page app-container" id="main-content">
    <h1 class="sr-only">Postare de {escaped_author}</h1>
    <article class="surface post-card post-detail-card">
      <header class="post-header">
        <a class="post-author" href="/profile/{author_id}"><span class="post-author-copy"><strong class="post-author-name">{escaped_author}</strong><span class="post-time">@{escaped_username} · <time datetime="{published_at}">{displayed_at}</time></span></span></a>
      </header>
      {body}
      <div class="post-actions" aria-label="Activitatea postării">
        <span class="post-action">{likes} aprecieri</span>
        <span class="post-action">{comments} comentarii</span>
      </div>
    </article>
    <p class="post-detail-static-note"><a class="btn btn-primary" href="/login?next=%2Fpost%2F{post_id}">Conectează-te pentru a participa</a></p>
  </main>
</div>{ROOT_END}"#,
        likes = post.likes_count.max(0),
        comments = post.comments_count.max(0),
        post_id = escape_html(&post.id),
        author_id = escape_html(&post.user.id),
    );
    let root_start = html
        .find(ROOT_START)
        .ok_or("application root start is missing")?;
    let root_end = html[root_start..]
        .find(ROOT_END)
        .map(|offset| root_start + offset + ROOT_END.len())
        .ok_or("application root end is missing")?;
    html.replace_range(root_start..root_end, &static_root);

    Ok(html)
}

fn render_profile_shell(
    shell: &str,
    profile: &ProfileDetail,
    indexable: bool,
) -> Result<String, &'static str> {
    let canonical_url = format!("{SITE_URL}/profile/{}", profile.id);
    let display_name = profile.display_name.as_deref().unwrap_or(&profile.username);
    let title = format!("{display_name} — profil Media");
    let description = profile
        .bio
        .as_deref()
        .map(|bio| condensed_text(bio, 180))
        .filter(|bio| !bio.is_empty())
        .unwrap_or_else(|| {
            if profile.is_private {
                format!("Profilul privat al lui {} pe Media.", profile.username)
            } else {
                format!(
                    "Vezi profilul public al lui {} și postările sale pe Media.",
                    profile.username
                )
            }
        });
    let escaped_title = escape_html(&title);
    let escaped_description = escape_html(&description);
    let escaped_canonical = escape_html(&canonical_url);
    let escaped_social_image = escape_html(DEFAULT_SOCIAL_IMAGE);
    let escaped_username = escape_html(&profile.username);
    let escaped_display_name = escape_html(display_name);
    let handle = if profile.display_name.is_some() {
        format!(r#"<p class="profile-bio">@{escaped_username}</p>"#)
    } else {
        String::new()
    };
    let mut public_details = String::new();
    for text in [profile.pronouns.as_deref(), profile.location.as_deref()]
        .into_iter()
        .flatten()
    {
        public_details.push_str(&format!("<span>{}</span>", escape_html(text)));
    }
    if let Some(website) = profile
        .website_url
        .as_deref()
        .and_then(crate::profile_details::public_website)
    {
        let host = url::Url::parse(&website)
            .ok()
            .and_then(|url| url.host_str().map(str::to_owned))
            .unwrap_or_default();
        public_details.push_str(&format!(
            r#"<a href="{}" target="_blank" rel="noopener noreferrer nofollow ugc">{} ↗</a>"#,
            escape_html(&website),
            escape_html(&host)
        ));
    }
    let escaped_bio = escape_html(
        profile
            .bio
            .as_deref()
            .filter(|bio| !bio.trim().is_empty())
            .unwrap_or("Acest profil nu are încă o descriere."),
    );
    let joined_at = profile.created_at.format("%m.%Y").to_string();
    let mut html = shell.to_owned();

    replace_enclosed_element(
        &mut html,
        "<title>",
        "</title>",
        &format!("<title>{escaped_title}</title>"),
    )?;
    for (attribute, key, content) in [
        ("name", "description", escaped_description.as_str()),
        ("name", "robots", robots(indexable)),
        ("property", "og:type", "profile"),
        ("property", "og:url", escaped_canonical.as_str()),
        ("property", "og:title", escaped_title.as_str()),
        ("property", "og:description", escaped_description.as_str()),
        ("property", "og:image", escaped_social_image.as_str()),
        (
            "property",
            "og:image:secure_url",
            escaped_social_image.as_str(),
        ),
        (
            "property",
            "og:image:alt",
            "Conversații și conexiuni în comunitatea Media",
        ),
        ("name", "twitter:title", escaped_title.as_str()),
        ("name", "twitter:description", escaped_description.as_str()),
        ("name", "twitter:image", escaped_social_image.as_str()),
        (
            "name",
            "twitter:image:alt",
            "Conversații și conexiuni în comunitatea Media",
        ),
    ] {
        replace_tag_with_attribute(
            &mut html,
            "meta",
            attribute,
            key,
            &format!(
                r#"<meta {attribute}="{}" content="{content}" />"#,
                escape_html(key)
            ),
        )?;
    }
    for (language, label) in [
        (None, "canonical"),
        (Some("ro-RO"), "alternate"),
        (Some("x-default"), "alternate"),
    ] {
        let marker_attribute = language.map(|_| "hreflang").unwrap_or("rel");
        let marker_value = language.unwrap_or(label);
        let language_attribute = language
            .map(|value| format!(r#" hreflang="{}""#, escape_html(value)))
            .unwrap_or_default();
        replace_tag_with_attribute(
            &mut html,
            "link",
            marker_attribute,
            marker_value,
            &format!(r#"<link rel="{label}"{language_attribute} href="{escaped_canonical}" />"#),
        )?;
    }

    let structured_data = json_for_html(&json!({
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        "name": title,
        "description": description,
        "url": canonical_url,
        "inLanguage": "ro-RO",
        "mainEntity": {
            "@type": "Person",
            "name": display_name,
            "alternateName": format!("@{}", profile.username),
            "identifier": profile.id,
            "url": canonical_url,
            "description": profile.bio,
        },
        "isPartOf": {
            "@type": "WebSite",
            "name": "Media",
            "url": format!("{SITE_URL}/"),
        },
    }))
    .map_err(|_| "structured data failed")?;
    replace_enclosed_element(
        &mut html,
        "<script id=\"page-structured-data\"",
        "</script>",
        &format!(
            "<script id=\"page-structured-data\" type=\"application/ld+json\">{structured_data}</script>"
        ),
    )?;

    let avatar = safe_avatar_path(profile.avatar_url.as_deref())
        .map(|path| {
            format!(
                r#"<img class="profile-avatar avatar" src="{}" alt="Avatarul lui {escaped_username}" />"#,
                escape_html(path)
            )
        })
        .unwrap_or_else(|| {
            let initial = profile
                .username
                .chars()
                .next()
                .map(|character| character.to_uppercase().collect::<String>())
                .unwrap_or_else(|| "M".to_owned());
            format!(
                r#"<span class="profile-avatar avatar-fallback">{}</span>"#,
                escape_html(&initial)
            )
        });
    let privacy_badge = if profile.is_private {
        r#"<span class="privacy-badge">Privat</span>"#
    } else {
        r#"<span class="privacy-badge profile-public-badge">Public</span>"#
    };
    let visibility_note = if profile.is_private {
        "Postările acestui cont sunt vizibile numai urmăritorilor acceptați."
    } else {
        "Postările publice ale acestui cont pot fi citite fără autentificare."
    };
    let static_root = format!(
        r#"{ROOT_START}<div id="root">
  <main class="profile-page app-container" id="main-content">
    <section class="surface profile-hero">
      <div class="profile-cover"></div>
      <div class="profile-body">
        <div class="profile-avatar-wrap">{avatar}</div>
        <div class="profile-action-row"></div>
        <div class="profile-copy">
          <div class="profile-title-row"><h1>{escaped_display_name}</h1>{privacy_badge}</div>
          {handle}<p class="profile-bio">{escaped_bio}</p>
          <div class="profile-meta">{public_details}</div>
          <div class="profile-meta">
            <span><strong>{posts}</strong> postări</span>
            <span><strong>{followers}</strong> urmăritori</span>
            <span><strong>{following}</strong> urmăriri</span>
            <span>Membru din {joined_at}</span>
          </div>
        </div>
      </div>
    </section>
    <section class="surface profile-static-summary">
      <p>{visibility_note}</p>
      <a class="btn btn-primary" href="/login?next=%2Fprofile%2F{profile_id}">Conectează-te pentru a interacționa</a>
    </section>
  </main>
</div>{ROOT_END}"#,
        posts = profile.posts_count.max(0),
        followers = profile.followers_count.max(0),
        following = profile.following_count.max(0),
        profile_id = escape_html(&profile.id),
    );
    let root_start = html
        .find(ROOT_START)
        .ok_or("application root start is missing")?;
    let root_end = html[root_start..]
        .find(ROOT_END)
        .map(|offset| root_start + offset + ROOT_END.len())
        .ok_or("application root end is missing")?;
    html.replace_range(root_start..root_end, &static_root);

    Ok(html)
}

/// The same application, saying that the address leads nowhere. The body does not
/// reveal whether the target was removed, is private or never existed.
fn render_unavailable_shell(shell: &str) -> Result<String, &'static str> {
    let mut html = shell.to_owned();
    replace_enclosed_element(
        &mut html,
        "<title>",
        "</title>",
        "<title>Conținut indisponibil — Media</title>",
    )?;
    replace_tag_with_attribute(
        &mut html,
        "meta",
        "name",
        "robots",
        &format!(r#"<meta name="robots" content="{NOT_INDEXED}" />"#),
    )?;
    replace_enclosed_element(
        &mut html,
        ROOT_START,
        ROOT_END,
        &format!(
            r#"{ROOT_START}<div id="root"><main class="post-detail-page app-container" id="main-content"><h1>Conținut indisponibil</h1><p><a class="text-link" href="/explorare">Vezi ce se discută pe Media</a></p></main></div>{ROOT_END}"#
        ),
    )?;
    Ok(html)
}

async fn frontend_shell() -> Result<String, StatusCode> {
    let shell_path =
        std::env::var("FRONTEND_SHELL_PATH").unwrap_or_else(|_| DEFAULT_SHELL_PATH.to_owned());
    tokio::fs::read_to_string(&shell_path)
        .await
        .map_err(|error| {
            tracing::error!(error = %error, path = shell_path, "failed to read frontend shell");
            StatusCode::INTERNAL_SERVER_ERROR
        })
}

/// The header repeats the page's own robots value for crawlers that stop there.
fn page(
    status: StatusCode,
    indexable: bool,
    rendered: Result<String, &'static str>,
) -> Result<Response, StatusCode> {
    let html = rendered.map_err(|error| {
        tracing::error!(error, "failed to render public page");
        StatusCode::INTERNAL_SERVER_ERROR
    })?;
    let mut response = (status, Html(html)).into_response();
    response
        .headers_mut()
        .insert("x-robots-tag", HeaderValue::from_static(robots(indexable)));
    Ok(response)
}

fn internal(error: sqlx::Error) -> StatusCode {
    tracing::error!(error = %error, "public page query failed");
    StatusCode::INTERNAL_SERVER_ERROR
}

async fn author_is_indexable(pool: &MySqlPool, user_id: &str) -> Result<bool, StatusCode> {
    query_scalar(AssertSqlSafe(format!(
        "SELECT EXISTS(SELECT 1 FROM users author
                       INNER JOIN user_settings setting ON setting.user_id = author.id
                       WHERE author.id = ? AND {INDEXABLE_AUTHOR})"
    )))
    .bind(user_id)
    .bind(Utc::now())
    .fetch_one(pool)
    .await
    .map_err(internal)
}

pub async fn post_page(
    State(pool): State<MySqlPool>,
    Path(post_id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let post = match Uuid::parse_str(&post_id) {
        Ok(_) => visible_post(&pool, &headers, &post_id).await?,
        Err(_) => None,
    };
    let shell = frontend_shell().await?;
    let Some(post) = post else {
        return page(
            StatusCode::NOT_FOUND,
            false,
            render_unavailable_shell(&shell),
        );
    };
    let indexable =
        post.content_warning.is_none() && author_is_indexable(&pool, &post.user.id).await?;
    page(
        StatusCode::OK,
        indexable,
        render_post_shell(&shell, &post, indexable),
    )
}

pub async fn profile_page(
    State(pool): State<MySqlPool>,
    Path(user_id): Path<String>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    let profile = match Uuid::parse_str(&user_id) {
        Ok(_) => visible_profile(&pool, &headers, &user_id).await?,
        Err(_) => None,
    };
    let shell = frontend_shell().await?;
    let Some(profile) = profile else {
        return page(
            StatusCode::NOT_FOUND,
            false,
            render_unavailable_shell(&shell),
        );
    };
    let indexable = author_is_indexable(&pool, &profile.id).await?;
    page(
        StatusCode::OK,
        indexable,
        render_profile_shell(&shell, &profile, indexable),
    )
}

/// `/u/<name>` is the address people type; the id stays canonical because names
/// can change.
pub async fn username_page(
    State(pool): State<MySqlPool>,
    Path(username): Path<String>,
) -> Result<Response, StatusCode> {
    let user_id: Option<String> = query_scalar("SELECT id FROM users WHERE username = ?")
        .bind(username.trim_start_matches('@'))
        .fetch_optional(&pool)
        .await
        .map_err(internal)?;
    match user_id {
        Some(user_id) => Ok(Redirect::temporary(&format!("/profile/{user_id}")).into_response()),
        None => page(
            StatusCode::NOT_FOUND,
            false,
            render_unavailable_shell(&frontend_shell().await?),
        ),
    }
}

fn render_sitemap(entries: &[(String, DateTime<Utc>)]) -> String {
    let mut xml = String::from(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n",
    );
    for (path, modified_at) in entries {
        xml.push_str(&format!(
            "<url><loc>{SITE_URL}{}</loc><lastmod>{}</lastmod></url>\n",
            escape_html(path),
            modified_at.to_rfc3339_opts(SecondsFormat::Secs, true)
        ));
    }
    xml.push_str("</urlset>\n");
    xml
}

/// Only what the author agreed to have indexed; withdrawing consent removes the
/// address from the next reading.
pub async fn community_sitemap(State(pool): State<MySqlPool>) -> Result<Response, StatusCode> {
    let now = Utc::now();
    let mut entries: Vec<(String, DateTime<Utc>)> = query_as(AssertSqlSafe(format!(
        "SELECT CONCAT('/profile/', author.id), author.created_at
         FROM user_settings setting INNER JOIN users author ON author.id = setting.user_id
         WHERE {INDEXABLE_AUTHOR}
         ORDER BY author.created_at DESC, author.id LIMIT ?"
    )))
    .bind(now)
    .bind(SITEMAP_PROFILES)
    .fetch_all(&pool)
    .await
    .map_err(internal)?;
    let posts: Vec<(String, DateTime<Utc>)> = query_as(AssertSqlSafe(format!(
        "SELECT CONCAT('/post/', post.id), COALESCE(post.edited_at, post.created_at)
         FROM user_settings setting
         INNER JOIN users author ON author.id = setting.user_id
         INNER JOIN posts post ON post.user_id = author.id
         WHERE {INDEXABLE_AUTHOR} AND post.content_warning IS NULL
         ORDER BY post.created_at DESC, post.id LIMIT ?"
    )))
    .bind(now)
    .bind(SITEMAP_POSTS)
    .fetch_all(&pool)
    .await
    .map_err(internal)?;
    entries.extend(posts);
    Ok((
        [(
            header::CONTENT_TYPE,
            HeaderValue::from_static("application/xml; charset=utf-8"),
        )],
        render_sitemap(&entries),
    )
        .into_response())
}

#[derive(Debug, Deserialize)]
pub struct SearchIndexing {
    search_indexing: bool,
}

pub async fn get_search_indexing(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    let enabled: Option<bool> =
        query_scalar("SELECT search_indexing FROM user_settings WHERE user_id = ?")
            .bind(&user_id)
            .fetch_optional(&pool)
            .await
            .map_err(internal)?;
    Ok(Json(json!({ "search_indexing": enabled.unwrap_or(false) })))
}

pub async fn update_search_indexing(
    State(pool): State<MySqlPool>,
    headers: HeaderMap,
    Json(payload): Json<SearchIndexing>,
) -> Result<Json<Value>, StatusCode> {
    let user_id = get_current_user(&pool, &headers).await?;
    query(
        "INSERT INTO user_settings (user_id, search_indexing, updated_at) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE search_indexing = VALUES(search_indexing), updated_at = VALUES(updated_at)",
    )
    .bind(&user_id)
    .bind(payload.search_indexing)
    .bind(Utc::now())
    .execute(&pool)
    .await
    .map_err(internal)?;
    Ok(Json(json!({ "search_indexing": payload.search_indexing })))
}

#[cfg(test)]
mod tests {
    use super::{
        absolute_post_image, condensed_text, render_post_shell, render_profile_shell,
        render_sitemap, render_unavailable_shell, safe_avatar_path, DEFAULT_SOCIAL_IMAGE, ROOT_END,
        ROOT_START,
    };
    use crate::models::{PostWithUser, ProfileDetail, UserProfile};
    use chrono::{TimeZone, Utc};

    fn shell() -> String {
        format!(
            r#"<!doctype html><html><head>
<meta name="description" content="default"><meta name="robots" content="index">
<meta property="og:type" content="website"><meta property="og:url" content="default">
<meta property="og:title" content="default"><meta property="og:description" content="default">
<meta property="og:image" content="default"><meta property="og:image:secure_url" content="default">
<meta property="og:image:alt" content="default"><meta name="twitter:title" content="default">
<meta name="twitter:description" content="default"><meta name="twitter:image" content="default">
<meta name="twitter:image:alt" content="default"><link rel="canonical" href="default">
<link rel="alternate" hreflang="ro-RO" href="default"><link rel="alternate" hreflang="x-default" href="default">
<title>Default</title><script id="page-structured-data" type="application/ld+json">{{}}</script></head>
<body>{ROOT_START}<div id="root"></div>{ROOT_END}<script src="/assets/app.js"></script></body></html>"#
        )
    }

    fn post(content: &str, image_url: Option<&str>) -> PostWithUser {
        PostWithUser {
            id: "01234567-89ab-4def-8123-456789abcdef".to_owned(),
            content: content.to_owned(),
            image_url: image_url.map(str::to_owned),
            image_alt: None,
            content_warning: None,
            likes_count: 4,
            comments_count: 2,
            created_at: Utc.with_ymd_and_hms(2026, 11, 2, 10, 30, 0).unwrap(),
            user: UserProfile {
                id: "fedcba98-7654-4321-8123-fedcba987654".to_owned(),
                username: "alice".to_owned(),
                display_name: None,
                bio: None,
                avatar_url: None,
                posts_count: 1,
                created_at: Utc.with_ymd_and_hms(2026, 10, 1, 8, 0, 0).unwrap(),
            },
            edited_at: None,
            my_reaction: None,
            reactions: vec![],
            poll: None,
            quoted: None,
            quote_unavailable: false,
            is_liked: false,
            is_saved: false,
            is_pinned: false,
        }
    }

    fn profile(bio: Option<&str>, is_private: bool) -> ProfileDetail {
        ProfileDetail {
            id: "fedcba98-7654-4321-8123-fedcba987654".to_owned(),
            username: "alice".to_owned(),
            display_name: None,
            pronouns: None,
            location: None,
            website_url: None,
            bio: bio.map(str::to_owned),
            avatar_url: Some("/uploads/avatars/alice.webp".to_owned()),
            posts_count: 3,
            followers_count: 4,
            following_count: 5,
            is_following: false,
            follow_request_pending: false,
            is_blocked: false,
            is_muted: false,
            is_private,
            can_view_content: !is_private,
            can_message: false,
            pending_follow_requests_count: 0,
            created_at: Utc.with_ymd_and_hms(2026, 10, 1, 8, 0, 0).unwrap(),
        }
    }

    #[test]
    fn post_shell_is_noindex_and_preserves_runtime_assets() {
        let rendered = render_post_shell(
            &shell(),
            &post(
                "O postare pentru distribuire",
                Some("/uploads/posts/example.webp"),
            ),
            false,
        )
        .unwrap();

        assert!(rendered.contains("noindex, nofollow, noarchive"));
        assert!(
            rendered.contains("https://media.micutu.com/post/01234567-89ab-4def-8123-456789abcdef")
        );
        assert!(rendered.contains("https://media.micutu.com/uploads/posts/example.webp"));
        assert!(rendered.contains("<script src=\"/assets/app.js\"></script>"));
        assert!(rendered.contains("Postare de alice"));
    }

    #[test]
    fn only_a_consented_page_asks_to_be_indexed() {
        let consented = render_post_shell(&shell(), &post("Salut", None), true).unwrap();
        assert!(consented.contains("index, follow, max-image-preview:large"));
        assert!(!consented.contains("noindex"));
        let consented = render_profile_shell(&shell(), &profile(None, false), true).unwrap();
        assert!(!consented.contains("noindex"));
    }

    #[test]
    fn unavailable_page_keeps_the_application_and_is_never_indexed() {
        let rendered = render_unavailable_shell(&shell()).unwrap();
        assert!(rendered.contains("noindex, nofollow, noarchive"));
        assert!(rendered.contains("<script src=\"/assets/app.js\"></script>"));
        assert!(rendered.contains("Conținut indisponibil"));
    }

    #[test]
    fn sitemap_lists_absolute_escaped_addresses() {
        let xml = render_sitemap(&[(
            "/post/a&b".to_owned(),
            Utc.with_ymd_and_hms(2026, 12, 1, 8, 0, 0).unwrap(),
        )]);
        assert!(xml.contains("<loc>https://media.micutu.com/post/a&amp;b</loc><lastmod>2026-12-01T08:00:00Z</lastmod>"));
        assert!(xml.ends_with("</urlset>\n"));
    }

    #[test]
    fn post_shell_escapes_user_content_in_html_and_json() {
        let rendered = render_post_shell(
            &shell(),
            &post("</script><img src=x onerror=alert(1)>", None),
            false,
        )
        .unwrap();

        assert!(!rendered.contains("</script><img"));
        assert!(rendered.contains("&lt;/script&gt;&lt;img"));
        assert!(rendered.contains("\\u003c/script\\u003e\\u003cimg"));
    }

    #[test]
    fn image_description_is_escaped_in_attributes_and_social_metadata() {
        let mut sample = post("Un gând", Some("/uploads/posts/example.webp"));
        sample.image_alt = Some("Cadru cu \"cărți\" & <detalii>".to_owned());
        let rendered = render_post_shell(&shell(), &sample, false).unwrap();
        assert!(rendered.contains("alt=\"Cadru cu &quot;cărți&quot; &amp; &lt;detalii&gt;\""));
        assert!(rendered.contains("content=\"Cadru cu &quot;cărți&quot; &amp; &lt;detalii&gt;\""));
        assert!(!rendered.contains("<detalii>"));
    }

    #[test]
    fn social_copy_and_media_paths_are_bounded() {
        assert_eq!(condensed_text("  salut   lume  ", 20), "salut lume");
        assert_eq!(condensed_text("abcdef", 4), "abc…");
        assert!(absolute_post_image(Some("/uploads/posts/safe-file.webp")).is_some());
        assert!(absolute_post_image(Some("https://attacker.example/image.png")).is_none());
        assert!(absolute_post_image(Some("/uploads/posts/../secret")).is_none());
        assert!(safe_avatar_path(Some("/uploads/avatars/safe.webp")).is_some());
        assert!(safe_avatar_path(Some("https://attacker.example/avatar.png")).is_none());
        assert!(safe_avatar_path(Some("/uploads/avatars/../secret")).is_none());
    }

    #[test]
    fn public_profile_details_escape_text_and_validate_links_again() {
        let mut person = profile(Some("Bio"), true);
        person.display_name = Some("<script>alert(1)</script>".into());
        person.pronouns = Some("ea/ei & altele".into());
        person.location = Some("<img src=x onerror=alert(1)>".into());
        person.website_url = Some("javascript:alert(1)".into());
        let html = render_profile_shell(&shell(), &person, false).unwrap();
        assert!(html.contains("&lt;script&gt;"));
        assert!(html.contains("ea/ei &amp; altele"));
        assert!(!html.contains("<img src=x"));
        assert!(!html.contains("href=\"javascript:"));
        person.website_url = Some("https://example.com/?a=1&b=2".into());
        let html = render_profile_shell(&shell(), &person, false).unwrap();
        assert!(html.contains("https://example.com/?a=1&amp;b=2"));
        assert!(html.contains("rel=\"noopener noreferrer nofollow ugc\""));
    }

    #[test]
    fn warned_post_metadata_uses_generic_preview_and_native_disclosure() {
        let mut sample = post(
            "Text sensibil care nu intră în metadate",
            Some("/uploads/posts/post_test.webp"),
        );
        sample.content_warning = Some("Violență & <detalii>".into());
        sample.image_alt = Some("Descriere sensibilă".into());
        let html = render_post_shell(&shell(), &sample, false).unwrap();
        assert!(html.contains(
            "<details class=\"post-warning\"><summary>Avertisment: Violență &amp; &lt;detalii&gt;"
        ));
        let metadata = html.split("<!--media-app-root-start-->").next().unwrap();
        assert!(!metadata.contains("Text sensibil"));
        assert!(!metadata.contains("Descriere sensibilă"));
        assert!(!metadata.contains("post_test.webp"));
        assert!(metadata.contains(DEFAULT_SOCIAL_IMAGE));
    }

    #[test]
    fn profile_shell_is_noindex_and_uses_generic_social_image() {
        let rendered =
            render_profile_shell(&shell(), &profile(Some("Salut din profil"), false), false)
                .unwrap();

        assert!(rendered.contains("noindex, nofollow, noarchive"));
        assert!(rendered
            .contains("https://media.micutu.com/profile/fedcba98-7654-4321-8123-fedcba987654"));
        assert!(rendered.contains(DEFAULT_SOCIAL_IMAGE));
        assert!(!rendered.contains("https://media.micutu.com/uploads/avatars/alice.webp"));
        assert!(rendered.contains("src=\"/uploads/avatars/alice.webp\""));
        assert!(rendered.contains("<script src=\"/assets/app.js\"></script>"));
    }

    #[test]
    fn profile_shell_escapes_bio_and_marks_private_accounts() {
        let rendered = render_profile_shell(
            &shell(),
            &profile(Some("</script><img src=x onerror=alert(1)>"), true),
            false,
        )
        .unwrap();

        assert!(!rendered.contains("</script><img"));
        assert!(rendered.contains("&lt;/script&gt;&lt;img"));
        assert!(rendered.contains("\\u003c/script\\u003e\\u003cimg"));
        assert!(rendered.contains("Postările acestui cont sunt vizibile numai"));
    }
}
