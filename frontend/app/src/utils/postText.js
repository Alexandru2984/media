// Return text tokens, never HTML. Hashtags and mentions follow the same rules
// as `backend/src/text.rs`; URL fragments and email-like text stay untouched.
const PATTERN = /(^|[\s([{,;:!?])(?:(#\p{L}[\p{L}\p{M}\p{N}_]{1,31})(?![\p{L}\p{M}\p{N}_])|(@[A-Za-z0-9_.]+)|(https?:\/\/[^\s<>"'`]+))/gu;
const USERNAME = /^(?=.{3,32}$)[A-Za-z0-9](?:[A-Za-z0-9_]|\.(?!\.))*$/;

function webAddress(value) {
  // Punctuation that ends the sentence is not part of the address.
  let address = value.replace(/[.,;:!?…]+$/u, '');
  while (address.endsWith(')') && address.split(')').length > address.split('(').length) address = address.slice(0, -1);
  try {
    const url = new URL(address);
    if (url.username || url.password || !url.hostname.includes('.')) return null;
    return { text: address, href: url.href };
  } catch {
    return null;
  }
}

export function tokenizePostText(value) {
  const text = typeof value === 'string' ? value : '';
  const tokens = [];
  let position = 0;
  const push = (start, token) => {
    if (start > position) tokens.push({ text: text.slice(position, start) });
    tokens.push(token);
    position = start + token.text.length;
  };
  for (const match of text.matchAll(PATTERN)) {
    const start = match.index + match[1].length;
    const [, , tag, mention, address] = match;
    if (tag) push(start, { text: tag, query: tag.normalize('NFC') });
    if (mention) {
      const name = mention.slice(1).replace(/\.+$/, '');
      if (USERNAME.test(name)) push(start, { text: `@${name}`, username: name });
    }
    const link = address && webAddress(address);
    if (link) push(start, link);
  }
  if (position < text.length) tokens.push({ text: text.slice(position) });
  return tokens;
}

/** The unfinished `@name` right before the caret, if any. */
export function mentionAtCaret(value, caret) {
  const match = /(^|[\s([{,;:!?])@([A-Za-z0-9_.]{1,32})$/.exec(String(value).slice(0, caret));
  return match ? { query: match[2], start: caret - match[2].length - 1 } : null;
}
