export const displayName = (user) => user?.display_name || user?.username || '';

/** Stable color per account, so members without a photo stay recognizable. */
export function avatarHue(username) {
  let hash = 0;
  for (const character of String(username || '')) hash = (hash * 31 + character.codePointAt(0)) >>> 0;
  return hash % 360;
}

/** Romanian agreement: 1 apreciere, 2 aprecieri, 20 de aprecieri, 101 aprecieri. */
export function countLabel(value, one, many) {
  const count = Number(value) || 0;
  if (count === 1) return `1 ${one}`;
  const rest = count % 100;
  return `${count.toLocaleString('ro-RO')} ${count !== 0 && (rest === 0 || rest >= 20) ? 'de ' : ''}${many}`;
}
