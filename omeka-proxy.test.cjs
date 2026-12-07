const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync(`${__dirname}/api/omeka-proxy.js`, 'utf8');
const origin = 'http://127.0.0.1:5500';
const testEnvironment = {
  OMEKA_KEY_IDENTITY: 'mock-identity',
  OMEKA_KEY_CREDENTIAL: 'mock secret/&',
  OMEKA_WRITE_GITHUB_USER_IDS: '77, 111',
};
const classes = { 41: 'artinq:Participant', 42: 'artinq:Enquete', 43: 'artinq:Exercice', 44: 'artinq:Tache' };
const properties = {
  1: 'dcterms:title', 2: 'dcterms:description', 3: 'artinq:nom', 4: 'dcterms:identifier',
  5: 'dcterms:isPartOf', 6: 'artinq:porteSur', 7: 'artinq:hasParticipant',
  8: 'foaf:account', 9: 'foaf:accountServiceHomepage', 10: 'artinq:date', 11: 'dcterms:subject',
};
const literal = (property_id, value, language) => ({
  property_id, type: 'literal', '@value': value, ...(language ? { '@language': language } : {}),
});
const link = (property_id, value_resource_id) => [{ property_id, type: 'resource:item', value_resource_id }];
const classOf = id => ({ 'o:resource_class': { 'o:id': id } });
const item = {
  ...classOf(44), 'o:resource_template': { 'o:id': 621 }, 'o:is_public': true,
  'dcterms:title': [literal(1, 'Titre', 'fr'), literal(1, 'Title', 'en')],
  'dcterms:description': [literal(2, 'Présentation', 'fr'), literal(2, 'Overview', 'en')],
  'artinq:nom': [literal(3, 'Titre', 'fr')],
  'dcterms:identifier': [literal(4, 'K0')],
  'dcterms:isPartOf': link(5, 401), 'artinq:porteSur': link(6, 411),
};
const records = {
  400: { ...classOf(41), 'foaf:account': [literal(8, 'owner')], 'foaf:accountServiceHomepage': [literal(9, 'GitHub')] },
  401: { ...classOf(42), 'artinq:hasParticipant': link(7, 400) },
  402: { ...classOf(41), 'foaf:account': [literal(8, 'other')], 'foaf:accountServiceHomepage': [literal(9, 'GitHub')] },
  403: { ...classOf(42), 'artinq:hasParticipant': link(7, 402) },
  411: { ...classOf(43), 'dcterms:title': [literal(1, 'Exercice 2.b')] },
  412: { ...item, 'dcterms:subject': [literal(11, 'Conserver')], 'o:media': [{ 'o:id': 800 }] },
  413: { ...item, 'dcterms:isPartOf': link(5, 403) },
  414: { ...classOf(43), 'dcterms:title': [literal(1, 'Exercice 6')] },
  415: { ...item, 'artinq:porteSur': link(6, 414) },
  416: { ...item, 'dcterms:isPartOf': [...link(5, 401), ...link(5, 403)] },
};

