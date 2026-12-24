import { createSignal, For, onMount, Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { fullDate } from '../utils/dates';
import { errorText } from '../utils/errors';
import { reasonLabel, targetLabel } from '../utils/reports';
import { EmptyState, FeedSkeleton } from './Feed';

const STATUS = { pending: 'Contestație în analiză', accepted: 'Contestație admisă', rejected: 'Contestație respinsă' };
const measures = (notice) => [
  notice.content_removed && 'Conținutul a fost eliminat',
  notice.suspended_until && `Cont restricționat până la ${fullDate(notice.suspended_until)}`,
].filter(Boolean).join('. ') || 'Avertisment';

function Notice(props) {
  const [open, setOpen] = createSignal(false);
  const [text, setText] = createSignal('');
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');
  const submit = async (event) => {
    event.preventDefault();
    if (pending() || !text().trim()) return;
    setPending(true);
    setError('');
    try {
      await api.appealNotice(props.notice.id, text().trim());
      props.onAppealed(text().trim());
    } catch (requestError) {
      setError(errorText(requestError, 'Contestația nu a putut fi trimisă.', { 409: 'Ai contestat deja această decizie.' }));
    } finally {
      setPending(false);
    }
  };
  return (
    <article class="surface notice-card">
      <p class="safety-card-kicker">{targetLabel(props.notice.target_type)} · {reasonLabel(props.notice.reason)}</p>
      <h2>{measures(props.notice)}</h2>
      <p>{props.notice.message}</p>
      <Show when={props.notice.excerpt}><blockquote>{props.notice.excerpt}</blockquote></Show>
      <time datetime={props.notice.created_at}>{fullDate(props.notice.created_at)}</time>
      <Show when={props.notice.appeal_status} fallback={
        <Show when={open()} fallback={<button type="button" class="btn btn-secondary" onClick={() => setOpen(true)}>Contestă decizia</button>}>
          <form class="report-form" onSubmit={submit}>
            <div>
              <label class="field-label" for={`appeal-${props.notice.id}`}>De ce crezi că decizia este greșită?</label>
              <textarea id={`appeal-${props.notice.id}`} class="textarea" rows="4" maxlength="1000" value={text()} disabled={pending()} onInput={(event) => setText(event.currentTarget.value)} required />
              <p class="password-hint">O singură contestație pentru fiecare decizie. O analizează altă persoană decât cea care a decis.</p>
            </div>
            <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
            <div class="report-dialog-actions">
              <button type="button" class="btn btn-secondary" onClick={() => setOpen(false)} disabled={pending()}>Anulează</button>
              <button type="submit" class="btn btn-primary" disabled={pending() || !text().trim()}>{pending() ? 'Se trimite…' : 'Trimite contestația'}</button>
            </div>
          </form>
        </Show>
      }>
        <div class="notice-appeal"><strong>{STATUS[props.notice.appeal_status]}</strong><p>{props.notice.appeal_text}</p><Show when={props.notice.appeal_note}><p>Răspuns: {props.notice.appeal_note}</p></Show></div>
      </Show>
    </article>
  );
}

export default function ModerationNotices() {
  const auth = useAuth();
  const [notices, setNotices] = createSignal(null);
  const [error, setError] = createSignal('');
  const load = async () => {
    setError('');
    try {
      setNotices(await api.getNotices());
      // Reading marks them as seen, which clears the banner.
      void auth.refresh();
    } catch (requestError) {
      setError(errorText(requestError, 'Deciziile nu au putut fi încărcate.'));
    }
  };
  onMount(load);
  const appealed = (id, text) => setNotices((current) => current.map((notice) => (notice.id === id ? { ...notice, appeal_status: 'pending', appeal_text: text } : notice)));
  return (
    <Show when={!error()} fallback={<p class="alert alert-error" role="alert">{error()} <button type="button" class="text-link" onClick={load}>Reîncearcă</button></p>}>
      <Show when={notices()} fallback={<FeedSkeleton label="Se încarcă deciziile" />}>
        <Show when={notices().length} fallback={<EmptyState icon="check" title="Nicio decizie" text="Dacă echipa de moderare ia o măsură privind contul tău, vezi motivul aici și o poți contesta." />}>
          <div class="safety-list"><For each={notices()}>{(notice) => <Notice notice={notice} onAppealed={(text) => appealed(notice.id, text)} />}</For></div>
        </Show>
      </Show>
    </Show>
  );
}
