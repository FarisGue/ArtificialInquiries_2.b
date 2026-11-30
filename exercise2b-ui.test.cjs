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
const classIds = { 'artinq:Participant': 701, 'artinq:Enquete': 702, 'artinq:Exercice': 703, 'artinq:Tache': 704 };
const refs = { participant: 801, survey: 802, exercise: 803, task: 804 };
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
    async dispatch(type) { await Promise.all(listeners.get(type).map(callback => callback())); },
    setAttribute(name, value) { this[name] = value; },
  };
}

function setup({ signedIn = true, hasParticipant = true, hasSurvey = true, saved = [taskItem('K0')], create = async () => {}, dashboard = false, speech = {} } = {}) {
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
      for (const attribute of ['data-task-id', 'data-task-status', 'data-exercise2b-save']) {
        const tags = template.match(new RegExp(`<[^>]*\\b${attribute}\\b[^>]*>`))[0];
        nodes.set(`[${attribute}]`, element(tags));
      }
      return { nodes, querySelector: selector => nodes.get(selector) };
    },
  };
  const calls = [];
  const reads = [];
  const session = new Map();
  if (signedIn) {
    session.set('artinq.github.access-token.v1', token);
    session.set('artinq.github.user.v1', JSON.stringify({ login: 'farisgue', avatar_url: '', html_url: '' }));
  }
  class Today extends Date { constructor() { super(2026, 10, 30, 12); } }
  const items = {
    [classIds['artinq:Participant']]: hasParticipant ? [participant] : [],
    [classIds['artinq:Enquete']]: hasSurvey ? [
      { 'o:id': refs.survey + 1, 'artinq:hasParticipant': relation(refs.participant), 'artinq:date': [{ '@value': '2026-11-29' }] },
      { 'o:id': refs.survey, 'artinq:hasParticipant': relation(String(refs.participant)), 'artinq:date': [{ '@value': '2026-11-30' }] },
    ] : [],
    [classIds['artinq:Exercice']]: [{ 'o:id': refs.exercise, 'dcterms:title': [{ '@value': 'Exercice 2.b' }] }],
    [classIds['artinq:Tache']]: [taskItem('M7', refs.survey + 9), taskItem('M0', refs.survey, refs.exercise + 9), taskItem('XX'), ...saved],
  };
  const context = vm.createContext({
    URL, Date: Today,
    document: {
      getElementById: id => elements.get(id),
      querySelector: selector => dashboard ? elements.get(selector.slice(1)) : null,
      querySelectorAll: () => [], createElement: () => element(),
    },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: key => session.get(key) ?? null, removeItem: key => session.delete(key) },
    window: speech,
    async fetch(url, options) {
      assert.equal(options.method, 'GET', 'Startup may only read from Omeka');
      assert.equal(url.origin + url.pathname, 'https://artificialinquiries-2b.vercel.app/api/omeka-proxy');
      assert.equal(options.headers.Authorization, undefined);
      const resource = url.searchParams.get('resource');
      reads.push(resource);
      let data = [];
      if (url.searchParams.get('page') === '1') {
        if (resource === 'resource_classes') data = Object.entries(classIds).map(([term, id]) => ({ 'o:term': term, 'o:id': id }));
        else if (resource === 'properties') data = ['dcterms:title', 'foaf:account', 'foaf:accountServiceHomepage']
          .map((term, index) => ({ 'o:term': term, 'o:id': index + 601 }));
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
        items[classId].push({ ...taskItem(data.identifier), 'o:resource_class': { 'o:id': classId } });
      }
      return result;
    },
  });
  vm.runInContext(source, context);
  vm.runInContext('createExercise2bTask = createTaskStub;', context);
  const control = (id, suffix) => elements.get(`exercise2b-${id}-${suffix}`);
  return {
    cards, calls, reads, control, elements,
    ready: () => new Promise(resolve => setImmediate(resolve)),
    click: id => control(id, 'save').dispatch('click'),
    fill(id) { for (const [suffix, value] of Object.entries(fields)) control(id, suffix).value = value; },
    progress: () => elements.get('exercise2b-progress').textContent,
  };
}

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
    assert.equal(ui.control('K0', 'save').disabled, false);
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
