import { createSignal, For, Show } from 'solid-js';
import { api } from '../../api';
import { errorText } from '../../utils/errors';
import { countLabel } from '../../utils/people';
import { fullDate } from '../../utils/dates';
import Icon from '../Icon';

function remaining(endsAt) {
  const minutes = Math.max(1, Math.ceil((new Date(endsAt).getTime() - Date.now()) / 60_000));
  if (minutes < 60) return `încă ${countLabel(minutes, 'minut', 'minute')}`;
  if (minutes < 48 * 60) return `încă ${countLabel(Math.round(minutes / 60), 'oră', 'ore')}`;
  return `încă ${countLabel(Math.round(minutes / 1440), 'zi', 'zile')}`;
}

export default function Poll(props) {
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');
  const showsResults = () => props.poll.options.every((option) => option.votes !== null);
  const share = (option) => props.poll.total_votes ? Math.round((option.votes / props.poll.total_votes) * 100) : 0;

  const vote = async (position) => {
    if (pending() || !props.requireAuthentication()) return;
    setPending(true);
    setError('');
    try {
      props.onChange(await api.votePoll(props.postId, position));
    } catch (requestError) {
      setError(errorText(requestError, 'Votul nu a putut fi trimis. Încearcă din nou.', {
        403: 'Nu poți vota în acest sondaj.',
        404: 'Sondajul nu mai este disponibil.',
        409: 'Ai votat deja. Reîncarcă pagina pentru rezultate.',
        410: 'Sondajul s-a încheiat.',
      }));
    } finally {
      setPending(false);
    }
  };

  return (
    <div class="poll" role="group" aria-label="Sondaj">
      <For each={props.poll.options}>{(option) => (
        <Show when={showsResults()} fallback={
          <button type="button" class="poll-option" disabled={pending()} onClick={() => vote(option.position)}>{option.label}</button>
        }>
          <div class={`poll-result ${props.poll.my_vote === option.position ? 'is-mine' : ''}`}>
            <span class="poll-bar" style={{ width: `${share(option)}%` }} />
            <span class="poll-label">{option.label}<Show when={props.poll.my_vote === option.position}><Icon name="check" size={15} /><span class="sr-only"> (votul tău)</span></Show></span>
            <strong>{share(option)}%</strong>
          </div>
        </Show>
      )}</For>
      <p class="poll-meta">
        {countLabel(props.poll.total_votes, 'vot', 'voturi')} · <time datetime={props.poll.ends_at} title={fullDate(props.poll.ends_at)}>{props.poll.is_closed ? 'încheiat' : remaining(props.poll.ends_at)}</time>
        <Show when={!showsResults()}> · rezultatele apar după vot</Show>
      </p>
      <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    </div>
  );
}
