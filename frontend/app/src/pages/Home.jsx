import { A } from '@solidjs/router';
import { createEffect, createSignal, For, lazy, on, Show, Suspense } from 'solid-js';
import { useAuth } from '../AuthContext';
import { api } from '../api';
import Avatar from '../components/Avatar';
import { SuggestedPeople, TrendingTags } from '../components/Discovery';
import Feed, { EmptyState, FeedSkeleton } from '../components/Feed';
import Icon from '../components/Icon';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import { displayName } from '../utils/people';
import { profilePath } from '../utils/urls';

const Landing = lazy(() => import('../components/Landing'));
const CreatePost = lazy(() => import('../components/CreatePost'));

const MODES = [
  { id: 'discover', label: 'Pentru toți', load: (limit, offset) => api.getPosts(limit, offset) },
  { id: 'following', label: 'Urmărești', load: (limit, offset) => api.getFollowingFeed(limit, offset) },
];

export default function Home() {
  const auth = useAuth();
  const [mode, setMode] = createSignal('discover');
  let feed;
  createEffect(on(() => auth.user()?.id, () => setMode('discover')));

  return (
    <>
      <PageMeta
        title={auth.isAuthenticated() ? 'Feedul tău — Media' : 'Media — conversații care contează'}
        description="Descoperă o comunitate online pentru idei, imagini și conversații autentice. Creează gratuit un profil pe Media."
        canonicalPath="/"
        schemaType="WebSite"
      />
      <Navbar />
      <Show when={!auth.loading()} fallback={<main class="page-shell app-container"><div class="home-grid"><div class="feed-column"><FeedSkeleton /></div></div></main>}>
        <Show when={auth.isAuthenticated()} fallback={
          <Suspense fallback={<main class="page-shell app-container"><FeedSkeleton label="Se încarcă pagina de prezentare" /></main>}><Landing /></Suspense>
        }>
          <main class="page-shell app-container">
            <div class="home-grid">
              <aside class="sidebar sidebar-left" aria-label="Profil rapid">
                <div class="surface sidebar-card">
                  <A class="sidebar-profile" href={profilePath(auth.user().id)}>
                    <Avatar user={auth.user()} />
                    <span><strong>{displayName(auth.user())}</strong><small>@{auth.user().username}</small></span>
                  </A>
                  <ul class="sidebar-links">
                    <li><A href="/salvate"><Icon name="bookmark" size={18} />Salvate</A></li>
                    <li><A href="/cereri"><Icon name="users" size={18} />Cereri de urmărire</A></li>
                    <li><A href="/siguranta"><Icon name="shield" size={18} />Siguranță</A></li>
                  </ul>
                </div>
              </aside>

              <section class="feed-column" aria-labelledby="feed-title">
                <h1 id="feed-title" class="sr-only">Feedul tău</h1>
                <div class="feed-toolbar">
                  <div class="feed-tabs" role="group" aria-label="Alege feedul">
                    <For each={MODES}>{(item) => <button type="button" aria-pressed={mode() === item.id} class={mode() === item.id ? 'is-active' : ''} onClick={() => setMode(item.id)}>{item.label}</button>}</For>
                  </div>
                  <button type="button" class="icon-button" onClick={() => feed?.reload()} aria-label="Reîncarcă feedul" title="Reîncarcă"><Icon name="refresh" /></button>
                </div>

                <Suspense fallback={<div class="surface composer-loading" role="status"><span class="sr-only">Se încarcă editorul…</span></div>}>
                  <CreatePost onPostCreated={(post) => { if (mode() === 'discover') feed?.prepend(post); else setMode('discover'); }} />
                </Suspense>

                <Feed
                  ref={(control) => { feed = control; }}
                  source={`${auth.user().id}:${mode()}`}
                  load={(limit, offset) => MODES.find((item) => item.id === mode()).load(limit, offset)}
                  empty={mode() === 'following'
                    ? <EmptyState icon="users" title="Feedul urmărit este gol" text="Urmărește câțiva oameni din comunitate, iar postările lor vor apărea aici."><A href="/explorare" class="btn btn-primary">Descoperă oameni</A></EmptyState>
                    : <EmptyState title="Începe conversația" text="Feedul este liber. Publică primul gând și dă tonul comunității." />}
                />
              </section>

              <aside class="sidebar sidebar-right" aria-label="Descoperă"><SuggestedPeople /><TrendingTags /></aside>
            </div>
          </main>
        </Show>
      </Show>
    </>
  );
}
