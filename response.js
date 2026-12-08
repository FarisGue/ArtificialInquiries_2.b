'use strict';

const $ = id => document.getElementById(id);
const STORAGE_KEY = 'artinq.omeka.config.v1';
const literals = ['title', 'taskName', 'importance', 'frequency', 'assistanceLevel', 'explanation'];
const relations = { usesAIRole: 'AIRole', keepsHumanResponsibility: 'HumanResponsibility', generatesReflection: 'Reflection' };
const term = field => field === 'title' ? 'dcterms:title' : `artinq:${field}`;
let config = null;
let properties = new Map();
let classes = new Map();
let tasks = [];
let editing = null;
let exercises = [], editingExercise = null, exerciseTemplateId = null;
let busy = false;
const GUEST_STORAGE_KEY = 'artinq.omeka.guest.v1';
let guestSession = null;
const GITHUB_CLIENT_ID = 'Ov23liCkVkoqie8A6Ggb';
const GITHUB_STATE_KEY = 'artinq.github.oauth.state.v1';
const GITHUB_TOKEN_KEY = 'artinq.github.access-token.v1';
const GITHUB_USER_KEY = 'artinq.github.user.v1';
const GOOGLE_CLIENT_ID = '1067324996759-21ou2rep8ddh01en6fi6m2gp9k1nkhg4.apps.googleusercontent.com';
const GOOGLE_STATE_KEY = 'artinq.google.oauth.state.v1';
const GOOGLE_TOKEN_KEY = 'artinq.google.access-token.v1';
const GOOGLE_USER_KEY = 'artinq.google.user.v1';
const CAS_PENDING_KEY = 'artinq.cas.pending.v1';
const CAS_AUTHENTICATED_KEY = 'cas_authenticated';
const CAS_USER_KEY = 'cas_user';
const CAS_ATTRIBUTES_KEY = 'cas_attributes';
const CURRENT_SURVEY_KEY = 'artinq_current_survey_id';
const COMMON_OMEKA_PROXY = 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy';
const COMMON_OMEKA_RESOURCES = new Set(['items', 'resource_classes', 'properties', 'resource_templates', 'vocabularies']);
const OMEKA_CRUD_CONFIG_MESSAGE = 'Omeka configuration required. Please configure the Omeka base URL and API keys before creating or modifying tasks.';
const EXERCISE_CRUD_CONFIG_MESSAGE = 'Omeka configuration required. Please configure the Omeka base URL and API keys before creating or modifying exercises.';

function githubRedirectUri() {
  return ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? 'http://127.0.0.1:5500/github-callback.html'
    : 'https://FarisGue.github.io/ArtificialInquiries_2.b/github-callback.html';
}
function randomGithubState() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}
function githubStatus(user = null) {
  $('github-auth-status').textContent = user ? `Authenticated with GitHub as ${user.login}` : 'Not authenticated with GitHub';
  $('github-auth-status').dataset.state = user ? 'connected' : 'disconnected';
  $('github-user').hidden = !user;
  if (user) {
    $('github-avatar').src = user.avatar_url;
    $('github-avatar').alt = `${user.login}'s GitHub avatar`;
    $('github-profile').href = user.html_url;
    $('github-profile').textContent = user.name || user.login;
  } else {
    $('github-avatar').removeAttribute?.('src');
    $('github-avatar').alt = '';
    $('github-profile').removeAttribute?.('href');
    $('github-profile').textContent = '';
  }
}
function loginWithGithub() {
  const state = randomGithubState();
  sessionStorage.setItem(GITHUB_STATE_KEY, state);
  const authorize = new URL('https://github.com/login/oauth/authorize');
  authorize.searchParams.set('client_id', GITHUB_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', githubRedirectUri());
  authorize.searchParams.set('state', state);
  // An omitted scope is the minimum needed to read the authenticated public profile.
  location.assign(authorize.href);
}
function logoutGithub() {
  for (const key of [GITHUB_TOKEN_KEY, GITHUB_USER_KEY, GITHUB_STATE_KEY]) sessionStorage.removeItem(key);
  githubStatus();
  $('github-auth-message').textContent = 'GitHub session data removed. Your Omeka session is unchanged.';
}
function restoreGithubSession() {
  try {
    const user = JSON.parse(sessionStorage.getItem(GITHUB_USER_KEY) || 'null');
    if (!user || typeof user.login !== 'string' || typeof user.avatar_url !== 'string' || typeof user.html_url !== 'string') {
      sessionStorage.removeItem(GITHUB_USER_KEY);
      githubStatus();
      return;
    }
    githubStatus(user);
  } catch {
    try { sessionStorage.removeItem(GITHUB_USER_KEY); } catch { /* Storage may be unavailable. */ }
    githubStatus();
  }
}

function googleRedirectUri() {
  return ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? 'http://127.0.0.1:5500/google-callback.html'
    : 'https://FarisGue.github.io/ArtificialInquiries_2.b/google-callback.html';
}
function googleStatus(user = null) {
  $('google-auth-status').textContent = user ? `Authenticated with Google as ${user.email || user.name}` : 'Not authenticated with Google';
  $('google-auth-status').dataset.state = user ? 'connected' : 'disconnected';
  $('google-user').hidden = !user;
  if (user) {
    $('google-avatar').src = user.picture;
    $('google-avatar').alt = `${user.name || user.email}'s Google profile picture`;
    $('google-profile').textContent = user.name ? `${user.name} (${user.email})` : user.email;
  } else {
    $('google-avatar').removeAttribute?.('src');
    $('google-avatar').alt = '';
    $('google-profile').textContent = '';
  }
}
function loginWithGoogle() {
  const state = randomGithubState();
  sessionStorage.setItem(GOOGLE_STATE_KEY, state);
  const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  authorize.searchParams.set('client_id', GOOGLE_CLIENT_ID);
  authorize.searchParams.set('redirect_uri', googleRedirectUri());
  authorize.searchParams.set('response_type', 'code');
  authorize.searchParams.set('scope', 'openid email profile');
  authorize.searchParams.set('state', state);
  authorize.searchParams.set('access_type', 'online');
  authorize.searchParams.set('prompt', 'select_account');
  location.assign(authorize.href);
}
function logoutGoogle() {
  for (const key of [GOOGLE_TOKEN_KEY, GOOGLE_USER_KEY, GOOGLE_STATE_KEY]) sessionStorage.removeItem(key);
  googleStatus();
  $('google-auth-message').textContent = 'Google session data removed. Your GitHub and Omeka sessions are unchanged.';
}
function restoreGoogleSession() {
  try {
    const user = JSON.parse(sessionStorage.getItem(GOOGLE_USER_KEY) || 'null');
    if (!user || typeof user.sub !== 'string' || typeof user.email !== 'string' || typeof user.picture !== 'string') {
      sessionStorage.removeItem(GOOGLE_USER_KEY);
      googleStatus();
      return;
    }
    googleStatus(user);
  } catch {
    try { sessionStorage.removeItem(GOOGLE_USER_KEY); } catch { /* Storage may be unavailable. */ }
    googleStatus();
  }
}

function casServiceUrl() {
  return ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? 'http://127.0.0.1:5500/cas-callback.html'
    : 'https://FarisGue.github.io/ArtificialInquiries_2.b/cas-callback.html';
}
function configuredCasServer() {
  const raw = typeof window.CAS_SERVER_URL === 'string' ? window.CAS_SERVER_URL.trim() : '';
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    url.pathname = url.pathname.replace(/\/+$/, '');
    return url;
  } catch { return null; }
}
function casStatus(user = null) {
  $('cas-auth-status').textContent = user ? `Authenticated with CAS as ${user}` : 'Not authenticated';
  $('cas-auth-status').dataset.state = user ? 'connected' : 'disconnected';
}
function loginWithCas() {
  const server = configuredCasServer();
  if (!server) {
    $('cas-auth-message').textContent = 'CAS authentication is not configured yet.';
    return;
  }
  sessionStorage.setItem(CAS_PENDING_KEY, String(Date.now()));
  const login = new URL(`${server.href.replace(/\/+$/, '')}/login`);
  login.searchParams.set('service', casServiceUrl());
  location.assign(login.href);
}
function logoutCas() {
  const server = configuredCasServer();
  for (const key of [CAS_PENDING_KEY, CAS_AUTHENTICATED_KEY, CAS_USER_KEY, CAS_ATTRIBUTES_KEY]) sessionStorage.removeItem(key);
  casStatus();
  if (!server) {
    $('cas-auth-message').textContent = 'CAS authentication is not configured yet.';
    return;
  }
  $('cas-auth-message').textContent = 'CAS session data removed from this tab. Redirecting to Paris 8 CAS logout.';
  location.assign(`${server.href.replace(/\/+$/, '')}/logout`);
}
function restoreCasSession() {
  const server = configuredCasServer();
  $('login-cas').disabled = !server;
  if (!server) {
    casStatus();
    $('cas-auth-message').textContent = 'CAS authentication is not configured yet.';
    return;
  }
  try {
    const authenticated = sessionStorage.getItem(CAS_AUTHENTICATED_KEY) === 'true';
    const user = sessionStorage.getItem(CAS_USER_KEY);
    JSON.parse(sessionStorage.getItem(CAS_ATTRIBUTES_KEY) || '{}');
    if (!authenticated || !user) {
      casStatus();
      $('cas-auth-message').textContent = 'Continue with the official Paris 8 CAS service.';
      return;
    }
    casStatus(user);
    $('cas-auth-message').textContent = 'CAS authentication data is kept only for this tab’s session.';
  } catch { logoutCas(); }
}

function getAuthenticatedParticipantIdentity() {
  // 1. GitHub
  try {
    const githubUser = JSON.parse(
      sessionStorage.getItem(GITHUB_USER_KEY) || 'null'
    );

    if (githubUser?.login) {
      return {
        account: githubUser.login,
        service: 'GitHub',
        displayName: githubUser.name || githubUser.login
      };
    }
  } catch {
    // Ignore invalid GitHub session data.
  }

  // 2. Google
  try {
    const googleUser = JSON.parse(
      sessionStorage.getItem(GOOGLE_USER_KEY) || 'null'
    );

    if (googleUser?.email) {
      return {
        account: googleUser.email,
        service: 'Google',
        displayName: googleUser.name || googleUser.email
      };
    }
  } catch {
    // Ignore invalid Google session data.
  }

  // 3. CAS Paris 8
  try {
    const authenticated =
      sessionStorage.getItem(CAS_AUTHENTICATED_KEY) === 'true';

    const casUser = sessionStorage.getItem(CAS_USER_KEY);

    if (authenticated && casUser) {
      return {
        account: casUser,
        service: 'CAS paris 8',
        displayName: casUser
      };
    }
  } catch {
    // Ignore invalid CAS session data.
  }

  return null;
}

