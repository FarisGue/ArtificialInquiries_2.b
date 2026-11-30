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
const item = { 'o:is_public': true, 'dcterms:title': [{ type: 'literal', '@value': 'Mock task' }] };

function setup({ env = testEnvironment, githubId = 77, githubStatus = 200, upstreamBody = { 'o:id': 412 }, upstreamStatus = 201 } = {}) {
  const calls = [];
  const context = {
    module: { exports: {} }, URL, URLSearchParams, Buffer, AbortSignal, process: { env },
    async fetch(input, options) {
      const url = new URL(input);
      calls.push({ url, options });
      if (url.href === 'https://api.github.com/user') {
        return { ok: githubStatus === 200, status: githubStatus, json: async () => ({ id: githubId }) };
      }
      assert.equal(url.origin, 'https://humanum-p8.fr');
      assert.ok(url.pathname.startsWith('/omk_artificialinquiries/api/'));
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

test('OPTIONS permits only the three configured origins and advertises POST', async () => {
  const { run, calls } = setup();
  for (const allowed of [origin, 'http://localhost:5500', 'https://farisgue.github.io']) {
    const response = await run('OPTIONS', '', { headers: { origin: allowed } });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), allowed);
    assert.equal(response.headers.get('Access-Control-Allow-Methods'), 'GET, POST, OPTIONS');
    assert.equal(response.headers.get('Access-Control-Allow-Headers'), 'Content-Type, Authorization');
  }
  const other = await run('OPTIONS', '', { headers: { origin: 'https://other.example' } });
  assert.equal(other.status, 403);
  assert.equal(other.headers.has('Access-Control-Allow-Origin'), false);
  assert.equal(calls.length, 0);
});

test('POST items verifies GitHub and forwards JSON with server-side Omeka credentials only', async () => {
  const { run, calls } = setup();
  const result = await run('POST', 'resource=items&key_identity=fake&key_credential=fake&extra=value', {
    ...authenticated, body: JSON.stringify(item),
  });
  assert.equal(result.status, 201);
  assert.deepEqual(result.body, { 'o:id': 412 });
  assert.equal(result.headers.has('Link'), false);
  assert.equal(calls.length, 2);
  const [github, omeka] = calls;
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
  for (const method of ['PATCH', 'DELETE', 'PUT']) {
    const result = await run(method);
    assert.equal(result.status, 405);
    assert.equal(result.headers.get('Allow'), 'GET, POST, OPTIONS');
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
