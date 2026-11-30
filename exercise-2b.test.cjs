const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');

function setup({ classId = 361, titleId = 52, itemId = 141, itemPage = 1, match = true, cached = false } = {}) {
  const requests = [];
  const elements = new Map();
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      value: '', dataset: {}, entries: [], addEventListener() {},
      replaceChildren() { this.entries.length = 0; },
      append(entry) { this.entries.push(entry); },
    });
    return elements.get(id);
  }
  const exercise = {
    'o:id': itemId,
    'o:title': 'Titre affiché',
    'o:resource_class': { 'o:id': classId },
    'dcterms:title': [{ '@value': 'Titre secondaire' }, { '@value': 'Exercice 2.b' }],
    'dcterms:description': [{ '@value': 'Description complète' }],
  };
  const otherTitles = [
    { 'o:id': 901, 'o:title': 'Exercice 2.b', 'dcterms:title': [{ '@value': 'Exercice 2.b ' }] },
    { 'o:id': 902, 'dcterms:title': [{ '@value': 'exercice 2.b' }] },
    { 'o:id': 903 },
  ];
  const context = vm.createContext({
    URL, AbortController, setTimeout, clearTimeout, classId, titleId,
    document: { getElementById: element, createElement: () => ({}), querySelectorAll: () => [] },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: () => null },
    window: {},
    fetch: async (url, options) => {
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      assert.equal(options.method, 'GET');
      assert.equal(options.body, undefined);
      assert.equal(options.headers.Authorization, undefined);
      const page = Number(url.searchParams.get('page'));
      const path = '/api/' + url.searchParams.get('resource');
      requests.push({ path, page });
      let items = [];
      switch (path) {
        case '/api/resource_classes':
          if (page === 1 && classId) items = [{ 'o:term': 'artinq:Exercice', 'o:id': classId }];
          break;
        case '/api/properties':
          if (page === 1 && titleId) items = [{ 'o:term': 'dcterms:title', 'o:id': titleId }];
          break;
        case '/api/items':
          assert.equal(url.searchParams.get('resource_class_id'), String(classId));
          assert.equal(url.searchParams.has('resource_template_id'), false);
          if (page === 1) items.push(...otherTitles);
          if (match && page === itemPage) items.push(exercise);
          break;
        default:
          assert.fail(`Unexpected Omeka resource: ${path}`);
      }
      return { ok: true, status: 200, json: async () => items };
    },
  });
  vm.runInContext(source, context);
  vm.runInContext("config = { base: 'https://omeka.example', mode: 'local' };", context);
  if (cached) {
    vm.runInContext("classes.set('artinq:Exercice', 1234); properties.set('dcterms:title', 5678);", context);
  }
  return {
    exercise, requests, elements,
    find: () => vm.runInContext('findExercise2b()', context),
    testCommon: () => vm.runInContext('testCommonOmeka()', context),
  };
}

test('Test common database lists exercises via the proxy without write credentials', async () => {
  const { testCommon, elements } = setup({ classId: 746, cached: true });
  await testCommon();
  assert.equal(elements.get('common-omeka-status').textContent, 'Connected');
  assert.equal(elements.get('common-exercise-list').entries.length, 4);
});

test('returns the complete exercise matching any exact dcterms:title value with IDs supplied by Omeka', async () => {
  for (const ids of [{ classId: 361, titleId: 52, itemId: 141 }, { classId: 746, titleId: 87, itemId: 531 }]) {
    const { find, exercise } = setup(ids);
    assert.deepEqual(structuredClone(await find()), exercise);
  }
});

test('finds the exercise on the next page and ignores local cached metadata', async () => {
  const { find, exercise, requests } = setup({ itemPage: 2, cached: true });
  assert.deepEqual(structuredClone(await find()), exercise);
  assert.deepEqual(requests.filter(({ path }) => path === '/api/items'), [1, 2, 3].map(page => ({ path: '/api/items', page })));
});

test('rejects when the exercise class is missing without querying items', async () => {
  const { find, requests } = setup({ classId: null });
  await assert.rejects(find(), { message: 'The artinq:Exercice class was not found in Omeka.' });
  assert.equal(requests.some(({ path }) => path === '/api/items'), false);
});

test('rejects when the title property is missing without querying items', async () => {
  const { find, requests } = setup({ titleId: null });
  await assert.rejects(find(), { message: 'The dcterms:title property was not found in Omeka.' });
  assert.equal(requests.some(({ path }) => path === '/api/items'), false);
});

test('rejects when no exercise has the exact RDF title', async () => {
  const { find } = setup({ match: false });
  await assert.rejects(find(), { message: 'Exercise 2.b was not found in Omeka.' });
});