async function commonOmekaRequest(resource, { method = 'GET', params = {}, body } = {}) {
  if (!COMMON_OMEKA_RESOURCES.has(resource)) throw new Error('Unsupported common Omeka resource.');
  const writing = ['POST', 'PATCH', 'DELETE'].includes(method);
  const checking = method === 'GET' && resource === 'items' && params.action === 'writable';
  if (method !== 'GET' && !writing) throw new Error('Unsupported common Omeka method.');
  if (writing && resource !== 'items') throw new Error('Only items can be written in common Omeka.');
  const url = new URL(COMMON_OMEKA_PROXY);
  url.searchParams.set('resource', resource);

  const headers = { Accept: 'application/ld+json' };
  if (writing || checking) {
    const token = sessionStorage.getItem(GITHUB_TOKEN_KEY);
    if (!token) throw new Error('Sign in with GitHub to write to the common Omeka database.');
    headers.Authorization = `Bearer ${token}`;
    if (writing && method !== 'DELETE') headers['Content-Type'] = 'application/json';
    if (writing && method !== 'POST') url.searchParams.set('id', String(params.id));
  }
  for (const [name, value] of Object.entries(params)) {
    if (writing || ['resource', 'key_identity', 'key_credential'].includes(name.toLowerCase()) || value === undefined || value === null) continue;
    if (Array.isArray(value)) value.forEach(entry => url.searchParams.append(name, String(entry)));
    else url.searchParams.set(name, String(value));
  }
  const response = await fetch(url, {
    method,
    headers,
    body: writing && method !== 'DELETE' ? JSON.stringify(body) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  });
  if (!response.ok) {
    if (writing && response.status === 401) throw new Error('Sign in again with GitHub to write to the common Omeka database.');
    if (writing && response.status === 403) throw new Error('This GitHub account is not authorized to write to the common Omeka database.');
    if (writing && response.status === 503) throw new Error('Common Omeka writes are not configured on Vercel.');
    throw new Error(`Common Omeka request failed (HTTP ${response.status}).`);
  }
  if (method === 'DELETE') return;
  const data = await response.json();
  if (writing || checking ? !data || typeof data !== 'object' || Array.isArray(data) : !Array.isArray(data)) {
    throw new Error('The common Omeka database returned an unexpected response.');
  }
  return data;
}
function fetchCommonOmeka(resource, params = {}) {
  return commonOmekaRequest(resource, { params });
}
function renderCommonExercises(exercises) {
  const list = $('common-exercise-list');
  list.replaceChildren();
  for (const exercise of exercises) {
    const item = document.createElement('li');
    item.textContent = titleOf(exercise);
    list.append(item);
  }
  list.hidden = exercises.length === 0;
}
async function testCommonOmeka() {
  const button = $('test-common-omeka');
  button.disabled = true;
  $('common-omeka-status').textContent = 'Connecting...';
  $('common-omeka-status').dataset.state = 'connecting';
  try {
    const { classes: commonClasses } = await discover({ forTasks: false });
    const classId = commonClasses.get('artinq:Exercice');
    if (!classId) throw new Error('The artinq:Exercice class was not found in Omeka.');
    const exercises = await allCommonOmeka('items', { resource_class_id: classId });
    renderCommonExercises(exercises);
    $('common-omeka-status').textContent = 'Connected';
    $('common-omeka-status').dataset.state = 'connected';
    $('common-omeka-message').textContent = `Connected to common Omeka database. ${exercises.length} exercise${exercises.length === 1 ? '' : 's'} returned.`;
  } catch (error) {
    $('common-omeka-status').textContent = 'Connection error';
    $('common-omeka-status').dataset.state = 'error';
    $('common-omeka-message').textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

// Two independent mechanisms: request() uses manually configured admin API keys
// for CRUD. guestRequest() uses ONLY the Guest login's temporary session_token.
// Guest 3.4.45 returns data.session_token with key_identity/key_credential.
// Never copy these into config/localStorage or send admin keys to Guest routes.
function guestBase() {
  const url = new URL($('base-url').value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Enter a valid Omeka HTTP(S) base URL without credentials or query parameters.');
  return url.href.replace(/\/+$/, '').replace(/\/api$/, '');
}
function guestStatus(email = null, error = false) {
  $('user-auth-status').textContent = error ? 'Authentication error' : email ? `Authenticated as ${email}` : 'Not authenticated';
  $('user-auth-status').dataset.state = error ? 'error' : email ? 'connected' : 'disconnected';
}
function clearGuestSession() {
  guestSession = null;
  try { sessionStorage.removeItem(GUEST_STORAGE_KEY); } catch { /* Memory-only session when storage is unavailable. */ }
  $('user-password').value = '';
  guestStatus();
}
// Temporary console diagnostics: copy and redact before logging, including nested
// credentials and any occurrences of their values in server error messages.
function safeGuestResponse(data, extraSecrets = []) {
  const secrets = [...extraSecrets];
  const sensitive = /password|credential|token|secret|authorization|cookie|key_identity/i;
  function collect(value, hidden = false) {
    if (typeof value === 'string' && hidden && value) secrets.push(value);
    else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) collect(child, hidden || sensitive.test(key));
  }
  collect(data);
  function copy(value) {
    if (typeof value === 'string') {
      for (const secret of secrets.filter(Boolean)) for (const variant of [secret, encodeURIComponent(secret)]) value = value.split(variant).join('[REDACTED]');
      return redact(value);
    }
    if (Array.isArray(value)) return value.map(copy);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, sensitive.test(key) ? '[REDACTED]' : copy(child)]));
    return value;
  }
  return copy(data);
}
function guestErrorMessage(data) {
  const messages = [];
  function collect(value) {
    if (typeof value === 'string' && value !== '[REDACTED]') messages.push(value);
    else if (value && typeof value === 'object') Object.values(value).forEach(collect);
  }
  collect(data?.message || data?.data);
  return messages.join(' ').slice(0, 1000);
}
async function guestRequest(path, { base, session = null, body } = {}) {
  const url = new URL(`${base}/api/${path}`);
  if (session) {
    if (session.base !== base) throw new Error('Guest session belongs to a different Omeka server. Log in again.');
    if (session.identity && session.credential && !path.startsWith('guest/')) {
      url.searchParams.set('key_identity', session.identity);
      url.searchParams.set('key_credential', session.credential);
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    // Canonical Guest routes use cookies; users/me authenticates the returned keys.
    const formLogin = (path === 'guest/login' || path === 'login') && body instanceof URLSearchParams;
    const response = await fetch(url, { method: path.endsWith('/me') ? 'GET' : 'POST', headers: body ? { Accept: 'application/json', 'Content-Type': formLogin ? 'application/x-www-form-urlencoded;charset=UTF-8' : 'application/json' } : { Accept: 'application/json' }, body: body ? (formLogin ? body.toString() : JSON.stringify(body)) : undefined, credentials: path === 'users/me' ? 'omit' : 'include', cache: 'no-store', referrerPolicy: 'no-referrer', redirect: 'error', signal: controller.signal });
    // Never put Guest request/response bodies in debug: login contains secrets.
    debug(url, response.status, 'Guest authentication response (body omitted).');
    const raw = await response.text();
    let data;
    const endpoint = `${url.origin}${url.pathname}`;
    try { data = JSON.parse(raw); } catch {
      console.info('Guest response', { endpoint, status: response.status, response: '[unparseable body omitted]' });
      const error = new Error('Omeka responded, but the Guest login response could not be parsed.');
      error.status = response.status;
      throw error;
    }
    const safe = safeGuestResponse(data, [formLogin ? body.get('password') : body?.password]);
    console.info('Guest response', { endpoint, status: response.status, response: safe });
    if (!response.ok || data?.status === 'error' || data?.status === 'fail') {
      const error = new Error(guestErrorMessage(safe) || (path.endsWith('login')
        ? 'Login failed: check email/password, account activation, and the roles allowed to log in via Guest API.'
        : 'Guest session is invalid or expired. Please log in again.'));
      error.status = response.status;
      error.guestRejected = data?.status === 'error' || data?.status === 'fail';
      error.invalidSession = !path.endsWith('login') && ([401, 403].includes(response.status) || (response.ok && ['error', 'fail'].includes(data?.status)));
      throw error;
    }
    if (path !== 'users/me' && data?.status !== 'success') throw new Error('Omeka did not return a successful Guest jSend response.');
    return data;
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) throw new Error('Omeka unavailable or CORS/network request blocked. Check the server, allowed origin, JSON preflight, HTTPS and local-network permissions.');
    throw error;
  } finally { clearTimeout(timer); }
}
async function getCurrentUser() {
  if (!guestSession) { guestStatus(); return null; }
  if (guestBase() !== guestSession.base) { clearGuestSession(); throw new Error('Omeka URL changed. Log in to the selected server.'); }
  try {
    const response = await guestRequest(guestSession.identity ? 'users/me' : 'guest/me', { base: guestSession.base, session: guestSession });
    const user = response?.data?.user || response?.data || response;
    if (!user || typeof user['o:email'] !== 'string' || !user['o:email']) throw new Error('Guest did not return a valid current user. Authentication could not be verified.');
    guestStatus(user['o:email']);
    return user;
  } catch (error) {
    // Optional verification must not overwrite a login confirmed by Omeka.
    if (guestSession?.authenticated && guestSession.email) {
      guestStatus(guestSession.email);
      $('user-auth-message').textContent = 'Login remains confirmed. Optional user verification could not be completed.';
      return null;
    }
    if (error.invalidSession) clearGuestSession();
    guestStatus(null, true);
    throw error;
  }
}
async function loginUser() {
  if (!$('user-auth-form').reportValidity()) throw new Error('Enter a valid email and password.');
  if (guestSession) throw new Error('Log out of the existing Guest session before logging in again.');
  const base = guestBase();
  const email = $('user-email').value.trim();
  const password = $('user-password').value;
  if (!email || !password) throw new Error('Enter a valid email and password.');
  const body = new URLSearchParams();
  body.set('email', email);
  body.set('password', password);
  let response;
  try {
    try { response = await guestRequest('guest/login', { base, body }); }
    catch (error) {
      // Retry a Guest rejection or unavailable route once with the same form body.
      // Network errors and malformed HTTP 200 responses are not retried.
      if (!error.guestRejected && ![404, 405].includes(error.status)) throw error;
      response = await guestRequest('login', { base, body });
    }
  }
  finally { $('user-password').value = ''; }
  if (response.data?.login === null || response.data?.login === false) throw new Error('Omeka requires an additional login step (such as two-factor authentication). Complete it in Omeka before continuing.');
  const token = response.data?.session_token || response.data;
  const hasKeys = typeof token?.key_identity === 'string' && token.key_identity && typeof token?.key_credential === 'string' && token.key_credential;
  // Cookie-only success is verified through guest/me, never trusted on its own.
  guestSession = hasKeys ? { base, identity: token.key_identity, credential: token.key_credential } : { base, cookie: true };
  const loginConfirmed = response.status === 'success' && response.data?.login === true;
  const user = response.data?.user;
  if (loginConfirmed && typeof user?.['o:email'] === 'string' && user['o:email']) {
    // The login response is authoritative; no second request is needed for UI success.
    Object.assign(guestSession, {
      authenticated: true,
      email: user['o:email'],
      name: typeof user['o:name'] === 'string' ? user['o:name'] : '',
      role: typeof user['o:role'] === 'string' ? user['o:role'] : '',
    });
    guestStatus(guestSession.email);
  }
  let saved = true;
  try { sessionStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(guestSession)); } catch { saved = false; }
  // Older compatibility responses may omit user data and still need verification.
  if (!guestSession.authenticated) await getCurrentUser();
  $('user-auth-message').textContent = saved ? 'Login successful.' : 'Login successful. Browser session storage is unavailable; this login lasts until the page reloads.';
}
async function logoutUser() {
  const session = guestSession;
  try {
    if (session) {
      try { await guestRequest('guest/logout', { base: session.base, session }); }
      catch (error) {
        // Compatibility logout revokes returned tokens if the cookie is missing.
        if (!session.identity || (!error.invalidSession && ![404, 405].includes(error.status))) throw error;
        await guestRequest('logout', { base: session.base, session });
      }
    }
    $('user-auth-message').textContent = 'Logged out. Guest session data removed.';
  } catch (error) {
    $('user-auth-message').textContent = error.invalidSession ? 'Session already invalid or expired. Local session data removed.' : `Local session data removed, but server logout could not be confirmed. ${error.message}`;
  } finally { clearGuestSession(); }
}
function runGuest(action) {
  // Share the operation lock without changing the CRUD connection indicator.
  return run(async () => {
    try { await action(); }
    catch (error) { guestStatus(null, true); $('user-auth-message').textContent = error.message; }
  });
}
function restoreGuestSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(GUEST_STORAGE_KEY) || 'null');
    if (!saved) return;
    const hasKeys = typeof saved.identity === 'string' && saved.identity && typeof saved.credential === 'string' && saved.credential;
    if (saved.base !== guestBase() || (!hasKeys && saved.cookie !== true)) { clearGuestSession(); return; }
    guestSession = hasKeys ? { base: saved.base, identity: saved.identity, credential: saved.credential } : { base: saved.base, cookie: true };
    if (saved.authenticated === true && typeof saved.email === 'string' && saved.email) {
      Object.assign(guestSession, { authenticated: true, email: saved.email,
        name: typeof saved.name === 'string' ? saved.name : '',
        role: typeof saved.role === 'string' ? saved.role : '' });
      guestStatus(guestSession.email);
    }
    runGuest(getCurrentUser);
  } catch { clearGuestSession(); }
}

