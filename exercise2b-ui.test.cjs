const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(`${__dirname}/response.html`, 'utf8');
const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const template = html.match(/<template id="exercise2b-task-template">([\s\S]*?)<\/template>/)[1];
const officialIds = 'K0 M4 M7 M0 J6 Z6 C3 L4 K4 H3 G4 T4 T1 B1 H6 G2 T2 N3 J3 I8 Z4 I6 C5 B2 F9 U9 I9 K9 A1 F5 P3 O6'.split(' ');
const fields = {
  'title-fr': 'Préparer une synthèse',
  'title-en': 'Prepare a summary',
  'description-fr': 'Structurer la synthèse.\nRelire le résultat.',
  'description-en': 'Structure the summary.\nReview the result.',
};
const token = 'mock_oauth_token';
const surveyKey = 'artinq_current_survey_id';
const classIds = { 'artinq:Participant': 701, 'artinq:Enquete': 702, 'artinq:Exercice': 703, 'artinq:Tache': 704 };
const refs = { participant: 801, survey: 802, exercise: 803, task: 804 };
const olderSurveyId = refs.survey + 10;
const foreignSurveyId = refs.survey + 17;
const surveyTemplateId = 919;
const propertyTerms = ['dcterms:title', 'foaf:account', 'foaf:accountServiceHomepage', 'artinq:date', 'artinq:hasParticipant'];
const propertyIds = Object.fromEntries(propertyTerms.map((term, index) => [term, index + 601]));
const participant = {
  'o:id': refs.participant,
  'foaf:account': [{ '@value': 'farisgue' }],
  'foaf:accountServiceHomepage': [{ '@value': 'GitHub' }],
};
const relation = id => [{ value_resource_id: id }];
const title = [{ '@language': 'en', '@value': fields['title-en'] }, { '@language': 'fr', '@value': fields['title-fr'] }];
const description = [
  { '@language': 'fr', '@value': fields['description-fr'] },
  { '@language': 'en', '@value': fields['description-en'] },
];
function taskItem(identifier, surveyId = refs.survey, exerciseId = refs.exercise) {
  return {
    'o:id': refs.task,
    'dcterms:identifier': [{ '@value': identifier }],
    'dcterms:title': title,
    'dcterms:description': description,
    'dcterms:isPartOf': relation(surveyId),
    'artinq:porteSur': relation(exerciseId),
  };
}

function element(attributes = '') {
  const listeners = new Map();
  return {
    value: '', textContent: '', dataset: {}, children: [], disabled: /\bdisabled\b/.test(attributes),
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = nodes; },
    addEventListener(type, callback) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(callback);
    },
    async dispatch(type) { await Promise.all(listeners.get(type).map(callback => callback({ preventDefault() {} }))); },
    setAttribute(name, value) { this[name] = value; },
    focus() { this.focused = true; },
    showModal() { this.open = true; },
    close() { this.open = false; },
  };
}

