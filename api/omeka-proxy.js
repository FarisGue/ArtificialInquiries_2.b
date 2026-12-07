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
const MAX_PERMISSION_ITEMS = 32;
const METHODS = 'GET, POST, PATCH, DELETE, OPTIONS';
const EDIT_FIELDS = {
  'dcterms:title': { fr: 'titleFr', en: 'titleEn' },
  'dcterms:description': { fr: 'descriptionFr', en: 'descriptionEn' },
  'artinq:nom': { fr: 'titleFr' },
};
const CREATE_FIELDS = {
  'artinq:Participant': ['dcterms:title', 'foaf:account', 'foaf:accountServiceHomepage'],
  'artinq:Enquete': ['dcterms:title', 'artinq:date', 'artinq:hasParticipant'],
  'artinq:Tache': [...Object.keys(EDIT_FIELDS), 'dcterms:identifier', 'artinq:porteSur', 'dcterms:isPartOf'],
};
const RELATIONS = new Set(['artinq:hasParticipant', 'artinq:porteSur', 'dcterms:isPartOf']);
const validId = id => ['number', 'string'].includes(typeof id)
  && /^[1-9]\d*$/.test(String(id)) && Number.isSafeInteger(Number(id));
const literalText = value => typeof value === 'string' && Boolean(value.trim());

function linkedId(item, term) {
  const values = item[term];
  if (!Array.isArray(values) || !values.length) return null;
  const id = values[0]?.value_resource_id;
  if (!validId(id)) return null;
  return values.every(value => ['resource', 'resource:item'].includes(value?.type)
    && (!value.value_resource_name || value.value_resource_name === 'items')
    && validId(value.value_resource_id) && String(value.value_resource_id) === String(id))
    ? id : null;
}

function matchesGithub(item, login) {
  const matches = (term, expected) => {
    const values = item[term];
    return Array.isArray(values) && values.length > 0
      && values.every(value => (value?.['@value'] ?? value?.['@id']) === expected);
  };
  return matches('foaf:account', login) && matches('foaf:accountServiceHomepage', 'GitHub');
}