function setup({ env = testEnvironment, githubId = 77, githubLogin = 'owner', githubStatus = 200,
  upstreamBody = { 'o:id': 412 }, upstreamStatus = 201, omekaItems = records } = {}) {
  const calls = [];
  const context = {
    module: { exports: {} }, URL, URLSearchParams, Buffer, AbortSignal, process: { env },
    async fetch(input, options) {
      const url = new URL(input);
      calls.push({ url, options });
      if (url.href === 'https://api.github.com/user') {
        return { ok: githubStatus === 200, status: githubStatus, json: async () => ({ id: githubId, login: githubLogin }) };
      }
      assert.equal(url.origin, 'https://humanum-p8.fr');
      assert.ok(url.pathname.startsWith('/omk_artificialinquiries/api/'));
      const [, resource, id] = url.pathname.match(/\/api\/([^/]+)(?:\/([^/]+))?$/);
      if (options.method === undefined) {
        assert.equal(url.searchParams.get('key_identity'), env.OMEKA_KEY_IDENTITY);
        assert.equal(url.searchParams.get('key_credential'), env.OMEKA_KEY_CREDENTIAL);
        assert.equal(options.headers.Authorization, undefined);
        const term = url.searchParams.get('term');
        const record = resource === 'items' ? omekaItems[id] : resource === 'properties'
          ? properties[id] && { 'o:term': properties[id] }
          : classes[id] && { 'o:term': classes[id] };
        const data = term ? Object.entries(properties).filter(([, value]) => value === term)
          .map(([propertyId, value]) => ({ 'o:id': Number(propertyId), 'o:term': value }))
          : record && { ...record, 'o:id': Number(id) };
        return { ok: Boolean(data), status: data ? 200 : 404, text: async () => JSON.stringify(data) };
      }
      return {
        ok: upstreamStatus >= 200 && upstreamStatus < 300, status: upstreamStatus,
        text: async () => JSON.stringify(upstreamBody),
        headers: new Headers({
          'Content-Type': 'application/ld+json', 'Omeka-S-Total-Results': '16',
          Link: '<https://example.test/next>; rel="next"',
        }),
      };
    },
  };
  vm.runInNewContext(source, context);
  async function run(method, query = 'resource=items', options = {}) {
    const headers = new Map();
    const response = {
      setHeader(name, value) { headers.set(name, value); },
      status(status) { this.statusCode = status; return this; },
      json(body) { this.body = JSON.stringify(body); return this; },
      send(body) { this.body = body; return this; },
      end() { return this; },
    };
    await context.module.exports({
      method, url: '/api/omeka-proxy?' + query,
      headers: { origin, 'content-type': 'application/json', ...(options.headers || {}) },
      body: options.body ?? item,
    }, response);
    return { status: response.statusCode, headers, body: response.body === undefined ? undefined : JSON.parse(response.body) };
  }
  return { calls, run };
}

const authenticated = { headers: { authorization: 'Bearer mock_oauth_token' } };

test('GET keeps reads public, forwards pagination and filters client credentials', async () => {
  const rows = [{ 'o:id': 712 }];
  const { run, calls } = setup({ env: {}, upstreamStatus: 200, upstreamBody: rows });
  const response = await run('GET', 'resource=items&page=2&x=a&x=b&KEY_IDENTITY=client&key_credential=client');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, rows);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), origin);
  assert.equal(response.headers.get('Omeka-S-Total-Results'), '16');
  assert.equal(response.headers.get('Link'), '<https://example.test/next>; rel="next"');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.search, '?page=2&x=a&x=b');
  assert.equal(calls[0].options.method, 'GET');
  assert.equal(calls[0].options.headers.Authorization, undefined);
});

