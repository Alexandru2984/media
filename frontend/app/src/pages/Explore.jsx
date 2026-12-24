import { A } from '@solidjs/router';
import { Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { SuggestedPeople, TrendingTags } from '../components/Discovery';
import Feed, { EmptyState } from '../components/Feed';
import Icon from '../components/Icon';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import SiteFooter from '../components/SiteFooter';

export default function Explore() {
  const auth = useAuth();
  return (
    <>
      <PageMeta title="Explorează postări și subiecte — Media" description="Vezi postările populare și subiectele active din comunitatea Media, fără să ai nevoie de cont." canonicalPath="/explorare" schemaType="CollectionPage" />
      <Navbar />
      <main class="page-shell app-container explore-page">
        <header class="page-heading">
          <div><h1>Explorează</h1><p>Ce se discută acum, doar din conturi publice.</p></div>
          <Show when={auth.isAuthenticated()} fallback={<Show when={!auth.loading()}><A href="/register" class="btn btn-primary">Creează-ți contul</A></Show>}>
            <A href="/search" class="btn btn-secondary"><Icon name="search" size={18} />Caută</A>
          </Show>
        </header>
        <div class="explore-grid">
          <aside class="explore-side" aria-label="Subiecte și oameni">
            <TrendingTags limit={8} />
            <Show when={auth.isAuthenticated()}><SuggestedPeople limit={5} /></Show>
          </aside>
          <section aria-labelledby="popular-title">
            <h2 id="popular-title" class="section-title">Populare</h2>
            <Show when={!auth.loading()}>
              <Feed source={auth.user()?.id || 'public'} load={(limit, offset) => api.getPopularPosts(limit, offset)}
                empty={<EmptyState icon="compass" title="Încă nu e nimic aici" text="Postările cu reacții și comentarii vor apărea în această listă." />} />
            </Show>
          </section>
        </div>
      </main>
      <Show when={!auth.loading() && !auth.isAuthenticated()}><SiteFooter /></Show>
    </>
  );
}
