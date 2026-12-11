/**
 * Returns true when the incoming request originates from localhost
 * (so development/testing uses test codes in `voting_codes` instead of
 * touching production codes in `official_codes`).
 *
 * Optional .env override: USE_TEST_CODES=true | false
 */
export function isLocalhostRequest(req) {
  const override = (process.env.USE_TEST_CODES || '').trim().toLowerCase();
  if (override === 'true' || override === '1') return true;
  if (override === 'false' || override === '0') return false;

  const rawHost = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  if (!rawHost) return false;

  // Strip port (handles IPv4/domain:port and [::1]:port)
  const hostname = rawHost.startsWith('[')
    ? rawHost.slice(0, rawHost.indexOf(']') + 1)
    : rawHost.split(':')[0];

  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1' ||
    hostname.endsWith('.localhost')
  );
}
