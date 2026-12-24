import { Show } from 'solid-js';
import { avatarHue } from '../utils/people';
import { getImageUrl } from '../utils/urls';

export default function Avatar(props) {
  return (
    <Show
      when={props.user?.avatar_url}
      fallback={
        <span class={`avatar-fallback ${props.class || ''}`} style={{ '--avatar-hue': avatarHue(props.user?.username) }} aria-hidden="true">
          {(props.user?.username || '?').charAt(0).toUpperCase()}
        </span>
      }
    >
      <img class={`avatar ${props.class || ''}`} src={getImageUrl(props.user.avatar_url)} alt={props.alt || ''} loading="lazy" decoding="async" />
    </Show>
  );
}
