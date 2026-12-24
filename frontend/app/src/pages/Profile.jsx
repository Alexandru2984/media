import { A, useNavigate, useParams, useSearchParams } from '@solidjs/router';
import { createEffect, createSignal, For, lazy, onCleanup, Show, Suspense } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import Avatar from '../components/Avatar';
import Feed, { EmptyState, FeedSkeleton } from '../components/Feed';
import Icon from '../components/Icon';
import Menu from '../components/Menu';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import PostCard from '../components/PostCard';
import ProfileCompletion from '../components/ProfileCompletion';
import ProfileDetailsFields from '../components/ProfileDetailsFields';
import ShareLink from '../components/ShareLink';
import { requestComposerFocus } from '../utils/composerFocus';
import { errorText } from '../utils/errors';
import { displayName } from '../utils/people';
import { profileCoreIsValid, profileDetailsAreValid, profileDetailsFrom, profileTextLength, publicWebsite } from '../utils/profileDetails';
import { loginPath, messagePath, profilePath } from '../utils/urls';
import './ProfileDetails.css';

const ProfileSettings = lazy(() => import('../components/ProfileSettings'));
const ReportModal = lazy(() => import('../components/ReportDialog').then((module) => ({ default: module.ReportModal })));
const TABS = [
  { id: 'posts', section: undefined, label: 'Postări', icon: 'text' },
  { id: 'media', section: 'media', label: 'Media', icon: 'image' },
  { id: 'settings', section: 'setari', label: 'Setări', icon: 'settings' },
];

function joinedDate(dateString) {
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('ro-RO', { month: 'long', year: 'numeric' });
}

