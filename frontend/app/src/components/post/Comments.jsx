import { A } from '@solidjs/router';
import { createEffect, createSignal, For, lazy, on, onCleanup, onMount, Show, Suspense } from 'solid-js';
import { createStore, produce } from 'solid-js/store';
import { api } from '../../api';
import { useAuth } from '../../AuthContext';
import { fullDate, formatDate } from '../../utils/dates';
import { errorText } from '../../utils/errors';
import { countLabel, displayName } from '../../utils/people';
import { loginPath, postPath, profilePath } from '../../utils/urls';
import Avatar from '../Avatar';
import Icon from '../Icon';
import MentionField from '../MentionField';
import Menu from '../Menu';
import PostText from '../PostText';

const ReportModal = lazy(() => import('../ReportDialog').then((module) => ({ default: module.ReportModal })));
const PAGE_SIZE = 20;
const MAXIMUM_CHARACTERS = 500;
const SORTS = [['oldest', 'Cele mai vechi'], ['newest', 'Cele mai noi'], ['top', 'Cele mai apreciate']];
const length = (value) => [...value].length;
const valid = (value) => value.trim().length > 0 && length(value.trim()) <= MAXIMUM_CHARACTERS;

function CommentForm(props) {
  const [text, setText] = createSignal(props.initial || '');
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal('');
  let field;
  onMount(() => {
    if (!props.focus) return;
    field.focus({ preventScroll: true });
    field.setSelectionRange(field.value.length, field.value.length);
  });

  const submit = async (event) => {
    event?.preventDefault();
    if (!valid(text()) || pending()) return;
    setPending(true);
    setError('');
    try {
      await props.onSubmit(text().trim());
      setText('');
    } catch (requestError) {
      setError(errorText(requestError, 'Comentariul nu a putut fi trimis. Încearcă din nou.', {
        403: 'Nu poți comenta la această postare.', 404: 'Conversația nu mai este disponibilă.',
      }));
    } finally {
      setPending(false);
    }
  };

  return (
    <form class="comment-form" onSubmit={submit}>
      <MentionField ref={(element) => { field = element; }} id={props.id} label={props.label} value={text()} onInput={setText} disabled={pending()} placeholder={props.placeholder}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.repeat) { event.preventDefault(); submit(); }
          if (event.key === 'Escape' && props.onCancel) { event.stopPropagation(); props.onCancel(); }
        }} />
      <div class="comment-form-actions">
        <Show when={length(text()) > MAXIMUM_CHARACTERS - 80}><span class={`character-count ${length(text()) > MAXIMUM_CHARACTERS ? 'is-over' : ''}`}>{length(text())}/{MAXIMUM_CHARACTERS}</span></Show>
        <Show when={props.onCancel}><button type="button" class="btn btn-ghost" onClick={() => props.onCancel()} disabled={pending()}>Anulează</button></Show>
        <button type="submit" class="btn btn-primary" disabled={pending() || !valid(text())}>{pending() ? 'Se trimite…' : (props.action || 'Trimite')}</button>
      </div>
      <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
    </form>
  );
}

