import { A } from '@solidjs/router';
import { createResource, createSignal, For, Show } from 'solid-js';
import { api } from '../api';
import { errorText } from '../utils/errors';
import { countLabel, displayName } from '../utils/people';
import { profilePath, withQuery } from '../utils/urls';
import Avatar from './Avatar';
import Icon from './Icon';

// These panels are optional: a failure leaves them out instead of breaking the page.
const orEmpty = (request) => request.catch(() => []);

export function TrendingTags(props) {
  const [tags] = createResource(() => orEmpty(api.getTrendingTags()));
  return (
    <Show when={!tags.loading && tags()?.length}>
      <section class={`surface sidebar-card ${props.class || ''}`} aria-labelledby="trending-title">
        <h2 class="sidebar-title" id="trending-title">Subiecte active</h2>
        <ul class="trend-list">
          <For each={tags().slice(0, props.limit || 6)}>{(item) => (
            <li><A href={withQuery('/search', { q: `#${item.tag}`, type: 'posts' })}><strong>#{item.tag}</strong><span>{countLabel(item.posts_count, 'postare', 'postări')}</span></A></li>
          )}</For>
        </ul>
      </section>
    </Show>
  );
}

function Suggestion(props) {
  const [state, setState] = createSignal('');
  const [error, setError] = createSignal('');
  const follow = async () => {
    setState('pending');
    setError('');
    try {
      const result = await api.followUser(props.person.id);
      setState(result.request_pending ? 'requested' : 'following');
    } catch (requestError) {
      setState('');
      setError(errorText(requestError, 'Nu a reușit. Încearcă din nou.', { 403: 'Nu poți urmări acest cont acum.' }));
    }
  };
  const reason = () => props.person.mutual_count > 0
    ? countLabel(props.person.mutual_count, 'conexiune comună', 'conexiuni comune')
    : countLabel(props.person.followers_count, 'urmăritor', 'urmăritori');
  const label = () => ({ following: 'Urmărești', requested: 'Cerere trimisă', pending: 'Se trimite…' })[state()] || 'Urmărește';
  return (
    <li class="suggestion">
      <A href={profilePath(props.person.id)}><Avatar user={props.person} /><span><strong>{displayName(props.person)}</strong><small>{error() || reason()}</small></span></A>
      <button type="button" class={`btn btn-small ${state() ? 'btn-secondary' : 'btn-primary'}`} disabled={Boolean(state())} onClick={follow} aria-label={`${label()}: ${displayName(props.person)}`} title={label()}>
        <Icon name={state() && state() !== 'pending' ? 'check' : 'plus'} size={16} /><span>{label()}</span>
      </button>
    </li>
  );
}

export function SuggestedPeople(props) {
  const [people] = createResource(() => orEmpty(api.getSuggestions()));
  return (
    <Show when={!people.loading && people()?.length}>
      <section class={`surface sidebar-card ${props.class || ''}`} aria-labelledby="suggestions-title">
        <h2 class="sidebar-title" id="suggestions-title">Oameni de urmărit</h2>
        <ul class="suggestion-list"><For each={people().slice(0, props.limit || 4)}>{(person) => <Suggestion person={person} />}</For></ul>
      </section>
    </Show>
  );
}
