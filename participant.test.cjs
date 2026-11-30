const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const participantClass = { 'o:term': 'artinq:Participant', 'o:id': 173 };
const account = { 'o:term': 'foaf:account', 'o:id': 41 };
const service = { 'o:term': 'foaf:accountServiceHomepage', 'o:id': 42 };
const title = { 'o:term': 'dcterms:title', 'o:id': 51 };
const template = { 'o:label': 'Artificial Inquiries – Participant commun', 'o:id': 91 };
const participant = {
  'o:id': 77,
  'o:title': 'Faris Guennoun',
  'o:resource_class': { 'o:id': participantClass['o:id'] },
  'foaf:account': [{ '@value': 'other' }, { '@value': 'farisgue' }],
  'foaf:accountServiceHomepage': [{ '@value': 'GitHub' }],
};

function setup({
  authenticated = true, classes = [participantClass], properties = [account, service, title],
  itemPages = [], templates = [template], writable = false, provider = 'GitHub',
  locks, server = {}, allowLocal = false,
} = {}) {
  const requests = [];
  const posts = [];
  const session = new Map();
  const context = vm.createContext({
    URL, AbortController, setTimeout, clearTimeout,
    document: { getElementById: () => ({ value: '', dataset: {}, addEventListener() {} }), querySelectorAll: () => [] },
    localStorage: { getItem: () => null },
    sessionStorage: {
      getItem: key => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
    },
    window: {},
    navigator: { locks },
    fetch: async (url, options) => {
      const local = allowLocal && url.origin === 'https://omeka.example';
      if (!local) assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      const resource = local ? url.pathname.split('/').pop() : url.searchParams.get('resource');
      if (options.method === 'POST') {
        assert.equal(resource, 'items');
        assert.equal(options.headers.Authorization, 'Bearer test_oauth_token');
        assert.equal(url.search, '?resource=items');
        const body = JSON.parse(options.body);
        posts.push(body);
        server.created = { ...body, 'o:id': 93, 'o:title': body['dcterms:title'][0]['@value'] };
        return { ok: true, status: 201, json: async () => server.created };
      }
      assert.equal(options.method, 'GET');
      assert.equal(options.body, undefined);
      const page = Number(url.searchParams.get('page'));
      requests.push(resource);
      const pages = {
        properties: [properties], resource_classes: [classes], resource_templates: [templates],
        items: server.created ? [[server.created]] : itemPages,
      };
      assert.ok(Object.hasOwn(pages, resource), `Unexpected resource: ${resource}`);
      if (resource === 'items') {
        const itemClass = classes.find(item => item['o:term'] === 'artinq:Participant');
        assert.equal(url.searchParams.get('resource_class_id'), String(itemClass['o:id']));
        assert.equal(url.searchParams.has('resource_template_id'), false);
      }
      const data = pages[resource][page - 1] || [];
      return { ok: true, status: 200, json: async () => data, text: async () => JSON.stringify(data) };
    },
  });
  vm.runInContext(source, context);
  context.connection = writable
    ? { base: 'https://omeka.example', mode: 'keys', identity: 'test-identity', credential: 'test-credential' }
    : { base: 'https://omeka.example', mode: 'local' };
  vm.runInContext('config = connection;', context);
  if (writable) vm.runInContext("sessionStorage.setItem(GITHUB_TOKEN_KEY, 'test_oauth_token');", context);
  if (authenticated) {
    if (provider === 'CAS paris 8') {
      vm.runInContext("sessionStorage.setItem(CAS_AUTHENTICATED_KEY, 'true'); sessionStorage.setItem(CAS_USER_KEY, 'farisgue');", context);
    } else {
      vm.runInContext(`sessionStorage.setItem(GITHUB_USER_KEY, JSON.stringify({ login: 'farisgue' }));`, context);
    }
  }
  return {
    requests,
    posts,
    find: () => vm.runInContext('findAuthenticatedParticipant()', context),
    discover: () => vm.runInContext('discover()', context),
    ensure: () => vm.runInContext('ensureAuthenticatedParticipant()', context),
  };
}

test('finds the complete Participant on a later page', async () => {
  const { find } = setup({ itemPages: [[{ 'o:id': 78 }], [participant]] });
  assert.deepEqual(structuredClone(await find()), participant);
});

test('returns null when no Participant matches both RDF values exactly', async () => {
  const wrongAccount = { ...participant, 'foaf:account': [{ '@value': 'farisgue ' }] };
  const wrongService = { ...participant, 'foaf:accountServiceHomepage': [{ '@value': 'github' }] };
  const { find } = setup({ itemPages: [[wrongAccount, wrongService]] });
  assert.equal(await find(), null);
});

test('returns null without contacting Omeka when there is no authenticated identity', async () => {
  const { requests, find } = setup({ authenticated: false });
  assert.equal(await find(), null);
  assert.deepEqual(requests, []);
});

