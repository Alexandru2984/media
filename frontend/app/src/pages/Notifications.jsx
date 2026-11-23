import { A, useNavigate, useSearchParams } from '@solidjs/router';
import { createEffect, createSignal, For, on, onCleanup, Show } from 'solid-js';
import { api } from '../api';
import { useAuth } from '../AuthContext';
import Navbar from '../components/Navbar';
import PageMeta from '../components/PageMeta';
import { getImageUrl, profilePath } from '../utils/urls';
import { appendNotifications, inboxFilter, INBOX_CATEGORIES, INBOX_STATUSES, notificationDestination } from '../utils/notifications';
import './Notifications.css';

const PAGE_SIZE = 20;

const notificationCopy = {
  follow_request: 'ți-a trimis o cerere de urmărire',
  follow_accepted: 'ți-a acceptat cererea de urmărire',
  new_follower: 'a început să te urmărească',
  post_like: 'a apreciat postarea ta',
  post_comment: 'a comentat la postarea ta',
};

const dateFormatter = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

function announceNotificationChange() {
  window.dispatchEvent(new CustomEvent('media:notifications-changed'));
}

export default function Notifications() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const statusFilter = () => inboxFilter(params.status, INBOX_STATUSES);
  const categoryFilter = () => inboxFilter(params.category, INBOX_CATEGORIES);
  const [notifications, setNotifications] = createSignal([]);
  const [loading, setLoading] = createSignal(true);
  const [loadingMore, setLoadingMore] = createSignal(false);
  const [refreshing, setRefreshing] = createSignal(false);
  const [hasMore, setHasMore] = createSignal(false);
  const [nextOffset, setNextOffset] = createSignal(0);
  const [pendingAction, setPendingAction] = createSignal('');
  const [error, setError] = createSignal('');
  const [actionError, setActionError] = createSignal('');
  const [announcement, setAnnouncement] = createSignal('');
  const [loadedForUser, setLoadedForUser] = createSignal(null);
  let alive = true, requestVersion = 0, mutationVersion = 0;
  onCleanup(() => { alive = false; requestVersion++; mutationVersion++; });
  const sameViewer = (viewer) => !auth.loading() && auth.user()?.id === viewer;
  const currentViewer = (viewer) => alive && sameViewer(viewer) && loadedForUser() === viewer;
  const busy = () => Boolean(pendingAction()) || refreshing();

  const loadNotifications = async ({ append = false, soft = false } = {}) => {
    if (append && (loadingMore() || busy() || !hasMore())) return;
    const viewer = auth.user()?.id;
    const status = statusFilter(), category = categoryFilter();
    const version = ++requestVersion;
    const current = () => currentViewer(viewer) && version === requestVersion
      && statusFilter() === status && categoryFilter() === category;
    const offset = append ? nextOffset() : 0;
    const limit = soft ? Math.min(50, Math.max(PAGE_SIZE, nextOffset())) : PAGE_SIZE;
    setLoading(!append && !soft);
    setLoadingMore(append);
    setRefreshing(soft);
    setError('');
    try {
      const data = await api.getNotifications(limit, offset, status, category);
      if (!current()) return;
      setNotifications((previous) => append ? appendNotifications(previous, data) : data);
      setNextOffset(offset + data.length);
      setHasMore(data.length === limit && offset + data.length < 500);
    } catch {
      if (!current()) return;
      if (!append) { setNotifications([]); setNextOffset(0); setHasMore(false); }
      setError('Notificările nu au putut fi încărcate. Încearcă din nou.');
    } finally {
      if (current()) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  };

  const mutate = async (key, operation, message, focusId) => {
    if (busy()) return;
    const viewer = auth.user()?.id;
    const version = ++mutationVersion;
    const current = () => currentViewer(viewer) && version === mutationVersion;
    const focused = document.activeElement;
    setPendingAction(key); setActionError(''); setAnnouncement('');
    try {
      await operation();
      // Links may have navigated away; still refresh the next navbar's badge.
      if (sameViewer(viewer)) announceNotificationChange();
      if (!current()) return;
      setAnnouncement(message);
      await loadNotifications({ soft: true });
    } catch (requestError) {
      if (!current()) return;
      if (requestError.status === 404) {
        setAnnouncement('Notificarea nu mai este disponibilă.');
        announceNotificationChange();
        await loadNotifications({ soft: true });
      } else setActionError('Modificarea nu a putut fi salvată. Încearcă din nou.');
    } finally {
      if (current()) {
        setPendingAction('');
        requestAnimationFrame(() => {
          if (!current() || focused?.isConnected || document.activeElement !== document.body) return;
          const target = document.getElementById(`notification-${focusId}`)?.querySelector('.notification-actions a')
            || document.getElementById('notifications-results-title');
          target?.focus({ preventScroll: true });
        });
      }
    }
  };

  const markRead = (notification) => {
    if (!notification.is_read) return mutate(`read:${notification.id}`,
      () => api.markNotificationRead(notification.id), 'Notificarea a fost marcată drept citită.', notification.id);
  };
  const toggleRead = (notification) => notification.is_read
    ? mutate(`unread:${notification.id}`, () => api.markNotificationUnread(notification.id),
      'Notificarea a fost marcată drept necitită.', notification.id)
    : markRead(notification);
  const markAllRead = () => mutate('read-all', () => api.markAllNotificationsRead(),
    'Toate notificările vizibile au fost marcate drept citite.');
  const dismissNotification = (notification) => mutate(`delete:${notification.id}`,
    () => api.deleteNotification(notification.id), 'Notificarea a fost ștearsă.', notification.id);

  createEffect(on(() => [auth.loading(), auth.user()?.id, statusFilter(), categoryFilter()], ([authLoading, viewer]) => {
    requestVersion++;
    setNotifications([]); setNextOffset(0); setHasMore(false);
    setError(''); setActionError(''); setAnnouncement('');
    if (loadedForUser() !== viewer || authLoading) {
      mutationVersion++; setPendingAction('');
    }
    setLoadedForUser(viewer || null);
    if (authLoading) { setLoading(true); return; }
    if (!viewer) { navigate('/login?next=%2Fnotificari', { replace: true }); return; }
    void loadNotifications();
  }));

  const changeFilter = (key, value) => setParams({ [key]: value === 'all' ? undefined : value });

  return (
    <>
      <PageMeta
        title="Notificări — Media"
        description="Activitatea recentă a contului tău Media."
        canonicalPath="/notificari"
        noIndex
      />
      <Navbar />
      <main class="notifications-page app-container">
        <header class="notifications-hero">
          <span class="notifications-hero-icon" aria-hidden="true">
            <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM9.8 21h4.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
          <div class="notifications-hero-copy">
            <p class="sidebar-eyebrow">Activitatea ta</p>
            <h1>Notificări</h1>
            <p>Aprecieri, comentarii și actualizări despre persoanele cu care te conectezi.</p>
          </div>
          <Show when={notifications().some((item) => !item.is_read)}>
            <button
              type="button"
              class="btn btn-secondary notifications-read-all"
              onClick={markAllRead}
              disabled={busy()}
            >
              {pendingAction() === 'read-all' ? 'Se actualizează…' : 'Marchează toate ca citite'}
            </button>
          </Show>
        </header>

        <section class="notifications-toolbar" aria-label="Filtre notificări">
          <div class="inbox-status-filters" role="group" aria-label="Starea notificărilor">
            <For each={INBOX_STATUSES}>{(option) => <button type="button"
              aria-pressed={statusFilter() === option.value} disabled={Boolean(pendingAction())}
              onClick={() => changeFilter('status', option.value)}>{option.label}</button>}</For>
          </div>
          <div class="inbox-category">
            <label for="inbox-category">Tipul activității</label>
            <select id="inbox-category" value={categoryFilter()} disabled={Boolean(pendingAction())}
              onChange={(event) => changeFilter('category', event.currentTarget.value)}>
              <For each={INBOX_CATEGORIES}>{(option) => <option value={option.value}>{option.label}</option>}</For>
            </select>
          </div>
        </section>
        <div class="notifications-results-heading">
          <h2 id="notifications-results-title" tabindex="-1">{statusFilter() === 'unread' ? 'De citit' : statusFilter() === 'read' ? 'Deja citite' : 'Activitate recentă'}</h2>
          <button type="button" class="btn btn-ghost" disabled={busy() || loading() || loadingMore()}
            onClick={() => void loadNotifications({ soft: true })}>Reîmprospătează</button>
        </div>
        <p class="inbox-retention">Până la 500 de notificări recente. Marcarea tuturor se aplică și celor din afara filtrului.</p>
        <p class="inbox-announcement" role="status">{refreshing() ? 'Se actualizează lista…' : announcement()}</p>
        <Show when={actionError()}><p class="alert alert-error notifications-alert" role="alert">{actionError()}</p></Show>
        <Show when={error()}><div class="alert alert-error notifications-alert" role="alert">
          <p>{error()}</p><button type="button" class="btn btn-secondary" disabled={busy() || loadingMore()}
            onClick={() => void loadNotifications({ append: notifications().length > 0 })}>Încearcă din nou</button>
        </div></Show>

        <Show
          when={!loading() && !auth.loading() && loadedForUser() === auth.user()?.id}
          fallback={<div class="surface skeleton"><div class="skeleton-lines"><div class="skeleton-line" /><div class="skeleton-line" /><div class="skeleton-line" /></div></div>}
        >
          <Show
            when={notifications().length > 0}
            fallback={
              <Show when={!error()}>
                <div class="surface state-card">
                  <div>
                    <span class="state-icon"><svg width="25" height="25" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21a9 9 0 1 0-9-9m5 0 2.5 2.5L16 9" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
                    <h3>{statusFilter() === 'unread' ? 'Nimic necitit în acest filtru' : 'Nicio notificare în acest filtru'}</h3>
                    <p>Interacțiunile noi vor apărea aici, fără să depindă de email.</p>
                    <Show when={statusFilter() !== 'all' || categoryFilter() !== 'all'}>
                      <button type="button" class="btn btn-secondary" onClick={() => setParams({ status: undefined, category: undefined })}>Vezi toate notificările</button>
                    </Show>
                  </div>
                </div>
              </Show>
            }
          >
            <div class="notifications-list" aria-busy={busy() || loadingMore()}>
              <For each={notifications()}>
                {(notification) => (
                  <article id={`notification-${notification.id}`} class={`surface notification-card ${notification.is_read ? '' : 'is-unread'}`}>
                    <Show when={!notification.is_read}><span class="notification-unread-dot" aria-label="Necitită" /></Show>
                    <A
                      href={profilePath(notification.actor.id)}
                      class="notification-avatar-link"
                      onClick={() => void markRead(notification)}
                      aria-label={`Deschide profilul ${notification.actor.username}`}
                    >
                      <Show
                        when={notification.actor.avatar_url}
                        fallback={<span class="notification-avatar avatar-fallback">{notification.actor.username.charAt(0).toUpperCase()}</span>}
                      >
                        <img class="notification-avatar avatar" src={getImageUrl(notification.actor.avatar_url)} alt="" loading="lazy" decoding="async" />
                      </Show>
                    </A>
                    <div class="notification-copy">
                      <p><A href={profilePath(notification.actor.id)} onClick={() => void markRead(notification)}>{notification.actor.username}</A> {notificationCopy[notification.kind] || 'are o actualizare pentru tine'}.</p>
                      <time datetime={notification.created_at}>{dateFormatter.format(new Date(notification.created_at))}</time>
                    </div>
                    <div class="notification-actions">
                      <A
                        href={notificationDestination(notification)}
                        class="btn btn-ghost"
                        onClick={() => void markRead(notification)}
                      >
                        {notification.kind === 'follow_request' ? 'Administrează' : 'Vezi'}
                      </A>
                      <button type="button" class="icon-button" onClick={() => toggleRead(notification)} disabled={busy()}
                        aria-label={notification.is_read ? 'Marchează drept necitită' : 'Marchează drept citită'}
                        title={notification.is_read ? 'Marchează drept necitită' : 'Marchează drept citită'}>
                        <Show when={!notification.is_read} fallback={<svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.8"/><path d="m3 6 9 7 9-7" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>}>
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5 12 4 4L19 6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" /></svg>
                        </Show>
                      </button>
                      <button type="button" class="icon-button notification-dismiss" onClick={() => dismissNotification(notification)} disabled={busy()} aria-label="Șterge notificarea" title="Șterge notificarea">
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
                      </button>
                    </div>
                  </article>
                )}
              </For>
            </div>
            <Show when={hasMore()}>
              <div class="feed-pagination"><button type="button" class="btn btn-secondary" onClick={() => loadNotifications({ append: true })} disabled={loadingMore() || busy()}>{loadingMore() ? 'Se încarcă…' : 'Încarcă mai multe'}</button></div>
            </Show>
          </Show>
        </Show>
      </main>
    </>
  );
}