function setup({
  signedIn = true, hasParticipant = true, hasSurvey = true, saved = [taskItem('K0')],
  create = async () => {}, dashboard = false, speech = {}, management = false,
  selected = String(refs.survey), exerciseCount = 1, confirm = () => true,
  mutate = async () => ({ ok: true }),
  githubLogin = 'farisgue', participantLink = relation,
  authorize = async ids => ({ ok: true, json: async () => ({
    writable: ids.length === 1 ? true : Object.fromEntries(ids.map(id => [id, true])),
  }) }),
} = {}) {
  const elements = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), ([, id]) => [id, element()]));
  const cards = [];
  const container = elements.get('exercise2b-tasks');
  container.replaceChildren = () => {
    for (const card of cards) for (const node of card.nodes.values()) elements.delete(node.id);
    cards.length = 0;
  };
  container.append = card => {
    cards.push(card);
    for (const node of card.nodes.values()) if (node.id) elements.set(node.id, node);
  };
  elements.get('exercise2b-task-template').content = {
    cloneNode() {
      const nodes = new Map([['details', element()]]);
      for (const [tags, field] of Array.from(template.matchAll(/(<(?:input|textarea)\b[^>]*data-task-field="([^"]+)"[^>]*>)/g), match => [match[1], match[2]])) {
        const wrapper = { append: (...children) => children.forEach(child => nodes.set(child.id, child)) };
        nodes.set(`[data-task-field="${field}"]`, { ...element(tags), parentElement: { parentElement: wrapper } });
      }
      for (const attribute of ['data-task-id', 'data-task-status', 'data-exercise2b-save', 'data-exercise2b-edit', 'data-exercise2b-delete']) {
        const tags = template.match(new RegExp(`<[^>]*\\b${attribute}\\b[^>]*>`))[0];
        nodes.set(`[${attribute}]`, element(tags));
      }
      return { nodes, querySelector: selector => nodes.get(selector) };
    },
  };
  const calls = [];
  const reads = [];
  const posts = [];
  const mutations = [];
  const permissionReads = [];
  const session = new Map();
  if (signedIn) {
    session.set('artinq.github.access-token.v1', token);
    session.set('artinq.github.user.v1', JSON.stringify({ login: githubLogin, avatar_url: '', html_url: '' }));
    if (selected !== null) session.set(surveyKey, selected);
  }
  const surveyOptions = elements.get('survey-options');
  surveyOptions.querySelector = () => surveyOptions.children.map(label => label.children[0]).find(radio => radio.checked);
  class Today extends Date { constructor(...args) { super(...(args.length ? args : [2026, 10, 30, 12])); } }
  function survey(id, date, participantId = refs.participant) {
    return {
      'o:id': id, 'o:resource_class': { 'o:id': classIds['artinq:Enquete'] },
      'dcterms:title': [{ '@value': `Survey ${date}` }],
      'artinq:hasParticipant': participantLink(participantId), 'artinq:date': [{ '@value': date }],
    };
  }
  const items = {
    [classIds['artinq:Participant']]: hasParticipant
      ? [{ ...participant, 'foaf:account': [{ '@value': githubLogin }] }] : [],
    [classIds['artinq:Enquete']]: hasSurvey ? [
      survey(olderSurveyId, '2026-11-25'),
      survey(foreignSurveyId, '2026-12-01', refs.participant + 15),
      survey(refs.survey, '2026-11-30', String(refs.participant)),
    ] : [],
    [classIds['artinq:Exercice']]: Array.from({ length: exerciseCount }, (_, index) => ({
      'o:id': index === 0 ? refs.exercise : refs.exercise + 200 + index,
      'dcterms:title': [{ '@value': index === 0 ? 'Exercice 2.b' : `Exercice ${index + 2}` }],
    })),
    [classIds['artinq:Tache']]: [taskItem('M7', refs.survey + 9), taskItem('M0', refs.survey, refs.exercise + 100), taskItem('XX'),
      ...saved.map(item => ({ ...item, 'o:resource_class': { 'o:id': classIds['artinq:Tache'] } }))],
  };
  const context = vm.createContext({
    URL, Date: Today,
    document: {
      getElementById: id => elements.get(id),
      querySelector: selector => (dashboard && selector === '#survey-progress') || (management && selector === '#survey-management')
        ? elements.get(selector.slice(1)) : null,
      querySelectorAll: () => [], createElement: () => element(),
    },
    localStorage: { getItem: () => null, setItem() { assert.fail('Survey selection must use session storage'); } },
    sessionStorage: {
      getItem: key => session.get(key) ?? null, removeItem: key => session.delete(key), setItem: (key, value) => session.set(key, value),
    },
    window: { ...speech, confirm },
    async fetch(url, options) {
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      const resource = url.searchParams.get('resource');
      if (url.searchParams.get('action') === 'writable') {
        assert.equal(resource, 'items');
        assert.equal(options.method, 'GET');
        assert.equal(options.headers.Authorization, `Bearer ${token}`);
        assert.equal(options.body, undefined);
        const ids = url.searchParams.getAll('id');
        permissionReads.push(ids);
        return authorize(ids);
      }
      if (['PATCH', 'DELETE'].includes(options.method)) {
        assert.equal(resource, 'items');
        assert.equal(options.headers.Authorization, `Bearer ${token}`);
        const tasks = items[classIds['artinq:Tache']];
        const id = Number(url.searchParams.get('id'));
        const index = tasks.findIndex(item => item['o:id'] === id && item['dcterms:identifier'][0]['@value'] === 'K0');
        assert.ok(index >= 0);
        const edits = options.body && JSON.parse(options.body);
        mutations.push({ method: options.method, id, edits });
        const response = await mutate();
        if (!response.ok) return response;
        if (options.method === 'DELETE') {
          tasks.splice(index, 1);
          return response;
        }
        const updated = { ...tasks[index], 'dcterms:title': [{ '@language': 'fr', '@value': edits.titleFr }] };
        tasks[index] = updated;
        return { ...response, json: async () => updated };
      }
      if (options.method === 'POST' && management) {
        assert.equal(resource, 'items');
        assert.equal(options.headers.Authorization, `Bearer ${token}`);
        const data = JSON.parse(options.body);
        posts.push(data);
        const result = { ...data, 'o:id': 996 + posts.length };
        items[classIds['artinq:Enquete']].push(result);
        return { ok: true, json: async () => result };
      }
      assert.equal(options.method, 'GET', 'Startup may only read from Omeka');
      assert.equal(options.headers.Authorization, undefined);
      reads.push(resource);
      let data = [];
      if (url.searchParams.get('page') === '1') {
        if (resource === 'resource_classes') data = Object.entries(classIds).map(([term, id]) => ({ 'o:term': term, 'o:id': id }));
        else if (resource === 'properties') data = propertyTerms.map(term => ({ 'o:term': term, 'o:id': propertyIds[term] }));
        else if (resource === 'resource_templates') data = [{ 'o:id': surveyTemplateId, 'o:label': 'Artificial Inquiries – Enquête' }];
        else if (resource === 'items') {
          const classId = url.searchParams.get('resource_class_id');
          data = classId ? items[classId] : Object.values(items).flat();
        }
        else assert.fail(`Unexpected read: ${resource}`);
      }
      assert.ok(Array.isArray(data));
      return { ok: true, json: async () => data };
    },
    createTaskStub: async data => {
      calls.push(structuredClone(data));
      const result = await create();
      if (dashboard) {
        const classId = classIds['artinq:Tache'];
        items[classId].push({ ...taskItem(data.identifier, session.get(surveyKey)), 'o:resource_class': { 'o:id': classId } });
      }
      return result;
    },
  });
  vm.runInContext(source, context);
  vm.runInContext('createExercise2bTask = createTaskStub;', context);
  const control = (id, suffix) => elements.get(`exercise2b-${id}-${suffix}`);
  return {
    cards, calls, reads, posts, mutations, permissionReads, control, elements, session,
    surveyRows: () => surveyOptions.children,
    async chooseSurvey(id) {
      const radios = surveyOptions.children.map(label => label.children[0]);
      for (const radio of radios) radio.checked = radio.value === String(id);
      await radios.find(radio => radio.checked).dispatch('change');
      await elements.get('survey-selection-form').dispatch('submit');
    },
    ready: () => new Promise(resolve => setImmediate(resolve)),
    click: id => control(id, 'save').dispatch('click'),
    fill(id) { for (const [suffix, value] of Object.entries(fields)) control(id, suffix).value = value; },
    progress: () => elements.get('exercise2b-progress').textContent,
  };
}