test('OPTIONS permits only the three configured origins and advertises CRUD', async () => {
  const { run, calls } = setup();
  for (const allowed of [origin, 'http://localhost:5500', 'https://farisgue.github.io']) {
    const response = await run('OPTIONS', '', { headers: { origin: allowed } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowed);
    assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'GET, POST, PATCH, DELETE, OPTIONS');
    assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Content-Type, Authorization');
  }
  const other = await run('OPTIONS', '', { headers: { origin: 'https://other.example' } });
  assert.equal(other.status, 403);
  assert.equal(other.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal(calls.length, 0);
});

test('POST creates a task in the GitHub owner’s survey with server-side Omeka credentials only', async () => {
  const { run, calls } = setup();
  const result = await run('POST', 'resource=items&key_identity=fake&key_credential=fake&extra=value', {
    ...authenticated, body: JSON.stringify(item),
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, { 'o:id': 412 });
  assert.equal(result.headers.has('Link'), false);
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
  const github = calls[0];
  const omeka = calls.at(-1);
  assert.equal(github.url.href, 'https://api.github.com/user');
  assert.equal(github.options.headers.Authorization, 'Bearer mock_oauth_token');
  assert.equal(omeka.url.pathname, '/omk_artificialinquiries/api/items');
  assert.deepEqual(Object.fromEntries(omeka.url.searchParams), {
    key_identity: testEnvironment.OMEKA_KEY_IDENTITY, key_credential: testEnvironment.OMEKA_KEY_CREDENTIAL,
  });
  assert.equal(omeka.options.method, 'POST');
  assert.equal(omeka.options.redirect, 'error');
  assert.equal(omeka.options.headers.Authorization, undefined);
  assert.equal(omeka.options.headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(omeka.options.body), item);
});

test('rejects writes to other resources, unsupported methods and unapproved origins', async () => {
  const { run, calls } = setup();
  const badResource = await run('POST', 'resource=properties', authenticated);
  assert.deepEqual(badResource.body, { error: 'invalid_write_resource' });
  assert.equal(badResource.status, 400);
  for (const method of ['PUT', 'HEAD']) {
    const result = await run(method);
    assert.equal(result.status, 405);
    assert.equal(result.headers.get('Allow'), 'GET, POST, PATCH, DELETE, OPTIONS');
  }
  const invalidOrigin = await run('POST', 'resource=items', { headers: { origin: 'null' } });
  assert.equal(invalidOrigin.status, 403);
  assert.equal(calls.length, 0);
});

test('fails closed if either Omeka secret or the writer allowlist is missing', async () => {
  for (const name of Object.keys(testEnvironment)) {
    const { run, calls } = setup({ env: { ...testEnvironment, [name]: '' } });
    const response = await run('POST', 'resource=items', authenticated);
    const expected = name === 'OMEKA_WRITE_GITHUB_USER_IDS' ? 'common_omeka_writers_missing' : 'common_omeka_write_credentials_missing';
    assert.equal(response.status, 503);
    assert.deepEqual(response.body, { error: expected });
    assert.equal(calls.length, 0);
  }
});

test('rejects missing or invalid GitHub tokens and authenticated users outside the allowlist', async () => {
  const missing = setup();
  assert.equal((await missing.run('POST')).status, 401);
  assert.equal(missing.calls.length, 0);
  for (const [options, status] of [[{ githubStatus: 401 }, 401], [{ githubId: 90 }, 403]]) {
    const { run, calls } = setup(options);
    assert.equal((await run('POST', 'resource=items', authenticated)).status, status);
    assert.deepEqual(calls.map(({ url }) => url.hostname), ['api.github.com']);
  }
});

test('rejects invalid or oversized item bodies before contacting either service', async () => {
  const { run, calls } = setup();
  assert.equal((await run('POST', 'resource=items', { ...authenticated, body: '{' })).status, 400);
  assert.equal((await run('POST', 'resource=items', { ...authenticated, body: [] })).status, 400);
  assert.equal((await run('POST', 'resource=items', { ...authenticated, body: { text: 'a'.repeat(65537) } })).status, 413);
  assert.equal((await run('POST', 'resource=items', { headers: { ...authenticated.headers, 'content-type': 'text/plain' } })).status, 415);
  assert.equal(calls.length, 0);
});

test('never returns upstream failure details or successful responses reflecting raw or encoded secrets', async () => {
  const secret = testEnvironment.OMEKA_KEY_CREDENTIAL;
  for (const upstreamStatus of [201, 401, 422]) {
    const { run } = setup({ upstreamStatus, upstreamBody: { details: [secret, encodeURIComponent(secret)] } });
    const result = await run('POST', 'resource=items', authenticated);
    assert.equal(result.status, upstreamStatus === 422 ? 422 : 502);
    assert.deepEqual(result.body, { error: upstreamStatus === 201 ? 'invalid_upstream_response' : 'common_omeka_request_failed' });
    assert.equal(JSON.stringify(result.body).includes(secret), false);
    assert.equal(JSON.stringify(result.body).includes(encodeURIComponent(secret)), false);
  }
});

const edits = { titleFr: 'Revu', titleEn: 'Revised', descriptionFr: 'Texte revu', descriptionEn: 'Revised text' };
const writes = calls => calls.filter(({ options }) => ['POST', 'PATCH', 'DELETE'].includes(options.method));

test('GET writable checks the authenticated owner and exposes only the boolean', async () => {
  const { run, calls } = setup({
    githubLogin: 'FarisGue',
    omekaItems: {
      ...records,
      400: { ...records[400], 'foaf:account': [literal(8, 'FarisGue')] },
      412: { ...records[412], 'dcterms:identifier': [literal(4, 'M4')] },
    },
  });
  const result = await run('GET', 'resource=items&action=writable&id=412', authenticated);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { writable: true });
  assert.equal(result.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(writes(calls), []);
});

test('GET writable denies foreign tasks, unrelated items, missing IDs and the wrong exercise', async () => {
  const { run, calls } = setup();
  const result = await run('GET', 'resource=items&action=writable&id=413&id=401&id=999&id=415&id=416&id=412', authenticated);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body, { writable: { 413: false, 401: false, 999: false, 415: false, 416: false, 412: true } });
  assert.equal(calls.filter(({ url }) => url.hostname === 'api.github.com').length, 1);
  assert.equal(calls.filter(({ url }) => url.pathname.endsWith('/resource_classes/44')).length, 1);
  assert.deepEqual(writes(calls), []);
});

test('GET writable requires a valid allowlisted GitHub account and validates item IDs', async () => {
  const query = 'resource=items&action=writable&id=412';
  const missing = setup();
  assert.equal((await missing.run('GET', query)).status, 401);
  assert.equal((await missing.run('GET', 'resource=items&action=writable&id=../412', authenticated)).status, 400);
  assert.deepEqual(missing.calls, []);
  for (const [options, status] of [[{ githubStatus: 401 }, 401], [{ githubId: 90 }, 403]]) {
    const { run, calls } = setup(options);
    assert.equal((await run('GET', query, authenticated)).status, status);
    assert.deepEqual(calls.map(({ url }) => url.hostname), ['api.github.com']);
  }
});

test('GET writable and PATCH accept equivalent links of either Omeka resource type', async () => {
  const duplicate = links => [...links, { ...links[0], type: 'resource', value_resource_id: String(links[0].value_resource_id) }];
  const { run, calls } = setup({
    upstreamStatus: 200,
    omekaItems: {
      ...records,
      401: { ...records[401], 'artinq:hasParticipant': duplicate(records[401]['artinq:hasParticipant']) },
      412: {
        ...records[412],
        'dcterms:isPartOf': duplicate(records[412]['dcterms:isPartOf']),
        'artinq:porteSur': duplicate(records[412]['artinq:porteSur']),
      },
    },
  });
  assert.deepEqual((await run('GET', 'resource=items&action=writable&id=412', authenticated)).body, { writable: true });
  assert.equal((await run('PATCH', 'resource=items&id=412', { ...authenticated, body: edits })).status, 200);
  assert.equal(writes(calls).length, 1);
});

test('a prior writable response cannot authorize PATCH or DELETE after ownership changes', async () => {
  const omekaItems = { ...records };
  const { run, calls } = setup({ omekaItems });
  assert.deepEqual((await run('GET', 'resource=items&action=writable&id=412', authenticated)).body, { writable: true });
  omekaItems[401] = { ...records[401], 'artinq:hasParticipant': link(7, 402) };
  assert.equal((await run('PATCH', 'resource=items&id=412', { ...authenticated, body: edits })).status, 403);
  assert.equal((await run('DELETE', 'resource=items&id=412', authenticated)).status, 403);
  assert.deepEqual(writes(calls), []);
});

test('PATCH updates the existing task with its identifier, survey, exercise and other RDF values intact', async () => {
  const { run, calls } = setup({ upstreamStatus: 200 });
  const response = await run('PATCH', 'resource=items&id=412', { ...authenticated, body: edits });
  assert.equal(response.status, 200);
  const [write] = writes(calls);
  assert.equal(writes(calls).length, 1);
  assert.equal(write.options.method, 'PATCH');
  assert.match(write.url.pathname, /\/items\/412$/);
  const patch = JSON.parse(write.options.body);
  for (const term of ['dcterms:identifier', 'dcterms:isPartOf', 'artinq:porteSur', 'dcterms:subject']) {
    assert.deepEqual(patch[term], records[412][term]);
  }
  assert.deepEqual(patch['dcterms:title'], [literal(1, edits.titleFr, 'fr'), literal(1, edits.titleEn, 'en')]);
  assert.deepEqual(patch['dcterms:description'], [literal(2, edits.descriptionFr, 'fr'), literal(2, edits.descriptionEn, 'en')]);
  assert.deepEqual(patch['artinq:nom'], [literal(3, edits.titleFr, 'fr')]);
  assert.equal(patch['o:media'], undefined);
  assert.equal(patch['o:resource_class'], undefined);
  assert.equal(patch['o:resource_template'], undefined);
});

test('PATCH can add translations to legacy tasks with missing RDF fields', async () => {
  const legacy = { ...records[412], 'dcterms:description': undefined, 'artinq:nom': undefined };
  const { run, calls } = setup({ upstreamStatus: 200, omekaItems: { ...records, 412: legacy } });
  assert.equal((await run('PATCH', 'resource=items&id=412', { ...authenticated, body: edits })).status, 200);
  const patch = JSON.parse(writes(calls)[0].options.body);
  assert.deepEqual(patch['dcterms:description'], [literal(2, edits.descriptionFr, 'fr'), literal(2, edits.descriptionEn, 'en')]);
  assert.deepEqual(patch['artinq:nom'], [literal(3, edits.titleFr, 'fr')]);
});

test('DELETE forwards only the authorized task ID and accepts an empty Omeka response', async () => {
  const { run, calls } = setup({ upstreamStatus: 204 });
  const response = await run('DELETE', 'resource=items&id=412', authenticated);
  assert.equal(response.status, 204);
  assert.equal(response.body, undefined);
  assert.equal(writes(calls).length, 1);
  const [write] = writes(calls);
  assert.equal(write.options.method, 'DELETE');
  assert.match(write.url.pathname, /\/items\/412$/);
  assert.equal(write.options.body, undefined);
});

test('PATCH and DELETE refuse foreign, ambiguous, missing and non-Ex2b items without sending a write', async () => {
  for (const id of [400, 401, 411, 413, 415, 416, 999]) {
    const { run, calls } = setup();
    for (const method of ['PATCH', 'DELETE']) {
      const { status, body } = await run(method, `resource=items&id=${id}`, { ...authenticated, body: edits });
      assert.equal(status, 403, `${method} item ${id}`);
      assert.deepEqual(body, { error: 'task_write_forbidden' });
    }
    assert.deepEqual(writes(calls), []);
  }
});

test('PATCH and DELETE require GitHub authorization and a single canonical numeric target', async () => {
  const { run, calls } = setup();
  for (const method of ['PATCH', 'DELETE']) {
    for (const query of ['id=../412', 'id=412&id=413', 'id=9007199254740992', 'id=412/']) {
      assert.equal((await run(method, `resource=items&${query}`, authenticated)).status, 400);
    }
    assert.equal((await run(method, 'resource=items&id=412')).status, 401);
  }
  assert.deepEqual(calls, []);
});

test('PATCH rejects edits to the task identity, ownership links and arbitrary Omeka fields', async () => {
  const { run, calls } = setup();
  for (const field of ['dcterms:identifier', 'dcterms:isPartOf', 'artinq:porteSur', 'o:resource_class', 'o:id']) {
    const result = await run('PATCH', 'resource=items&id=412', { ...authenticated, body: { ...edits, [field]: 999 } });
    assert.equal(result.status, 400);
  }
  assert.deepEqual(calls, []);
});

test('POST preserves GitHub Participant and survey creation while preventing forged ownership', async () => {
  const participant = {
    ...classOf(41), 'o:resource_template': { 'o:id': 620 }, 'o:is_public': true,
    'dcterms:title': [literal(1, 'owner - GitHub')],
    'foaf:account': [literal(8, 'owner')], 'foaf:accountServiceHomepage': [literal(9, 'GitHub')],
  };
  const survey = {
    ...classOf(42), 'o:resource_template': { 'o:id': 622 }, 'o:is_public': true,
    'dcterms:title': [literal(1, 'Enquête')], 'artinq:date': [literal(10, '2026-12-08')],
    'artinq:hasParticipant': link(7, 400),
  };
  const { run, calls } = setup();
  for (const body of [participant, survey]) {
    assert.equal((await run('POST', 'resource=items', { ...authenticated, body })).status, 201);
  }
  for (const body of [
    { ...participant, 'foaf:account': [literal(8, 'other')] },
    { ...participant, 'dcterms:title': [literal(8, 'other')] },
    { ...survey, 'artinq:hasParticipant': link(7, 402) },
    { ...item, 'dcterms:isPartOf': link(5, 403) },
    { ...item, 'artinq:porteSur': link(6, 414) },
    { ...item, 'o:id': 413 },
  ]) {
    assert.equal((await run('POST', 'resource=items', { ...authenticated, body })).status, 403);
  }
  assert.equal(writes(calls).length, 2);
});
