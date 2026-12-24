import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import { A } from '@solidjs/router';
import Icon from './Icon';

/** Button menu. `items`: `{ label, icon, href | onSelect, danger, when }`. */
export default function Menu(props) {
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  let trigger;
  let panel;
  const items = () => props.items.filter((item) => item.when !== false);
  const entries = () => [...panel.querySelectorAll('[role="menuitem"]')];

  const close = (restoreFocus = true) => {
    if (!open()) return;
    setOpen(false);
    document.removeEventListener('pointerdown', outside, true);
    if (restoreFocus) trigger?.focus({ preventScroll: true });
  };
  const outside = (event) => {
    if (!panel?.contains(event.target) && !trigger?.contains(event.target)) close(false);
  };
  const show = () => {
    setOpen(true);
    document.addEventListener('pointerdown', outside, true);
    window.requestAnimationFrame(() => { if (open()) entries()[0]?.focus({ preventScroll: true }); });
  };
  onCleanup(() => document.removeEventListener('pointerdown', outside, true));

  const move = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === 'Tab') { close(false); return; }
    const step = { ArrowDown: 1, ArrowUp: -1, Home: 'first', End: 'last' }[event.key];
    if (!step) return;
    event.preventDefault();
    const list = entries();
    const index = list.indexOf(document.activeElement);
    const next = step === 'first' ? 0 : step === 'last' ? list.length - 1 : (index + step + list.length) % list.length;
    list[next]?.focus();
  };

  return (
    <div class={`menu ${props.class || ''}`}>
      <button ref={trigger} type="button" class={props.triggerClass || 'icon-button'} aria-haspopup="menu" aria-expanded={open()} aria-controls={open() ? id : undefined}
        aria-label={props.label} title={props.title || props.label} onClick={() => (open() ? close() : show())}>
        {props.children || <Icon name="more" />}
      </button>
      <Show when={open()}>
        <div ref={panel} id={id} class="menu-panel" role="menu" aria-label={props.label} onKeyDown={move}>
          <For each={items()}>{(item) => {
            const content = <><Icon name={item.icon} size={18} /><span>{item.label}</span></>;
            return item.href
              ? <A role="menuitem" tabindex="-1" href={item.href} onClick={() => close(false)}>{content}</A>
              : <button type="button" role="menuitem" tabindex="-1" class={item.danger ? 'is-danger' : ''} onClick={() => { close(); item.onSelect(); }}>{content}</button>;
          }}</For>
        </div>
      </Show>
    </div>
  );
}
