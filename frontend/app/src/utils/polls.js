export const MAXIMUM_POLL_OPTIONS = 4;
export const POLL_LABEL_LIMIT = 80;
export const POLL_DURATIONS = [[6, '6 ore'], [24, '1 zi'], [72, '3 zile'], [168, '7 zile']];
export const emptyPoll = () => ({ options: ['', ''], hours: 24 });

/** The request body for a poll, or null while the server would refuse it. */
export function pollPayload(poll) {
  if (!poll) return null;
  const options = poll.options.map((option) => option.trim());
  const usable = options.length >= 2 && options.length <= MAXIMUM_POLL_OPTIONS
    && options.every((option) => option && [...option].length <= POLL_LABEL_LIMIT && !/[\u0000-\u001f\u007f-\u009f]/u.test(option))
    && new Set(options.map((option) => option.toLowerCase())).size === options.length;
  return usable ? { options, duration_hours: poll.hours } : null;
}