export default function Comments(props) {
  const auth = useAuth();
  // A store keeps each entry's DOM, focus and open reply form across updates.
  const [comments, setComments] = createStore([]);
  const [sort, setSort] = createSignal(props.highlight ? 'newest' : 'oldest');
  const [loading, setLoading] = createSignal(true);
  const [hasMore, setHasMore] = createSignal(false);
  const [error, setError] = createSignal('');
  const [replyingTo, setReplyingTo] = createSignal(null);
  const [editing, setEditing] = createSignal(null);
  const [reporting, setReporting] = createSignal(null);
  const [pending, setPending] = createSignal('');
  let version = 0;
  let offset = 0;
  let highlighted = false;
  onCleanup(() => { version += 1; });

  const load = async (append = false) => {
    const current = ++version;
    setLoading(true);
    setError('');
    try {
      const start = append ? offset : 0;
      const page = await api.getComments(props.post.id, { limit: PAGE_SIZE, offset: start, sort: sort() });
      if (current !== version) return;
      if (append) {
        const known = new Set(comments.map((comment) => comment.id));
        setComments(produce((list) => { list.push(...page.filter((comment) => !known.has(comment.id))); }));
      } else {
        setComments(page);
      }
      offset = start + page.length;
      setHasMore(page.length === PAGE_SIZE);
      if (props.highlight && !highlighted) {
        highlighted = true;
        window.requestAnimationFrame(() => document.getElementById(`comentariu-${props.highlight}`)?.scrollIntoView({ block: 'center' }));
      }
    } catch (requestError) {
      if (current === version) setError(errorText(requestError, 'Comentariile nu au putut fi încărcate.'));
    } finally {
      if (current === version) setLoading(false);
    }
  };
  createEffect(on(() => [props.post.id, sort(), auth.user()?.id], () => { void load(); }));

  const change = (id, recipe) => setComments(produce((list) => {
    for (const comment of list) {
      const found = comment.id === id ? comment : comment.replies.find((reply) => reply.id === id);
      if (found) { recipe(found); return; }
    }
  }));

  const add = async (content) => {
    const created = await api.createComment(props.post.id, content);
    props.onCount(1);
    offset += 1;
    // With older pages still unread, a new comment belongs after them.
    if (sort() !== 'oldest') setComments(produce((list) => { list.unshift(created); }));
    else if (!hasMore()) setComments(produce((list) => { list.push(created); }));
  };

  const reply = async (parent, content) => {
    const created = await api.createComment(props.post.id, content, parent.id);
    props.onCount(1);
    change(parent.id, (comment) => { comment.replies_count += 1; comment.replies.push(created); });
    setReplyingTo(null);
  };

  const act = async (id, operation, message) => {
    if (pending()) return;
    setPending(id);
    setError('');
    try {
      await operation();
    } catch (requestError) {
      setError(errorText(requestError, message, { 403: 'Nu ai voie să faci această acțiune acum.', 404: 'Comentariul nu mai este disponibil.' }));
    } finally {
      setPending('');
    }
  };

  const like = (comment) => {
    if (!props.requireAuthentication()) return;
    void act(comment.id, async () => {
      const result = await api.likeComment(comment.id);
      change(comment.id, (current) => { current.is_liked = result.liked; current.likes_count = result.likes_count; });
    }, 'Aprecierea nu a putut fi salvată.');
  };

  const remove = (comment) => {
    const total = 1 + (comment.replies_count || 0);
    if (!window.confirm(total > 1 ? 'Ștergi comentariul și răspunsurile lui?' : 'Ștergi definitiv acest comentariu?')) return;
    void act(comment.id, async () => {
      await api.deleteComment(comment.id);
      const { id, parent_id: parentId } = comment;
      if (parentId) {
        change(parentId, (parent) => {
          parent.replies_count -= 1;
          parent.replies = parent.replies.filter((item) => item.id !== id);
        });
      } else {
        offset = Math.max(0, offset - 1);
        setComments(comments.filter((item) => item.id !== id));
      }
      props.onCount(-total);
    }, 'Comentariul nu a putut fi șters.');
  };

  const showReplies = (comment) => act(comment.id, async () => {
    const known = new Set(comment.replies.map((item) => item.id));
    // The server orders replies oldest first; ask for the page after ours.
    const page = await api.getReplies(comment.id, PAGE_SIZE, comment.replies.length);
    change(comment.id, (current) => { current.replies.push(...page.filter((item) => !known.has(item.id))); });
  }, 'Răspunsurile nu au putut fi încărcate.');

  const Entry = (entry) => {
    const comment = () => entry.comment;
    const root = () => entry.parent || entry.comment;
    const mine = () => auth.user()?.id === comment().user.id;
    return (
      <div class={`comment ${props.highlight === comment().id ? 'is-highlighted' : ''}`} id={`comentariu-${comment().id}`}>
        <A href={profilePath(comment().user.id)} class="comment-avatar" tabindex="-1" aria-hidden="true"><Avatar user={comment().user} /></A>
        <div class="comment-main">
          <div class="comment-head">
            <A class="comment-author" href={profilePath(comment().user.id)}>{displayName(comment().user)}</A>
            <Show when={comment().is_post_author}><span class="comment-badge">Autor</span></Show>
            <time class="comment-time" datetime={comment().created_at} title={fullDate(comment().created_at)}>{formatDate(comment().created_at)}</time>
            <Show when={comment().edited_at}><span class="comment-time" title={fullDate(comment().edited_at)}>· editat</span></Show>
            <Show when={auth.isAuthenticated() && editing() !== comment().id}>
              <Menu class="comment-menu" label="Opțiuni comentariu" items={[
                { label: 'Editează', icon: 'edit', onSelect: () => setEditing(comment().id), when: mine() },
                { label: 'Raportează', icon: 'flag', danger: true, onSelect: () => setReporting(comment().id), when: !mine() },
                { label: 'Șterge', icon: 'trash', danger: true, onSelect: () => remove(comment()), when: comment().can_delete },
              ]} />
            </Show>
          </div>
          <Show when={editing() !== comment().id} fallback={
            <CommentForm id={`edit-comment-${comment().id}`} label="Editează comentariul" initial={comment().content} action="Salvează" focus onCancel={() => setEditing(null)}
              onSubmit={async (content) => {
                await api.updateComment(comment().id, content);
                setEditing(null);
                change(comment().id, (current) => { current.content = content; current.edited_at = new Date().toISOString(); });
              }} />
          }>
            <p class="comment-copy"><PostText text={comment().content} /></p>
            <div class="comment-actions">
              <button type="button" class={`comment-link ${comment().is_liked ? 'is-liked' : ''}`} aria-pressed={comment().is_liked} aria-label={`Apreciază comentariul. ${countLabel(comment().likes_count, 'apreciere', 'aprecieri')}`}
                disabled={pending() === comment().id} onClick={() => like(comment())}><Icon name="heart" size={16} filled={comment().is_liked} /><Show when={comment().likes_count > 0}>{comment().likes_count}</Show></button>
              <button type="button" class="comment-link" onClick={() => { if (props.requireAuthentication()) setReplyingTo({ root: root().id, name: comment().user.username, entry: comment().id }); }}>Răspunde</button>
            </div>
          </Show>
          <Show when={replyingTo()?.entry === comment().id}>
            <CommentForm id={`reply-${comment().id}`} label={`Răspunde lui ${comment().user.username}`} placeholder="Scrie un răspuns…" focus
              initial={mine() ? '' : `@${comment().user.username} `} onCancel={() => setReplyingTo(null)} onSubmit={(content) => reply(root(), content)} />
          </Show>
          <Show when={!entry.parent && (comment().replies.length > 0 || comment().replies_count > 0)}>
            <div class="comment-replies">
              <For each={comment().replies}>{(item) => <Entry comment={item} parent={comment()} />}</For>
              <Show when={comment().replies_count > comment().replies.length}>
                <button type="button" class="comment-more" disabled={pending() === comment().id} onClick={() => showReplies(comment())}>
                  Vezi încă {countLabel(comment().replies_count - comment().replies.length, 'răspuns', 'răspunsuri')}
                </button>
              </Show>
            </div>
          </Show>
        </div>
      </div>
    );
  };

  return (
    <section class="comments-panel" aria-label="Comentarii">
      <Show when={auth.isAuthenticated()} fallback={
        <div class="comment-login-prompt"><span>Conectează-te pentru a răspunde conversației.</span><A href={loginPath(postPath(props.post.id))} class="btn btn-secondary">Conectare</A></div>
      }>
        <CommentForm id={`comment-${props.post.id}`} label="Scrie un comentariu" placeholder="Scrie un comentariu…" onSubmit={add} />
      </Show>
      <Show when={comments.length > 1 || sort() !== 'oldest'}>
        <div class="comment-sort"><label for={`sort-${props.post.id}`}>Ordine</label>
          <select id={`sort-${props.post.id}`} value={sort()} onChange={(event) => setSort(event.currentTarget.value)}>
            <For each={SORTS}>{([value, label]) => <option value={value}>{label}</option>}</For>
          </select>
        </div>
      </Show>
      <Show when={error()}><p class="inline-error" role="alert">{error()} <Show when={!comments.length}><button type="button" class="text-link" onClick={() => load()}>Reîncearcă</button></Show></p></Show>
      <Show when={comments.length > 0} fallback={<Show when={!error()}><p class="comments-status" role="status">{loading() ? 'Se încarcă comentariile…' : 'Fii primul care răspunde.'}</p></Show>}>
        <div class="comment-list" aria-busy={loading()}><For each={comments}>{(comment) => <Entry comment={comment} />}</For></div>
        <Show when={hasMore()}><button type="button" class="comment-more" disabled={loading()} onClick={() => load(true)}>{loading() ? 'Se încarcă…' : 'Mai multe comentarii'}</button></Show>
      </Show>
      <Suspense><Show when={reporting()}><ReportModal open targetType="comment" targetId={reporting()} subjectLabel="acest comentariu" onClose={() => setReporting(null)} /></Show></Suspense>
    </section>
  );
}
