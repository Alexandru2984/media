import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { api } from '../api';
import { displayName } from '../utils/people';
import { mentionAtCaret } from '../utils/postText';
import Avatar from './Avatar';

/** Growing text field that completes `@username` from accounts the viewer may see. */
export default function MentionField(props) {
  const listId = createUniqueId();
  const [people, setPeople] = createSignal([]);
  const [active, setActive] = createSignal(0);
  let field;
  let timer;
  let controller;
  let token;

  const dismiss = () => {
    window.clearTimeout(timer);
    controller?.abort();
    token = undefined;
    setPeople([]);
  };
  onCleanup(dismiss);

  const suggest = () => {
    const found = mentionAtCaret(field.value, field.selectionStart);
    window.clearTimeout(timer);
    controller?.abort();
    token = found;
    if (!found) { setPeople([]); return; }
    timer = window.setTimeout(async () => {
      controller = new AbortController();
      try {
        const matches = await api.lookupUsers(found.query, { signal: controller.signal });
        if (token !== found) return;
        setActive(0);
        setPeople(matches);
      } catch {
        if (token === found) setPeople([]);
      }
    }, 160);
  };

  const choose = (person) => {
    if (!token) return;
    const end = field.selectionStart;
    const value = `${field.value.slice(0, token.start)}@${person.username} ${field.value.slice(end).replace(/^ /, '')}`;
    const caret = token.start + person.username.length + 2;
    dismiss();
    field.value = value;
    props.onInput(value);
    field.focus({ preventScroll: true });
    field.setSelectionRange(caret, caret);
  };

  const keyDown = (event) => {
    if (people().length && !event.isComposing) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        setActive((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + people().length) % people().length);
        return;
      }
      if ((event.key === 'Enter' || event.key === 'Tab') && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        choose(people()[active()]);
        return;
      }
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(); return; }
    }
    props.onKeyDown?.(event);
  };

  return (
    <div class="mention-field">
      <textarea
        ref={(element) => { field = element; props.ref?.(element); }}
        id={props.id}
        class={props.class || 'textarea'}
        rows={props.rows || 1}
        value={props.value}
        disabled={props.disabled}
        placeholder={props.placeholder}
        aria-label={props.label}
        aria-describedby={props.describedBy}
        aria-keyshortcuts={props.shortcuts}
        aria-autocomplete="list"
        aria-controls={people().length ? listId : undefined}
        aria-activedescendant={people().length ? `${listId}-${active()}` : undefined}
        onInput={(event) => { props.onInput(event.currentTarget.value); suggest(); }}
        onKeyDown={keyDown}
        onFocus={() => props.onFocus?.()}
        onClick={suggest}
        onBlur={dismiss}
      />
      <Show when={people().length}>
        <ul id={listId} class="mention-list" role="listbox" aria-label="Persoane">
          <For each={people()}>{(person, index) => (
            <li id={`${listId}-${index()}`} role="option" aria-selected={index() === active()} class={index() === active() ? 'is-active' : ''}
              onPointerDown={(event) => { event.preventDefault(); choose(person); }}>
              <Avatar user={person} />
              <span><strong>{displayName(person)}</strong><small>@{person.username}</small></span>
            </li>
          )}</For>
        </ul>
      </Show>
    </div>
  );
}
