// The rules for web requests to the room server, apart from Cloudflare (worker.js): which pages may use it, room codes
// and how a message is read.

// each server's own pages, by its ORIGINS variable (cloudflare.config.ts): the site, the PR previews, a local build
const ORIGINS = {
  live: /^https:\/\/chess-replay\.onrender\.com$/,
  test: /^https:\/\/chess-replay-pr-\d+\.onrender\.com$/,
  local: /^http:\/\/(127\.0\.0\.1|localhost):8765$/,
};
export const allowed = (origin, rule) => Object.hasOwn(ORIGINS, rule) && !!origin && ORIGINS[rule].test(origin);

// a room's code: ten characters, without those easily taken for another (0 o, 1 i l)
const LETTERS = '23456789abcdefghjkmnpqrstuvwxyz';
export const newCode = (bytes) => Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('');
export const CODE_RE = new RegExp(`^[${LETTERS}]{10}$`);

// a message's size limit, in bytes
export const MAX = 4096;
// A message or request body: { value } an object, { big } over the limit, {} for anything else
export function read(data) {
  if (typeof data !== 'string') return {};
  if (data.length > MAX || new TextEncoder().encode(data).length > MAX) return { big: true };
  try {
    const value = JSON.parse(data);
    return value && typeof value === 'object' && !Array.isArray(value) ? { value } : {};
  } catch (e) {
    return {};
  }
}