test('links to the project guide in the same tab and keeps the Vademecum link secure', () => {
  const block = html.match(/<section class="exercise2b-documentation"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(block);
  const links = Array.from(block.matchAll(/<a\b[^>]*>/g), match => match[0]);
  assert.equal(links.length, 2);
  const project = links.find(tag => tag.includes('href="./documentation.html"'));
  assert.ok(project);
  assert.doesNotMatch(project, /\btarget=/);
  const vademecum = links.find(tag => tag.includes('href="https://hal.science/hal-05327878v2"'));
  assert.ok(vademecum);
  assert.match(vademecum, /\btarget="_blank"/);
  assert.match(vademecum, /\brel="noopener noreferrer"/);
});

test('serves a static guide with chapters 01 to 08 and a same-tab return link', () => {
  const documentation = fs.readFileSync(`${__dirname}/documentation.html`, 'utf8');
  const numbers = Array.from(documentation.matchAll(/<h2\b[^>]*><span class="chapter-number">(\d+)<\/span>/g), match => match[1]);
  assert.deepEqual(numbers, ['01', '02', '03', '04', '05', '06', '07', '08']);
  const back = documentation.match(/<a\b[^>]*href="\.\/response\.html"[^>]*>/)?.[0];
  assert.ok(back);
  assert.doesNotMatch(back, /\btarget=/);
  assert.doesNotMatch(documentation, /<script\b|\sonclick=|<form\b/i);
});

test('opens only external guide resources in new tabs with safe rel attributes', () => {
  const documentation = fs.readFileSync(`${__dirname}/documentation.html`, 'utf8');
  const links = Array.from(documentation.matchAll(/<a\b[^>]*href="(https:\/\/[^"]+)"[^>]*>/g));
  const app = 'https://FarisGue.github.io/ArtificialInquiries_2.b/response.html';
  assert.deepEqual(links.map(match => match[1]), [
    app,
    'https://github.com/FarisGue/ArtificialInquiries_2.b',
    'https://hal.science/hal-05327878v2',
    'https://humanum-p8.fr/omk_artificialinquiries',
    'https://omeka.org/s/docs/',
    'https://artinq.alwaysdata.net/omeka-s-cloud/response.html',
  ]);
  for (const [link, url] of links) {
    if (url === app) {
      assert.doesNotMatch(link, /\btarget=/);
      continue;
    }
    assert.match(link, /\btarget="_blank"/);
    assert.match(link, /\brel="noopener noreferrer"/);
  }
});

test('renders exactly 32 accessible accordion rows in the official order with blank fields by default', async () => {
  const ui = setup({ saved: [] });
  await ui.ready();
  assert.match(template, /<details[^>]*name="exercise2b-task"[^>]*>/);
  assert.doesNotMatch(template, /<details[^>]*\sopen\b/);
  assert.match(template, /data-task-status[^>]*role="status"/);
  assert.deepEqual(ui.cards.map(card => card.querySelector('[data-task-id]').textContent), officialIds);
  for (const id of officialIds) {
    for (const suffix of Object.keys(fields)) {
      const field = ui.control(id, suffix);
      assert.equal(field.parentElement.htmlFor, field.id);
      assert.equal(field.value, '');
    }
  }
  assert.deepEqual(ui.calls, []);
});

test('loads existing K0 in read-only mode, fills its four RDF literals and reports 1 of 32', async () => {
  const ui = setup();
  await ui.ready();
  for (const [suffix, value] of Object.entries(fields)) {
    assert.equal(ui.control('K0', suffix).value, value);
    assert.equal(ui.control('K0', suffix).readOnly, true);
  }
  assert.equal(ui.control('K0', 'save').disabled, true);
  assert.equal(ui.control('K0', 'status').textContent, 'Déjà enregistrée / Already saved');
  assert.equal(ui.control('M4', 'title-fr').value, '');
  assert.equal(ui.progress(), 'Tâches enregistrées : 1 / 32 / Saved tasks: 1 / 32');
  assert.ok(ui.reads.length > 0);
  await ui.click('K0');
  assert.deepEqual(ui.calls, []);
});

test('reloads all four M4 fields and shows owner actions with production-shaped Omeka references', async () => {
  const omekaLink = (id, propertyId) => [{
    type: 'resource:item', property_id: propertyId, is_public: true,
    '@id': `https://humanum-p8.fr/omk_artificialinquiries/api/items/${id}`,
    value_resource_id: Number(id), value_resource_name: 'items', url: null,
  }];
  const task = {
    ...taskItem('M4'),
    '@id': `https://humanum-p8.fr/omk_artificialinquiries/api/items/${refs.task}`,
    'dcterms:isPartOf': omekaLink(refs.survey, 33),
    'artinq:porteSur': omekaLink(refs.exercise, 251),
  };
  const ui = setup({
    githubLogin: 'FarisGue',
    participantLink: id => omekaLink(id, 353),
    saved: [task],
  });
  await ui.ready();
  for (const [suffix, value] of Object.entries(fields)) assert.equal(ui.control('M4', suffix).value, value);
  assert.equal(ui.control('M4', 'status').textContent, 'Déjà enregistrée / Already saved');
  assert.equal(ui.control('M4', 'edit').hidden, false);
  assert.equal(ui.control('M4', 'delete').hidden, false);
  assert.deepEqual(ui.permissionReads, [[String(refs.task)]]);
  assert.deepEqual(ui.mutations, []);
});

test('uses the proxy decision for each saved row, including equivalent duplicate RDF links', async () => {
  const owned = taskItem('M4');
  owned['dcterms:isPartOf'].push(...relation(refs.survey));
  const denied = { ...taskItem('K0'), 'o:id': refs.task + 1 };
  const ui = setup({
    saved: [owned, denied],
    authorize: async () => ({ ok: true, json: async () => ({
      writable: { [refs.task]: true, [refs.task + 1]: false },
    }) }),
  });
  await ui.ready();
  assert.deepEqual(ui.permissionReads, [[String(refs.task), String(refs.task + 1)]]);
  assert.equal(ui.control('M4', 'edit').hidden, false);
  assert.equal(ui.control('M4', 'delete').hidden, false);
  assert.equal(ui.control('K0', 'edit').hidden, true);
  assert.equal(ui.control('K0', 'delete').hidden, true);
  assert.equal(ui.control('K0', 'title-fr').readOnly, true);
});

test('keeps saved data readable with actions hidden when permission lookup fails', async () => {
  const ui = setup({ authorize: async () => { throw new Error('Permission lookup unavailable'); } });
  await ui.ready();
  assert.equal(ui.control('K0', 'title-fr').value, fields['title-fr']);
  assert.equal(ui.control('K0', 'edit').hidden, true);
  assert.equal(ui.control('K0', 'delete').hidden, true);
});

test('opens the saved K0 fields for editing and sends exactly one PATCH while processing', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const ui = setup({ mutate: () => pending });
  await ui.ready();
  assert.equal(ui.control('K0', 'edit').hidden, false);
  assert.equal(ui.control('K0', 'delete').hidden, false);
  await ui.control('K0', 'edit').dispatch('click');
  assert.equal(ui.control('K0', 'title-fr').readOnly, false);
  assert.equal(ui.control('K0', 'save').textContent, 'Enregistrer les modifications / Save changes');
  ui.control('K0', 'title-fr').value = 'Titre revu';
  const saving = ui.click('K0');
  await ui.click('K0');
  assert.equal(ui.elements.get('exercise2b-processing').open, true);
  assert.deepEqual(ui.mutations, [{
    method: 'PATCH', id: refs.task,
    edits: { titleFr: 'Titre revu', titleEn: fields['title-en'],
      descriptionFr: fields['description-fr'], descriptionEn: fields['description-en'] },
  }]);
  finish({ ok: true });
  await saving;
  assert.equal(ui.elements.get('exercise2b-processing').open, false);
  assert.equal(ui.control('K0', 'title-fr').readOnly, true);
  assert.match(ui.progress(), /1 \/ 32/);
});