export default function Profile() {
  const params = useParams();
  const navigate = useNavigate();
  const auth = useAuth();
  const [profile, setProfile] = createSignal(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const [pinnedPost, setPinnedPost] = createSignal(null);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal('');
  const [editing, setEditing] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [username, setUsername] = createSignal('');
  const [bio, setBio] = createSignal('');
  const [details, setDetails] = createSignal(profileDetailsFrom(null));
  const [reporting, setReporting] = createSignal(false);
  const [settingsInitialTab, setSettingsInitialTab] = createSignal('privacy');
  const [loadedProfileId, setLoadedProfileId] = createSignal(null);
  const [loadedProfileViewer, setLoadedProfileViewer] = createSignal(undefined);
  let requestVersion = 0;
  let saveVersion = 0;
  onCleanup(() => { requestVersion += 1; saveVersion += 1; });
  const [relationshipPending, setRelationshipPending] = createSignal(false);

  const isOwnProfile = () => auth.user()?.id === params.id;
  const tabs = () => TABS.filter((tab) => tab.id !== 'settings' || isOwnProfile());
  const activeTab = () => tabs().find((tab) => tab.section === searchParams.sectiune)?.id || 'posts';
  const selectTab = (id) => setSearchParams({ sectiune: TABS.find((tab) => tab.id === id).section });
  let feed;

  const focusAfterNavigation = (selector) => {
    window.setTimeout(() => selector === '#new-post-content' ? requestComposerFocus(auth.user()?.id) : document.querySelector(selector)?.focus({ preventScroll: true }), 100);
  };

  const openAvatarSettings = () => {
    setSettingsInitialTab('avatar');
    selectTab('settings');
  };

  const editProfileBio = () => {
    setEditing(true);
    focusAfterNavigation('#profile-bio');
  };

  const createFirstPost = () => {
    navigate('/');
    focusAfterNavigation('#new-post-content');
  };

  const discoverPeople = () => {
    navigate('/search');
    focusAfterNavigation('#global-search');
  };

  const loadProfile = async (userId = params.id, showLoader = true) => {
    const version = ++requestVersion;
    const viewer = auth.user()?.id || null;
    const isCurrent = () => version === requestVersion && params.id === userId && (auth.user()?.id || null) === viewer;
    try {
      if (showLoader) setLoading(true);
      setError('');
      const profileData = await api.getProfile(userId);
      if (!isCurrent()) return;
      setProfile(profileData);
      setUsername(profileData.username);
      setBio(profileData.bio || '');
      setDetails(profileDetailsFrom(profileData));
      const pin = profileData.can_view_content ? await api.getProfilePin(userId) : null;
      if (isCurrent()) setPinnedPost(pin);
    } catch (requestError) {
      if (!isCurrent()) return;
      setPinnedPost(null);
      setError(errorText(requestError, 'Profilul nu a putut fi încărcat. Încearcă din nou.', { 400: 'Acest profil nu există.', 404: 'Acest profil nu există sau nu mai este disponibil.' }));
    } finally {
      if (isCurrent()) setLoading(false);
    }
  };

  const cancelEditing = () => {
    setEditing(false);
    setUsername(profile()?.username || '');
    setBio(profile()?.bio || '');
    setDetails(profileDetailsFrom(profile()));
  };

  const refreshPin = async (postId) => {
    const userId = params.id;
    await loadProfile(userId, false);
    await feed?.reload();
    if (params.id === userId && isOwnProfile()) {
      (document.querySelector(`[data-profile-pin="${CSS.escape(postId)}"]`) || document.querySelector('#profile-posts-title'))?.focus({ preventScroll: true });
    }
  };

  const canSave = () => !saving() && profileCoreIsValid(username().trim(), bio(), profile()?.username) && profileDetailsAreValid(details());

  const handleSave = async (event) => {
    event.preventDefault();
    const cleanUsername = username().trim();
    if (!canSave()) return;
    const viewer = auth.user()?.id;
    const userId = params.id;
    const version = ++saveVersion;
    const current = () => version === saveVersion && params.id === userId && auth.user()?.id === viewer && !auth.loading();

    setSaving(true);
    setError('');
    try {
      await api.updateProfile(cleanUsername, bio().trim(), null, details());
      if (!current()) return;
      await loadProfile(userId, false);
      if (!current()) return;
      await auth.refresh();
      if (!current()) return;
      setEditing(false);
      void feed?.reload();
    } catch (requestError) {
      if (!current()) return;
      setError(errorText(requestError, 'Profilul nu a putut fi salvat. Încearcă din nou.', {
        400: 'Numele de utilizator nu este permis. Folosește 3–32 de litere fără diacritice, cifre, „.” sau „_”.',
        403: 'Contul tău nu poate modifica profilul acum.',
        409: 'Numele de utilizator este deja folosit.',
      }));
    } finally {
      if (current()) setSaving(false);
    }
  };

  const handleFollow = async () => {
    if (!profile() || relationshipPending()) return;
    setRelationshipPending(true);
    setError('');
    const wasFollowing = Boolean(profile().is_following);
    const wasPending = Boolean(profile().follow_request_pending);
    try {
      const result = (wasFollowing || wasPending)
        ? await api.unfollowUser(profile().id)
        : await api.followUser(profile().id);
      const isFollowing = Boolean(result.following);
      setProfile((current) => ({
        ...current,
        is_following: isFollowing,
        follow_request_pending: Boolean(result.request_pending),
        can_view_content: isFollowing || !current.is_private,
        followers_count: Math.max(
          0,
          Number(current.followers_count || 0) + (isFollowing === wasFollowing ? 0 : (isFollowing ? 1 : -1)),
        ),
      }));
      // Following also decides whether messages are accepted.
      if (isFollowing !== wasFollowing) void loadProfile(params.id, false);
    } catch (requestError) {
      setError(errorText(requestError, 'Relația nu a putut fi actualizată. Încearcă din nou.', { 403: 'Nu poți urmări acest cont acum.' }));
    } finally {
      setRelationshipPending(false);
    }
  };

  const handleBlock = async () => {
    if (!profile() || relationshipPending()) return;
    const wasBlocked = Boolean(profile().is_blocked);
    if (!wasBlocked && !window.confirm(`Blochezi contul ${profile().username}? Nu vă veți mai putea urmări sau contacta.`)) return;

    setRelationshipPending(true);
    setError('');
    try {
      if (wasBlocked) {
        await api.unblockUser(profile().id);
        await loadProfile(profile().id, false);
      } else {
        await api.blockUser(profile().id);
        setProfile((current) => ({
          ...current,
          is_blocked: true,
          is_muted: false,
          is_following: false,
          follow_request_pending: false,
          can_view_content: false,
          can_message: false,
          followers_count: Math.max(0, Number(current.followers_count || 0) - (current.is_following ? 1 : 0)),
        }));
        setPinnedPost(null);
      }
    } catch (requestError) {
      setError(errorText(requestError, 'Blocarea nu a putut fi actualizată. Încearcă din nou.'));
    } finally {
      setRelationshipPending(false);
    }
  };

  const handleMute = async () => {
    if (!profile() || relationshipPending()) return;
    setRelationshipPending(true);
    setError('');
    const wasMuted = Boolean(profile().is_muted);
    try {
      if (wasMuted) await api.unmuteUser(profile().id);
      else await api.muteUser(profile().id);
      setProfile((current) => ({ ...current, is_muted: !wasMuted }));
    } catch (requestError) {
      setError(errorText(requestError, 'Silențierea nu a putut fi actualizată. Încearcă din nou.'));
    } finally {
      setRelationshipPending(false);
    }
  };

  createEffect(() => {
    const userId = params.id;
    if (auth.loading()) return;
    const viewer = auth.user()?.id || null;
    if (userId && (loadedProfileId() !== userId || loadedProfileViewer() !== viewer)) {
      setLoadedProfileId(userId);
      setLoadedProfileViewer(viewer);
      setProfile(null);
      setPinnedPost(null);
      setSettingsInitialTab('privacy');
      setEditing(false);
      saveVersion += 1;
      setSaving(false);
      loadProfile(userId);
    }
  });

  const relationshipItems = () => [
    { label: profile().is_muted ? 'Reactivează contul' : 'Silențiază', icon: 'hide', onSelect: handleMute, when: !profile().is_blocked },
    { label: 'Raportează', icon: 'flag', onSelect: () => setReporting(true) },
    { label: profile().is_blocked ? 'Deblochează' : 'Blochează', icon: 'lock', onSelect: handleBlock, danger: !profile().is_blocked },
  ];

  const unavailable = () => {
    if (profile()?.is_blocked) return { title: 'Cont blocat', text: 'Deblochează acest cont din meniul profilului pentru a-i vedea din nou postările.' };
    if (!auth.isAuthenticated()) return { title: 'Acest cont este privat', text: 'Conectează-te pentru a cere acces la postările acestui profil.' };
    return { title: 'Acest cont este privat', text: profile()?.follow_request_pending ? 'Cererea ta a fost trimisă. Postările devin vizibile după acceptare.' : 'Trimite o cerere de urmărire pentru a vedea postările și conexiunile acestui profil.' };
  };

  return (
    <>
      <PageMeta
        title={profile()?.username ? `${displayName(profile())} (@${profile().username}) — Media` : 'Profil — Media'}
        description={profile()?.bio?.trim() || 'Profil de utilizator pe Media.'}
        canonicalPath={profilePath(params.id)}
        openGraphType="profile"
        permalink
      />
      <Navbar />
      <main class="profile-page app-container">
        <Show when={!loading()} fallback={<FeedSkeleton label="Se încarcă profilul" />}>
          <Show when={profile()} fallback={
            <div role="alert"><EmptyState icon="user" title="Profil indisponibil" text={error()}><button type="button" class="btn btn-primary" onClick={() => loadProfile()}>Încearcă din nou</button></EmptyState></div>
          }>
            <section class="surface profile-hero" aria-labelledby="profile-name">
              <div class="profile-cover" />
              <div class="profile-body">
                <div class="profile-avatar-wrap"><Avatar user={profile()} class="profile-avatar" alt={`Avatarul lui ${displayName(profile())}`} /></div>

                <div class="profile-action-row profile-relationship-actions">
                  <Show when={!editing() && !profile().is_blocked}>
                    <ShareLink path={profilePath(params.id)} title={`${displayName(profile())} pe Media`} label="Distribuie profilul" />
                  </Show>
                  <Show when={isOwnProfile() && !editing()}>
                    <Show when={Number(profile().pending_follow_requests_count || 0) > 0}>
                      <A href="/cereri" class="btn btn-secondary">Cereri <span class="button-count">{profile().pending_follow_requests_count}</span></A>
                    </Show>
                    <button type="button" class="btn btn-primary" onClick={() => setEditing(true)}><Icon name="edit" size={17} />Editează profilul</button>
                  </Show>
                  <Show when={!isOwnProfile()}>
                    <Show when={auth.isAuthenticated()} fallback={<A href={loginPath(profilePath(params.id))} class="btn btn-primary">Conectează-te pentru a interacționa</A>}>
                      <Show when={profile().can_message}>
                        <A href={messagePath(profile().id)} class="btn btn-secondary"><Icon name="mail" size={17} />Mesaj</A>
                      </Show>
                      <Show when={!profile().is_blocked}>
                        <button type="button" class={`btn ${profile().is_following || profile().follow_request_pending ? 'btn-secondary' : 'btn-primary'}`} onClick={handleFollow} disabled={relationshipPending()} aria-pressed={Boolean(profile().is_following)}>
                          {profile().is_following ? 'Urmărești' : profile().follow_request_pending ? 'Cerere trimisă' : 'Urmărește'}
                        </button>
                      </Show>
                      <Menu label="Mai multe opțiuni pentru cont" items={relationshipItems()} />
                    </Show>
                  </Show>
                </div>

                <Show when={!editing()} fallback={
                  <form class="profile-editor" onSubmit={handleSave}>
                    <div>
                      <label class="field-label" for="profile-username">Nume de utilizator</label>
                      <input id="profile-username" class="input" value={username()} disabled={saving()} maxlength="32" autocapitalize="none" spellcheck={false} onInput={(event) => setUsername(event.currentTarget.value)} />
                      <p class="password-hint">3–32 de litere fără diacritice, cifre, „.” sau „_”.</p>
                    </div>
                    <div>
                      <label class="field-label" for="profile-bio">Descriere</label>
                      <textarea id="profile-bio" class="textarea" value={bio()} disabled={saving()} onInput={(event) => setBio(event.currentTarget.value)} rows="3" placeholder="Spune comunității câteva lucruri despre tine…" />
                      <div class="character-count">{profileTextLength(bio())}/240</div>
                    </div>
                    <ProfileDetailsFields value={details()} disabled={saving()} onChange={(key, value) => setDetails((previous) => ({ ...previous, [key]: value }))} />
                    <div class="profile-editor-actions">
                      <button type="button" class="btn btn-secondary" onClick={cancelEditing} disabled={saving()}>Anulează</button>
                      <button type="submit" class="btn btn-primary" disabled={!canSave()}>{saving() ? 'Se salvează…' : 'Salvează'}</button>
                    </div>
                  </form>
                }>
                  <div class="profile-copy">
                    <div class="profile-title-row">
                      <h1 id="profile-name">{displayName(profile())}</h1>
                      <Show when={profile().is_private}><span class="privacy-badge" title="Cont privat"><Icon name="lock" size={14} />Privat</span></Show>
                    </div>
                    <p class="profile-handle">@{profile().username}</p>
                    <Show when={profile().bio || isOwnProfile()}><p class={`profile-bio ${profile().bio ? '' : 'is-empty'}`}>{profile().bio || 'Adaugă o descriere, ca oamenii să știe ce te interesează.'}</p></Show>
                    <ul class="profile-public-details" aria-label="Detalii publice">
                      <Show when={profile().pronouns}><li>{profile().pronouns}</li></Show>
                      <Show when={profile().location}><li>{profile().location}</li></Show>
                      <Show when={publicWebsite(profile().website_url)}>{(website) => <li><a href={website()} target="_blank" rel="noopener noreferrer nofollow ugc">{new URL(website()).hostname} ↗</a></li>}</Show>
                      <Show when={joinedDate(profile().created_at)}><li>Membru din {joinedDate(profile().created_at)}</li></Show>
                    </ul>
                    <div class="profile-meta">
                      <span><strong>{profile().posts_count}</strong> {Number(profile().posts_count) === 1 ? 'postare' : 'postări'}</span>
                      <Show when={!profile().is_blocked && profile().can_view_content}>
                        <Show when={auth.isAuthenticated()} fallback={<><span><strong>{profile().followers_count}</strong> urmăritori</span><span><strong>{profile().following_count}</strong> urmăriri</span></>}>
                          <A href={`${profilePath(params.id)}/urmaritori`} class="profile-meta-link"><strong>{profile().followers_count}</strong> urmăritori</A>
                          <A href={`${profilePath(params.id)}/urmariri`} class="profile-meta-link"><strong>{profile().following_count}</strong> urmăriri</A>
                        </Show>
                      </Show>
                    </div>
                  </div>
                </Show>
                <Show when={error()}><p class="alert alert-error profile-alert" role="alert">{error()}</p></Show>
              </div>
            </section>

            <Show when={profile().can_view_content} fallback={<section class="profile-feed"><EmptyState icon="lock" title={unavailable().title} text={unavailable().text} /></section>}>
              <div class="profile-tabs" role="group" aria-label="Secțiunile profilului">
                <For each={tabs()}>{(tab) => (
                  <button type="button" aria-pressed={activeTab() === tab.id} class={activeTab() === tab.id ? 'is-active' : ''} onClick={() => { setSettingsInitialTab('privacy'); selectTab(tab.id); }}><Icon name={tab.icon} size={18} />{tab.label}</button>
                )}</For>
              </div>

              <Show when={isOwnProfile() && activeTab() === 'posts'}>
                <ProfileCompletion profile={profile()} actions={{ avatar: openAvatarSettings, bio: editProfileBio, post: createFirstPost, connection: discoverPeople }} />
              </Show>

              <Show when={activeTab() !== 'settings'} fallback={
                <Suspense fallback={<FeedSkeleton label="Se încarcă setările" />}><ProfileSettings profile={profile()} initialTab={settingsInitialTab()} onUpdate={() => loadProfile(params.id, false)} /></Suspense>
              }>
                <section class="profile-feed" aria-labelledby="profile-posts-title">
                  <h2 id="profile-posts-title" class="sr-only" tabIndex="-1">{activeTab() === 'media' ? 'Postări cu imagini' : 'Postări'}</h2>
                  <Show when={activeTab() === 'posts' && pinnedPost()} keyed>{(post) => (
                    <section class="profile-pinned" aria-label="Postare fixată">
                      <span class="privacy-badge">Fixată pe profil</span>
                      <PostCard post={post} onDelete={() => loadProfile(params.id, false)} onPinChange={refreshPin} />
                    </section>
                  )}</Show>
                  <Feed
                    ref={(control) => { feed = control; }}
                    source={`${params.id}:${auth.user()?.id || ''}:${activeTab()}`}
                    load={(limit, offset) => api.getUserPosts(params.id, limit, offset, activeTab() === 'media')}
                    exclude={activeTab() === 'posts' ? pinnedPost()?.id : undefined}
                    onDelete={() => setProfile((current) => ({ ...current, posts_count: Math.max(0, current.posts_count - 1) }))}
                    onPinChange={isOwnProfile() ? refreshPin : undefined}
                    empty={<Show when={!(activeTab() === 'posts' && pinnedPost())}><EmptyState icon={activeTab() === 'media' ? 'image' : 'comment'} title={activeTab() === 'media' ? 'Nicio imagine încă' : 'Nicio postare încă'} text={isOwnProfile() ? 'Ce publici tu apare aici.' : `${displayName(profile())} nu a publicat încă nimic aici.`} /></Show>}
                  />
                </section>
              </Show>
            </Show>
            <Show when={reporting()}><Suspense><ReportModal open targetType="user" targetId={profile().id} subjectLabel={`contul ${displayName(profile())}`} onClose={() => setReporting(false)} /></Suspense></Show>
          </Show>
        </Show>
      </main>
    </>
  );
}
