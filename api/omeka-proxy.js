const allowedOrigins = [
  'http://127.0.0.1:5500',
  'http://localhost:5500',
  'https://FarisGue.github.io',
];
const ALLOWED_RESOURCES = new Set([
  'items',
  'resource_classes',
  'properties',
  'resource_templates',
  'vocabularies',
]);
const OMITTED_PARAMETERS = new Set(['resource', 'key_identity', 'key_credential']);
const OMEKA_API_BASE = 'https://humanum-p8.fr/omk_artificialinquiries/api/';
const MAX_ITEM_BODY_BYTES = 64 * 1024;

function sendJson(res, status, body) {
  return res.status(status).json(body);
}

function containsSecret(value, secrets) {
  if (typeof value === 'string') return secrets.some(secret => value.includes(secret));
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value).some(([key, entry]) =>
    ['key_identity', 'key_credential'].includes(key.toLowerCase())
    || containsSecret(key, secrets) || containsSecret(entry, secrets)
  );
}

module.exports = async function omekaProxy(req, res) {
  const origin = req.headers.origin;
  const originAllowed = typeof origin === 'string'
    && allowedOrigins.some(allowedOrigin => new URL(allowedOrigin).origin === origin);

  if (originAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Omeka-S-Total-Results, Link');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store');

  if (!originAllowed) return sendJson(res, 403, { error: 'origin_not_allowed' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const requestUrl = new URL(req.url, 'https://artificialinquiries-2b.vercel.app');
  const resource = requestUrl.searchParams.get('resource');
  const writing = req.method === 'POST';
  if (writing && resource !== 'items') return sendJson(res, 400, { error: 'invalid_write_resource' });
  if (!ALLOWED_RESOURCES.has(resource)) return sendJson(res, 400, { error: 'invalid_resource' });

  const identity = process.env.OMEKA_KEY_IDENTITY?.trim();
  const credential = process.env.OMEKA_KEY_CREDENTIAL?.trim();
  const target = new URL(resource, OMEKA_API_BASE);
  const headers = { Accept: 'application/ld+json' };
  let body;
  let token;

  try {
    if (writing) {
      if (!identity || !credential) return sendJson(res, 503, { error: 'common_omeka_write_credentials_missing' });
      const writers = new Set((process.env.OMEKA_WRITE_GITHUB_USER_IDS || '').split(',').map(id => id.trim())
        .filter(id => /^[1-9][0-9]*$/.test(id)));
      if (!writers.size) return sendJson(res, 503, { error: 'common_omeka_writers_missing' });

      token = /^Bearer ([A-Za-z0-9_]{1,512})$/i.exec(req.headers.authorization || '')?.[1];
      if (!token) return sendJson(res, 401, { error: 'github_sign_in_required' });
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return sendJson(res, 415, { error: 'json_body_required' });
      }
      let item;
      try { item = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
      catch { return sendJson(res, 400, { error: 'invalid_item_body' }); }
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        return sendJson(res, 400, { error: 'invalid_item_body' });
      }
      body = JSON.stringify(item);
      if (Buffer.byteLength(body) > MAX_ITEM_BODY_BYTES) return sendJson(res, 413, { error: 'item_body_too_large' });

      const account = await fetch('https://api.github.com/user', {
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'User-Agent': 'Artificial-Inquiries' },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (account.status === 401) return sendJson(res, 401, { error: 'github_sign_in_required' });
      if (!account.ok) return sendJson(res, 502, { error: 'github_verification_unavailable' });
      const user = await account.json();
      if (!writers.has(String(user?.id))) return sendJson(res, 403, { error: 'common_omeka_writer_not_allowed' });

      target.searchParams.set('key_identity', identity);
      target.searchParams.set('key_credential', credential);
      headers['Content-Type'] = 'application/json';
    } else {
      for (const [name, value] of requestUrl.searchParams) {
        if (!OMITTED_PARAMETERS.has(name.toLowerCase())) target.searchParams.append(name, value);
      }
    }

    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body,
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    const raw = await upstream.text();
    if (!upstream.ok) {
      const status = writing && [401, 403].includes(upstream.status) ? 502 : upstream.status;
      return sendJson(res, status, { error: 'common_omeka_request_failed' });
    }

    let data;
    try { data = JSON.parse(raw); }
    catch { return sendJson(res, 502, { error: 'invalid_upstream_response' }); }

    const secrets = [identity, credential, token].filter(Boolean).flatMap(secret => [
      secret, encodeURIComponent(secret), new URLSearchParams({ v: secret }).toString().slice(2),
    ]);
    if (containsSecret(raw, secrets) || containsSecret(data, secrets)) {
      return sendJson(res, 502, { error: 'invalid_upstream_response' });
    }
    for (const name of writing ? ['Content-Type'] : ['Content-Type', 'Omeka-S-Total-Results', 'Link']) {
      const value = upstream.headers.get(name);
      if (value && !containsSecret(value, secrets)) res.setHeader(name, value);
    }
    return res.status(upstream.status).send(raw);
  } catch {
    return sendJson(res, 502, { error: 'common_omeka_unavailable' });
  }
};
