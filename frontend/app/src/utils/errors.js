const TRANSPORT_CODES = new Set(['NETWORK_ERROR', 'REQUEST_TIMEOUT', 'INVALID_RESPONSE']);

/**
 * Explains a failed request. `byStatus` holds what a status means for this
 * action; limits, suspension and connection problems read the same everywhere.
 */
export function errorText(error, fallback, byStatus = {}) {
  if (TRANSPORT_CODES.has(error?.code)) return error.message;
  if (byStatus[error?.status]) return byStatus[error.status];
  if (error?.status === 429) return 'Ai făcut prea multe acțiuni într-un timp scurt. Așteaptă puțin și încearcă din nou.';
  if (error?.status === 401) return 'Sesiunea a expirat. Conectează-te din nou.';
  return fallback;
}
