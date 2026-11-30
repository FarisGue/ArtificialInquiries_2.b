const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const label = 'Artificial Inquiries – Tâche – Imene';
const task = {
  identifier: 'K0',
  titleFr: 'Préparer une synthèse',
  titleEn: 'Prepare a summary',
  descriptionFr: 'Structurer une synthèse à l’aide d’un LLM.',
  descriptionEn: 'Use an LLM to structure a summary.',
};
const terms = ['dcterms:title', 'dcterms:description', 'artinq:nom', 'dcterms:identifier', 'artinq:porteSur', 'dcterms:isPartOf'];

function setup({ offset = 0, missingTerm, templateLabel = label, existing = [], hasSurvey = true, writable = true, exerciseReady } = {}) {
  const classId = 612 + offset;
  const templateId = 712 + offset;
  const surveyId = 812 + offset;
  let selectedSurveyId = hasSurvey ? String(surveyId) : null;
  const exerciseId = 912 + offset;
  const propertyIds = Object.fromEntries(terms.map((term, index) => [term, 100 + offset + index]));
  const posts = [];
  const calls = [];
  const items = [...existing];
  const context = vm.createContext({
    URL, AbortController, setTimeout, clearTimeout, exerciseId, exerciseReady,
    survey: hasSurvey ? { 'o:id': surveyId } : null,
    connection: writable
      ? { base: 'https://omeka.example', mode: 'keys', identity: 'test-identity', credential: 'test-credential' }
      : { base: 'https://omeka.example', mode: 'local' },
    document: { getElementById: () => ({ value: '', dataset: {}, addEventListener() {} }), querySelectorAll: () => [] },
    localStorage: { getItem: () => null },
    sessionStorage: {
      getItem(key) {
        if (key === 'artinq_current_survey_id') return selectedSurveyId;
        return writable && key === 'artinq.github.access-token.v1' ? 'test_oauth_token' : null;
      },
    },
    window: {},
    calls,
    fetch: async (url, options) => {
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      const resource = url.searchParams.get('resource');
      calls.push(`${options.method} ${resource}`);
      const response = (body, status = 200) => ({ ok: true, status, json: async () => body });
      if (options.method === 'POST') {
        assert.equal(resource, 'items');
        assert.equal(options.headers.Authorization, 'Bearer test_oauth_token');
        assert.equal(url.search, '?resource=items');
        const body = JSON.parse(options.body);
        posts.push(body);
        const created = { ...body, 'o:id': 951 + offset, 'o:title': body['dcterms:title'][0]['@value'] };
        items.push(created);
        return response(created, 201);
      }
      assert.equal(options.method, 'GET');
      const page = Number(url.searchParams.get('page'));
      if (resource === 'items') {
        assert.equal(url.searchParams.get('resource_class_id'), String(classId));
        assert.equal(url.searchParams.has('resource_template_id'), false);
        return response(items.slice((page - 1) * 2, page * 2));
      }
      if (page > 1) return response([]);
      if (resource === 'properties') {
        return response(Object.entries(propertyIds).filter(([term]) => term !== missingTerm)
          .map(([term, id]) => ({ 'o:term': term, 'o:id': id })));
      }
      if (resource === 'resource_classes') {
        const exerciseClasses = [{ 'o:term': 'artinq:Task', 'o:id': 613 + offset }];
        if (missingTerm !== 'artinq:Tache') exerciseClasses.push({ 'o:term': 'artinq:Tache', 'o:id': classId });
        return response(exerciseClasses);
      }
      assert.equal(resource, 'resource_templates');
      return response([{ 'o:label': templateLabel, 'o:id': templateId }]);
    },
  });
  vm.runInContext(source, context);
  vm.runInContext(`
    config = connection;
    getSelectedSurvey = async () => { calls.push('survey'); return survey; };
    ensureCurrentSurvey = async () => { throw new Error('Creating a task must use an explicitly selected survey.'); };
    findExercise2b = async () => { calls.push('exercise'); await exerciseReady; return { 'o:id': exerciseId }; };
  `, context);
  return {
    posts, calls, classId, templateId, surveyId, exerciseId, propertyIds,
    setSurveyId: id => { selectedSurveyId = String(id); },
    create: data => {
      context.taskData = data;
      return vm.runInContext('createExercise2bTask(taskData)', context);
    },
  };
}

function existingTask(identifier, exerciseId, surveyId) {
  return {
    'dcterms:identifier': [{ '@value': identifier }],
    'artinq:porteSur': [{ value_resource_id: exerciseId }],
    'dcterms:isPartOf': [{ value_resource_id: surveyId }],
  };
}