function authenticatedReader(credentials) {
  const reads = new Map();
  async function fetchRecord(url, id, term) {
    const response = await fetch(url, {
      headers: { Accept: 'application/ld+json' },
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Omeka verification failed');
    const record = JSON.parse(await response.text());
    if (term) return record.find(entry => entry['o:term'] === term && validId(entry['o:id']));
    if (String(record?.['o:id']) !== String(id)) throw new Error('Unexpected Omeka record');
    return record;
  }
  return async (resource, id, term) => {
    if (!term && !validId(id)) return null;
    const url = new URL(term ? resource : `${resource}/${id}`, OMEKA_API_BASE);
    url.search = credentials.toString();
    if (term) url.searchParams.set('term', term);
    if (!reads.has(url.href)) reads.set(url.href, fetchRecord(url, id, term));
    return reads.get(url.href);
  };
}

async function classTerm(read, item) {
  return (await read('resource_classes', item?.['o:resource_class']?.['o:id']))?.['o:term'];
}

async function ownsSurvey(read, id, login) {
  const survey = await read('items', id);
  if (await classTerm(read, survey) !== 'artinq:Enquete') return false;
  const participant = await read('items', linkedId(survey, 'artinq:hasParticipant'));
  return await classTerm(read, participant) === 'artinq:Participant' && matchesGithub(participant, login);
}

async function isExercise2b(read, id) {
  const exercise = await read('items', id);
  return await classTerm(read, exercise) === 'artinq:Exercice'
    && exercise['dcterms:title']?.some(value => value['@value'] === 'Exercice 2.b');
}

async function writableTask(read, id, login) {
  const task = await read('items', id);
  if (await classTerm(read, task) !== 'artinq:Tache') return null;
  const [owned, exercise] = await Promise.all([
    ownsSurvey(read, linkedId(task, 'dcterms:isPartOf'), login),
    isExercise2b(read, linkedId(task, 'artinq:porteSur')),
  ]);
  return owned && exercise ? task : null;
}

async function canCreate(read, item, login) {
  const term = await classTerm(read, item);
  if (!Object.hasOwn(CREATE_FIELDS, term)) return false;
  const fields = CREATE_FIELDS[term];
  if (Object.keys(item).some(key => !fields.includes(key)
    && !['o:resource_class', 'o:resource_template', 'o:is_public'].includes(key))) return false;
  if (item['o:is_public'] !== true || !validId(item['o:resource_template']?.['o:id'])) return false;
  for (const key of ['o:resource_class', 'o:resource_template']) {
    if (Object.keys(item[key]).some(name => name !== 'o:id')) return false;
  }
  const validFields = await Promise.all(fields.map(async field => {
    const values = item[field];
    if (!Array.isArray(values) || !values.length || values.length > 2) return false;
    const propertyId = values[0]?.property_id;
    if ((await read('properties', propertyId))?.['o:term'] !== field) return false;
    if (RELATIONS.has(field)) {
      return values.length === 1 && validId(linkedId(item, field)) && values[0].type === 'resource:item'
        && Object.keys(values[0]).every(key => ['type', 'property_id', 'value_resource_id'].includes(key));
    }
    return values.every(value => value && value.type === 'literal' && value.property_id === propertyId
      && literalText(value['@value'])
      && Object.keys(value).every(key => ['type', 'property_id', '@value', '@language'].includes(key))
      && (value['@language'] === undefined || ['fr', 'en'].includes(value['@language'])));
  }));
  if (!validFields.every(Boolean)) return false;
  if (term === 'artinq:Participant') return matchesGithub(item, login);
  if (term === 'artinq:Enquete') {
    const participant = await read('items', linkedId(item, 'artinq:hasParticipant'));
    return await classTerm(read, participant) === 'artinq:Participant' && matchesGithub(participant, login);
  }
  const [owned, exercise] = await Promise.all([
    ownsSurvey(read, linkedId(item, 'dcterms:isPartOf'), login),
    isExercise2b(read, linkedId(item, 'artinq:porteSur')),
  ]);
  return owned && exercise;
}

async function taskPatch(read, task, edits) {
  // Omeka replaces the entire set of RDF values when PATCH includes any RDF value.
  const values = Object.fromEntries(Object.entries(task).filter(([, entries]) =>
    Array.isArray(entries) && entries.length && entries.every(value => validId(value?.property_id))));
  for (const [term, languages] of Object.entries(EDIT_FIELDS)) {
    const existing = values[term] ?? [];
    const propertyId = existing[0]?.property_id ?? (await read('properties', null, term))?.['o:id'];
    if (!propertyId) throw new Error('Missing Omeka property');
    values[term] = existing.filter(value => value.type !== 'literal' || !Object.hasOwn(languages, value['@language']));
    for (const [language, field] of Object.entries(languages)) {
      values[term].push({ type: 'literal', property_id: propertyId, '@language': language, '@value': edits[field] });
    }
  }
  return values;
}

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
    res.setHeader('Access-Control-Allow-Methods', METHODS);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Type, Omeka-S-Total-Results, Link');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store');

  if (!originAllowed) return sendJson(res, 403, { error: 'origin_not_allowed' });
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (!METHODS.split(', ').includes(req.method)) {
    res.setHeader('Allow', METHODS);
    return sendJson(res, 405, { error: 'method_not_allowed' });
  }

  const requestUrl = new URL(req.url, 'https://artificialinquiries-2b.vercel.app');
  const resource = requestUrl.searchParams.get('resource');
  const writing = req.method !== 'GET';
  const mutating = req.method === 'PATCH' || req.method === 'DELETE';
  const checking = !writing && requestUrl.searchParams.get('action') === 'writable';
  const ids = requestUrl.searchParams.getAll('id');
  const [id] = ids;
  if (writing && resource !== 'items') return sendJson(res, 400, { error: 'invalid_write_resource' });
  if (!ALLOWED_RESOURCES.has(resource)) return sendJson(res, 400, { error: 'invalid_resource' });
  if (mutating && (!validId(id) || ids.length !== 1)) {
    return sendJson(res, 400, { error: 'invalid_item_id' });
  }
  if (checking && (resource !== 'items' || !ids.length || ids.length > MAX_PERMISSION_ITEMS || !ids.every(validId))) {
    return sendJson(res, 400, { error: 'invalid_permission_request' });
  }

  const identity = process.env.OMEKA_KEY_IDENTITY?.trim();
  const credential = process.env.OMEKA_KEY_CREDENTIAL?.trim();
  const target = new URL(mutating ? `items/${id}` : resource, OMEKA_API_BASE);
  const headers = { Accept: 'application/ld+json' };
  let body;
  let token;

  try {
    if (writing || checking) {
      if (!identity || !credential) return sendJson(res, 503, { error: 'common_omeka_write_credentials_missing' });
      const writers = new Set((process.env.OMEKA_WRITE_GITHUB_USER_IDS || '').split(',').map(id => id.trim())
        .filter(id => /^[1-9][0-9]*$/.test(id)));
      if (!writers.size) return sendJson(res, 503, { error: 'common_omeka_writers_missing' });

      token = /^Bearer ([A-Za-z0-9_]{1,512})$/i.exec(req.headers.authorization || '')?.[1];
      if (!token) return sendJson(res, 401, { error: 'github_sign_in_required' });
      let item;
      if (writing && req.method !== 'DELETE') {
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return sendJson(res, 415, { error: 'json_body_required' });
        }
        try { item = typeof req.body === 'string' ? JSON.parse(req.body) : req.body; }
        catch { return sendJson(res, 400, { error: 'invalid_item_body' }); }
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          return sendJson(res, 400, { error: 'invalid_item_body' });
        }
        body = JSON.stringify(item);
        if (Buffer.byteLength(body) > MAX_ITEM_BODY_BYTES) return sendJson(res, 413, { error: 'item_body_too_large' });
        if (req.method === 'PATCH') {
          const fields = ['titleFr', 'titleEn', 'descriptionFr', 'descriptionEn'];
          if (Object.keys(item).length !== fields.length || !fields.every(field => literalText(item[field]))) {
            return sendJson(res, 400, { error: 'invalid_task_fields' });
          }
        }
        headers['Content-Type'] = 'application/json';
      }

      const account = await fetch('https://api.github.com/user', {
        headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + token, 'User-Agent': 'Artificial-Inquiries' },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (account.status === 401) return sendJson(res, 401, { error: 'github_sign_in_required' });
      if (!account.ok) return sendJson(res, 502, { error: 'github_verification_unavailable' });
      const user = await account.json();
      if (!writers.has(String(user?.id)) || !literalText(user?.login)) {
        return sendJson(res, 403, { error: 'common_omeka_writer_not_allowed' });
      }

      target.searchParams.set('key_identity', identity);
      target.searchParams.set('key_credential', credential);
      const read = authenticatedReader(target.searchParams);
      if (checking) {
        const checks = await Promise.all([...new Set(ids)].map(async itemId =>
          [itemId, Boolean(await writableTask(read, itemId, user.login))]));
        return sendJson(res, 200, { writable: ids.length === 1 ? checks[0][1] : Object.fromEntries(checks) });
      }
      if (mutating) {
        const task = await writableTask(read, id, user.login);
        if (!task) return sendJson(res, 403, { error: 'task_write_forbidden' });
        if (req.method === 'PATCH') body = JSON.stringify(await taskPatch(read, task, item));
      } else if (!await canCreate(read, item, user.login)) {
        return sendJson(res, 403, { error: 'item_create_forbidden' });
      }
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
    if (!upstream.ok) {
      const status = writing && [401, 403].includes(upstream.status) ? 502 : upstream.status;
      return sendJson(res, status, { error: 'common_omeka_request_failed' });
    }
    if (req.method === 'DELETE') return res.status(204).end();
    const raw = await upstream.text();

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
