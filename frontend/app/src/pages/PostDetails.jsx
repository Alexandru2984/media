import { A, useLocation, useNavigate, useParams } from '@solidjs/router';
import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { EmptyState, FeedSkeleton } from '../components/Feed';
import Icon from '../components/Icon';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import PostCard from '../components/PostCard';
import { errorText } from '../utils/errors';
import { displayName } from '../utils/people';
import { getImageUrl, loginPath, postPath } from '../utils/urls';

function postDescription(content, maximumCharacters = 180) {
  const condensed = String(content || '').trim().replace(/\s+/g, ' ');
  if ([...condensed].length <= maximumCharacters) return condensed;
  return `${[...condensed].slice(0, maximumCharacters - 1).join('').trimEnd()}…`;
}

export default function PostDetails() {
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const auth = useAuth();
  const [post, setPost] = createSignal(null);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal('');
  const [loadedPostId, setLoadedPostId] = createSignal(null);
  const [loadedViewer, setLoadedViewer] = createSignal(undefined);
  let requestVersion = 0;

  const loadPost = async (postId = params.id) => {
    const version = ++requestVersion;
    const viewer = auth.user()?.id || null;
    const isCurrent = () => version === requestVersion && params.id === postId && (auth.user()?.id || null) === viewer;
    setLoading(true);
    setError('');
    try {
      const data = await api.getPost(postId);
      if (isCurrent()) setPost(data);
    } catch (requestError) {
      if (!isCurrent()) return;
      setPost(null);
      setError(errorText(requestError, 'Postarea nu a putut fi încărcată. Încearcă din nou.', {
        400: 'Postarea nu există sau nu este disponibilă pentru contul tău.',
        404: 'Postarea nu există sau nu este disponibilă pentru contul tău.',
      }));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  createEffect(() => {
    const postId = params.id;
    if (auth.loading()) return;
    const viewer = auth.user()?.id || null;
    if (postId && (loadedPostId() !== postId || loadedViewer() !== viewer)) {
      setLoadedPostId(postId);
      setLoadedViewer(viewer);
      setPost(null);
      void loadPost(postId);
    }
  });

  onCleanup(() => { requestVersion += 1; });
  // Notifications link to `#comentariu-<id>`.
  const highlighted = () => location.hash.match(/^#comentariu-([\w-]{1,64})$/)?.[1];

  return (
    <>
      <PageMeta
        title={post() ? `${displayName(post().user)} pe Media` : 'Postare — Media'}
        description={post()?.content_warning ? `Avertisment: ${post().content_warning}. Deschide postarea pentru a citi conținutul.` : post() ? postDescription(post().content) : 'Postare distribuită pe Media.'}
        canonicalPath={postPath(params.id)}
        imageUrl={!post()?.content_warning && post()?.image_url ? getImageUrl(post().image_url) : null}
        imageAlt={!post()?.content_warning ? post()?.image_alt : null}
        openGraphType="article"
        permalink
      />
      <Navbar />
      <main class="post-detail-page app-container">
        <div class="post-detail-toolbar">
          <A href="/" class="text-link post-detail-back"><Icon name="back" size={18} />Înapoi la flux</A>
        </div>
        <Show when={!loading()} fallback={<FeedSkeleton label="Se încarcă postarea" />}>
          <Show when={post()} fallback={
            <div role="alert"><EmptyState icon="warning" title="Postare indisponibilă" text={error()}>
              <button type="button" class="btn btn-primary" onClick={() => loadPost()}>Încearcă din nou</button>
              <A href="/" class="btn btn-secondary">Vezi fluxul</A>
            </EmptyState></div>
          }>
            <h1 class="sr-only">Postare de {displayName(post().user)}</h1>
            <PostCard post={post()} expanded highlightComment={highlighted()} onUpdate={setPost} onDelete={() => navigate('/', { replace: true })} onHiddenChange={() => navigate('/', { replace: true })} />
            <Show when={!auth.loading() && !auth.isAuthenticated()}>
              <aside class="surface post-detail-privacy-note">
                <div><strong>Ai ceva de spus?</strong><p>Cu un cont gratuit poți răspunde, reacționa și urmări oamenii care te interesează.</p></div>
                <A href="/register" class="btn btn-primary">Creează un cont</A>
                <A href={loginPath(postPath(params.id))} class="text-link">Am deja cont</A>
              </aside>
            </Show>
          </Show>
        </Show>
      </main>
    </>
  );
}