test('creates K0 with the exact public bilingual payload and dynamic Omeka IDs', async () => {
  for (const offset of [0, 200]) {
    const { create, posts, calls, classId, templateId, surveyId, exerciseId, propertyIds: p } = setup({ offset });
    const expected = {
      'o:resource_class': { 'o:id': classId },
      'o:resource_template': { 'o:id': templateId },
      'o:is_public': true,
      'dcterms:title': [
        { type: 'literal', property_id: p['dcterms:title'], '@value': task.titleFr, '@language': 'fr' },
        { type: 'literal', property_id: p['dcterms:title'], '@value': task.titleEn, '@language': 'en' },
      ],
      'dcterms:description': [
        { type: 'literal', property_id: p['dcterms:description'], '@value': task.descriptionFr, '@language': 'fr' },
        { type: 'literal', property_id: p['dcterms:description'], '@value': task.descriptionEn, '@language': 'en' },
      ],
      'artinq:nom': [{ type: 'literal', property_id: p['artinq:nom'], '@value': task.titleFr, '@language': 'fr' }],
      'dcterms:identifier': [{ type: 'literal', property_id: p['dcterms:identifier'], '@value': 'K0' }],
      'artinq:porteSur': [{ type: 'resource:item', property_id: p['artinq:porteSur'], value_resource_id: exerciseId }],
      'dcterms:isPartOf': [{ type: 'resource:item', property_id: p['dcterms:isPartOf'], value_resource_id: surveyId }],
    };
    assert.deepEqual(structuredClone(await create(task)), { ...expected, 'o:id': 951 + offset, 'o:title': task.titleFr });
    assert.deepEqual(posts, [expected]);
    assert.deepEqual(calls.slice(0, 2), ['survey', 'exercise']);
    assert.deepEqual(calls.slice(-2), ['GET items', 'POST items']);
  }
});

test('validates missing data, unknown identifiers and all four text fields before any lookup', async () => {
  const { create, calls } = setup();
  await assert.rejects(create(), { message: 'Exercise 2.b task data is required.' });
  await assert.rejects(create({ ...task, identifier: 'ZZ' }), { message: 'An official Exercise 2.b task identifier is required.' });
  for (const field of ['titleFr', 'titleEn', 'descriptionFr', 'descriptionEn']) {
    await assert.rejects(create({ ...task, [field]: '   ' }), { message: `Exercise 2.b task ${field} is required.` });
  }
  assert.deepEqual(calls, []);
});

test('rejects a duplicate on a later page when identifier and both relations match', async () => {
  const { create, posts } = setup({ existing: [
    existingTask('K0', 913, 812), existingTask('K0', 912, 813), existingTask('K0', '912', '812'),
  ] });
  await assert.rejects(create(task), { message: 'Exercise 2.b task K0 already exists for the current survey.' });
  assert.deepEqual(posts, []);
});

test('permits the same identifier in another survey or for another exercise', async () => {
  const { create, posts } = setup({ existing: [
    existingTask('K0', 913, 812), existingTask('K0', 912, 813), existingTask('M4', 912, 812),
  ] });
  await create(task);
  assert.equal(posts.length, 1);
});

test('serializes simultaneous requests for the same task before the duplicate check', async () => {
  const { create, posts } = setup();
  const [first, second] = await Promise.allSettled([create(task), create(task)]);
  assert.equal(first.status, 'fulfilled');
  assert.equal(second.status, 'rejected');
  assert.equal(second.reason.message, 'Exercise 2.b task K0 already exists for the current survey.');
  assert.equal(posts.length, 1);
});

for (const term of ['artinq:Tache', ...terms]) {
  test(`reports missing ${term} without posting`, async () => {
    const { create, posts } = setup({ missingTerm: term });
    const kind = term === 'artinq:Tache' ? 'class' : 'property';
    await assert.rejects(create(task), { message: `The ${term} ${kind} was not found in Omeka.` });
    assert.deepEqual(posts, []);
  });
}

test('requires the exact template label', async () => {
  const { create, posts } = setup({ templateLabel: 'Artificial Inquiries - Tâche - Imene' });
  await assert.rejects(create(task), { message: `Resource template “${label}” was not found in Omeka.` });
  assert.deepEqual(posts, []);
});

test('requires a current survey and GitHub sign-in', async () => {
  const withoutSurvey = setup({ hasSurvey: false });
  await assert.rejects(withoutSurvey.create(task), { message: 'A current survey is required to create an Exercise 2.b task.' });
  assert.deepEqual(withoutSurvey.calls, ['survey']);
  const readOnly = setup({ writable: false });
  await assert.rejects(readOnly.create(task), { message: 'Sign in with GitHub to write to the common Omeka database.' });
  assert.deepEqual(readOnly.posts, []);
});

test('prevents a task POST when the selected survey changes during preparation', async () => {
  let finishExerciseLookup;
  const exerciseReady = new Promise(resolve => { finishExerciseLookup = resolve; });
  const { create, posts, calls, setSurveyId, surveyId } = setup({ exerciseReady });
  const pending = create(task);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['survey', 'exercise']);
  setSurveyId(surveyId + 1);
  finishExerciseLookup();
  await assert.rejects(pending, { message: 'The selected survey changed during Exercise 2.b task creation.' });
  assert.deepEqual(posts, []);
});
