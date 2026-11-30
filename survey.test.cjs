const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const surveyLabel = 'Artificial Inquiries – Enquête';
const today = '2026-11-30';
class SurveyDate extends Date {
  constructor(...args) { super(...(args.length ? args : [2026, 10, 30, 0, 15])); }
}

function setup({
  authenticated = true, writable = true, missingTerm,
  templateLabel = surveyLabel, offset = 0, surveys = [],
} = {}) {
  const participant = {
    'o:id': 77 + offset,
    'o:resource_class': { 'o:id': 173 + offset },
    'foaf:account': [{ '@value': 'farisgue' }],
    'foaf:accountServiceHomepage': [{ '@value': 'GitHub' }],
  };
  const surveyClassId = 204 + offset;
  const templateId = 91 + offset;
  const titleId = 51 + offset;
  const dateId = 52 + offset;
  const relationId = 53 + offset;
  const metadata = {
    resource_classes: [['artinq:Participant', 173 + offset], ['artinq:Enquete', surveyClassId]],
    properties: [
      ['foaf:account', 41 + offset], ['foaf:accountServiceHomepage', 42 + offset],
      ['dcterms:title', titleId], ['artinq:date', dateId], ['artinq:hasParticipant', relationId],
    ],
  };
  const items = [participant, ...surveys];
  const requests = [];
  const posts = [];
  const session = new Map();
  const connection = writable
    ? { base: 'https://omeka.example', mode: 'keys', identity: 'test-identity', credential: 'test-credential' }
    : { base: 'https://omeka.example', mode: 'local' };
  const expected = {
    'o:resource_class': { 'o:id': surveyClassId },
    'o:resource_template': { 'o:id': templateId },
    'o:is_public': true,
    'dcterms:title': [{ type: 'literal', property_id: titleId, '@value': 'Enquête faite par farisgue le 30-11-2026' }],
    'artinq:date': [{ type: 'literal', property_id: dateId, '@value': today }],
    'artinq:hasParticipant': [{ type: 'resource:item', property_id: relationId, value_resource_id: participant['o:id'] }],
  };
  const response = (body, status = 200) => ({ ok: true, status, json: async () => body });
  const context = vm.createContext({
    URL, AbortController, setTimeout, clearTimeout, Date: SurveyDate, connection,
    document: { getElementById: () => ({ value: '', dataset: {}, addEventListener() {} }), querySelectorAll: () => [] },
    localStorage: { getItem: () => null },
    sessionStorage: {
      getItem: key => session.get(key) ?? null,
      setItem: (key, value) => session.set(key, value),
    },
    window: {},
    fetch: async (url, options) => {
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      const resource = url.searchParams.get('resource');
      requests.push({ resource, method: options.method });
      if (options.method === 'POST') {
        assert.equal(resource, 'items');
        assert.equal(options.headers.Authorization, 'Bearer test_oauth_token');
        assert.equal(url.search, '?resource=items');
        const body = JSON.parse(options.body);
        posts.push(body);
        const item = { ...body, 'o:id': 111 + offset, 'o:title': body['dcterms:title'][0]['@value'] };
        items.push(item);
        return response(item, 201);
      }
      assert.equal(options.method, 'GET');
      const page = Number(url.searchParams.get('page'));
      if (page > 1) return response([]);
      if (Object.hasOwn(metadata, resource)) {
        return response(metadata[resource].filter(([term]) => term !== missingTerm)
          .map(([term, id]) => ({ 'o:term': term, 'o:id': id })));
      }
      if (resource === 'resource_templates') return response([{ 'o:label': templateLabel, 'o:id': templateId }]);
      assert.equal(resource, 'items');
      const classId = Number(url.searchParams.get('resource_class_id'));
      assert.ok([participant['o:resource_class']['o:id'], surveyClassId].includes(classId));
      return response(items.filter(item => item['o:resource_class']['o:id'] === classId));
    },
  });
  vm.runInContext(source, context);
  vm.runInContext('config = connection;', context);
  if (writable) vm.runInContext("sessionStorage.setItem(GITHUB_TOKEN_KEY, 'test_oauth_token');", context);
  if (authenticated) {
    vm.runInContext(`sessionStorage.setItem(GITHUB_USER_KEY, JSON.stringify({ login: 'farisgue' }));`, context);
  }
  return { requests, posts, expected, ensure: () => vm.runInContext('ensureCurrentSurvey()', context) };
}

function existingSurvey(id, participantId, date) {
  return {
    'o:id': id,
    'o:resource_class': { 'o:id': 204 },
    'artinq:hasParticipant': [{ type: 'resource:item', value_resource_id: participantId }],
    'artinq:date': [{ '@value': date }],
  };
}

test('returns the existing survey matching both Participant and exact local date', async () => {
  const existing = existingSurvey(83, '77', today);
  const surveys = [existingSurvey(81, 78, today), existingSurvey(82, 77, `${today}T00:00:00Z`), existing];
  const { ensure, posts } = setup({ surveys, writable: false });
  assert.deepEqual(structuredClone(await ensure()), existing);
  assert.deepEqual(posts, []);
});

test('posts the exact public survey payload with dynamic IDs and returns the created item', async () => {
  for (const offset of [0, 300]) {
    const { ensure, posts, expected, requests } = setup({ offset });
    const result = structuredClone(await ensure());
    assert.deepEqual(result, { ...expected, 'o:id': 111 + offset, 'o:title': 'Enquête faite par farisgue le 30-11-2026' });
    assert.deepEqual(posts, [expected]);
    assert.deepEqual(requests.at(-2), { resource: 'items', method: 'GET' });
    assert.deepEqual(requests.at(-1), { resource: 'items', method: 'POST' });
  }
});

test('returns null without an Omeka request when no Participant is available', async () => {
  const { ensure, requests } = setup({ authenticated: false });
  assert.equal(await ensure(), null);
  assert.deepEqual(requests, []);
});

test('requires the exact survey template label', async () => {
  const { ensure, posts } = setup({ templateLabel: 'Artificial Inquiries - Enquête' });
  await assert.rejects(ensure(), { message: 'Resource template “Artificial Inquiries – Enquête” was not found in Omeka.' });
  assert.deepEqual(posts, []);
});

for (const [term, kind] of [
  ['artinq:Enquete', 'class'], ['dcterms:title', 'property'],
  ['artinq:date', 'property'], ['artinq:hasParticipant', 'property'],
]) {
  test(`reports missing ${term} without writing`, async () => {
    const { ensure, posts } = setup({ missingTerm: term });
    await assert.rejects(ensure(), { message: `The ${term} ${kind} was not found in Omeka.` });
    assert.deepEqual(posts, []);
  });
}

test('requires GitHub sign-in only for creation', async () => {
  const { ensure, posts } = setup({ writable: false });
  await assert.rejects(ensure(), { message: 'Sign in with GitHub to write to the common Omeka database.' });
  assert.deepEqual(posts, []);
});

test('creates only one survey for successive and simultaneous calls for the same day', async () => {
  const { ensure, posts } = setup();
  const [first, second] = await Promise.all([ensure(), ensure()]);
  assert.deepEqual(structuredClone(second), structuredClone(first));
  assert.deepEqual(structuredClone(await ensure()), structuredClone(first));
  assert.equal(posts.length, 1);
});