test('DELETE asks for confirmation, refreshes the task and updates the dashboard and counter', async () => {
  let confirmed = false;
  const ui = setup({ dashboard: true, confirm(message) {
    assert.match(message, /Voulez-vous vraiment supprimer cette tâche \? \/ Are you sure you want to delete this task\?/);
    return confirmed;
  } });
  await ui.ready();
  await ui.control('K0', 'delete').dispatch('click');
  assert.deepEqual(ui.mutations, []);
  confirmed = true;
  await ui.control('K0', 'delete').dispatch('click');
  await ui.ready();
  assert.deepEqual(ui.mutations, [{ method: 'DELETE', id: refs.task, edits: undefined }]);
  assert.equal(ui.control('K0', 'title-fr').value, '');
  assert.equal(ui.control('K0', 'save').disabled, false);
  assert.equal(ui.control('K0', 'edit').hidden, true);
  assert.equal(ui.control('K0', 'delete').hidden, true);
  assert.match(ui.progress(), /0 \/ 32/);
  assert.match(ui.elements.get('survey-progress-status').textContent, /0 \/ 1/);
  assert.equal(ui.elements.get('exercise2b-processing').open, false);
});

test('saved tasks with ambiguous survey links stay read-only and failed deletes close the overlay', async () => {
  const sharedTask = taskItem('K0');
  sharedTask['dcterms:isPartOf'].push(...relation(foreignSurveyId));
  const readOnly = setup({
    saved: [sharedTask],
    authorize: async () => ({ ok: true, json: async () => ({ writable: false }) }),
  });
  await readOnly.ready();
  assert.equal(readOnly.control('K0', 'edit').hidden, true);
  assert.equal(readOnly.control('K0', 'delete').hidden, true);
  await readOnly.control('K0', 'delete').dispatch('click');
  assert.deepEqual(readOnly.mutations, []);

  const denied = setup({ mutate: async () => ({ ok: false, status: 403 }) });
  await denied.ready();
  await denied.control('K0', 'delete').dispatch('click');
  assert.equal(denied.elements.get('exercise2b-processing').open, false);
  assert.match(denied.control('K0', 'status').textContent, /Impossible de supprimer/);
  assert.match(denied.progress(), /1 \/ 32/);
});

