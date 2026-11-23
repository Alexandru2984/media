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
  { value: 'comments', label: 'Comentarii' },
];

export function inboxFilter(value, options) {
  return options.some((option) => option.value === value) ? value : 'all';
}

export function notificationDestination(notification) {
  if (notification.kind === 'follow_request') return '/cereri';
  if (['post_like', 'post_comment'].includes(notification.kind) && notification.post_id) {
    return postPath(notification.post_id);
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