function showStatus(label) {
  $('api-status').textContent = label;
  $('api-status').dataset.state = label.toLowerCase().replace('...', '');
}
function showMessage(message, kind = 'info') {
  $('message').textContent = message;
  $('message').dataset.kind = kind;
  $('message').hidden = false;
}
function redact(value) {
  let result = String(value);
  for (const secret of [config?.identity, config?.credential, guestSession?.identity, guestSession?.credential, $('user-password').value, $('identity').value, $('credential').value]) {
    if (secret) for (const variant of [secret, encodeURIComponent(secret)]) result = result.split(variant).join('[REDACTED]');
  }
  return result.replace(/(key_(?:identity|credential)=)[^&\s]*/gi, '$1[REDACTED]');
}
function debug(url, status, message) {
  // Log only a safe URL and a short, redacted response; never request bodies.
  const safe = new URL(url);
  safe.searchParams.delete('key_identity');
  safe.searchParams.delete('key_credential');
  $('debug').textContent = `${safe}\nHTTP ${status}\n${redact(message).slice(0, 400)}\n\n${$('debug').textContent}`.slice(0, 6000);
}
function authNotice() {
  const mode = $('auth-mode').value;
  $('auth-note').textContent = !['keys', 'local'].includes(mode)
    ? 'This authentication mode requires additional server-side configuration and is not enabled in this prototype.'
    : mode === 'local' ? 'Anonymous public reads. Select Omeka API Keys to enable writes.' : 'Keys are required for writes. Reads first try anonymous access, then use supplied keys to include accessible private resources.';
  $('local-warning').hidden = !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?=[:/]|$)/i.test($('base-url').value.trim());
}
function readConfig() {
  if (!$('config-form').reportValidity()) throw new Error('Enter a valid Omeka base URL.');
  const url = new URL($('base-url').value.trim());
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Use an HTTP(S) base URL without credentials, query parameters or fragments.');
  const mode = $('auth-mode').value;
  if (!['keys', 'local'].includes(mode)) throw new Error('This authentication mode requires additional server-side configuration and is not enabled in this prototype.');
  return { base: url.href.replace(/\/+$/, '').replace(/\/api$/, ''), identity: $('identity').value.trim(), credential: $('credential').value.trim(), mode };
}
function resetData() {
  properties.clear(); classes.clear(); tasks = []; editing = null; exercises = []; editingExercise = null; exerciseTemplateId = null;
  $('tasks').replaceChildren(); $('task-count').textContent = 'Test the connection or refresh to load tasks.';
  $('exercises').replaceChildren(); $('exercise-count').textContent = 'Configure local Omeka, then load exercises.';
  showStatus('Disconnected');
}
function applyConfig() {
  const next = readConfig();
  if (JSON.stringify(next) !== JSON.stringify(config)) resetData();
  config = next;
}
function loadConfig() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (saved) {
      $('base-url').value = saved.base || '';
      $('identity').value = saved.identity || '';
      $('credential').value = saved.credential || '';
      $('auth-mode').value = saved.mode || 'keys';
    }
  } catch { showMessage('Saved configuration could not be read. Enter settings again.', 'error'); }
  authNotice();
}
function saveConfig() {
  applyConfig();
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(config)); }
  catch { throw new Error('Browser storage is unavailable. Settings work for this session but could not be saved.'); }
  showMessage('Configuration saved in this browser.', 'success');
}
function requireKeys(message = 'Choose Omeka API Keys and enter both keys to create, update or delete tasks.') {
  if (config?.mode !== 'keys' || !config.identity || !config.credential) throw new Error(message);
}
function requireOmekaCrudConfig() {
  requireCrudConfig(OMEKA_CRUD_CONFIG_MESSAGE);
}
function requireExerciseCrudConfig() {
  requireCrudConfig(EXERCISE_CRUD_CONFIG_MESSAGE);
}
function requireCrudConfig(message) {
  const base = $('base-url').value.trim();
  const identity = $('identity').value.trim();
  const credential = $('credential').value.trim();
  if (!base || !identity || !credential || $('auth-mode').value !== 'keys') throw new Error(message);
  try {
    const url = new URL(base);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch {
    throw new Error(message);
  }
}
const exerciseTerms = { exerciseTitle: 'dcterms:title', exerciseDescription: 'dcterms:description', exerciseNumber: 'artinq:numero', exerciseArtinqTitle: 'artinq:titre', exercisePage: 'artinq:pageVademecum' };
const exerciseInputIds = { exerciseTitle: 'exercise-title', exerciseDescription: 'exercise-description', exerciseNumber: 'exercise-number', exerciseArtinqTitle: 'exercise-artinq-title', exercisePage: 'exercise-page' };
async function ensureExerciseMetadata() {
  if (!properties.size || !classes.size) await discover();
  const missing = Object.values(exerciseTerms).filter(value => !properties.has(value));
  if (missing.length) throw new Error(`Missing exercise vocabulary properties: ${missing.join(', ')}.`);
  if (!classes.has('artinq:Exercice')) throw new Error('The artinq:Exercice class was not found.');
  if (!exerciseTemplateId) {
    const template = (await all('resource_templates')).find(value => String(value['o:label'] || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === 'artificial inquiries exercice');
    if (!template) throw new Error('Resource template “Artificial Inquiries – Exercice” was not found.');
    exerciseTemplateId = template['o:id'];
  }
}
function exercisePayload(existing = null) {
  const payload = {};
  if (existing) for (const [key, value] of Object.entries(existing)) { if (Array.isArray(value) && value.some(v => v && typeof v === 'object' && 'property_id' in v)) payload[key] = value; }
  else { payload['o:resource_class'] = { 'o:id': classes.get('artinq:Exercice') }; payload['o:resource_template'] = { 'o:id': exerciseTemplateId }; payload['o:is_public'] = true; }
  for (const [field, termName] of Object.entries(exerciseTerms)) {
    const value = $(exerciseInputIds[field]).value.trim(), old = existing?.[termName] || [];
    payload[termName] = value ? [{ ...(old[0] || {}), type: 'literal', property_id: properties.get(termName), '@value': value }, ...old.slice(1)] : old.slice(1);
  }
  if (properties.has('artinq:aPourExemple')) {
    const ids = $('exercise-examples').value.split(',').map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value > 0);
    const old = existing?.['artinq:aPourExemple'] || [];
    payload['artinq:aPourExemple'] = [...new Set(ids)].map(value_resource_id => ({ ...(old.find(value => value.value_resource_id === value_resource_id) || {}), type: 'resource:item', property_id: properties.get('artinq:aPourExemple'), value_resource_id }));
  }
  return payload;
}
async function loadExercises() { requireExerciseCrudConfig(); applyConfig(); requireKeys(); await ensureExerciseMetadata(); exercises = await all('items', { resource_class_id: classes.get('artinq:Exercice'), resource_template_id: exerciseTemplateId }); renderExercises(); }
function renderExercises() {
  $('exercises').replaceChildren(); $('exercise-count').textContent = `${exercises.length} exercise${exercises.length === 1 ? '' : 's'} found.`;
  for (const exercise of exercises) {
    const metadataId = document.createElement('div'); metadataId.className = 'task-id'; metadataId.textContent = `OMEKA ITEM #${exercise['o:id']}`;
    const metadataList = document.createElement('dl');
    const display = (termName, fallback = 'Not specified') => (exercise[termName] || []).map(value => value['@value'] ?? value['@id'] ?? value.display_title ?? (value.value_resource_id ? `Resource #${value.value_resource_id}` : '')).filter(Boolean).join('\n') || fallback;
    for (const [label, termName] of [['Title', 'dcterms:title'], ['Description', 'dcterms:description'], ['Exercise number', 'artinq:numero'], ['Exercise title', 'artinq:titre'], ['Vademecum page', 'artinq:pageVademecum'], ['Example URL', 'artinq:aPourExemple']]) {
      const dt = document.createElement('dt'); dt.textContent = label;
      const dd = document.createElement('dd'); dd.textContent = display(termName); metadataList.append(dt, dd);
    }
    const card = document.createElement('article'), heading = document.createElement('h3'), details = document.createElement('p'), actions = document.createElement('div'); card.className = 'task-card'; heading.textContent = titleOf(exercise); details.textContent = [valuesOf(exercise, 'numero'), valuesOf(exercise, 'pageVademecum')].filter(Boolean).join(' · ') || 'No number or page specified'; actions.className = 'actions';
    for (const [label, action] of [['Edit', () => openExerciseForm(exercise['o:id'])], ['Delete', () => deleteExercise(exercise['o:id'])]]) { const button = document.createElement('button'); button.textContent = label; button.className = label === 'Delete' ? 'danger' : 'secondary'; button.addEventListener('click', () => run(action)); actions.append(button); }
    card.append(metadataId, heading, metadataList, details, actions); $('exercises').append(card);
  }
}
async function openExerciseForm(id = null) {
  requireExerciseCrudConfig(); applyConfig(); requireKeys(); await ensureExerciseMetadata(); $('exercise-form').reset(); $('exercise-form-error').hidden = true; editingExercise = id ? await get(`items/${id}`) : null;
  if (editingExercise) { for (const [field, termName] of Object.entries(exerciseTerms)) $(exerciseInputIds[field]).value = editingExercise[termName]?.[0]?.['@value'] || ''; $('exercise-examples').value = (editingExercise['artinq:aPourExemple'] || []).map(value => value.value_resource_id).filter(Boolean).join(', '); }
  $('exercise-form-heading').textContent = editingExercise ? `Edit Exercise #${id}` : 'Create Exercise'; $('save-exercise').textContent = editingExercise ? 'Update Exercise' : 'Create Exercise'; $('exercise-dialog').showModal();
}
async function createExercise() {
  requireExerciseCrudConfig();
  try { await request('items', { method: 'POST', body: exercisePayload() }); }
  catch (error) { throw new Error(`Failed to create exercise. ${error.message}`); }
}
async function updateExercise() {
  requireExerciseCrudConfig();
  try { const fresh = await get(`items/${editingExercise['o:id']}`); await request(`items/${editingExercise['o:id']}`, { method: 'PATCH', body: exercisePayload(fresh) }); }
  catch (error) { throw new Error(`Failed to update exercise. ${error.message}`); }
}
async function deleteExercise(id) {
  requireExerciseCrudConfig(); applyConfig(); requireKeys();
  if (!window.confirm(`Delete Exercise #${id}?`)) return;
  try { await request(`items/${id}`, { method: 'DELETE' }); }
  catch (error) { throw new Error(`Failed to delete exercise. ${error.message}`); }
  await loadExercises(); showMessage('Exercise deleted.', 'success');
}
async function request(path, { method = 'GET', params = {}, body, authenticated = false } = {}) {
  if (!config) throw new Error('Enter connection settings first.');
  const url = new URL(`${config.base}/api/${path}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  if (authenticated || method !== 'GET') {
    requireKeys();
    url.searchParams.set('key_identity', config.identity);
    url.searchParams.set('key_credential', config.credential);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json', Accept: 'application/json' } : { Accept: 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error' });
    const raw = await response.text();
    debug(url, response.status, raw);
    if (!response.ok) {
      const message = response.status === 401 ? 'Invalid API keys or authentication required.' : response.status === 403 ? 'Access denied: check API keys and the owner’s permissions.' : response.status === 404 ? 'Omeka endpoint or item not found. Check the base URL.' : `Omeka API request failed (HTTP ${response.status}). ${redact(raw).slice(0, 180)}`;
      const error = new Error(message); error.status = response.status; throw error;
    }
    if (response.status === 204 || !raw) return null;
    try { return JSON.parse(raw); } catch { throw new Error('The server returned non-JSON data. Check that the URL points to Omeka S.'); }
  } catch (error) {
    if (error.name === 'AbortError' || error instanceof TypeError) {
      debug(url, 'network error', 'No readable response');
      throw new Error('Omeka unavailable or network request blocked. Check Apache, the base URL, CORS, HTTPS/mixed-content and local-network permissions. The browser cannot distinguish these causes.');
    }
    throw error;
  } finally { clearTimeout(timer); }
}
async function get(path, params = {}) {
  const hasKeys = config?.mode === 'keys' && config.identity && config.credential;
  let publicResult;
  try { publicResult = await request(path, { params }); }
  catch (error) { if (!hasKeys || ![401, 403].includes(error.status)) throw error; }
  // Authenticated reads are essential before editing, to retain private metadata.
  return hasKeys ? request(path, { params, authenticated: true }) : publicResult;
}
async function all(path, params = {}, read = get) {
  const result = [];
  for (let page = 1; ; page++) {
    const batch = await read(path, { ...params, per_page: 100, page });
    if (!Array.isArray(batch)) throw new Error(`Unexpected response for ${path}: expected a list.`);
    result.push(...batch);
    if (!batch.length) return result;
  }
}
function allCommonOmeka(path, params = {}) {
  return all(path, params, fetchCommonOmeka);
}
async function discover({ forTasks = true } = {}) {
  const list = forTasks ? all : allCommonOmeka;
  const [props, types] = await Promise.all([list('properties'), list('resource_classes')]);
  const metadata = {
    properties: new Map(props.map(p => [p['o:term'], p['o:id']])),
    classes: new Map(types.map(c => [c['o:term'], c['o:id']])),
  };
  if (!forTasks) return metadata;
  properties = metadata.properties;
  classes = metadata.classes;
  const missing = [...literals, ...Object.keys(relations)].map(term).filter(t => !properties.has(t));
  if (missing.length) throw new Error(`Missing vocabulary properties: ${missing.join(', ')}. Import the artinq vocabulary in Omeka.`);
  if (!classes.has('artinq:Task')) throw new Error('The artinq:Task class was not found. Import the project vocabulary in Omeka.');
}
async function getParticipantMetadata() {
  const classTerm = 'artinq:Participant';
  const accountTerm = 'foaf:account';
  const serviceTerm = 'foaf:accountServiceHomepage';

  const metadata = await discover({ forTasks: false });

  const classId = metadata.classes.get(classTerm);
  const accountPropertyId = metadata.properties.get(accountTerm);
  const servicePropertyId = metadata.properties.get(serviceTerm);
  if (!classId) throw new Error('The artinq:Participant class was not found in Omeka.');
  if (!accountPropertyId) throw new Error('The foaf:account property was not found in Omeka.');
  if (!servicePropertyId) throw new Error('The foaf:accountServiceHomepage property was not found in Omeka.');
  return { classId, properties: metadata.properties };
}
async function findAuthenticatedParticipant(identity = getAuthenticatedParticipantIdentity(), metadata) {
  if (!identity) return null;

  const { classId } = metadata ?? await getParticipantMetadata();
  const participants = await allCommonOmeka('items', { resource_class_id: classId });
  return participants.find(item =>
    item['foaf:account']?.some(value => (value['@value'] ?? value['@id']) === identity.account) &&
    item['foaf:accountServiceHomepage']?.some(value => (value['@value'] ?? value['@id']) === identity.service)
  ) ?? null;
}
const omekaOperations = new Map();
async function serializeOmekaOperation(lockName, operation) {
  // Serialize the full lookup and creation across tabs when Web Locks is available.
  const locks = globalThis.navigator?.locks;
  if (locks) return locks.request(lockName, operation);

  const previous = omekaOperations.get(lockName) ?? Promise.resolve();
  const pending = previous.then(operation, operation);
  omekaOperations.set(lockName, pending);
  try { return await pending; }
  finally { if (omekaOperations.get(lockName) === pending) omekaOperations.delete(lockName); }
}
async function ensureAuthenticatedParticipant() {
  const identity = getAuthenticatedParticipantIdentity();
  if (!identity) return null;

  const lockName = `artinq:participant:${COMMON_OMEKA_PROXY}`;
  const checkContext = () => {
    const current = getAuthenticatedParticipantIdentity();
    if (current?.account !== identity.account || current?.service !== identity.service) {
      throw new Error('The authenticated identity changed during the Participant lookup.');
    }
  };
  const findOrCreate = async () => {
    checkContext();
    const metadata = await getParticipantMetadata();
    checkContext();
    const existing = await findAuthenticatedParticipant(identity, metadata);
    checkContext();
    if (existing) return existing;

    if (!metadata.properties.get('dcterms:title')) throw new Error('The dcterms:title property was not found in Omeka.');

    const label = 'Artificial Inquiries – Participant commun';
    const template = (await allCommonOmeka('resource_templates')).find(item => item['o:label'] === label);
    if (!template?.['o:id']) throw new Error(`Resource template “${label}” was not found in Omeka.`);
    checkContext();

    const literal = (term, value) => [{ type: 'literal', property_id: metadata.properties.get(term), '@value': value }];
    return commonOmekaRequest('items', { method: 'POST', body: {
      'o:resource_class': { 'o:id': metadata.classId },
      'o:resource_template': { 'o:id': template['o:id'] },
      'o:is_public': true,
      'dcterms:title': literal('dcterms:title', `${identity.account} - ${identity.service}`),
      'foaf:account': literal('foaf:account', identity.account),
      'foaf:accountServiceHomepage': literal('foaf:accountServiceHomepage', identity.service),
    } });
  };

  return serializeOmekaOperation(lockName, findOrCreate);
}
function todaySurveyDate() {
  const today = new Date();
  const year = String(today.getFullYear()).padStart(4, '0');
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isSurveyDate(date) {
  if (typeof date !== 'string' || !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const timestamp = Date.parse(date);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === date;
}

async function ensureCurrentSurvey(date = todaySurveyDate()) {
  if (!isSurveyDate(date)) throw new Error('Enter a valid survey date.');
  const identity = getAuthenticatedParticipantIdentity();
  const participant = await ensureAuthenticatedParticipant();
  if (!participant) return null;
  const participantId = participant['o:id'];
  if (!participantId) throw new Error('The Participant item has no Omeka ID.');

  const [year, month, day] = date.split('-');
  const lockName = `artinq:survey:${COMMON_OMEKA_PROXY}:${participantId}:${date}`;
  const checkContext = () => {
    const current = getAuthenticatedParticipantIdentity();
    if (!identity || current?.account !== identity.account || current?.service !== identity.service) {
      throw new Error('The authenticated identity changed during the survey lookup.');
    }
  };

  return serializeOmekaOperation(lockName, async () => {
    checkContext();
    const metadata = await discover({ forTasks: false });
    const classId = metadata.classes.get('artinq:Enquete');
    if (!classId) throw new Error('The artinq:Enquete class was not found in Omeka.');
    for (const term of ['dcterms:title', 'artinq:date', 'artinq:hasParticipant']) {
      if (!metadata.properties.get(term)) throw new Error(`The ${term} property was not found in Omeka.`);
    }

    checkContext();
    const label = 'Artificial Inquiries – Enquête';
    const template = (await allCommonOmeka('resource_templates')).find(item => item['o:label'] === label);
    if (!template?.['o:id']) throw new Error(`Resource template “${label}” was not found in Omeka.`);

    checkContext();
    const surveys = await allCommonOmeka('items', { resource_class_id: classId });
    const existing = surveys.find(item =>
      item['artinq:hasParticipant']?.some(value => String(value.value_resource_id) === String(participantId)) &&
      item['artinq:date']?.some(value => value['@value'] === date)
    );
    checkContext();
    if (existing) return existing;

    const literal = (term, value) => [{ type: 'literal', property_id: metadata.properties.get(term), '@value': value }];
    return commonOmekaRequest('items', { method: 'POST', body: {
      'o:resource_class': { 'o:id': classId },
      'o:resource_template': { 'o:id': template['o:id'] },
      'o:is_public': true,
      'dcterms:title': literal('dcterms:title', `Enquête faite par ${identity.account} le ${day}-${month}-${year}`),
      'artinq:date': literal('artinq:date', date),
      'artinq:hasParticipant': [{
        type: 'resource:item',
        property_id: metadata.properties.get('artinq:hasParticipant'),
        value_resource_id: participantId,
      }],
    } });
  });
}
async function findExercise2b() {
  const classTerm = 'artinq:Exercice';
  const titleTerm = 'dcterms:title';
  const metadata = await discover({ forTasks: false });

  const classId = metadata.classes.get(classTerm);
  if (!classId) throw new Error('The artinq:Exercice class was not found in Omeka.');
  if (!metadata.properties.get(titleTerm)) throw new Error('The dcterms:title property was not found in Omeka.');

  const items = await allCommonOmeka('items', { resource_class_id: classId });
  const exercise = items.find(item => item[titleTerm]?.some(value => value['@value'] === 'Exercice 2.b'));
  if (!exercise) throw new Error('Exercise 2.b was not found in Omeka.');
  return exercise;
}
const exercise2bTaskIdentifiers = new Set([
  'K0', 'M4', 'M7', 'M0', 'J6', 'Z6', 'C3', 'L4',
  'K4', 'H3', 'G4', 'T4', 'T1', 'B1', 'H6', 'G2',
  'T2', 'N3', 'J3', 'I8', 'Z4', 'I6', 'C5', 'B2',
  'F9', 'U9', 'I9', 'K9', 'A1', 'F5', 'P3', 'O6',
]);
async function createExercise2bTask(taskData) {
  if (!taskData || typeof taskData !== 'object') throw new Error('Exercise 2.b task data is required.');
  const { identifier, titleFr, titleEn, descriptionFr, descriptionEn } = taskData;
  if (!exercise2bTaskIdentifiers.has(identifier)) throw new Error('An official Exercise 2.b task identifier is required.');
  for (const [field, value] of Object.entries({ titleFr, titleEn, descriptionFr, descriptionEn })) {
    if (typeof value !== 'string' || !value.trim()) throw new Error(`Exercise 2.b task ${field} is required.`);
  }

  const identity = getAuthenticatedParticipantIdentity();
  const selectedId = readCurrentSurveyId();
  const checkContext = () => {
    const current = getAuthenticatedParticipantIdentity();
    if (current?.account !== identity?.account || current?.service !== identity?.service) {
      throw new Error('The authenticated identity changed during Exercise 2.b task creation.');
    }
    if (readCurrentSurveyId() !== selectedId) throw new Error('The selected survey changed during Exercise 2.b task creation.');
  };
  const survey = await getSelectedSurvey();
  if (!survey) throw new Error('A current survey is required to create an Exercise 2.b task.');
  const surveyId = survey['o:id'];
  if (!surveyId) throw new Error('The current survey item has no Omeka ID.');
  checkContext();
  const exercise = await findExercise2b();
  const exerciseId = exercise['o:id'];
  if (!exerciseId) throw new Error('The Exercise 2.b item has no Omeka ID.');
  checkContext();

  const lockName = `artinq:exercise-2b-task:${COMMON_OMEKA_PROXY}:${surveyId}:${exerciseId}:${identifier}`;
  return serializeOmekaOperation(lockName, async () => {
    checkContext();
    const metadata = await discover({ forTasks: false });
    const classId = metadata.classes.get('artinq:Tache');
    if (!classId) throw new Error('The artinq:Tache class was not found in Omeka.');
    for (const term of ['dcterms:title', 'dcterms:description', 'artinq:nom', 'dcterms:identifier', 'artinq:porteSur', 'dcterms:isPartOf']) {
      if (!metadata.properties.get(term)) throw new Error(`The ${term} property was not found in Omeka.`);
    }

    checkContext();
    const label = 'Artificial Inquiries – Tâche – Imene';
    const template = (await allCommonOmeka('resource_templates')).find(item => item['o:label'] === label);
    if (!template?.['o:id']) throw new Error(`Resource template “${label}” was not found in Omeka.`);

    checkContext();
    const items = await allCommonOmeka('items', { resource_class_id: classId });
    const linksTo = (item, term, id) => item[term]?.some(value => String(value.value_resource_id) === String(id));
    const duplicate = items.some(item =>
      item['dcterms:identifier']?.some(value => value['@value'] === identifier) &&
      linksTo(item, 'artinq:porteSur', exerciseId) && linksTo(item, 'dcterms:isPartOf', surveyId)
    );
    checkContext();
    if (duplicate) throw new Error(`Exercise 2.b task ${identifier} already exists for the current survey.`);

    const literal = (term, value, language) => ({
      type: 'literal', property_id: metadata.properties.get(term), '@value': value,
      ...(language ? { '@language': language } : {}),
    });
    const relation = (term, id) => ({
      type: 'resource:item', property_id: metadata.properties.get(term), value_resource_id: id,
    });
    return commonOmekaRequest('items', { method: 'POST', body: {
      'o:resource_class': { 'o:id': classId },
      'o:resource_template': { 'o:id': template['o:id'] },
      'o:is_public': true,
      'dcterms:title': [literal('dcterms:title', titleFr, 'fr'), literal('dcterms:title', titleEn, 'en')],
      'dcterms:description': [literal('dcterms:description', descriptionFr, 'fr'), literal('dcterms:description', descriptionEn, 'en')],
      'artinq:nom': [literal('artinq:nom', titleFr, 'fr')],
      'dcterms:identifier': [literal('dcterms:identifier', identifier)],
      'artinq:porteSur': [relation('artinq:porteSur', exerciseId)],
      'dcterms:isPartOf': [relation('dcterms:isPartOf', surveyId)],
    } });
  });
}
async function testConnection() {
  applyConfig(); showStatus('Connecting...');
  const result = await get('items', { per_page: 1 });
  if (!Array.isArray(result)) throw new Error('Unexpected API response: expected an item list.');
  showStatus('Connected');
  await discover(); await fetchTasks();
  showMessage('Connected to Omeka S. Tasks loaded.', 'success');
}
async function fetchTasks() {
  tasks = await all('items', { resource_class_id: classes.get('artinq:Task') });
  renderTasks(); showStatus('Connected');
}
const titleOf = item => item['o:title'] || item['dcterms:title']?.[0]?.['@value'] || `Item #${item['o:id']}`;
function valuesOf(item, field) {
  return (item[term(field)] || []).map(v => v['@value'] ?? v.display_title ?? v['o:label'] ?? (v.value_resource_id ? `Resource #${v.value_resource_id}` : v['@id'] || '')).join('\n');
}
function renderTasks() {
  $('tasks').replaceChildren();
  $('task-count').textContent = `${tasks.length} task${tasks.length === 1 ? '' : 's'} found${tasks.length ? '' : '. Add your first task'}.`;
  for (const task of tasks) {
    const card = document.createElement('article'); card.className = 'task-card';
    const id = document.createElement('div'); id.className = 'task-id'; id.textContent = `OMEKA ITEM #${task['o:id']}`;
    const heading = document.createElement('h3'); heading.textContent = titleOf(task);
    const dl = document.createElement('dl');
    for (const [field, label] of Object.entries({ taskName: 'Task name', importance: 'Importance', frequency: 'Frequency', assistanceLevel: 'Assistance level', explanation: 'Explanation', usesAIRole: 'AI roles', keepsHumanResponsibility: 'Human responsibilities', generatesReflection: 'Reflection' })) {
      const dt = document.createElement('dt'); dt.textContent = label;
      const dd = document.createElement('dd'); dd.textContent = valuesOf(task, field) || 'Not specified'; dl.append(dt, dd);
    }
    const actions = document.createElement('div'); actions.className = 'actions';
    for (const [label, action] of [['Edit', () => openEditForm(task['o:id'])], ['Delete', () => deleteTask(task['o:id'])], ['Refresh', fetchTasks]]) {
      const button = document.createElement('button'); button.textContent = label; button.className = label === 'Delete' ? 'danger' : 'secondary';
      button.addEventListener('click', () => run(action)); actions.append(button);
    }
    card.append(id, heading, dl, actions); $('tasks').append(card);
  }
}
async function fetchRelatedResources() {
  for (const [field, type] of Object.entries(relations)) {
    const select = $(field); select.replaceChildren();
    if (!select.multiple) select.add(new Option('None', ''));
    const classId = classes.get(`artinq:${type}`);
    if (!classId) throw new Error(`Missing artinq:${type} resource class. Import the project vocabulary.`);
    for (const item of await all('items', { resource_class_id: classId })) select.add(new Option(titleOf(item), item['o:id']));
  }
}
async function prepareForm() {
  requireOmekaCrudConfig();
  applyConfig(); requireKeys();
  if (!properties.size) await discover();
  await fetchRelatedResources();
  $('task-form').reset(); $('form-error').hidden = true;
}
async function openCreateForm() {
  await prepareForm(); editing = null;
  $('form-heading').textContent = 'Create Task'; $('save-task').textContent = 'Create Task'; $('task-dialog').showModal();
}
async function openEditForm(id) {
  await prepareForm();
  editing = await get(`items/${id}`);
  for (const field of literals) {
    const value = editing[term(field)]?.[0]?.['@value'] || '';
    if ($(field).tagName === 'SELECT' && !Array.from($(field).options).some(o => o.value === value)) $(field).add(new Option(value, value));
    $(field).value = value;
  }
  for (const field of Object.keys(relations)) {
    const links = editing[term(field)] || [];
    for (const link of links) if (link.value_resource_id && !Array.from($(field).options).some(o => o.value === String(link.value_resource_id))) $(field).add(new Option(link.display_title || `Resource #${link.value_resource_id}`, link.value_resource_id));
    const selectedLinks = $(field).multiple ? links : links.slice(0, 1);
    for (const option of $(field).options) option.selected = selectedLinks.some(v => String(v.value_resource_id) === option.value);
  }
  $('form-heading').textContent = `Edit Task #${id}`; $('save-task').textContent = 'Save changes'; $('task-dialog').showModal();
}
function buildPayload(existing = null) {
  const payload = {};
  // PATCH replaces the RDF value collection. Carry forward all unrelated values.
  if (existing) for (const [key, value] of Object.entries(existing)) {
    if (Array.isArray(value) && value.some(v => v && typeof v === 'object' && 'property_id' in v)) payload[key] = value;
  }
  else { payload['o:resource_class'] = { 'o:id': classes.get('artinq:Task') }; payload['o:is_public'] = true; }
  for (const field of literals) {
    const value = $(field).value.trim();
    const old = existing?.[term(field)] || [];
    // Preserve additional values and the first value's visibility/language.
    payload[term(field)] = value ? [{ ...(old[0] || {}), type: 'literal', property_id: properties.get(term(field)), '@value': value }, ...old.slice(1)] : old.slice(1);
  }
  for (const field of Object.keys(relations)) {
    const old = existing?.[term(field)] || [];
    payload[term(field)] = Array.from($(field).selectedOptions).filter(o => o.value).map(o => ({ ...(old.find(v => v.value_resource_id === Number(o.value)) || {}), type: 'resource:item', property_id: properties.get(term(field)), value_resource_id: Number(o.value) }));
    // The reflection UI edits the first link; retain any additional existing links.
    if (field === 'generatesReflection') payload[term(field)].push(...old.slice(1).filter(v => !payload[term(field)].some(n => n.value_resource_id === v.value_resource_id)));
  }
  return payload;
}
async function createTask() {
  requireOmekaCrudConfig();
  await request('items', { method: 'POST', body: buildPayload() });
}
async function updateTask() {
  requireOmekaCrudConfig();
  const fresh = await get(`items/${editing['o:id']}`);
  if (JSON.stringify(fresh) !== JSON.stringify(editing)) throw new Error('This task changed since you opened it. Close and reopen the editor before saving.');
  await request(`items/${editing['o:id']}`, { method: 'PATCH', body: buildPayload(fresh) });
}
async function afterWrite(message) {
  try { await fetchTasks(); showMessage(message, 'success'); }
  catch (error) { showMessage(`${message} Refresh failed: ${redact(error.message)} Use Refresh; do not repeat the write.`, 'error'); }
}
async function deleteTask(id) {
  requireOmekaCrudConfig();
  applyConfig(); requireKeys();
  if (!window.confirm('Are you sure you want to delete this task?')) return;
  await request(`items/${id}`, { method: 'DELETE' }); await afterWrite('Task deleted.');
}
const exercise2bFieldIds = {
  titleFr: 'title-fr', titleEn: 'title-en',
  descriptionFr: 'description-fr', descriptionEn: 'description-en',
};
let exercise2bTaskForms = new Map();
const savedExercise2bTaskIds = new Set();

function exercise2bGithubConnected() {
  try {
    return Boolean(sessionStorage.getItem(GITHUB_TOKEN_KEY)) && getAuthenticatedParticipantIdentity()?.service === 'GitHub';
  } catch { return false; }
}

function omekaItemReference(value) {
  if (value?.value_resource_id == null) return null;
  return !value.type || value.type === 'resource:item' || value.type === 'resource' ? String(value.value_resource_id) : null;
}

function linksToOmekaItem(values, id) {
  return Array.isArray(values) && values.some(value => omekaItemReference(value) === String(id));
}

function surveyDateOf(survey) {
  return survey['artinq:date']?.find(value => isSurveyDate(value['@value']))?.['@value'] ?? '';
}

async function loadParticipantSurveys() {
  if (!exercise2bGithubConnected()) return [];
  const participant = await findAuthenticatedParticipant();
  if (!participant?.['o:id']) return [];
  const { classes: commonClasses } = await discover({ forTasks: false });
  const surveyClassId = commonClasses.get('artinq:Enquete');
  if (!surveyClassId) throw new Error('The artinq:Enquete class was not found in Omeka.');
  const surveys = await allCommonOmeka('items', { resource_class_id: surveyClassId });
  return surveys.filter(survey => survey['o:id'] && linksToOmekaItem(survey['artinq:hasParticipant'], participant['o:id']))
    .sort((a, b) => surveyDateOf(b).localeCompare(surveyDateOf(a)));
}

function readCurrentSurveyId() {
  try { return sessionStorage.getItem(CURRENT_SURVEY_KEY); }
  catch { return null; }
}

function setCurrentSurvey(survey) {
  if (!survey) { sessionStorage.removeItem(CURRENT_SURVEY_KEY); return; }
  const id = String(survey['o:id']);
  if (!/^[1-9]\d*$/.test(id)) throw new Error('The survey item has no valid Omeka ID.');
  sessionStorage.setItem(CURRENT_SURVEY_KEY, id);
}

async function getSelectedSurvey() {
  const id = readCurrentSurveyId();
  const identity = getAuthenticatedParticipantIdentity();
  if (!id || !exercise2bGithubConnected()) return null;
  const surveys = await loadParticipantSurveys();
  if (readCurrentSurveyId() !== id || !exercise2bGithubConnected() ||
      getAuthenticatedParticipantIdentity()?.account !== identity?.account) return null;
  return surveys.find(survey => String(survey['o:id']) === id) ?? null;
}

async function loadExistingExercise2bTasks(survey) {
  const saved = new Map();
  if (!survey?.['o:id']) return saved;

  const { classes: commonClasses } = await discover({ forTasks: false });
  const exercise = await findExercise2b();
  const classId = commonClasses.get('artinq:Tache');
  if (!classId) throw new Error('The artinq:Tache class was not found in Omeka.');
  const items = await allCommonOmeka('items', { resource_class_id: classId });
  for (const item of items) {
    if (!linksToOmekaItem(item['artinq:porteSur'], exercise['o:id']) ||
        !linksToOmekaItem(item['dcterms:isPartOf'], survey['o:id'])) continue;
    for (const { '@value': identifier } of item['dcterms:identifier'] || []) {
      if (exercise2bTaskIdentifiers.has(identifier) && !saved.has(identifier)) saved.set(identifier, item);
    }
  }
  return saved;
}

let availableParticipantSurveys = [];
let surveyManagementRequest = 0;

function readSurveyChoice() {
  return $('survey-options').querySelector('input:checked')?.value;
}

function updateSurveyUseButton() {
  $('survey-use').disabled = $('survey-create').disabled || !readSurveyChoice();
}

function surveyTitleOf(survey) {
  return survey['dcterms:title']?.find(value => typeof value['@value'] === 'string' && value['@value'].trim())?.['@value'] ||
    survey['o:title'] || 'Enquête / Survey';
}

function renderParticipantSurveys() {
  const options = $('survey-options');
  const selectedId = readCurrentSurveyId();
  options.replaceChildren();
  for (const survey of availableParticipantSurveys) {
    const id = String(survey['o:id']);
    const label = document.createElement('label');
    label.className = 'survey-option';
    label.htmlFor = `survey-choice-${id}`;
    label.dataset.current = String(id === selectedId);
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'survey-choice';
    radio.id = label.htmlFor;
    radio.value = id;
    radio.checked = id === selectedId;
    radio.addEventListener('change', updateSurveyUseButton);
    const text = document.createElement('span');
    text.textContent = surveyTitleOf(survey);
    const date = surveyDateOf(survey);
    if (date) {
      const time = document.createElement('time');
      time.className = 'hint';
      time.dateTime = date;
      time.textContent = date.split('-').reverse().join('/');
      text.append(time);
    }
    label.append(radio, text);
    options.append(label);
  }
  $('survey-selection-list').hidden = !availableParticipantSurveys.length;
  updateSurveyUseButton();
  const status = $('survey-management-status');
  const selected = availableParticipantSurveys.find(survey => String(survey['o:id']) === selectedId);
  if (selected) {
    status.textContent = `Enquête courante / Current survey: ${surveyTitleOf(selected)}`;
  } else {
    status.textContent = availableParticipantSurveys.length ? 'Choisissez ou créez une enquête. / Choose or create a survey.' :
      'Vous n’avez aucune enquête. / You have no surveys.';
  }
}

async function initializeSurveyManagement() {
  const requestId = ++surveyManagementRequest;
  const status = $('survey-management-status');
  const controls = $('survey-management-controls');
  controls.hidden = true;
  availableParticipantSurveys = [];
  $('survey-options').replaceChildren();
  $('survey-create-form').hidden = true;
  $('survey-new').setAttribute('aria-expanded', 'false');
  $('survey-create').disabled = false;
  $('survey-new').disabled = false;
  if (!exercise2bGithubConnected()) {
    status.textContent = 'Connectez-vous pour consulter vos enquêtes. / Sign in to view your surveys.';
    return;
  }
  status.textContent = 'Chargement des enquêtes... / Loading surveys...';
  const endProcessing = beginExercise2bProcessing();
  try {
    const surveys = await loadParticipantSurveys();
    if (requestId !== surveyManagementRequest) return;
    availableParticipantSurveys = surveys;
    const selectedId = readCurrentSurveyId();
    if (selectedId && !surveys.some(survey => String(survey['o:id']) === selectedId)) setCurrentSurvey(null);
    renderParticipantSurveys();
    controls.hidden = false;
  } catch {
    if (requestId === surveyManagementRequest) {
      status.textContent = 'Impossible de charger vos enquêtes. / Could not load your surveys.';
    }
  } finally {
    endProcessing();
  }
}

function refreshSelectedSurveyViews() {
  void loadSurveyProgress();
  if ($('exercise2b-task-template')?.content) void initializeExercise2bTasks();
}

function selectParticipantSurvey(survey) {
  const changed = String(survey['o:id']) !== readCurrentSurveyId();
  setCurrentSurvey(survey);
  renderParticipantSurveys();
  if (changed) refreshSelectedSurveyViews();
}

function useSelectedParticipantSurvey(event) {
  event.preventDefault();
  if ($('survey-use').disabled || !exercise2bGithubConnected()) return;
  const id = readSurveyChoice();
  const survey = availableParticipantSurveys.find(survey => String(survey['o:id']) === id);
  if (!survey) return;
  try { selectParticipantSurvey(survey); }
  catch { $('survey-management-status').textContent = 'Impossible de sélectionner cette enquête. / Could not select this survey.'; }
}

function toggleNewParticipantSurvey() {
  const form = $('survey-create-form');
  const opened = form.hidden;
  form.hidden = !opened;
  $('survey-new').setAttribute('aria-expanded', String(opened));
  if (opened) {
    $('survey-create-date').value = todaySurveyDate();
    $('survey-create-date').focus();
  }
}

async function createParticipantSurveyFromForm(event) {
  event.preventDefault();
  const button = $('survey-create');
  if (button.disabled || !exercise2bGithubConnected()) return;
  const status = $('survey-management-status');
  const date = $('survey-create-date').value;
  if (!isSurveyDate(date)) {
    status.textContent = 'Saisissez une date valide. / Enter a valid date.';
    return;
  }
  const requestId = surveyManagementRequest;
  button.disabled = true;
  $('survey-new').disabled = true;
  updateSurveyUseButton();
  status.textContent = 'Sélection de l’enquête... / Selecting survey...';
  const endProcessing = beginExercise2bProcessing();
  try {
    const survey = await ensureCurrentSurvey(date);
    if (requestId !== surveyManagementRequest || !exercise2bGithubConnected()) return;
    if (!survey?.['o:id']) throw new Error('Survey was not returned by Omeka.');
    if (!availableParticipantSurveys.some(item => String(item['o:id']) === String(survey['o:id']))) {
      availableParticipantSurveys.push(survey);
      availableParticipantSurveys.sort((a, b) => surveyDateOf(b).localeCompare(surveyDateOf(a)));
    }
    selectParticipantSurvey(survey);
    $('survey-create-form').hidden = true;
    $('survey-new').setAttribute('aria-expanded', 'false');
  } catch {
    if (requestId === surveyManagementRequest) {
      status.textContent = 'Impossible de créer ou sélectionner l’enquête. / Could not create or select the survey.';
    }
  } finally {
    endProcessing();
    if (requestId === surveyManagementRequest) {
      button.disabled = false;
      $('survey-new').disabled = false;
      updateSurveyUseButton();
    }
  }
}

const EXERCISE_APP_LINKS = new Map([
  ['Exercice 2.b', './response.html#exercise2b-heading'],
]);
let surveyProgressRequest = 0;

function compareSurveyExerciseTitles(a, b) {
  const pattern = /^exerci(?:ce|se)\s+(\d+)(?:\.([a-z]+))?$/i;
  const left = pattern.exec(a.trim());
  const right = pattern.exec(b.trim());
  if (!left || !right) {
    if (left) return -1;
    if (right) return 1;
    return a.localeCompare(b, 'fr', { numeric: true });
  }
  return Number(left[1]) - Number(right[1])
    || (left[2] ?? '').localeCompare(right[2] ?? '', 'fr', { sensitivity: 'base' });
}

function classifySurveyExercises(exercises, items, surveyId, taskClassId) {
  const catalog = new Map();
  for (const item of exercises) {
    const titles = (item['dcterms:title'] || []).map(value => value['@value']).filter(value => typeof value === 'string' && value.trim());
    if (!item['o:id'] || !titles.length) continue;
    const title = titles.find(value => EXERCISE_APP_LINKS.has(value)) ?? titles[0];
    catalog.set(String(item['o:id']), { title, href: EXERCISE_APP_LINKS.get(title), isExercise2b: titles.includes('Exercice 2.b') });
  }

  const completedIds = new Set();
  for (const item of items) {
    if (String(item['o:id']) === String(surveyId) || catalog.has(String(item['o:id']))) continue;
    const partOfValues = item['dcterms:isPartOf'] || [];
    const isPartOfSurvey = linksToOmekaItem(partOfValues, surveyId);
    // An explicit item-valued isPartOf takes precedence over other RDF links.
    const linkedToSurvey = isPartOfSurvey || (!partOfValues.some(value => omekaItemReference(value) !== null) &&
      Object.entries(item).some(([term, values]) => term.includes(':') && !term.startsWith('o:') &&
        term !== 'artinq:porteSur' && linksToOmekaItem(values, surveyId)));
    if (!linkedToSurvey) continue;

    for (const value of item['artinq:porteSur'] || []) {
      const exerciseId = omekaItemReference(value);
      const exercise = catalog.get(exerciseId);
      if (!exercise) continue;
      if (exercise.isExercise2b && (!isPartOfSurvey || !taskClassId ||
          String(item['o:resource_class']?.['o:id']) !== String(taskClassId))) continue;
      completedIds.add(exerciseId);
    }
  }

  const progress = { completed: [], pending: [] };
  for (const [id, exercise] of catalog) {
    (completedIds.has(id) ? progress.completed : progress.pending).push(exercise);
  }
  for (const group of Object.values(progress)) group.sort((a, b) => compareSurveyExerciseTitles(a.title, b.title));
  return progress;
}

function renderSurveyExerciseList(list, exercises, marker, emptyMessage) {
  list.replaceChildren();
  if (!exercises.length) {
    const empty = document.createElement('li');
    empty.className = 'hint';
    empty.textContent = emptyMessage;
    list.append(empty);
    return;
  }
  for (const { title, href } of exercises) {
    const row = document.createElement('li');
    const icon = document.createElement('span');
    icon.className = 'survey-progress-marker';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = marker;
    const label = document.createElement(href ? 'a' : 'span');
    label.textContent = title;
    if (href) label.href = href;
    row.append(icon, label);
    list.append(row);
  }
}

async function loadSurveyProgress() {
  if (!document.querySelector?.('#survey-progress')) return;
  const requestId = ++surveyProgressRequest;
  const status = $('survey-progress-status');
  const groups = $('survey-progress-groups');
  groups.hidden = true;
  if (!exercise2bGithubConnected()) {
    status.textContent = 'Connectez-vous pour afficher la progression de votre enquête. / Sign in to view your survey progress.';
    return;
  }

  status.textContent = 'Chargement du parcours... / Loading survey progress...';
  const endProcessing = beginExercise2bProcessing();
  try {
    const survey = await getSelectedSurvey();
    if (requestId !== surveyProgressRequest) return;
    if (!survey?.['o:id']) {
      status.textContent = 'Choisissez ou créez une enquête pour afficher sa progression. / Choose or create a survey to view its progress.';
      return;
    }
    const { classes: commonClasses } = await discover({ forTasks: false });
    const exerciseClassId = commonClasses.get('artinq:Exercice');
    if (!exerciseClassId) throw new Error('The artinq:Exercice class was not found in Omeka.');
    const [exercises, items] = await Promise.all([
      allCommonOmeka('items', { resource_class_id: exerciseClassId }),
      allCommonOmeka('items'),
    ]);
    if (requestId !== surveyProgressRequest) return;
    const progress = classifySurveyExercises(exercises, items, survey['o:id'], commonClasses.get('artinq:Tache'));
    const count = progress.completed.length;
    const total = count + progress.pending.length;
    renderSurveyExerciseList($('survey-progress-completed'), progress.completed, '✓', 'Aucun exercice fait. / No completed exercises.');
    renderSurveyExerciseList($('survey-progress-pending'), progress.pending, '○', 'Aucun exercice à faire. / No exercises to do.');
    groups.hidden = false;
    status.textContent = `Progression / Progress: ${count} / ${total}`;
    return progress;
  } catch {
    if (requestId === surveyProgressRequest) {
      status.textContent = 'Impossible de charger le parcours de l’enquête. / Could not load survey progress.';
    }
  } finally {
    endProcessing();
  }
}

function updateExercise2bProgress() {
  const count = `${savedExercise2bTaskIds.size} / ${exercise2bTaskIdentifiers.size}`;
  $('exercise2b-progress').textContent = `Tâches enregistrées : ${count} / Saved tasks: ${count}`;
}

const exercise2bDictationUnavailable = 'Dictée vocale non disponible dans ce navigateur. / Voice dictation is not available in this browser.';
const exercise2bDictationErrors = {
  'audio-capture': 'Microphone indisponible. / Microphone unavailable.',
  'not-allowed': 'Permission microphone refusée. / Microphone permission denied.',
  'no-speech': 'Aucune parole détectée. / No speech detected.',
};
let activeExercise2bDictation = null;
let queuedExercise2bDictation = null;

function setExercise2bMicrophoneActive(mic, active) {
  mic.button.setAttribute('aria-pressed', String(active));
  mic.button.setAttribute('aria-label', active ? mic.stopLabel : mic.label);
}

function startExercise2bDictation(mic) {
  if (mic.button.disabled || mic.field.readOnly || mic.field.disabled) return;
  const { Recognition, field, status } = mic;
  try {
    const recognition = new Recognition();
    const session = { mic, recognition, stopping: false, discarded: false, failed: false };
    activeExercise2bDictation = session;
    recognition.lang = mic.language;
    recognition.continuous = false;
    recognition.interimResults = false;
    let nextResult = 0;
    recognition.onstart = () => {
      if (activeExercise2bDictation === session && !session.stopping && !session.failed) {
        status.textContent = 'Écoute... / Listening...';
      }
    };
    recognition.onresult = event => {
      if (activeExercise2bDictation !== session || session.discarded || session.failed || field.readOnly || field.disabled) return;
      for (let index = Math.max(event.resultIndex, nextResult); index < event.results.length; index++) {
        const result = event.results[index];
        if (!result.isFinal) break;
        nextResult = index + 1;
        const text = result[0]?.transcript.trim();
        if (!text) continue;
        const separator = field.value && !/\s$/.test(field.value) ? ' ' : '';
        field.value += separator + text;
      }
    };
    recognition.onerror = event => {
      if (activeExercise2bDictation !== session || session.discarded) return;
      session.failed = true;
      setExercise2bMicrophoneActive(mic, false);
      const code = event.error === 'service-not-allowed' ? 'not-allowed' : event.error;
      status.textContent = Object.hasOwn(exercise2bDictationErrors, code) ? exercise2bDictationErrors[code] :
        'Dictée interrompue. / Dictation interrupted.';
    };
    recognition.onend = () => {
      if (activeExercise2bDictation !== session) return;
      activeExercise2bDictation = null;
      setExercise2bMicrophoneActive(mic, false);
      if (!session.failed) status.textContent = '';
      const next = queuedExercise2bDictation;
      queuedExercise2bDictation = null;
      if (next) startExercise2bDictation(next);
    };
    status.textContent = 'Démarrage du micro... / Starting microphone...';
    setExercise2bMicrophoneActive(mic, true);
    recognition.start();
  } catch {
    activeExercise2bDictation = null;
    setExercise2bMicrophoneActive(mic, false);
    status.textContent = exercise2bDictationErrors['audio-capture'];
  }
}

function stopExercise2bDictation(discard = false) {
  const session = activeExercise2bDictation;
  if (!session || session.discarded || (session.stopping && !discard)) return;
  session.stopping = true;
  session.discarded = discard;
  try {
    if (discard) session.recognition.abort();
    else session.recognition.stop();
  } catch {
    session.failed = true;
    setExercise2bMicrophoneActive(session.mic, false);
    session.mic.status.textContent = 'Dictée interrompue. / Dictation interrupted.';
  }
}

function createExercise2bMicrophone(field, name, identifier, Recognition) {
  const french = name.endsWith('Fr');
  const title = name.startsWith('title');
  const label = french ? `Dicter ${title ? 'le titre français' : 'la description française'} de la tâche ${identifier}` :
    `Dictate English ${title ? 'title' : 'description'} for task ${identifier}`;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'exercise2b-mic';
  button.id = `${field.id}-mic`;
  button.lang = french ? 'fr' : 'en';
  button.disabled = true;
  button.title = Recognition ? label : exercise2bDictationUnavailable;
  button.textContent = '🎤';
  const status = document.createElement('span');
  status.id = `${button.id}-status`;
  status.className = 'hint exercise2b-mic-status';
  status.setAttribute('role', 'status');
  button.setAttribute('aria-describedby', status.id);
  const mic = { field, button, status, Recognition, label, language: french ? 'fr-FR' : 'en-US',
    stopLabel: french ? `Arrêter la dictée de la tâche ${identifier}` : `Stop dictation for task ${identifier}` };
  setExercise2bMicrophoneActive(mic, false);
  button.addEventListener('click', () => {
    if (button.disabled || field.readOnly || field.disabled) return;
    if (!activeExercise2bDictation) {
      startExercise2bDictation(mic);
      return;
    }
    queuedExercise2bDictation = activeExercise2bDictation.mic === mic ? null : mic;
    stopExercise2bDictation();
  });
  field.parentElement.parentElement.append(button, status);
  return mic;
}

function updateExercise2bMicrophones(microphones, locked) {
  for (const mic of microphones) mic.button.disabled = locked || !mic.Recognition;
  if (!locked) return;
  if (microphones.includes(queuedExercise2bDictation)) queuedExercise2bDictation = null;
  if (microphones.includes(activeExercise2bDictation?.mic)) stopExercise2bDictation(true);
}

let exercise2bProcessingCount = 0;
let exercise2bWriting = false;

function beginExercise2bProcessing() {
  const dialog = $('exercise2b-processing');
  if (++exercise2bProcessingCount === 1) dialog?.showModal?.();
  return () => {
    if (--exercise2bProcessingCount === 0) dialog?.close?.();
  };
}

function setExercise2bTaskMode(form, mode) {
  const saved = mode !== 'new';
  const editing = mode === 'edit';
  form.editing = editing;
  form.button.disabled = saved && !editing;
  form.button.textContent = editing ? 'Enregistrer les modifications / Save changes' : 'Enregistrer / Save';
  form.edit.hidden = mode !== 'saved' || !form.writable;
  form.remove.hidden = !saved || !form.writable;
  for (const field of Object.values(form.fields)) field.readOnly = saved && !editing;
  updateExercise2bMicrophones(form.microphones, saved && !editing);
}

async function writableExercise2bItems(items) {
  const ids = [...new Set(Array.from(items, item => String(item?.['o:id'])).filter(id => /^[1-9]\d*$/.test(id)))];
  if (!ids.length || !exercise2bGithubConnected()) return new Set();
  const token = sessionStorage.getItem(GITHUB_TOKEN_KEY);
  try {
    const { writable } = await commonOmekaRequest('items', { params: { action: 'writable', id: ids } });
    if (sessionStorage.getItem(GITHUB_TOKEN_KEY) !== token) return new Set();
    return new Set(ids.filter(id => (ids.length === 1 ? writable : writable?.[id]) === true));
  } catch {
    return new Set();
  }
}

function markExercise2bTaskSaved(identifier, message, item, writable = false) {
  const form = exercise2bTaskForms.get(identifier);
  form.item = item ?? form.item;
  form.writable = writable;
  savedExercise2bTaskIds.add(identifier);
  setExercise2bTaskMode(form, 'saved');
  form.status.textContent = message;
  updateExercise2bProgress();
}

function populateExercise2bTaskFields(form, item) {
  for (const [prefix, term] of [['title', 'dcterms:title'], ['description', 'dcterms:description']]) {
    const values = item[term] ?? [];
    form.fields[prefix + 'Fr'].value = values.find(value => value['@language'] === 'fr')?.['@value']
      ?? values.find(value => !value['@language'])?.['@value'] ?? '';
    form.fields[prefix + 'En'].value = values.find(value => value['@language'] === 'en')?.['@value'] ?? '';
  }
}

function canWriteExercise2bForm(form) {
  return !exercise2bWriting && form?.survey && exercise2bGithubConnected()
    && String(form.survey['o:id']) === readCurrentSurveyId();
}

async function deleteExercise2bTaskFromForm(identifier) {
  const form = exercise2bTaskForms.get(identifier);
  if (!canWriteExercise2bForm(form) || !form.writable) return;
  if (!window.confirm('Voulez-vous vraiment supprimer cette tâche ? / Are you sure you want to delete this task?')) return;
  exercise2bWriting = true;
  stopExercise2bDictation(true);
  const endProcessing = beginExercise2bProcessing();
  try {
    await commonOmekaRequest('items', { method: 'DELETE', params: { id: form.item['o:id'] } });
    if (exercise2bTaskForms.get(identifier) !== form) return;
    form.item = null;
    form.writable = false;
    savedExercise2bTaskIds.delete(identifier);
    for (const field of Object.values(form.fields)) field.value = '';
    setExercise2bTaskMode(form, 'new');
    updateExercise2bProgress();
    form.status.textContent = 'Tâche supprimée. / Task deleted.';
    void loadSurveyProgress();
    try {
      const saved = await loadExistingExercise2bTasks(form.survey);
      if (exercise2bTaskForms.get(identifier) !== form) return;
      const remaining = saved.get(identifier);
      if (remaining) {
        const writable = await writableExercise2bItems([remaining]);
        if (exercise2bTaskForms.get(identifier) !== form) return;
        populateExercise2bTaskFields(form, remaining);
        markExercise2bTaskSaved(identifier, 'Déjà enregistrée / Already saved', remaining, writable.has(String(remaining['o:id'])));
      }
    } catch {
      if (exercise2bTaskForms.get(identifier) === form) {
        form.status.textContent = 'Tâche supprimée, mais la liste n’a pas pu être actualisée. / Task deleted, but the list could not be refreshed.';
      }
    }
  } catch {
    if (exercise2bTaskForms.get(identifier) === form) {
      form.status.textContent = 'Impossible de supprimer cette tâche. / Could not delete this task.';
    }
  } finally {
    exercise2bWriting = false;
    endProcessing();
  }
}

async function saveExercise2bTaskFromForm(identifier) {
  const form = exercise2bTaskForms.get(identifier);
  if (!canWriteExercise2bForm(form) || form.button.disabled || (form.editing && !form.writable)) return;
  const { button, status, fields } = form;
  const { titleFr, titleEn, descriptionFr, descriptionEn } = Object.fromEntries(
    Object.entries(fields).map(([name, field]) => [name, field.value])
  );
  if (![titleFr, titleEn, descriptionFr, descriptionEn].every(value => value.trim())) {
    status.textContent = 'Renseignez les quatre champs. / Fill in all four fields.';
    return;
  }

  exercise2bWriting = true;
  const endProcessing = beginExercise2bProcessing();
  button.disabled = true;
  updateExercise2bMicrophones(form.microphones, true);
  status.textContent = 'Enregistrement... / Saving...';
  try {
    const edits = { titleFr, titleEn, descriptionFr, descriptionEn };
    const item = form.editing
      ? await commonOmekaRequest('items', { method: 'PATCH', params: { id: form.item['o:id'] }, body: edits })
      : await createExercise2bTask({ identifier, ...edits });
    const writable = await writableExercise2bItems([item]);
    if (exercise2bTaskForms.get(identifier) !== form) return;
    markExercise2bTaskSaved(identifier, `Tâche ${identifier} enregistrée dans Omeka. / Task ${identifier} saved in Omeka.`,
      item, writable.has(String(item?.['o:id'])));
    void loadSurveyProgress();
  } catch (error) {
    if (exercise2bTaskForms.get(identifier) !== form) return;
    if (error?.message === `Exercise 2.b task ${identifier} already exists for the current survey.`) {
      markExercise2bTaskSaved(identifier, 'Cette tâche existe déjà pour l’enquête courante. / This task already exists for the current survey.');
      const saved = await loadExistingExercise2bTasks(form.survey).catch(() => null);
      const item = saved?.get(identifier);
      if (item && exercise2bTaskForms.get(identifier) === form) {
        const writable = await writableExercise2bItems([item]);
        if (exercise2bTaskForms.get(identifier) !== form) return;
        populateExercise2bTaskFields(form, item);
        markExercise2bTaskSaved(identifier, 'Déjà enregistrée / Already saved', item, writable.has(String(item['o:id'])));
      }
    } else if (error?.message === 'This GitHub account is not authorized to write to the common Omeka database.') {
      status.textContent = 'Ce compte GitHub n’est pas autorisé à écrire dans la base commune. / This GitHub account cannot write to the common database.';
    } else {
      status.textContent = 'Impossible d’enregistrer cette tâche. / Could not save this task.';
    }
  } finally {
    exercise2bWriting = false;
    endProcessing();
    if (exercise2bTaskForms.get(identifier) === form) {
      const locked = savedExercise2bTaskIds.has(identifier) && !form.editing;
      button.disabled = locked || !canWriteExercise2bForm(form);
      updateExercise2bMicrophones(form.microphones, locked);
    }
  }
}

async function initializeExercise2bTasks() {
  const template = $('exercise2b-task-template');
  const container = $('exercise2b-tasks');
  const Recognition = [window.SpeechRecognition, window.webkitSpeechRecognition].find(api => typeof api === 'function');
  $('exercise2b-dictation-unavailable').hidden = Boolean(Recognition);
  queuedExercise2bDictation = null;
  stopExercise2bDictation(true);
  const forms = new Map();
  exercise2bTaskForms = forms;
  savedExercise2bTaskIds.clear();
  container.replaceChildren();
  for (const identifier of exercise2bTaskIdentifiers) {
    const card = template.content.cloneNode(true);
    const prefix = `exercise2b-${identifier}`;
    card.querySelector('[data-task-id]').textContent = identifier;
    const fields = {};
    const microphones = [];
    for (const [name, suffix] of Object.entries(exercise2bFieldIds)) {
      const field = card.querySelector(`[data-task-field="${name}"]`);
      field.id = `${prefix}-${suffix}`;
      field.parentElement.htmlFor = field.id;
      fields[name] = field;
      microphones.push(createExercise2bMicrophone(field, name, identifier, Recognition));
    }
    const status = card.querySelector('[data-task-status]');
    status.id = `${prefix}-status`;
    const button = card.querySelector('[data-exercise2b-save]');
    button.id = `${prefix}-save`;
    button.setAttribute('aria-describedby', status.id);
    button.addEventListener('click', () => saveExercise2bTaskFromForm(identifier));
    const details = card.querySelector('details');
    const edit = card.querySelector('[data-exercise2b-edit]');
    const remove = card.querySelector('[data-exercise2b-delete]');
    edit.id = `${prefix}-edit`;
    remove.id = `${prefix}-delete`;
    edit.addEventListener('click', () => {
      const form = forms.get(identifier);
      if (exercise2bTaskForms !== forms || !canWriteExercise2bForm(form) || !form.writable) return;
      setExercise2bTaskMode(form, 'edit');
      details.open = true;
      fields.titleFr.focus();
    });
    remove.addEventListener('click', () => deleteExercise2bTaskFromForm(identifier));
    details.addEventListener('toggle', () => {
      if (details.open) return;
      if (microphones.includes(queuedExercise2bDictation)) queuedExercise2bDictation = null;
      if (microphones.includes(activeExercise2bDictation?.mic)) stopExercise2bDictation();
    });
    forms.set(identifier, { fields, status, button, microphones, edit, remove });
    container.append(card);
  }

  const auth = $('exercise2b-auth');
  const surveyRequired = $('exercise2b-survey-required');
  const loadStatus = $('exercise2b-load-status');
  auth.hidden = exercise2bGithubConnected();
  surveyRequired.hidden = true;
  updateExercise2bProgress();
  loadStatus.textContent = 'Chargement des tâches enregistrées... / Loading saved tasks...';
  let survey;
  const endProcessing = beginExercise2bProcessing();
  try {
    survey = await getSelectedSurvey();
    const saved = await loadExistingExercise2bTasks(survey);
    if (exercise2bTaskForms !== forms) return;
    const writable = await writableExercise2bItems(saved.values());
    if (exercise2bTaskForms !== forms) return;
    for (const form of forms.values()) form.survey = survey;
    for (const [identifier, item] of saved) {
      populateExercise2bTaskFields(forms.get(identifier), item);
      markExercise2bTaskSaved(identifier, 'Déjà enregistrée / Already saved', item, writable.has(String(item['o:id'])));
    }
    loadStatus.textContent = '';
  } catch {
    if (exercise2bTaskForms !== forms) return;
    loadStatus.textContent = 'Impossible de charger les tâches enregistrées. / Could not load saved tasks.';
  } finally {
    endProcessing();
  }
  const canSave = exercise2bGithubConnected();
  auth.hidden = canSave;
  surveyRequired.hidden = !canSave || Boolean(survey);
  for (const [identifier, { button, microphones }] of forms) {
    const saved = savedExercise2bTaskIds.has(identifier);
    button.disabled = !canSave || !forms.get(identifier).survey || saved;
    updateExercise2bMicrophones(microphones, saved);
  }
}
async function run(action) {
  if (busy) return;
  busy = true;
  const controls = Array.from(document.querySelectorAll('button:not([data-exercise2b-save]):not(.exercise2b-mic):not([data-survey-control]), #config-form input, #config-form select'));
  controls.forEach(el => { el.disabled = true; });
  try { await action(); }
  catch (error) {
    showMessage(redact(error.message), 'error'); showStatus('Error');
    if ($('task-dialog').open) { $('form-error').textContent = redact(error.message); $('form-error').hidden = false; }
    if ($('exercise-dialog').open) { $('exercise-form-error').textContent = redact(error.message); $('exercise-form-error').hidden = false; }
  } finally { busy = false; controls.forEach(el => { el.disabled = false; }); }
}
$('config-form').addEventListener('submit', event => { event.preventDefault(); run(saveConfig); });
$('test-connection').addEventListener('click', () => run(testConnection));
$('refresh-tasks').addEventListener('click', () => run(async () => { applyConfig(); showStatus('Connecting...'); await discover(); await fetchTasks(); }));
$('clear-config').addEventListener('click', () => run(() => {
  localStorage.removeItem(STORAGE_KEY); config = null; $('config-form').reset(); resetData(); $('debug').textContent = 'No requests yet.'; authNotice(); showMessage('Configuration cleared.');
}));
$('auth-mode').addEventListener('change', authNotice);
$('base-url').addEventListener('input', authNotice);
// Old cards must never send item IDs to a newly entered server.
for (const id of ['base-url', 'identity', 'credential', 'auth-mode']) $(id).addEventListener('input', resetData);
$('add-task').addEventListener('click', () => run(openCreateForm));
for (const id of ['close-form', 'cancel-form']) $(id).addEventListener('click', () => $('task-dialog').close());
$('task-dialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
$('task-form').addEventListener('submit', event => {
  event.preventDefault();
  run(async () => {
    requireOmekaCrudConfig();
    if (!$('title').value.trim() || !$('taskName').value.trim()) throw new Error('Invalid form: title and task name must not be blank.');
    const isEdit = Boolean(editing);
    if (isEdit) await updateTask(); else await createTask();
    $('task-dialog').close(); await afterWrite(isEdit ? 'Task updated.' : 'Task created.');
  });
});
$('load-exercises').addEventListener('click', () => run(loadExercises));
$('refresh-exercises').addEventListener('click', () => run(loadExercises));
$('add-exercise').addEventListener('click', () => run(() => openExerciseForm()));
for (const id of ['close-exercise-form', 'cancel-exercise-form']) $(id).addEventListener('click', () => $('exercise-dialog').close());
$('exercise-form').addEventListener('submit', event => {
  event.preventDefault(); run(async () => {
    requireExerciseCrudConfig(); if (!$('exercise-title').value.trim()) throw new Error('Exercise title is required.');
    const updating = Boolean(editingExercise); if (updating) await updateExercise(); else await createExercise();
    $('exercise-dialog').close(); await loadExercises(); showMessage(updating ? 'Exercise updated.' : 'Exercise created.', 'success');
  });
});
loadConfig();
$('user-auth-form').addEventListener('submit', event => { event.preventDefault(); runGuest(loginUser); });
$('logout-user').addEventListener('click', () => runGuest(logoutUser));
$('base-url').addEventListener('change', () => { if (guestSession) runGuest(getCurrentUser); });
restoreGuestSession();
$('login-github').addEventListener('click', () => {
  try { loginWithGithub(); }
  catch { $('github-auth-message').textContent = 'GitHub authentication could not start. Session storage and Web Crypto are required.'; }
});
$('logout-github').addEventListener('click', logoutGithub);
restoreGithubSession();
$('login-google').addEventListener('click', () => {
  try { loginWithGoogle(); }
  catch { $('google-auth-message').textContent = 'Google authentication could not start. Session storage and Web Crypto are required.'; }
});
$('logout-google').addEventListener('click', logoutGoogle);
restoreGoogleSession();
$('login-cas').addEventListener('click', loginWithCas);
$('logout-cas').addEventListener('click', logoutCas);
restoreCasSession();
$('test-common-omeka').addEventListener('click', testCommonOmeka);
const hasSurveyManagement = Boolean(document.querySelector?.('#survey-management'));
$('exercise2b-processing')?.addEventListener('cancel', event => event.preventDefault());
if (hasSurveyManagement) {
  $('survey-selection-form').addEventListener('submit', useSelectedParticipantSurvey);
  $('survey-new').addEventListener('click', toggleNewParticipantSurvey);
  $('survey-create-form').addEventListener('submit', createParticipantSurveyFromForm);
  void initializeSurveyManagement();
}
$('logout-github').addEventListener('click', () => {
  try { setCurrentSurvey(null); } catch { /* The browser may block session storage. */ }
  if (hasSurveyManagement) void initializeSurveyManagement();
  refreshSelectedSurveyViews();
});
refreshSelectedSurveyViews();
