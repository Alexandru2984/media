import { A, useNavigate } from '@solidjs/router';
import { createEffect, createSignal, lazy, on, Show, Suspense } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { fullDate, formatDate } from '../utils/dates';
import { errorText } from '../utils/errors';
import { countLabel, displayName } from '../utils/people';
import { reactionOf, topReactions } from '../utils/reactions';
import { shareInternalLink } from '../utils/sharing';
import { loginPath, postPath, profilePath } from '../utils/urls';
import Avatar from './Avatar';
import ContentNotice from './ContentNotice';
import Icon from './Icon';
import Menu from './Menu';
import PostImage from './PostImage';
import PostText from './PostText';
import ProfilePinButton from './ProfilePinButton';
import QuotedPost from './post/QuotedPost';
import ReactionPicker from './post/ReactionPicker';

const Comments = lazy(() => import('./post/Comments'));
const PostEditor = lazy(() => import('./post/PostEditor'));
const Poll = lazy(() => import('./post/Poll'));
const QuoteDialog = lazy(() => import('./post/QuoteDialog'));
const ReportModal = lazy(() => import('./ReportDialog').then((module) => ({ default: module.ReportModal })));

/**
 * `onUpdate(post)` and `onDelete(postId)` report confirmed changes; the card
 * already shows its own new state. `expanded` opens the conversation at once.
 */
