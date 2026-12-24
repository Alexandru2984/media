import { For, Show } from 'solid-js';
import { MAXIMUM_POLL_OPTIONS, POLL_DURATIONS, POLL_LABEL_LIMIT } from '../../utils/polls';
import Icon from '../Icon';

export default function PollFields(props) {
  const change = (index, value) => props.onChange({ ...props.poll, options: props.poll.options.map((option, position) => position === index ? value : option) });
  return (
    <fieldset class="poll-fields" disabled={props.disabled}>
      <legend>Sondaj</legend>
      <For each={props.poll.options.map((_, index) => index)}>{(index) => (
        <div class="poll-field">
          <input class="input" value={props.poll.options[index]} maxlength={POLL_LABEL_LIMIT} aria-label={`Opțiunea ${index + 1}`} placeholder={`Opțiunea ${index + 1}`} onInput={(event) => change(index, event.currentTarget.value)} />
          <Show when={props.poll.options.length > 2}>
            <button type="button" class="icon-button" aria-label={`Elimină opțiunea ${index + 1}`} onClick={() => props.onChange({ ...props.poll, options: props.poll.options.filter((_, position) => position !== index) })}><Icon name="close" size={17} /></button>
          </Show>
        </div>
      )}</For>
      <div class="poll-field-actions">
        <Show when={props.poll.options.length < MAXIMUM_POLL_OPTIONS}><button type="button" class="text-link" onClick={() => props.onChange({ ...props.poll, options: [...props.poll.options, ''] })}>Adaugă o opțiune</button></Show>
        <label>Durată <select value={props.poll.hours} onChange={(event) => props.onChange({ ...props.poll, hours: Number(event.currentTarget.value) })}>
          <For each={POLL_DURATIONS}>{([hours, label]) => <option value={hours}>{label}</option>}</For>
        </select></label>
        <button type="button" class="text-link is-danger" onClick={() => props.onChange(null)}>Renunță la sondaj</button>
      </div>
      <p class="field-hint">Voturile sunt anonime și nu pot fi schimbate. Sondajul nu se poate modifica după publicare.</p>
    </fieldset>
  );
}
