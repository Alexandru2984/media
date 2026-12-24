import { A } from '@solidjs/router';
import { For, Match, Switch } from 'solid-js';
import { tokenizePostText } from '../utils/postText';
import { userPath, withQuery } from '../utils/urls';

export default function PostText(props) {
  return <For each={tokenizePostText(props.text)}>{(token) => (
    <Switch fallback={token.text}>
      <Match when={props.preview && (token.query || token.username || token.href)}><span class="post-hashtag">{token.text}</span></Match>
      <Match when={token.query}><A class="post-hashtag" href={withQuery('/search', { q: token.query, type: 'posts' })}>{token.text}</A></Match>
      <Match when={token.username}><A class="post-hashtag" href={userPath(token.username)}>{token.text}</A></Match>
      <Match when={token.href}><a class="post-hashtag" href={token.href} target="_blank" rel="noopener noreferrer nofollow ugc">{token.text}</a></Match>
    </Switch>
  )}</For>;
}
