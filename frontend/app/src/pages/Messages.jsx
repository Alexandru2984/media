import { A, useNavigate, useParams } from '@solidjs/router';
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import Avatar from '../components/Avatar';
import { EmptyState } from '../components/Feed';
import Icon from '../components/Icon';
import Modal from '../components/Modal';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import PostText from '../components/PostText';
import { onLive, refreshUnread } from '../LiveUpdates';
import { clockTime, dayLabel, formatDate, fullDate } from '../utils/dates';
import { errorText } from '../utils/errors';
import { appendMessages, mergeLatest } from '../utils/messages';
import { countLabel, displayName } from '../utils/people';
import { loginPath, messagePath, profilePath } from '../utils/urls';
import './Messages.css';

const PAGE_SIZE = 50;
const MAXIMUM_CHARACTERS = 2000;

function PeoplePicker(props) {
  const [query, setQuery] = createSignal('');
  const [people, setPeople] = createSignal([]);
  const [status, setStatus] = createSignal('');
  let timer;
  let version = 0;
  onCleanup(() => { version += 1; window.clearTimeout(timer); });
  const search = (value) => {
    setQuery(value);
    window.clearTimeout(timer);
    const current = ++version;
    const term = value.trim().replace(/^@/, '');
    if (!term) { setPeople([]); setStatus(''); return; }
    timer = window.setTimeout(async () => {
      try {
        const matches = (await api.lookupUsers(term)).filter((person) => person.id !== props.viewer);
        if (current !== version) return;
        setPeople(matches);
        setStatus(matches.length ? '' : 'Nu am găsit pe nimeni cu acest nume.');
      } catch (requestError) {
        if (current === version) setStatus(errorText(requestError, 'Căutarea nu a reușit.'));
      }
    }, 200);
  };
  return (
    <Modal open onClose={props.onClose} label="Mesaj nou">
      <div class="report-dialog-head"><h2>Mesaj nou</h2><button type="button" class="icon-button" onClick={() => props.onClose()} aria-label="Închide"><Icon name="close" /></button></div>
      <input class="input" type="search" autofocus autocomplete="off" value={query()} onInput={(event) => search(event.currentTarget.value)} placeholder="Caută după nume" aria-label="Caută o persoană" />
      <p class="field-hint" role="status">{status()}</p>
      <ul class="people-picker"><For each={people()}>{(person) => (
        <li><A href={messagePath(person.id)} onClick={() => props.onClose()}><Avatar user={person} /><span><strong>{displayName(person)}</strong><small>@{person.username}</small></span></A></li>
      )}</For></ul>
    </Modal>
  );
}

