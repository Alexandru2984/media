import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { errorText } from '../utils/errors';
import Icon from './Icon';
import PostCard from './PostCard';

const PAGE_SIZE = 10;

export function FeedSkeleton(props) {
  return (
    <div class="loading-stack" role="status" aria-label={props.label || 'Se încarcă postările'} aria-busy="true">
      <For each={[1, 2]}>{() => <div class="surface skeleton"><div class="skeleton-lines"><div class="skeleton-line" /><div class="skeleton-line" /><div class="skeleton-line" /></div></div>}</For>
    </div>
  );
}

export function EmptyState(props) {
  return (
    <div class="surface state-card">
      <div>
        <span class="state-icon"><Icon name={props.icon || 'comment'} size={25} /></span>
        <h2>{props.title}</h2>
        <Show when={props.text}><p>{props.text}</p></Show>
        <Show when={props.children}><div class="state-actions">{props.children}</div></Show>
      </div>
    </div>
  );
}

/**
 * Paged list of posts that continues while the reader scrolls.
 * `load(limit, offset)` is called again whenever `source` changes.
 */
export default function Feed(props) {
  const [posts, setPosts] = createSignal([]);
  const [status, setStatus] = createSignal('loading');
  const [hasMore, setHasMore] = createSignal(false);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [error, setError] = createSignal('');
  let version = 0;
  let offset = 0;
  let observer;
  onCleanup(() => { version += 1; observer?.disconnect(); });

  const load = async (append = false) => {
    if (append && (loadingMore() || status() !== 'ready' || !hasMore())) return;
    const current = ++version;
    if (append) setLoadingMore(true);
    else { setLoadingMore(false); setStatus('loading'); }
    setError('');
    try {
      const start = append ? offset : 0;
      const page = await props.load(PAGE_SIZE, start);
      if (current !== version) return;
      const known = new Set(append ? posts().map((post) => post.id) : []);
      const fresh = page.filter((post) => !known.has(post.id) && known.add(post.id));
      setPosts((existing) => (append ? [...existing, ...fresh] : fresh));
      offset = start + page.length;
      setHasMore(page.length === PAGE_SIZE);
      setStatus('ready');
    } catch (requestError) {
      if (current !== version) return;
      setError(errorText(requestError, append ? 'Nu am putut încărca următoarele postări.' : 'Postările nu au putut fi încărcate.'));
      if (!append) setStatus('error');
    } finally {
      if (current === version) setLoadingMore(false);
    }
  };

  createEffect(on(() => props.source, () => {
    setPosts([]);
    void load();
  }));

  props.ref?.({
    reload: () => load(),
    prepend: (post) => setPosts((existing) => [post, ...existing.filter((item) => item.id !== post.id)]),
  });

  const watch = (element) => {
    observer?.disconnect();
    if (typeof IntersectionObserver === 'undefined') return;
    observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting) && !error()) void load(true);
    }, { rootMargin: '600px 0px' });
    observer.observe(element);
  };

  const remove = (postId) => {
    setPosts((existing) => existing.filter((post) => post.id !== postId));
    offset = Math.max(0, offset - 1);
    props.onDelete?.(postId);
  };
  const visible = () => posts().filter((post) => post.id !== props.exclude);

  return (
    <>
      <Show when={status() === 'loading' && !visible().length}><FeedSkeleton /></Show>
      <Show when={status() === 'error'}>
        <div role="alert"><EmptyState icon="warning" title="Conținut indisponibil" text={error()}><button type="button" class="btn btn-primary" onClick={() => load()}>Încearcă din nou</button></EmptyState></div>
      </Show>
      <Show when={status() === 'ready' && !visible().length && !hasMore()}>{props.empty}</Show>
      <Show when={visible().length}>
        <div class="feed-list" aria-busy={loadingMore()}>
          <For each={visible()}>{(post) => <PostCard post={post} onDelete={remove} onUpdate={props.onUpdate} onPinChange={props.onPinChange} />}</For>
        </div>
        <Show when={hasMore() && status() === 'ready'} fallback={<Show when={posts().length >= PAGE_SIZE && status() === 'ready'}><p class="feed-end">Ai ajuns la capăt.</p></Show>}>
          <div class="feed-pagination" ref={watch}>
            <Show when={error()}><p class="inline-error" role="alert">{error()}</p></Show>
            <button type="button" class="btn btn-secondary" onClick={() => load(true)} disabled={loadingMore()}>{loadingMore() ? 'Se încarcă…' : 'Încarcă mai multe'}</button>
          </div>
        </Show>
      </Show>
    </>
  );
}
