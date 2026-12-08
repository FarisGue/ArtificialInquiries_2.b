const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(`${__dirname}/response.html`, 'utf8');
const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const reference = (id, type = 'resource:item') => [{ type, value_resource_id: id }];
const literal = value => [{ type: 'literal', '@value': value }];

function node(tagName) {
  return {
    tagName, textContent: '', value: '', children: [], dataset: {},
    addEventListener() {},
    setAttribute(name, value) { this[name] = value; },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
  };
}

function setup({ signedIn = true, hasSurvey = true, offset = 0, exerciseCount = 4, resultKind = 'valid', catalogTitles } = {}) {
  const elements = new Map(Array.from(html.matchAll(/<([a-z0-9-]+)\b[^>]*\bid="([^"]+)"/g), ([, tag, id]) => [id, node(tag)]));
  const get = id => elements.get(id);
  const session = new Map();
  if (signedIn) {
    session.set('artinq.github.access-token.v1', 'mock_oauth_token');
    session.set('artinq.github.user.v1', JSON.stringify({ login: 'farisgue', avatar_url: '', html_url: '' }));
  }
  const classIds = { 'artinq:Participant': 120 + offset, 'artinq:Enquete': 121 + offset, 'artinq:Exercice': 122 + offset, 'artinq:Tache': 123 + offset };
  const participantId = 220 + offset;
  const surveyId = 320 + offset;
  if (signedIn) session.set('artinq_current_survey_id', String(surveyId));
  const exerciseIds = Array.from({ length: catalogTitles?.length ?? exerciseCount }, (_, index) => 420 + offset + index);
  const classRef = id => ({ 'o:id': id });
  const participant = { 'o:id': participantId, 'o:resource_class': classRef(classIds['artinq:Participant']),
    'foaf:account': literal('farisgue'), 'foaf:accountServiceHomepage': literal('GitHub') };
  const surveys = [
    { 'o:id': surveyId + 8, 'artinq:hasParticipant': reference(participantId + 8), 'artinq:date': literal('2026-11-30') },
    { 'o:id': surveyId + 9, 'artinq:hasParticipant': reference(participantId), 'artinq:date': literal('2026-11-29') },
  ];
  if (hasSurvey) surveys.push({ 'o:id': surveyId, 'artinq:hasParticipant': reference(participantId), 'artinq:date': literal('2026-11-30') });
  const titles = catalogTitles ?? ['Exercice 1', 'Exercice 2.b', 'Exercice 3.a', 'Exercice 8', 'Exercice 17'];
  const exercises = exerciseIds.map((id, index) => {
    const titlesOfItem = literal(titles[index]);
    if (!catalogTitles && index === 1) titlesOfItem.unshift({ '@language': 'en', '@value': 'Exercise 2.b' });
    return { 'o:id': id, 'o:resource_class': classRef(classIds['artinq:Exercice']), 'dcterms:title': titlesOfItem };
  });
  const k0 = { 'o:id': 520 + offset, 'o:resource_class': classRef(classIds['artinq:Tache']),
    'dcterms:identifier': literal('K0'), 'dcterms:isPartOf': reference(String(surveyId)), 'artinq:porteSur': reference(exerciseIds[1]) };
  const results = [];
  if (resultKind === 'valid') results.push(k0);
  if (resultKind === 'all') results.push(...exerciseIds.map((id, index) => ({
    ...k0, 'o:id': 520 + offset + index, 'artinq:porteSur': reference(id),
  })));
  if (resultKind === 'invalid') results.push(
    { ...k0, 'o:resource_class': classRef(classIds['artinq:Participant']) },
    { ...k0, 'dcterms:isPartOf': [], 'dcterms:relation': reference(surveyId) },
    { ...k0, 'dcterms:isPartOf': reference(surveyId + 8) },
  );
  if (resultKind === 'generic') results.push(
    { 'o:id': 540 + offset, 'dcterms:relation': reference(surveyId), 'artinq:porteSur': reference(exerciseIds[0]) },
    { 'o:id': 541 + offset, 'dcterms:isPartOf': reference(surveyId + 8), 'dcterms:relation': reference(surveyId), 'artinq:porteSur': reference(exerciseIds[1]) },
    { 'o:id': 542 + offset, 'dcterms:relation': literal(surveyId), 'artinq:porteSur': reference(exerciseIds[2]) },
    { 'o:id': 543 + offset, 'dcterms:isPartOf': reference(surveyId), 'dcterms:relation': reference(exerciseIds[3]) },
    { 'o:id': 544 + offset, 'dcterms:isPartOf': reference(surveyId), 'artinq:porteSur': reference(exerciseIds[4], 'resource:media') },
  );

  const requests = [];
  class Today extends Date { constructor(...args) { super(...(args.length ? args : [2026, 10, 30, 12])); } }
  const context = vm.createContext({
    URL, Date: Today,
    document: { getElementById: get, querySelector: selector => get(selector.slice(1)), querySelectorAll: () => [], createElement: node },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: key => session.get(key) ?? null, removeItem: key => session.delete(key) },
    window: {},
    async fetch(url, options) {
      assert.equal(options.method, 'GET', 'The dashboard must only read');
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      assert.equal(options.headers.Authorization, undefined);
      const page = Number(url.searchParams.get('page'));
      const resource = url.searchParams.get('resource');
      const classId = Number(url.searchParams.get('resource_class_id'));
      requests.push({ resource, classId, page });
      let data = [];
      if (resource === 'resource_classes' && page === 1) data = Object.entries(classIds).map(([term, id]) => ({ 'o:term': term, 'o:id': id }));
      if (resource === 'properties' && page === 1) data = ['foaf:account', 'foaf:accountServiceHomepage']
        .map((term, index) => ({ 'o:term': term, 'o:id': 820 + index + offset }));
      if (resource === 'items') {
        const groups = { 0: results, [classIds['artinq:Participant']]: [participant],
          [classIds['artinq:Enquete']]: surveys, [classIds['artinq:Exercice']]: exercises };
        const filtered = groups[classId];
        assert.ok(filtered, `Unexpected class filter: ${classId}`);
        data = filtered.slice((page - 1) * 2, page * 2);
      }
      return { ok: true, json: async () => data };
    },
  });
  vm.runInContext(source, context);
  return {
    get, requests, classIds,
    ready: () => new Promise(resolve => setImmediate(resolve)),
    labels: group => get(`survey-progress-${group}`).children.map(row => row.children[1] ?? row),
  };
}

