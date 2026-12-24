import { createSignal, For, onCleanup, Show } from 'solid-js';
import { REACTIONS } from '../../utils/reactions';
import Icon from '../Icon';

export default function ReactionPicker(props) {
  const [open, setOpen] = createSignal(false);
  let root;
  let trigger;
  const outside = (event) => { if (!root.contains(event.target)) close(false); };
  const close = (restoreFocus = true) => {
    setOpen(false);
    document.removeEventListener('pointerdown', outside, true);
    if (restoreFocus) trigger.focus({ preventScroll: true });
  };
  const toggle = () => {
    if (open()) { close(); return; }
    if (!props.requireAuthentication()) return;
    setOpen(true);
    document.addEventListener('pointerdown', outside, true);
    window.requestAnimationFrame(() => root?.querySelector('.reaction-panel button')?.focus({ preventScroll: true }));
  };
  onCleanup(() => document.removeEventListener('pointerdown', outside, true));

  return (
    <div ref={root} class="reaction-picker" onKeyDown={(event) => { if (open() && event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      <button ref={trigger} type="button" class="post-action" aria-label="Alege o reacție" title="Alege o reacție" aria-expanded={open()} disabled={props.disabled} onClick={toggle}>
        <Icon name="smile" />
      </button>
      <Show when={open()}>
        <div class="reaction-panel" role="group" aria-label="Reacții">
          <For each={REACTIONS}>{(reaction) => (
            <button type="button" aria-label={reaction.label} title={reaction.label} aria-pressed={props.value === reaction.id}
              onClick={() => { close(); props.onSelect(props.value === reaction.id ? null : reaction.id); }}>{reaction.emoji}</button>
          )}</For>
        </div>
      </Show>
    </div>
  );
}
