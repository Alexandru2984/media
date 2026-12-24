export const REACTIONS = [
  { id: 'love', emoji: '❤️', label: 'Îmi place' },
  { id: 'laugh', emoji: '😂', label: 'Amuzant' },
  { id: 'wow', emoji: '😮', label: 'Uimitor' },
  { id: 'sad', emoji: '😢', label: 'Trist' },
  { id: 'clap', emoji: '👏', label: 'Bravo' },
  { id: 'fire', emoji: '🔥', label: 'Grozav' },
];

export const reactionOf = (id) => REACTIONS.find((reaction) => reaction.id === id);

/** Most used first; unknown kinds from a newer server are skipped. */
export function topReactions(reactions, limit = 3) {
  return (Array.isArray(reactions) ? reactions : [])
    .filter((item) => item.count > 0 && reactionOf(item.reaction))
    .sort((left, right) => right.count - left.count)
    .slice(0, limit)
    .map((item) => reactionOf(item.reaction).emoji);
}
