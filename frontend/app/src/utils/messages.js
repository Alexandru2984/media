/** Joins two chronological lists; a message read twice appears once. */
export function appendMessages(existing, incoming) {
  const known = new Set(existing.map((message) => message.id));
  return [...existing, ...incoming.filter((message) => !known.has(message.id) && known.add(message.id))];
}

/**
 * Applies the newest page to what is already shown, including removals and read
 * marks. Unchanged messages keep their identity, so their rows are not redrawn.
 */
export function mergeLatest(existing, latest) {
  const known = new Map(existing.map((message) => [message.id, message]));
  const newest = latest.map((message) => {
    const shown = known.get(message.id);
    return shown && shown.read === message.read ? shown : message;
  });
  // Without a shared message there may be a gap, so only the new page is certain.
  if (!latest.some((message) => known.has(message.id))) return newest;
  return [...existing.slice(0, Math.max(0, existing.findIndex((message) => message.created_at >= latest[0].created_at))), ...newest];
}