test('loads the dynamic paginated catalog and counts Exercice 2.b for K0 on the same survey', async () => {
  for (const [offset, exerciseCount] of [[0, 4], [340, 5]]) {
    const ui = setup({ offset, exerciseCount });
    await ui.ready();
    assert.equal(ui.get('survey-progress-groups').hidden, false);
    assert.equal(ui.get('survey-progress-status').textContent, `Progression / Progress: 1 / ${exerciseCount}`);
    assert.deepEqual(ui.labels('completed').map(label => label.textContent), ['Exercice 2.b']);
    assert.equal(ui.labels('pending').length, exerciseCount - 1);
    assert.ok(ui.requests.some(call => call.resource === 'items' && call.classId === ui.classIds['artinq:Exercice'] && call.page === 2));
  }
});

test('only renders the known navigation link and keeps unconfigured titles as text', async () => {
  const ui = setup();
  await ui.ready();
  const [known] = ui.labels('completed');
  assert.equal(known.tagName, 'a');
  assert.equal(known.href, './response.html#exercise2b-heading');
  assert.ok(ui.labels('pending').every(label => label.tagName === 'span' && label.href === undefined));
});

test('sorts the full exercise sequence naturally in both dashboard groups', async () => {
  const expected = [
    'Exercice 1', 'Exercise 2.a', 'Exercice 2.b', 'Exercice 3.a', 'Exercise 3.b',
    'Exercice 4', 'Exercice 5', 'Exercise 6', 'Exercice 6.c', 'Exercice 7.b',
    'Exercice 8', 'Exercise 9', 'Exercice 10.a', 'Exercice 11', 'Exercice 12', 'Exercice 13',
  ];
  const catalogTitles = [...expected].reverse();
  for (const [resultKind, group] of [['all', 'completed'], ['none', 'pending']]) {
    const ui = setup({ catalogTitles, resultKind });
    await ui.ready();
    assert.deepEqual(ui.labels(group).map(label => label.textContent), expected);
  }
});

test('places unrecognized exercise titles after numbered exercises', async () => {
  const ui = setup({
    catalogTitles: ['Atelier libre', 'Exercice 13', 'Exercice bonus', 'Exercice 2.a', 'Exercise 2.b'],
    resultKind: 'none',
  });
  await ui.ready();
  assert.deepEqual(ui.labels('pending').map(label => label.textContent),
    ['Exercice 2.a', 'Exercise 2.b', 'Exercice 13', 'Atelier libre', 'Exercice bonus']);
});

test('leaves exercises pending without qualifying results, including mismatched Exercice 2.b tasks', async () => {
  for (const resultKind of ['none', 'invalid']) {
    const ui = setup({ resultKind });
    await ui.ready();
    assert.equal(ui.get('survey-progress-status').textContent, 'Progression / Progress: 0 / 4');
    assert.match(ui.labels('completed')[0].textContent, /Aucun exercice fait/);
    assert.ok(ui.labels('pending').some(label => label.textContent === 'Exercice 2.b'));
  }
});

test('accepts explicit RDF item relationships and rejects ambiguous or non-item evidence', async () => {
  const ui = setup({ resultKind: 'generic', exerciseCount: 5 });
  await ui.ready();
  assert.deepEqual(ui.labels('completed').map(label => label.textContent), ['Exercice 1']);
  assert.deepEqual(ui.labels('pending').map(label => label.textContent), ['Exercice 2.b', 'Exercice 3.a', 'Exercice 8', 'Exercice 17']);
});

test('shows a sign-in message and makes no request without a GitHub session', async () => {
  const ui = setup({ signedIn: false });
  await ui.ready();
  assert.equal(ui.get('survey-progress-status').textContent, 'Connectez-vous pour afficher la progression de votre enquête. / Sign in to view your survey progress.');
  assert.equal(ui.get('survey-progress-groups').hidden, true);
  assert.deepEqual(ui.requests, []);
});

test('shows a neutral state when the participant has no survey for today without performing any write', async () => {
  const ui = setup({ hasSurvey: false });
  await ui.ready();
  assert.equal(ui.get('survey-progress-status').textContent, 'Choisissez ou créez une enquête pour afficher sa progression. / Choose or create a survey to view its progress.');
  assert.equal(ui.get('survey-progress-groups').hidden, true);
  assert.equal(ui.requests.some(call => call.resource === 'items' && call.classId === 0), false);
});
