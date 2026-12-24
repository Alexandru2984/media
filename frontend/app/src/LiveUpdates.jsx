import { createEffect, createSignal, on, onCleanup, onMount } from 'solid-js';
import { api, API_URL } from './api';
import { useAuth } from './AuthContext';

// One connection per tab feeds every screen. Events carry no content: they only
// say that something changed, and the authorized endpoints are read again.
const FALLBACK_INTERVAL_MS = 60_000;
const HIDDEN_GRACE_MS = 30_000;
const READY_TIMEOUT_MS = 3_000;
const EMPTY = Object.freeze({ notifications: 0, messages: 0 });
const [unread, setUnread] = createSignal(EMPTY);
const listeners = { messages: new Set(), notifications: new Set() };

export { unread };

/** Runs `handler` after each hint of that kind, until the owner is disposed. */
export function onLive(kind, handler) {
  listeners[kind].add(handler);
  onCleanup(() => listeners[kind].delete(handler));
}

let refreshCounts = () => {};
export const refreshUnread = (kind) => refreshCounts(kind);

export function LiveUpdates() {
  const auth = useAuth();
  const versions = { notifications: 0, messages: 0 };
  const timers = {};
  let source;
  let hiddenTimer;
  let readyTimer;

  const readers = {
    notifications: () => api.getUnreadNotificationCount(),
    messages: () => api.getUnreadMessageCount(),
  };

  refreshCounts = async (kind) => {
    const viewer = auth.user()?.id;
    if (!viewer || auth.loading()) return;
    const version = ++versions[kind];
    try {
      const { count } = await readers[kind]();
      if (version === versions[kind] && auth.user()?.id === viewer) {
        setUnread((current) => ({ ...current, [kind]: Math.max(0, Number(count) || 0) }));
      }
    } catch (error) {
      if (error.status === 401 && auth.user()?.id === viewer) setUnread(EMPTY);
    }
  };

  const refreshAll = () => { refreshCounts('notifications'); refreshCounts('messages'); };

  // A burst of events becomes one read.
  const receive = (kind) => {
    window.clearTimeout(timers[kind]);
    timers[kind] = window.setTimeout(() => {
      refreshCounts(kind);
      for (const handler of [...listeners[kind]]) handler();
    }, 250);
  };

  const disconnect = () => {
    window.clearTimeout(readyTimer);
    source?.close();
    source = undefined;
  };

  const connect = () => {
    if (!auth.user()?.id || document.visibilityState === 'hidden' || typeof EventSource === 'undefined') return;
    if (source && source.readyState !== EventSource.CLOSED) return;
    source = new EventSource(`${API_URL}/events`);
    // Also fires after a reconnect, when hints may have been missed.
    source.addEventListener('ready', () => {
      window.clearTimeout(readyTimer);
      receive('messages');
      receive('notifications');
    });
    source.addEventListener('messages', () => receive('messages'));
    source.addEventListener('notifications', () => receive('notifications'));
  };

  // A new stream reads the counters once it is ready, so nothing that changes
  // while connecting is missed. The timer covers refused or buffered streams.
  const start = () => {
    const previous = source;
    connect();
    if (!source || source === previous) { refreshAll(); return; }
    window.clearTimeout(readyTimer);
    readyTimer = window.setTimeout(refreshAll, READY_TIMEOUT_MS);
  };

  createEffect(on(() => [auth.loading(), auth.user()?.id], ([loading, viewer]) => {
    disconnect();
    versions.notifications += 1;
    versions.messages += 1;
    setUnread(EMPTY);
    if (loading || !viewer) return;
    start();
  }));

  onMount(() => {
    const changed = () => refreshCounts('notifications');
    const visibility = () => {
      window.clearTimeout(hiddenTimer);
      if (document.visibilityState === 'hidden') {
        hiddenTimer = window.setTimeout(disconnect, HIDDEN_GRACE_MS);
      } else {
        start();
      }
    };
    // Covers browsers, proxies or account limits that refuse the stream.
    const fallback = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      connect();
      if (source?.readyState !== EventSource.OPEN) refreshAll();
    }, FALLBACK_INTERVAL_MS);
    window.addEventListener('media:notifications-changed', changed);
    window.addEventListener('pagehide', disconnect);
    window.addEventListener('pageshow', connect);
    document.addEventListener('visibilitychange', visibility);
    onCleanup(() => {
      window.clearInterval(fallback);
      window.clearTimeout(hiddenTimer);
      Object.values(timers).forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener('media:notifications-changed', changed);
      window.removeEventListener('pagehide', disconnect);
      window.removeEventListener('pageshow', connect);
      document.removeEventListener('visibilitychange', visibility);
      disconnect();
    });
  });

  return null;
}
