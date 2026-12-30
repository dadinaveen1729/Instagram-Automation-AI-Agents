// "Sign in with Microsoft" for company accounts. It is on once the four values below are set.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const DAY_HALF = 12 * 3_600_000;
const SCOPE = 'openid profile email User.Read';

export function microsoftConfig(env = process.env) {
  const { MS_CLIENT_ID: id, MS_CLIENT_SECRET: secret, MS_TENANT: tenant, SESSION_SECRET: key, APP_URL: url } = env;
  // "common" and the like would let any Microsoft account reach the sign-in.
  if (!id || !secret || !key || !tenant || ['common', 'organizations', 'consumers'].includes(tenant)) return null;
  return { id, secret, tenant, key, url, domain: env.ALLOWED_DOMAIN || 'boostoxygen.com' };
}

const mac = (key, text) => createHmac('sha256', key).update(text).digest('base64url');

export function sign(data, key) {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url');
  return `${body}.${mac(key, body)}`;
}

export function read(token, key, now = Date.now()) {
  const [body, given = ''] = String(token || '').split('.');
  const expected = body ? mac(key, body) : '';
  if (!body || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString());
  return data.exp > now ? data : null;
}

const cookies = (req) => Object.fromEntries((req.headers.cookie || '').split(';').map((c) => c.trim().split('=')));
const cookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${seconds}`;

export const signedInUser = (req, key) => read(cookies(req).bs_session, key)?.email || null;

export const sessionCookie = (email, key) => cookie('bs_session', sign({ email, exp: Date.now() + DAY_HALF }, key), DAY_HALF / 1000);

// Handles the two sign-in addresses. Returns false for every other path.
export async function microsoftRoutes(req, res, url, ms, fetcher = fetch) {
  const redirectUri = `${ms.url || `https://${req.headers.host}`}/api/auth/microsoft/callback`;
  const go = (location, set) => { res.writeHead(302, { location, ...(set ? { 'set-cookie': set } : {}) }); res.end(); };
  const refuse = (text) => { res.writeHead(403, { 'content-type': 'text/plain' }); res.end(`${text} Open the home page to try again.`); };
  const login = `https://login.microsoftonline.com/${encodeURIComponent(ms.tenant)}/oauth2/v2.0`;

  if (url.pathname === '/api/auth/microsoft/start') {
    const nonce = randomBytes(16).toString('hex');
    const query = new URLSearchParams({ client_id: ms.id, response_type: 'code', redirect_uri: redirectUri, response_mode: 'query', scope: SCOPE, state: nonce, prompt: 'select_account' });
    go(`${login}/authorize?${query}`, cookie('bs_state', nonce, 600));
    return true;
  }
  if (url.pathname !== '/api/auth/microsoft/callback') return false;

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== cookies(req).bs_state) { refuse('Sign-in was not completed.'); return true; }
  const token = await fetcher(`${login}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: ms.id, client_secret: ms.secret, grant_type: 'authorization_code', code, redirect_uri: redirectUri, scope: SCOPE }),
  }).then((r) => r.json());
  if (!token.access_token) { refuse('Microsoft did not accept the sign-in.'); return true; }
  const me = await fetcher('https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName', { headers: { authorization: `Bearer ${token.access_token}` } }).then((r) => r.json());
  const email = String(me.userPrincipalName || '').toLowerCase();
  if (!email.endsWith(`@${ms.domain}`)) { refuse(`Only ${ms.domain} accounts can sign in.`); return true; }
  go('/', sessionCookie(email, ms.key));
  return true;
}
