const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(`${__dirname}/response.html`, 'utf8');
const source = fs.readFileSync(`${__dirname}/response.js`, 'utf8');
const fields = {
  'exercise2b-k0-title-fr': 'Préparer une synthèse',
  'exercise2b-k0-title-en': 'Prepare a summary',
  'exercise2b-k0-description-fr': 'Structurer la synthèse.\nRelire le résultat.',
  'exercise2b-k0-description-en': 'Structure the summary.\nReview the result.',
};

function setup(create = async () => {}) {
  const elements = new Map(Array.from(html.matchAll(/\bid="([^"]+)"/g), ([, id]) => {
    const listeners = new Map();
    return [id, {
      value: '', textContent: '', dataset: {}, disabled: false,
      addEventListener: (type, callback) => listeners.set(type, callback),
      dispatch: type => listeners.get(type)(),
      reportValidity: () => true,
      replaceChildren() {},
    }];
  }));
  const calls = [];
  const button = elements.get('save-exercise2b-k0');
  const status = elements.get('exercise2b-k0-status');
  const context = vm.createContext({
    URL,
    document: { getElementById: id => elements.get(id), querySelectorAll: () => [button] },
    localStorage: { getItem: () => null },
    sessionStorage: { getItem: () => null },
    window: {},
    fetch() { assert.fail('The UI test must not make an Omeka request.'); },
    createTaskStub: async data => { calls.push(structuredClone(data)); return create(); },
  });
  vm.runInContext(source, context);
  vm.runInContext('createExercise2bTask = createTaskStub;', context);
  for (const [id, value] of Object.entries({
    ...fields, 'base-url': 'https://omeka.example', 'auth-mode': 'keys',
    identity: 'test-key-identity', credential: 'test/credential',
  })) {
    elements.get(id).value = value;
  }
  return { button, status, calls, elements, click: () => button.dispatch('click') };
}

test('renders four associated labels, text inputs, textareas and a live status for K0', () => {
  for (const id of Object.keys(fields)) {
    const control = id.includes('-title-') ? 'input' : 'textarea';
    assert.match(html, new RegExp(`<label[^>]*for="${id}"[^>]*>[^<]*<${control} id="${id}"`));
  }
  assert.match(html, /<button type="button" id="save-exercise2b-k0"/);
  assert.match(html, /<p id="exercise2b-k0-status"[^>]*role="status"[^>]*aria-live="polite"/);
});

test('creates K0 only on click and passes all four user-entered values unchanged', async () => {
  const { click, calls, status, button } = setup();
  assert.deepEqual(calls, []);
  await click();
  assert.deepEqual(calls, [{
    identifier: 'K0',
    titleFr: fields['exercise2b-k0-title-fr'], titleEn: fields['exercise2b-k0-title-en'],
    descriptionFr: fields['exercise2b-k0-description-fr'], descriptionEn: fields['exercise2b-k0-description-en'],
  }]);
  assert.equal(status.textContent, 'Tâche K0 enregistrée dans Omeka. / Task K0 saved in Omeka.');
  assert.equal(button.disabled, false);
});

test('rejects empty and whitespace-only fields without attempting creation', async () => {
  for (const [index, id] of Object.keys(fields).entries()) {
    const { click, calls, status, button, elements } = setup();
    elements.get(id).value = index % 2 ? ' \n ' : '';
    await click();
    assert.deepEqual(calls, []);
    assert.equal(status.textContent, 'Renseignez les quatre champs. / Fill in all four fields.');
    assert.equal(button.disabled, false);
  }
});

test('shows the duplicate error and re-enables the button', async () => {
  const message = 'Exercise 2.b task K0 already exists for the current survey.';
  const { click, status, button } = setup(async () => { throw new Error(message); });
  await click();
  assert.equal(status.textContent, message);
  assert.equal(button.disabled, false);
});

test('shows other errors with raw and encoded credentials redacted', async () => {
  const { click, status, button } = setup(async () => {
    throw new Error('Omeka refused test-key-identity: test/credential (test%2Fcredential)');
  });
  await click();
  assert.equal(status.textContent, 'Omeka refused [REDACTED]: [REDACTED] ([REDACTED])');
  assert.equal(button.disabled, false);
});

test('disables the button while saving and ignores a second click until completion', async () => {
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const { click, calls, status, button } = setup(() => pending);
  const first = click();
  assert.equal(button.disabled, true);
  assert.equal(status.textContent, 'Enregistrement en cours... / Saving...');
  await click();
  assert.equal(calls.length, 1);
  finish();
  await first;
  assert.equal(button.disabled, false);
});