test('saves M4 on click with the original input, updates progress and locks the saved row', async () => {
  const ui = setup();
  await ui.ready();
  ui.fill('M4');
  await ui.click('M4');
  assert.deepEqual(ui.calls, [{
    identifier: 'M4', titleFr: fields['title-fr'], titleEn: fields['title-en'],
    descriptionFr: fields['description-fr'], descriptionEn: fields['description-en'],
  }]);
  assert.equal(ui.control('M4', 'status').textContent, 'Tâche M4 enregistrée dans Omeka. / Task M4 saved in Omeka.');
  assert.equal(ui.control('M4', 'save').disabled, true);
  assert.equal(ui.progress(), 'Tâches enregistrées : 2 / 32 / Saved tasks: 2 / 32');
});

test('requires every field before attempting a write', async () => {
  const ui = setup();
  await ui.ready();
  for (const [index, suffix] of Object.keys(fields).entries()) {
    ui.fill('M4');
    ui.control('M4', suffix).value = index % 2 ? ' \n ' : '';
    await ui.click('M4');
    assert.deepEqual(ui.calls, []);
    assert.equal(ui.control('M4', 'status').textContent, 'Renseignez les quatre champs. / Fill in all four fields.');
    assert.equal(ui.control('M4', 'save').disabled, false);
  }
});

test('shows a bilingual duplicate error and keeps the row disabled', async () => {
  const ui = setup({ create: async () => { throw new Error('Exercise 2.b task M4 already exists for the current survey.'); } });
  await ui.ready();
  ui.fill('M4');
  await ui.click('M4');
  assert.equal(ui.control('M4', 'status').textContent, 'Cette tâche existe déjà pour l’enquête courante. / This task already exists for the current survey.');
  assert.equal(ui.control('M4', 'save').disabled, true);
});

test('never exposes server errors, credentials or tokens in task status', async () => {
  const ui = setup({ create: async () => { throw new Error(`key_credential=mock_api_secret Bearer ${token}`); } });
  await ui.ready();
  ui.fill('M4');
  await ui.click('M4');
  assert.equal(ui.control('M4', 'status').textContent, 'Impossible d’enregistrer cette tâche. / Could not save this task.');
  assert.equal(ui.control('M4', 'save').disabled, false);
});