for (const [name, metadata, message] of [
  ['artinq:Participant', { classes: [] }, 'The artinq:Participant class was not found in Omeka.'],
  ['foaf:account', { properties: [service] }, 'The foaf:account property was not found in Omeka.'],
  ['foaf:accountServiceHomepage', { properties: [account] }, 'The foaf:accountServiceHomepage property was not found in Omeka.'],
]) {
  test(`rejects without querying items when ${name} is missing`, async () => {
    const { requests, find } = setup(metadata);
    await assert.rejects(find(), { message });
    assert.ok(requests.includes('properties'));
    assert.ok(requests.includes('resource_classes'));
    assert.equal(requests.includes('items'), false);
  });
}

test('discover still validates task metadata by default', async () => {
  const { find, discover } = setup({ allowLocal: true });
  assert.equal(await find(), null);
  await assert.rejects(discover(), /Missing vocabulary properties:/);
});

test('ensure returns an existing Participant even in read-only mode', async () => {
  const { ensure, requests, posts } = setup({ itemPages: [[participant]] });
  assert.deepEqual(structuredClone(await ensure()), participant);
  assert.deepEqual(posts, []);
  assert.equal(requests.includes('resource_templates'), false);
});

test('ensure posts the exact public RDF payload using IDs from Omeka and returns its response', async () => {
  for (const [offset, provider] of [[0, 'GitHub'], [200, 'CAS paris 8']]) {
    const withId = resource => ({ ...resource, 'o:id': resource['o:id'] + offset });
    const { ensure, posts } = setup({
      writable: true, provider, classes: [withId(participantClass)],
      properties: [account, service, title].map(withId), templates: [withId(template)],
    });
    const displayTitle = `farisgue - ${provider}`;
    const expected = {
      'o:resource_class': { 'o:id': participantClass['o:id'] + offset },
      'o:resource_template': { 'o:id': template['o:id'] + offset },
      'o:is_public': true,
      'dcterms:title': [{ type: 'literal', property_id: title['o:id'] + offset, '@value': displayTitle }],
      'foaf:account': [{ type: 'literal', property_id: account['o:id'] + offset, '@value': 'farisgue' }],
      'foaf:accountServiceHomepage': [{ type: 'literal', property_id: service['o:id'] + offset, '@value': provider }],
    };
    assert.deepEqual(structuredClone(await ensure()), { ...expected, 'o:id': 93, 'o:title': displayTitle });
    assert.deepEqual(posts, [expected]);
  }
});

test('ensure makes no Omeka request without an authenticated identity', async () => {
  const { ensure, requests, posts } = setup({ authenticated: false, writable: true });
  assert.equal(await ensure(), null);
  assert.deepEqual(requests, []);
  assert.deepEqual(posts, []);
});

test('ensure requires the exact Participant template label', async () => {
  const { ensure, posts } = setup({
    writable: true, templates: [{ ...template, 'o:label': 'Artificial Inquiries - Participant commun' }],
  });
  await assert.rejects(ensure(), { message: 'Resource template “Artificial Inquiries – Participant commun” was not found in Omeka.' });
  assert.deepEqual(posts, []);
});

test('ensure rejects creation without dcterms:title', async () => {
  const { ensure, posts } = setup({ writable: true, properties: [account, service] });
  await assert.rejects(ensure(), { message: 'The dcterms:title property was not found in Omeka.' });
  assert.deepEqual(posts, []);
});

test('ensure requires GitHub sign-in only when creation is needed', async () => {
  const { ensure, posts } = setup();
  await assert.rejects(ensure(), { message: 'Sign in with GitHub to write to the common Omeka database.' });
  assert.deepEqual(posts, []);
});

test('ensure creates only once for simultaneous and repeated calls', async () => {
  const { ensure, posts } = setup({ writable: true });
  const [first, second] = await Promise.all([ensure(), ensure()]);
  assert.deepEqual(structuredClone(first), structuredClone(second));
  assert.deepEqual(structuredClone(await ensure()), structuredClone(first));
  assert.equal(posts.length, 1);
});

test('ensure coordinates simultaneous lookups across tabs with Web Locks', async () => {
  const server = {};
  const pending = new Map();
  const locks = {
    request(name, callback) {
      const operation = (pending.get(name) ?? Promise.resolve()).then(callback);
      pending.set(name, operation);
      return operation;
    },
  };
  const firstTab = setup({ writable: true, locks, server });
  const secondTab = setup({ writable: true, locks, server });
  const results = await Promise.all([firstTab.ensure(), secondTab.ensure()]);
  assert.deepEqual(structuredClone(results), [server.created, server.created]);
  assert.equal(firstTab.posts.length + secondTab.posts.length, 1);
});