function Thread(props) {
  const auth = useAuth();
  const [peer, setPeer] = createSignal(null);
  const [messages, setMessages] = createSignal([]);
  const [status, setStatus] = createSignal('loading');
  const [error, setError] = createSignal('');
  const [hasOlder, setHasOlder] = createSignal(false);
  const [loadingOlder, setLoadingOlder] = createSignal(false);
  const [text, setText] = createSignal('');
  const [sending, setSending] = createSignal(false);
  let version = 0;
  let scroller;
  let field;
  onCleanup(() => { version += 1; });
  const viewer = () => auth.user()?.id;
  const nearEnd = () => !scroller || scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 120;
  const toEnd = () => window.requestAnimationFrame(() => { if (scroller) scroller.scrollTop = scroller.scrollHeight; });

  const load = async () => {
    const current = ++version;
    setStatus('loading');
    setError('');
    setMessages([]);
    setPeer(null);
    try {
      const [profile, page] = await Promise.all([api.getProfile(props.userId), api.getMessages(props.userId, { limit: PAGE_SIZE })]);
      if (current !== version) return;
      setPeer(profile);
      setMessages(page);
      setHasOlder(page.length === PAGE_SIZE);
      setStatus('ready');
      toEnd();
      props.onChange();
    } catch (requestError) {
      if (current !== version) return;
      setStatus('error');
      setError(errorText(requestError, 'Conversația nu a putut fi încărcată.', { 400: 'Această conversație nu există.', 403: 'Conversația nu este disponibilă.', 404: 'Acest cont nu mai există.' }));
    }
  };
  createEffect(on(() => [props.userId, viewer()], () => { setText(''); void load(); }));

  // Reads the newest page again: it also carries read marks and removals.
  let catchingUp;
  const catchUp = () => {
    if (status() !== 'ready' || document.visibilityState === 'hidden') return undefined;
    catchingUp ||= readLatest(version).finally(() => { catchingUp = undefined; });
    return catchingUp;
  };
  const readLatest = async (current) => {
    try {
      const page = await api.getMessages(props.userId, { limit: PAGE_SIZE });
      if (current !== version) return;
      const follow = nearEnd();
      const grew = page.at(-1)?.id !== messages().at(-1)?.id;
      const merged = mergeLatest(messages(), page);
      setMessages(merged);
      if (merged.length === page.length) setHasOlder(page.length === PAGE_SIZE);
      if (follow && grew) toEnd();
      props.onChange();
    } catch {
      // The next hint or the periodic refresh tries again.
    }
  };
  onLive('messages', catchUp);

  const older = async () => {
    if (loadingOlder() || !hasOlder()) return;
    const current = version;
    setLoadingOlder(true);
    try {
      const page = await api.getMessages(props.userId, { limit: PAGE_SIZE, before: messages()[0]?.id });
      if (current !== version) return;
      const distance = scroller.scrollHeight - scroller.scrollTop;
      setMessages((existing) => appendMessages(page, existing));
      setHasOlder(page.length === PAGE_SIZE);
      window.requestAnimationFrame(() => { scroller.scrollTop = scroller.scrollHeight - distance; });
    } catch (requestError) {
      if (current === version) setError(errorText(requestError, 'Mesajele mai vechi nu au putut fi încărcate.'));
    } finally {
      setLoadingOlder(false);
    }
  };

  const length = () => [...text()].length;
  const send = async (event) => {
    event?.preventDefault();
    const content = text().trim();
    if (!content || length() > MAXIMUM_CHARACTERS || sending()) return;
    const current = version;
    setSending(true);
    setError('');
    try {
      const message = await api.sendMessage(props.userId, content);
      if (current !== version) return;
      setText('');
      // Anything received meanwhile is read first, so the order stays right.
      await catchUp();
      setMessages((existing) => appendMessages(existing, [message]));
      toEnd();
      props.onChange();
    } catch (requestError) {
      if (current === version) setError(errorText(requestError, 'Mesajul nu a putut fi trimis. Textul a rămas în câmp.', { 403: 'Această persoană nu primește mesaje de la tine.', 404: 'Acest cont nu mai există.' }));
    } finally {
      if (current === version) { setSending(false); field?.focus({ preventScroll: true }); }
    }
  };

  const remove = async (message) => {
    if (!window.confirm('Ștergi mesajul pentru amândoi?')) return;
    try {
      await api.deleteMessage(message.id);
      setMessages((existing) => existing.filter((item) => item.id !== message.id));
      props.onChange();
    } catch (requestError) {
      setError(errorText(requestError, 'Mesajul nu a putut fi șters.'));
    }
  };

  const startsDay = (index) => index === 0 || dayLabel(messages()[index - 1].created_at) !== dayLabel(messages()[index].created_at);
  const lastMine = () => messages().findLast((message) => message.sender_id === viewer());

  return (
    <section class="thread" aria-label={peer() ? `Conversație cu ${displayName(peer())}` : 'Conversație'}>
      <header class="thread-head">
        <A href="/mesaje" class="icon-button thread-back" aria-label="Înapoi la conversații"><Icon name="back" /></A>
        <Show when={peer()}><A href={profilePath(peer().id)} class="thread-peer"><Avatar user={peer()} /><span><strong>{displayName(peer())}</strong><small>@{peer().username}</small></span></A></Show>
      </header>
      <Show when={status() !== 'error'} fallback={<div class="thread-empty" role="alert"><p>{error()}</p><button type="button" class="btn btn-secondary" onClick={load}>Încearcă din nou</button></div>}>
        <div class="thread-messages" ref={scroller} role="log" aria-live="polite" aria-busy={status() === 'loading'} tabindex="0" onScroll={() => { if (scroller.scrollTop < 80) void older(); }}>
          <Show when={hasOlder()}><button type="button" class="comment-more" disabled={loadingOlder()} onClick={older}>{loadingOlder() ? 'Se încarcă…' : 'Mesaje mai vechi'}</button></Show>
          <Show when={status() === 'ready' && !messages().length}><p class="thread-empty">Scrie primul mesaj. Un salut e suficient.</p></Show>
          <For each={messages()}>{(message, index) => {
            const mine = message.sender_id === viewer();
            return (
              <>
                <Show when={startsDay(index())}><p class="thread-day">{dayLabel(message.created_at)}</p></Show>
                <div class={`bubble-row ${mine ? 'is-mine' : ''}`}>
                  <div class="bubble"><p><span class="sr-only">{mine ? 'Tu: ' : `${displayName(peer())}: `}</span><PostText text={message.content} /></p></div>
                  <span class="bubble-meta">
                    <time datetime={message.created_at} title={fullDate(message.created_at)}>{clockTime(message.created_at)}</time>
                    <Show when={mine}>
                      <Show when={lastMine()?.id === message.id && message.read}><span> · citit</span></Show>
                      <button type="button" class="bubble-delete" onClick={() => remove(message)}>Șterge</button>
                    </Show>
                  </span>
                </div>
              </>
            );
          }}</For>
        </div>
        <Show when={error()}><p class="inline-error thread-error" role="alert">{error()}</p></Show>
        <Show when={peer() && !peer().can_message} fallback={
          <form class="thread-form" onSubmit={send}>
            <textarea ref={field} class="textarea" rows="1" value={text()} disabled={status() !== 'ready' || sending()} aria-label="Scrie un mesaj" placeholder="Scrie un mesaj…"
              onInput={(event) => setText(event.currentTarget.value)}
              onKeyDown={(event) => {
                // Touch keyboards use Enter for new lines; a send button is right there.
                if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !window.matchMedia('(pointer: coarse)').matches) send(event);
              }} />
            <button type="submit" class="btn btn-primary" disabled={status() !== 'ready' || sending() || !text().trim() || length() > MAXIMUM_CHARACTERS} aria-label="Trimite mesajul"><Icon name="send" size={19} /></button>
            <Show when={length() > MAXIMUM_CHARACTERS - 200}><span class={`character-count ${length() > MAXIMUM_CHARACTERS ? 'is-over' : ''}`}>{length()}/{MAXIMUM_CHARACTERS}</span></Show>
          </form>
        }><p class="thread-closed">Această persoană nu primește mesaje de la tine.</p></Show>
      </Show>
    </section>
  );
}