test('blocks writes without GitHub and after logout', async () => {
  const disconnected = setup({ signedIn: false });
  await disconnected.ready();
  assert.equal(disconnected.elements.get('exercise2b-auth').hidden, false);
  assert.equal(disconnected.control('M4', 'save').disabled, true);
  disconnected.fill('M4');
  await disconnected.click('M4');
  assert.deepEqual(disconnected.calls, []);
  assert.deepEqual(disconnected.reads, []);

  const connected = setup();
  await connected.ready();
  await connected.elements.get('logout-github').dispatch('click');
  assert.equal(connected.control('M4', 'save').disabled, true);
  assert.equal(connected.control('K0', 'title-fr').value, '');
  assert.match(connected.progress(), /0 \/ 32/);
});

test('does not create a Participant or survey when one is missing during initial display', async () => {
  for (const missing of [{ hasParticipant: false }, { hasSurvey: false }]) {
    const ui = setup(missing);
    await ui.ready();
    assert.deepEqual(ui.calls, []);
    assert.equal(ui.elements.get('exercise2b-load-status').textContent, '');
    assert.match(ui.progress(), /0 \/ 32/);
    assert.equal(ui.control('K0', 'save').disabled, true);
  }
});

test('blocks repeated saves for the same row and leaves all other available rows enabled', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const ui = setup({ create: () => pending });
  await ui.ready();
  ui.fill('M4');
  const saving = ui.click('M4');
  assert.equal(ui.control('M4', 'save').disabled, true);
  assert.equal(ui.control('M7', 'save').disabled, false);
  assert.equal(ui.control('M4', 'status').textContent, 'Enregistrement... / Saving...');
  await ui.click('M4');
  assert.equal(ui.calls.length, 1);
  finish();
  await saving;
  assert.equal(ui.control('M4', 'save').disabled, true);
});

test('refreshes survey progress after the first Exercise 2.b task is saved', async () => {
  const ui = setup({ dashboard: true, saved: [] });
  await ui.ready();
  const progress = ui.elements.get('survey-progress-status');
  assert.equal(progress.textContent, 'Progression / Progress: 0 / 1');
  ui.fill('M4');
  await ui.click('M4');
  await ui.ready();
  assert.equal(progress.textContent, 'Progression / Progress: 1 / 1');
  const [row] = ui.elements.get('survey-progress-completed').children;
  assert.equal(row.children[1].textContent, 'Exercice 2.b');
  assert.equal(ui.calls.length, 1);
});

function fakeSpeech() {
  const instances = [];
  let active = 0;
  class Recognition {
    constructor() { instances.push(this); }
    start() {
      assert.equal(active, 0, 'Only one recognition may start before the previous one ends');
      active++;
      this.onstart();
    }
    stop() { this.stopping = true; }
    abort() { this.aborted = true; }
    end() { active--; this.onend(); }
    result(text, final = true) {
      this.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: final })] });
    }
  }
  return { Recognition, instances };
}

test('creates four labelled microphone buttons for each of the 32 tasks and locks saved tasks', async () => {
  const { Recognition, instances } = fakeSpeech();
  const ui = setup({ speech: { SpeechRecognition: Recognition } });
  await ui.ready();
  assert.equal(ui.elements.get('exercise2b-dictation-unavailable').hidden, true);
  for (const id of officialIds) {
    for (const suffix of Object.keys(fields)) {
      const mic = ui.control(id, `${suffix}-mic`);
      assert.equal(mic.type, 'button');
      assert.ok(mic['aria-label'].includes(id));
      assert.equal(mic['aria-pressed'], 'false');
      assert.equal(mic.disabled, id === 'K0');
    }
  }
  await ui.control('K0', 'title-fr-mic').dispatch('click');
  assert.equal(instances.length, 0);
});

test('disables dictation controls and shows an explanation when Web Speech is unavailable', async () => {
  const ui = setup({ saved: [] });
  await ui.ready();
  assert.equal(ui.elements.get('exercise2b-dictation-unavailable').hidden, false);
  const mic = ui.control('K0', 'title-fr-mic');
  assert.equal(mic.disabled, true);
  assert.match(mic.title, /Dictée vocale non disponible/);
  await mic.dispatch('click');
  assert.equal(ui.control('K0', 'title-fr').value, '');
});