export default function PostCard(props) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [post, setPost] = createSignal(props.post);
  createEffect(on(() => props.post, (next) => setPost(next), { defer: true }));
  const [reacting, setReacting] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [showComments, setShowComments] = createSignal(Boolean(props.expanded));
  const [editing, setEditing] = createSignal(false);
  const [quoting, setQuoting] = createSignal(false);
  const [reporting, setReporting] = createSignal(false);
  const [hidden, setHidden] = createSignal(false);
  const [error, setError] = createSignal('');
  const [notice, setNotice] = createSignal('');

  const patch = (changes) => setPost((current) => ({ ...current, ...changes }));
  const isOwn = () => auth.user()?.id === post().user.id;
  const path = () => postPath(post().id);
  const requireAuthentication = () => {
    if (auth.isAuthenticated()) return true;
    if (!auth.loading()) navigate(loginPath(path()));
    return false;
  };

  const react = async (reaction) => {
    if (reacting() || !requireAuthentication()) return;
    setReacting(true);
    setError('');
    try {
      const result = await api.react(post().id, reaction);
      patch({ is_liked: result.liked, likes_count: result.likes_count, my_reaction: result.my_reaction, reactions: result.reactions });
    } catch (requestError) {
      setError(errorText(requestError, 'Reacția nu a putut fi salvată.', { 403: 'Contul tău nu poate reacționa acum.', 404: 'Postarea nu mai este disponibilă.' }));
    } finally {
      setReacting(false);
    }
  };

  const save = async () => {
    if (saving() || !requireAuthentication()) return;
    setSaving(true);
    setError('');
    try {
      const result = await api.savePost(post().id);
      patch({ is_saved: Boolean(result.saved) });
      await props.onSavedChange?.(Boolean(result.saved), post().id);
    } catch (requestError) {
      setError(errorText(requestError, 'Postarea nu a putut fi salvată.', { 403: 'Contul tău nu poate salva postări acum.' }));
    } finally {
      setSaving(false);
    }
  };

  const share = async () => {
    setNotice('');
    try {
      const result = await shareInternalLink(path(), `Postare de ${displayName(post().user)} — Media`);
      if (result.status === 'copied') setNotice('Link copiat.');
      if (result.status === 'manual') navigate(path());
    } catch {
      setError('Linkul nu a putut fi copiat.');
    }
  };

  const remove = async () => {
    if (!window.confirm('Ștergi definitiv această postare?')) return;
    setError('');
    try {
      await api.deletePost(post().id);
      await props.onDelete?.(post().id);
    } catch (requestError) {
      setError(errorText(requestError, 'Postarea nu a putut fi ștearsă.'));
    }
  };

  const hide = async () => {
    setError('');
    try {
      await api.hidePost(post().id);
      setHidden(true);
      await props.onHiddenChange?.(post().id);
    } catch (requestError) {
      setError(errorText(requestError, 'Postarea nu a putut fi ascunsă.'));
    }
  };

  const undoHide = async () => {
    try {
      await api.unhidePost(post().id);
      setHidden(false);
    } catch (requestError) {
      setNotice(errorText(requestError, 'Postarea nu a putut fi reafișată. O găsești în Centrul de siguranță.'));
    }
  };

  const menuItems = () => [
    { label: 'Deschide postarea', icon: 'comment', href: path(), when: !props.expanded },
    { label: 'Editează postarea', icon: 'edit', onSelect: () => { setError(''); setEditing(true); }, when: isOwn() },
    { label: 'Ascunde postarea', icon: 'hide', onSelect: hide, when: auth.isAuthenticated() && !isOwn() },
    { label: 'Raportează postarea', icon: 'flag', onSelect: () => setReporting(true), danger: true, when: auth.isAuthenticated() && !isOwn() },
    { label: 'Șterge postarea', icon: 'trash', onSelect: remove, danger: true, when: isOwn() },
  ];

  return (
    <Show when={!hidden()} fallback={
      <div class="surface post-hidden" role="status">
        <span>{notice() || 'Postarea nu mai apare în fluxurile tale.'}</span>
        <button type="button" class="text-link" onClick={undoHide}>Anulează</button>
      </div>
    }>
      <article class="surface post-card" id={`post-${post().id}`}>
        <header class="post-header">
          <A class="post-author" href={profilePath(post().user.id)}>
            <Avatar user={post().user} />
            <span class="post-author-copy">
              <span class="post-author-name">{displayName(post().user)}</span>
              <span class="post-time">
                <Show when={post().user.display_name}>@{post().user.username} · </Show>
                <time datetime={post().created_at} title={fullDate(post().created_at)}>{formatDate(post().created_at)}</time>
                <Show when={post().edited_at}><span title={`Editată ${fullDate(post().edited_at)}`}> · editată</span></Show>
              </span>
            </span>
          </A>
          <Show when={!editing()}>
            <div class="post-owner-actions">
              <Show when={isOwn() && props.onPinChange}>
                <ProfilePinButton postId={post().id} authorId={post().user.id} pinned={post().is_pinned} onError={setError} onChange={props.onPinChange} />
              </Show>
              <Menu label="Opțiuni postare" items={menuItems()} />
            </div>
          </Show>
        </header>

        <ContentNotice label={post().content_warning} resetKey={`${post().id}:${auth.user()?.id || ''}`} forceOpen={editing()}>
          <Show when={!editing()} fallback={
            <Suspense fallback={<p class="comments-status" role="status">Se deschide editorul…</p>}>
              <PostEditor post={post()} onCancel={() => setEditing(false)} onSaved={(updated) => { setPost(updated); setEditing(false); void props.onUpdate?.(updated); }} />
            </Suspense>
          }>
            <p class="post-content"><PostText text={post().content} /></p>
            <Show when={post().image_url}><PostImage src={post().image_url} description={post().image_alt} author={post().user.username} /></Show>
            <Show when={post().poll}>
              <Suspense fallback={<div class="poll-loading" />}>
                <Poll poll={post().poll} postId={post().id} requireAuthentication={requireAuthentication} onChange={(poll) => patch({ poll })} />
              </Suspense>
            </Show>
            <Show when={post().quoted || post().quote_unavailable}><QuotedPost post={post().quoted} /></Show>
          </Show>

          <Show when={error()}><p class="inline-error post-error" role="alert">{error()}</p></Show>

          <div class="post-actions">
            <button type="button" class={`post-action ${post().my_reaction ? 'is-liked' : ''}`} onClick={() => react(post().my_reaction ? null : 'love')} disabled={reacting()}
              aria-pressed={Boolean(post().my_reaction)} aria-label={`${post().my_reaction ? 'Retrage reacția' : 'Apreciază'}. ${countLabel(post().likes_count, 'reacție', 'reacții')}`}>
              <Show when={post().my_reaction && post().my_reaction !== 'love'} fallback={<Icon name="heart" filled={post().my_reaction === 'love'} />}>
                <span class="post-reaction-mine" aria-hidden="true">{reactionOf(post().my_reaction)?.emoji}</span>
              </Show>
              <Show when={post().likes_count > 0}>
                <span>{post().likes_count}</span>
                <span class="post-reaction-top" aria-hidden="true">{topReactions(post().reactions).join('')}</span>
              </Show>
            </button>
            <ReactionPicker value={post().my_reaction} disabled={reacting()} requireAuthentication={requireAuthentication} onSelect={react} />
            <button type="button" class="post-action" onClick={() => setShowComments(!showComments())} aria-expanded={showComments()} aria-label={countLabel(post().comments_count, 'comentariu', 'comentarii')}>
              <Icon name="comment" /><Show when={post().comments_count > 0}><span>{post().comments_count}</span></Show>
            </button>
            <button type="button" class="post-action" onClick={() => { if (requireAuthentication()) setQuoting(true); }} aria-label="Citează postarea" title="Citează"><Icon name="quote" /></button>
            <button type="button" class={`post-action ${post().is_saved ? 'is-saved' : ''}`} onClick={save} disabled={saving()} aria-pressed={Boolean(post().is_saved)}
              aria-label={post().is_saved ? 'Elimină postarea din salvate' : 'Salvează postarea'} title={post().is_saved ? 'Elimină din salvate' : 'Salvează'}>
              <Icon name="bookmark" filled={post().is_saved} />
            </button>
            <button type="button" class="post-action" onClick={share} aria-label="Distribuie postarea" title="Distribuie"><Icon name="share" /></button>
          </div>
          <p class={notice() ? 'post-notice' : 'sr-only'} role="status">{notice()}</p>

          <Show when={showComments()}>
            <Suspense fallback={<p class="comments-status" role="status">Se încarcă comentariile…</p>}>
              <Comments post={post()} highlight={props.highlightComment} requireAuthentication={requireAuthentication} onCount={(change) => patch({ comments_count: Math.max(0, post().comments_count + change) })} />
            </Suspense>
          </Show>
        </ContentNotice>

        <Suspense>
          <Show when={quoting()}><QuoteDialog post={post()} onClose={() => setQuoting(false)} onPosted={() => { setQuoting(false); setNotice('Postarea ta cu citat a fost publicată.'); }} /></Show>
          <Show when={reporting()}><ReportModal open targetType="post" targetId={post().id} subjectLabel="această postare" onClose={() => setReporting(false)} onReported={() => setNotice('Raportarea a fost trimisă.')} /></Show>
        </Suspense>
      </article>
    </Show>
  );
}
