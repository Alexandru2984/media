import { A } from '@solidjs/router';
import { Show } from 'solid-js';
import { displayName } from '../../utils/people';
import { formatDate } from '../../utils/dates';
import { getImageUrl, postPath } from '../../utils/urls';
import Avatar from '../Avatar';
import PostText from '../PostText';

// The API sends the author inline; the quote editor passes a complete post.
function Body(props) {
  const author = () => props.post.user || props.post;
  return (
    <>
      <span class="quoted-head"><Avatar user={author()} /><strong>{displayName(author())}</strong><span>@{author().username} · {formatDate(props.post.created_at)}</span></span>
      <Show when={!props.post.content_warning} fallback={<span class="quoted-text">Avertisment: {props.post.content_warning}</span>}>
        <span class="quoted-text"><PostText text={props.post.content} preview /></span>
        <Show when={props.post.image_url}><img class="quoted-image" src={getImageUrl(props.post.image_url)} alt={props.post.image_alt || `Imagine publicată de ${author().username}`} loading="lazy" decoding="async" /></Show>
      </Show>
    </>
  );
}

export default function QuotedPost(props) {
  return (
    <Show when={props.post} fallback={<p class="quoted-post is-missing">Postarea citată nu mai este disponibilă.</p>}>
      <Show when={!props.preview} fallback={<div class="quoted-post"><Body post={props.post} /></div>}>
        <A class="quoted-post" href={postPath(props.post.id)}><Body post={props.post} /></A>
      </Show>
    </Show>
  );
}