test('dictates with fr-FR and en-US, appends final text and makes no Omeka request', async () => {
  const { Recognition, instances } = fakeSpeech();
  const ui = setup({ speech: { webkitSpeechRecognition: Recognition } });
  await ui.ready();
  const reads = ui.reads.length;
  const fr = ui.control('M4', 'title-fr-mic');
  const frStatus = ui.control('M4', 'title-fr-mic-status');
  await fr.dispatch('click');
  const [french] = instances;
  assert.equal(french.lang, 'fr-FR');
  assert.equal(fr['aria-label'], 'Arrêter la dictée de la tâche M4');
  assert.equal(fr['aria-pressed'], 'true');
  assert.equal(frStatus.textContent, 'Écoute... / Listening...');
  french.result('brouillon', false);
  assert.equal(ui.control('M4', 'title-fr').value, '');
  french.result(' Préparer une synthèse ');
  french.result(' Préparer une synthèse ');
  french.end();
  assert.equal(ui.control('M4', 'title-fr').value, 'Préparer une synthèse');
  assert.equal(fr['aria-pressed'], 'false');
  assert.equal(frStatus.textContent, '');

  const field = ui.control('M4', 'description-en');
  field.value = 'Prepare a summary';
  await ui.control('M4', 'description-en-mic').dispatch('click');
  const english = instances[1];
  assert.equal(english.lang, 'en-US');
  english.result('with the help of an LLM');
  english.end();
  assert.equal(field.value, 'Prepare a summary with the help of an LLM');
  assert.equal(ui.reads.length, reads);
  assert.deepEqual(ui.calls, []);
});

test('shows a bilingual microphone permission error without exposing browser details', async () => {
  const { Recognition, instances } = fakeSpeech();
  const ui = setup({ speech: { SpeechRecognition: Recognition } });
  await ui.ready();
  const mic = ui.control('M4', 'description-fr-mic');
  await mic.dispatch('click');
  const [recognition] = instances;
  recognition.onerror({ error: 'not-allowed', message: 'private browser details' });
  assert.equal(mic['aria-pressed'], 'false');
  recognition.end();
  assert.equal(ui.control('M4', 'description-fr-mic-status').textContent, 'Permission microphone refusée. / Microphone permission denied.');
  assert.equal(mic.disabled, false);
});

test('waits for the first microphone to end before switching, and can stop the active microphone', async () => {
  const { Recognition, instances } = fakeSpeech();
  const ui = setup({ speech: { SpeechRecognition: Recognition } });
  await ui.ready();
  const firstMic = ui.control('M4', 'title-fr-mic');
  const nextMic = ui.control('M7', 'title-en-mic');
  await firstMic.dispatch('click');
  const [first] = instances;
  await nextMic.dispatch('click');
  assert.equal(first.stopping, true);
  assert.equal(instances.length, 1);
  first.result('Premier texte');
  first.end();
  assert.equal(ui.control('M4', 'title-fr').value, 'Premier texte');
  assert.equal(nextMic['aria-pressed'], 'true');
  assert.equal(instances.length, 2);
  await nextMic.dispatch('click');
  assert.equal(instances[1].stopping, true);
  instances[1].end();
  assert.equal(nextMic['aria-pressed'], 'false');
});

test('saves dictated text through the existing form and ignores late recognition after saving', async () => {
  const { Recognition, instances } = fakeSpeech();
  const ui = setup({ speech: { SpeechRecognition: Recognition } });
  await ui.ready();
  ui.fill('M4');
  const mic = ui.control('M4', 'title-fr-mic');
  await mic.dispatch('click');
  const [recognition] = instances;
  recognition.result('avec un LLM');
  await ui.click('M4');
  assert.equal(ui.calls[0].titleFr, 'Préparer une synthèse avec un LLM');
  assert.equal(recognition.aborted, true);
  recognition.result('texte tardif');
  recognition.end();
  assert.equal(ui.control('M4', 'title-fr').value, ui.calls[0].titleFr);
  assert.equal(mic.disabled, true);
});

test('lists only the participant’s surveys in descending date order and requires an explicit selection', async () => {
  const ui = setup({ management: true, dashboard: true, selected: null, exerciseCount: 16 });
  await ui.ready();
  const rows = ui.surveyRows();
  assert.deepEqual(rows.map(row => row.children[0].value), [String(refs.survey), String(olderSurveyId)]);
  assert.deepEqual(rows.map(row => row.children[1].children[0].textContent), ['30/11/2026', '25/11/2026']);
  assert.ok(rows.every(row => row.htmlFor === row.children[0].id && !row.children[0].checked));
  assert.equal(ui.elements.get('survey-use').disabled, true);
  assert.equal(ui.session.has(surveyKey), false);
  assert.equal(ui.control('K0', 'save').disabled, true);
  assert.equal(ui.elements.get('survey-progress-groups').hidden, true);
  assert.deepEqual(ui.posts, []);

  await ui.chooseSurvey(refs.survey);
  await ui.ready();
  assert.equal(ui.session.get(surveyKey), String(refs.survey));
  assert.equal(ui.surveyRows()[0].dataset.current, 'true');
  assert.equal(ui.control('K0', 'status').textContent, 'Déjà enregistrée / Already saved');
  assert.match(ui.progress(), /1 \/ 32/);
  assert.equal(ui.elements.get('survey-progress-status').textContent, 'Progression / Progress: 1 / 16');
  assert.deepEqual(ui.posts, []);

  await ui.chooseSurvey(olderSurveyId);
  await ui.ready();
  assert.equal(ui.session.get(surveyKey), String(olderSurveyId));
  assert.equal(ui.surveyRows()[1].dataset.current, 'true');
  assert.equal(ui.control('K0', 'save').disabled, false);
  assert.equal(ui.control('K0', 'title-fr').value, '');
  assert.match(ui.progress(), /0 \/ 32/);
  assert.equal(ui.elements.get('survey-progress-status').textContent, 'Progression / Progress: 0 / 16');
  assert.deepEqual(ui.posts, []);
});

