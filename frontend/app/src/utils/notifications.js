import { postPath, profilePath } from './urls.js';

export const INBOX_STATUSES = [
  { value: 'all', label: 'Toate' },
  { value: 'unread', label: 'Necitite' },
  { value: 'read', label: 'Citite' },
];

export const INBOX_CATEGORIES = [
  { value: 'all', label: 'Orice activitate' },
  { value: 'follows', label: 'Urmăriri' },
  { value: 'likes', label: 'Aprecieri' },
  { value: 'comments', label: 'Comentarii și răspunsuri' },
  { value: 'mentions', label: 'Mențiuni și citări' },
];

const COPY = {
  follow_request: 'ți-a trimis o cerere de urmărire',
  follow_accepted: 'ți-a acceptat cererea de urmărire',
  new_follower: 'a început să te urmărească',
  post_like: 'a reacționat la postarea ta',
  post_comment: 'a comentat la postarea ta',
  comment_reply: 'a răspuns la comentariul tău',
  comment_like: 'a apreciat comentariul tău',
  mention: 'te-a menționat',
  post_quote: 'a citat postarea ta',
};

export const notificationCopy = (kind) => COPY[kind] || 'are o actualizare pentru tine';

export function inboxFilter(value, options) {
  return options.some((option) => option.value === value) ? value : 'all';
}

export function notificationDestination(notification) {
  if (notification.kind === 'follow_request') return '/cereri';
  if (notification.post_id) {
    const comment = notification.comment_id ? `#comentariu-${encodeURIComponent(notification.comment_id)}` : '';
    return `${postPath(notification.post_id)}${comment}`;
  }
  return profilePath(notification.actor.id);
}

export function appendNotifications(previous, incoming) {
  const known = new Set(previous.map((item) => item.id));
  return [...previous, ...incoming.filter((item) => {
    if (known.has(item.id)) return false;
    known.add(item.id);
    return true;
  })];
}