export default function Messages() {
  const auth = useAuth();
  const navigate = useNavigate();
  const params = useParams();
  const [conversations, setConversations] = createSignal([]);
  const [status, setStatus] = createSignal('loading');
  const [error, setError] = createSignal('');
  const [picking, setPicking] = createSignal(false);
  let version = 0;
  onCleanup(() => { version += 1; });

  const load = async () => {
    const current = ++version;
    try {
      const data = await api.getConversations();
      if (current !== version) return;
      setConversations(data);
      setStatus('ready');
      setError('');
    } catch (requestError) {
      if (current !== version) return;
      setError(errorText(requestError, 'Conversațiile nu au putut fi încărcate.'));
      if (status() === 'loading') setStatus('error');
    }
  };
  onLive('messages', load);

  createEffect(on(() => [auth.loading(), auth.user()?.id], ([loading, viewer]) => {
    if (loading) return;
    if (!viewer) { navigate(loginPath(params.id ? messagePath(params.id) : '/mesaje'), { replace: true }); return; }
    setConversations([]);
    setStatus('loading');
    void load();
  }));

  return (
    <>
      <PageMeta title="Mesaje — Media" description="Conversațiile tale private pe Media." canonicalPath="/mesaje" noIndex />
      <Navbar />
      <Show when={auth.isAuthenticated()}>
        <main class={`messages-page app-container ${params.id ? 'has-thread' : ''}`}>
          <section class="surface conversation-list" aria-labelledby="messages-title">
            <header><h1 id="messages-title">Mesaje</h1><button type="button" class="btn btn-primary btn-small" onClick={() => setPicking(true)}><Icon name="plus" size={16} />Mesaj nou</button></header>
            <Show when={error()}><p class="inline-error" role="alert">{error()} <button type="button" class="text-link" onClick={load}>Reîncearcă</button></p></Show>
            <Show when={status() === 'loading'}><p class="comments-status" role="status">Se încarcă conversațiile…</p></Show>
            <Show when={status() === 'ready' && !conversations().length}><p class="comments-status">Nu ai conversații încă. Alege pe cineva și scrie-i.</p></Show>
            <ul><For each={conversations()}>{(conversation) => (
              <li><A href={messagePath(conversation.user.id)} class={`conversation ${params.id === conversation.user.id ? 'is-active' : ''} ${conversation.unread_count ? 'is-unread' : ''}`} aria-current={params.id === conversation.user.id ? 'page' : undefined}>
                <Avatar user={conversation.user} />
                <span class="conversation-copy">
                  <span><strong>{displayName(conversation.user)}</strong><time datetime={conversation.last_message_at}>{formatDate(conversation.last_message_at)}</time></span>
                  <span><small>{conversation.last_message_is_mine ? 'Tu: ' : ''}{conversation.last_message}</small><Show when={conversation.unread_count}><b class="nav-badge" aria-label={countLabel(conversation.unread_count, 'mesaj necitit', 'mesaje necitite')}>{conversation.unread_count}</b></Show></span>
                </span>
              </A></li>
            )}</For></ul>
          </section>
          <div class="surface thread-pane">
            <Show when={params.id} fallback={<EmptyState icon="mail" title="Alege o conversație" text="Mesajele sunt private, între tine și persoana cu care vorbești." />}>
              <Thread userId={params.id} onChange={() => { void load(); refreshUnread('messages'); }} />
            </Show>
          </div>
        </main>
        <Show when={picking()}><PeoplePicker viewer={auth.user()?.id} onClose={() => setPicking(false)} /></Show>
      </Show>
    </>
  );
}