test('restores a valid stored survey and clears a stored survey that belongs to another account', async () => {
  const restored = setup({ management: true, dashboard: true, selected: String(olderSurveyId), exerciseCount: 16 });
  await restored.ready();
  assert.equal(restored.surveyRows()[1].children[0].checked, true);
  assert.equal(restored.elements.get('survey-progress-status').textContent, 'Progression / Progress: 0 / 16');
  assert.match(restored.elements.get('survey-management-status').textContent, /2026-11-25/);
  assert.deepEqual(restored.posts, []);

  const foreign = setup({ management: true, dashboard: true, selected: String(foreignSurveyId) });
  await foreign.ready();
  assert.equal(foreign.session.has(surveyKey), false);
  assert.equal(foreign.surveyRows().some(row => row.children[0].checked), false);
  assert.equal(foreign.control('K0', 'save').disabled, true);
  assert.equal(foreign.elements.get('survey-progress-groups').hidden, true);
  assert.deepEqual(foreign.posts, []);
});

test('creates an explicitly requested survey with the existing RDF structure and selects it for both views', async () => {
  const ui = setup({ management: true, dashboard: true, exerciseCount: 16 });
  await ui.ready();
  assert.equal(ui.control('K0', 'save').disabled, true);
  await ui.elements.get('survey-new').dispatch('click');
  const form = ui.elements.get('survey-create-form');
  const date = ui.elements.get('survey-create-date');
  assert.equal(form.hidden, false);
  assert.equal(date.value, '2026-11-30');
  assert.equal(date.focused, true);
  date.value = '2026-02-30';
  await form.dispatch('submit');
  assert.match(ui.elements.get('survey-management-status').textContent, /date valide/);
  assert.deepEqual(ui.posts, []);
  date.value = '2026-12-02';
  await form.dispatch('submit');
  await ui.ready();
  assert.deepEqual(ui.posts, [{
    'o:resource_class': { 'o:id': classIds['artinq:Enquete'] },
    'o:resource_template': { 'o:id': surveyTemplateId },
    'o:is_public': true,
    'dcterms:title': [{ type: 'literal', property_id: propertyIds['dcterms:title'], '@value': 'Enquête faite par farisgue le 02-12-2026' }],
    'artinq:date': [{ type: 'literal', property_id: propertyIds['artinq:date'], '@value': '2026-12-02' }],
    'artinq:hasParticipant': [{ type: 'resource:item', property_id: propertyIds['artinq:hasParticipant'], value_resource_id: refs.participant }],
  }]);
  assert.equal(ui.session.get(surveyKey), '997');
  assert.equal(ui.surveyRows()[0].children[0].checked, true);
  assert.equal(form.hidden, true);
  assert.match(ui.progress(), /0 \/ 32/);
  assert.equal(ui.control('K0', 'save').disabled, false);
  assert.equal(ui.elements.get('survey-progress-status').textContent, 'Progression / Progress: 0 / 16');
});

test('offering the default date selects an existing survey without duplication', async () => {
  const ui = setup({ management: true, selected: null });
  await ui.ready();
  await ui.elements.get('survey-new').dispatch('click');
  await ui.elements.get('survey-create-form').dispatch('submit');
  await ui.ready();
  assert.equal(ui.session.get(surveyKey), String(refs.survey));
  assert.equal(ui.surveyRows().length, 2);
  assert.deepEqual(ui.posts, []);
});

test('shows an empty state without creating a survey and blocks writes when signed out', async () => {
  const empty = setup({ management: true, hasSurvey: false, selected: null });
  await empty.ready();
  assert.equal(empty.elements.get('survey-management-status').textContent, 'Vous n’avez aucune enquête. / You have no surveys.');
  assert.equal(empty.elements.get('survey-selection-list').hidden, true);
  assert.deepEqual(empty.posts, []);

  const signedOut = setup({ management: true, signedIn: false });
  await signedOut.ready();
  await signedOut.elements.get('survey-create-form').dispatch('submit');
  assert.equal(signedOut.elements.get('survey-management-status').textContent, 'Connectez-vous pour consulter vos enquêtes. / Sign in to view your surveys.');
  assert.equal(signedOut.elements.get('survey-management-controls').hidden, true);
  assert.deepEqual(signedOut.reads, []);
  assert.deepEqual(signedOut.posts, []);
});
