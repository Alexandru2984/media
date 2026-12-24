import { useNavigate, useParams } from '@solidjs/router';
import { createEffect, createSignal, Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import { EmptyState, FeedSkeleton } from '../components/Feed';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import { errorText } from '../utils/errors';
import { profilePath, userPath } from '../utils/urls';

/** `/u/:username` is the readable address of a profile. */
export default function UserRedirect() {
  const params = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const [error, setError] = createSignal('');
  createEffect(async () => {
    const username = params.username;
    if (auth.loading()) return;
    setError('');
    try {
      const profile = await api.getProfileByUsername(username);
      if (params.username === username) navigate(profilePath(profile.id), { replace: true });
    } catch (requestError) {
      if (params.username === username) setError(errorText(requestError, 'Profilul nu a putut fi deschis.', { 400: 'Acest nume de utilizator nu există.', 404: 'Acest nume de utilizator nu există.' }));
    }
  });
  return (
    <>
      <PageMeta title={`@${params.username} — Media`} description="Profil de utilizator pe Media." canonicalPath={userPath(params.username)} noIndex />
      <Navbar />
      <main class="profile-page app-container"><Show when={error()} fallback={<FeedSkeleton label="Se deschide profilul" />}><EmptyState icon="user" title="Profil indisponibil" text={error()} /></Show></main>
    </>
  );
}
