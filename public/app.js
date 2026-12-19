import { button, chip, dateLabel, icon, node, sourceStyle } from './ui.js';
import { askView, insightsView, overview, planView, sourcesView, storyView } from './views.js';

const byId = id => document.getElementById(id);
const views = { overview, sources: sourcesView, insights: insightsView, ask: askView, plan: planView, story: storyView };
const labels = { overview: 'Overview', sources: 'Sources', insights: 'Insights', ask: 'Ask Yearfold', plan: 'Year-ahead plan', story: 'Shareable story' };
const state = { spaces: new Map(), active: 'personal', configured: false, limit: 1200 };
let files = [], revisionTarget = null, noticeTimer;

for (const element of document.querySelectorAll('[data-icon]')) element.append(icon(element.dataset.icon));

function workspace(id = state.active) {
  if (!state.spaces.has(id)) state.spaces.set(id, {
    id, persona: id === 'team' ? 'team' : 'personal', records: [], year: null, ai: id !== 'custom',
    cacheScope: globalThis.crypto?.randomUUID?.(),
    loading: false, reviewing: false, storing: false, asking: false, loaded: id === 'custom',
    revisions: [], review: null, chats: [], story: null, askDraft: '', askFocus: [], terms: '',
    monthFilter: '', sourceFilter: '', search: '', reviewToken: 0, storyToken: 0, chatToken: 0, revisionsByYear: new Map(),
  });
  return state.spaces.get(id);
}

function page() {
  const hash = location.hash.slice(1);
  return Object.hasOwn(views, hash) ? hash : 'overview';
}

function go(target) {
  if (page() === target) render();
  else location.hash = target;
}

function notify(message, kind = 'success') {
  const notice = byId('notice');
  clearTimeout(noticeTimer);
  notice.hidden = !message;
  notice.className = 'notice ' + kind;
  notice.replaceChildren(icon(kind === 'error' ? 'info' : 'check', 17), node('span', {}, message),
    node('button', { class: 'icon-button', type: 'button', 'aria-label': 'Dismiss status', onclick: () => { notice.hidden = true; } }, icon('close', 15)));
  if (message) noticeTimer = setTimeout(() => { notice.hidden = true; }, kind === 'error' ? 14000 : 6500);
}

function years(records) {
  return [...new Set(records.filter(record => record.date).map(record => Number(record.date.slice(0, 4))))].sort((a, b) => b - a);
}

function render() {
  const model = workspace();
  const current = page();
  byId('page-name').textContent = labels[current];
  byId('dataset').value = state.active;
  for (const element of document.querySelectorAll('[data-page]')) {
    if (element.dataset.page === current) element.setAttribute('aria-current', 'page');
    else element.removeAttribute('aria-current');
  }
  const available = years(model.records);
  byId('year').disabled = available.length === 0;
  byId('year').replaceChildren(...(available.length ? available.map(year => node('option', { value: year, selected: year === model.year }, year)) : [node('option', { value: '' }, 'Year')]));
  const live = model.review?.engine === 'gemini';
  const status = live ? 'Gemini active' : model.reviewing && state.configured && model.ai ? 'Connecting to Gemini' : 'Local evidence mode';
  byId('engine').replaceChildren(node('span', { class: 'engine-dot' + (live ? ' live' : '') }), status);
  byId('view').replaceChildren(views[current](model, actions));
}

async function api(path, body) {
  const result = await fetch('/api/' + path, body === undefined ? {} : {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  if (result.ok) return result.json();
  const response = await result.json().catch(() => null);
  throw new Error(response?.error || (result.status === 413 ? 'Request exceeds the 4 MiB limit.' : 'The request could not be completed.'));
}

function payload(model) {
  return {
    records: model.records, persona: model.persona, year: model.year, revisions: model.revisions,
    ai: model.ai && state.configured, cacheScope: model.cacheScope,
  };
}

async function refresh(model = workspace(), quiet = false) {
  if (!model.records.length) return false;
  const token = ++model.reviewToken;
  model.reviewing = true;
  if (workspace() === model) render();
  try {
    const review = await api('review', payload(model));
    if (token !== model.reviewToken) return false;
    model.review = review;
    return true;
  } catch (error) {
    if (token === model.reviewToken && workspace() === model && !quiet) notify(error.message, 'error');
    return false;
  } finally {
    if (token === model.reviewToken) {
      model.reviewing = false;
      if (workspace() === model) render();
    }
  }
}

async function switchSpace(id) {
  state.active = id;
  const model = workspace();
  notify('');
  if (model.loaded || model.loading) return render();
  model.loading = true;
  render();
  try {
    const sample = await api('sample?persona=' + id);
    model.records = sample.records.map(record => ({ ...record, privateLocked: record.private }));
    model.year = years(model.records)[0] || null;
    model.loaded = true;
    await refresh(model);
  } catch (error) {
    if (workspace() === model) notify(error.message, 'error');
  } finally {
    model.loading = false;
    if (workspace() === model) render();
  }
}

function invalidateStory(model = workspace()) {
  model.storyToken++;
  model.storing = false;
  model.story = null;
}

function resetReview(model) {
  model.reviewToken++;
  model.review = null;
  model.reviewing = false;
  model.chatToken++;
  model.chats = [];
  model.asking = false;
  model.askFocus = [];
  model.revisions = [];
  invalidateStory(model);
}

const actions = {
  add() {
    byId('add-error').hidden = true;
    byId('import-gemini').checked = workspace('custom').ai && state.configured;
    byId('import-gemini').disabled = !state.configured;
    byId('import-gemini-hint').textContent = state.configured
      ? 'This enables Gemini review and Q&A for My data. Selected records, including records marked private for sharing, may be sent to Google.'
      : 'Set GEMINI_API_KEY on the server to enable Gemini. Imports use local evidence mode by default.';
    byId('add-dialog').showModal();
  },
  refresh: () => refresh(),
  month(month) {
    const model = workspace();
    model.monthFilter = String(month);
    model.sourceFilter = '';
    model.search = '';
    go('sources');
  },
  evidence(id) {
    const record = workspace().records.find(candidate => candidate.id === id);
    if (!record) return;
    byId('evidence-title').textContent = record.source;
    byId('evidence-meta').textContent = [dateLabel(record.date), record.location, sourceStyle(record.sourceType)[2]].join(' · ');
    const update = () => byId('evidence-body').replaceChildren(
      node('p', { class: 'evidence-quote' }, record.text),
      node('div', { class: 'inline-actions' },
        record.energy !== null && chip('Energy ' + record.energy + '/5', 'lavender'),
        record.private && chip('Private', 'sun', 'lock'),
        record.privateLocked ? node('p', { class: 'field-hint' }, 'Marked private in the original source.')
          : button(record.private ? 'Remove private mark' : 'Mark private', { icon: 'lock', onClick: () => { actions.privacy(id); update(); render(); } })),
    );
    update();
    byId('evidence-dialog').showModal();
  },
  privacy(id) {
    const model = workspace();
    const record = model.records.find(candidate => candidate.id === id);
    if (!record || record.privateLocked) return null;
    record.private = !record.private;
    invalidateStory(model);
    notify(record.private ? 'Record marked private. It will be excluded from the next story preview.' : 'Private mark removed.');
    return record;
  },
  askAbout(finding) {
    const model = workspace();
    model.askFocus = finding.ids;
    model.askDraft = 'What supports the finding “' + finding.title + '”?';
    go('ask');
  },
  clearFocus() {
    workspace().askFocus = [];
    render();
  },
  async ask(value) {
    const model = workspace();
    const question = value.trim();
    if (!question || model.asking) return;
    const token = ++model.chatToken;
    const turn = { question };
    const history = model.chats.filter(item => item.answer).slice(-4).map(item => ({ question: item.question, answer: item.answer.text }));
    model.chats.push(turn);
    model.askDraft = '';
    model.asking = true;
    render();
    try {
      turn.answer = await api('ask', { ...payload(model), question, focus: model.askFocus, history });
    } catch (error) {
      turn.error = error.message;
      if (token === model.chatToken && !model.askDraft) model.askDraft = question;
    } finally {
      if (token === model.chatToken) {
        model.asking = false;
        if (workspace() === model && page() === 'ask') {
          render();
          document.querySelector('.chat-turn:last-child')?.scrollIntoView({ block: 'nearest' });
          document.querySelector('.ask-form textarea')?.focus({ preventScroll: true });
        }
      }
    }
  },
  revise(finding) {
    revisionTarget = finding;
    byId('revision-target').textContent = finding.title;
    byId('revision-form').reset();
    byId('revision-dialog').showModal();
    byId('revision').focus();
  },
  invalidateStory,
  async story() {
    const model = workspace();
    if (model.storing) return;
    const token = ++model.storyToken;
    model.storing = true;
    model.story = null;
    render();
    try {
      const draft = await api('story', { ...payload(model), terms: model.terms });
      if (token === model.storyToken) model.story = draft;
    } catch (error) {
      if (token === model.storyToken && workspace() === model) notify(error.message, 'error');
    } finally {
      if (token === model.storyToken) {
        model.storing = false;
        if (workspace() === model && page() === 'story') render();
      }
    }
  },
  async exportStory(download) {
    const model = workspace();
    if (!model.story?.verified || !model.story.story) return;
    const story = model.story.story;
    const text = [story.title, ...story.sections.map(section => section.text)].join('\n\n') + '\n';
    if (download) {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
      const file = node('a', { href: url, download: 'yearfold-' + (model.year || 'review') + '.txt' });
      document.body.append(file);
      file.click();
      file.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else {
      try { await navigator.clipboard.writeText(text); notify('Story copied to clipboard.'); }
      catch { notify('Clipboard access is unavailable in this browser. Use Download to save your story.', 'error'); }
    }
  },
};

byId('dataset').addEventListener('change', event => switchSpace(event.target.value));
byId('year').addEventListener('change', event => {
  const model = workspace();
  model.revisionsByYear.set(model.year, model.revisions);
  model.year = Number(event.target.value) || null;
  model.monthFilter = '';
  resetReview(model);
  model.revisions = model.revisionsByYear.get(model.year) || [];
  refresh(model);
});
window.addEventListener('hashchange', () => {
  render();
  byId('content').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

for (const control of document.querySelectorAll('[data-close]')) {
  control.addEventListener('click', () => byId(control.dataset.close).close());
}

byId('workspace-info').addEventListener('click', () => {
  const model = workspace();
  const checkbox = node('input', { type: 'checkbox', checked: model.ai && state.configured, disabled: !state.configured });
  checkbox.addEventListener('change', () => {
    model.ai = checkbox.checked;
    invalidateStory(model);
    refresh(model);
  });
  const persona = node('select', { 'aria-label': 'Review persona', disabled: model.id !== 'custom' },
    ['personal', 'team'].map(value => node('option', { value, selected: model.persona === value }, value === 'team' ? 'Team review' : 'Personal review')));
  persona.addEventListener('change', () => { model.persona = persona.value; invalidateStory(model); refresh(model); });
  byId('workspace-settings').replaceChildren(
    node('label', { class: 'check-row' }, checkbox, 'Use Gemini analysis'),
    node('p', { class: 'field-hint' }, state.configured
      ? 'In Gemini mode, private review and Q&A can send selected records, including those marked private, to Gemini. Story requests use only the privacy-filtered records.'
      : 'Set GEMINI_API_KEY on the server to enable Gemini. Local mode can import data, compute findings, and build a story.'),
    node('label', { class: 'field-label' }, 'Review type', persona));
  byId('workspace-dialog').showModal();
});

function displayFiles() {
  byId('selected-files').textContent = files.length ? files.map(file => file.name).join(', ') : '';
}

byId('files').addEventListener('change', event => { files = Array.from(event.target.files); displayFiles(); });
const dropzone = byId('dropzone');
dropzone.addEventListener('dragover', event => { event.preventDefault(); dropzone.classList.add('dragging'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragging'));
dropzone.addEventListener('drop', event => {
  event.preventDefault();
  dropzone.classList.remove('dragging');
  files = Array.from(event.dataTransfer.files);
  displayFiles();
});

byId('add-form').addEventListener('submit', async event => {
  event.preventDefault();
  const input = byId('paste').value.trim();
  const useGemini = state.configured && byId('import-gemini').checked;
  const errorBox = byId('add-error');
  const submit = byId('import-button');
  errorBox.hidden = true;
  submit.disabled = true;
  try {
    if (!files.length && !input) throw new Error('Choose a file or paste some notes.');
    if (files.length + Number(Boolean(input)) > 8) throw new Error('Import at most eight files or pasted sources at a time.');
    if (files.some(file => file.size > 750 * 1024)) throw new Error('Each file must be 750 KB or less.');
    const sources = await Promise.all(files.map(async file => ({
      name: file.name, content: new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
    })));
    if (input) sources.push({ name: 'Pasted notes.txt', content: input });
    const batch = await api('ingest', { files: sources });
    const problems = batch.errors.map(item => item.name + ': ' + item.message).join(' ');
    if (!batch.records.length) throw new Error(problems || 'No records were imported.');
    const model = workspace('custom');
    if (model.records.length + batch.records.length > state.limit) throw new Error('The workspace can hold at most ' + state.limit + ' records.');
    model.ai = useGemini;
    model.records.push(...batch.records.map(record => ({ ...record, privateLocked: record.private })));
    const available = years(model.records);
    model.year ??= available[0] || null;
    // Appending evidence preserves saved refinements and the selected year.
    model.review = null;
    invalidateStory(model);
    state.active = 'custom';
    files = [];
    byId('add-form').reset();
    displayFiles();
    byId('add-dialog').close();
    go('sources');
    notify(batch.records.length + (batch.records.length === 1 ? ' record imported. ' : ' records imported. ') + problems, problems ? 'error' : 'success');
    refresh(model);
  } catch (error) {
    errorBox.textContent = error instanceof TypeError ? 'Unable to read the files as UTF-8 text.' : error.message;
    errorBox.hidden = false;
  } finally { submit.disabled = false; }
});

byId('revision-form').addEventListener('submit', async event => {
  event.preventDefault();
  if (!revisionTarget) return;
  const model = workspace();
  const note = byId('revision').value.trim();
  if (!note) { byId('revision').focus(); return; }
  model.revisions.push({ note, title: revisionTarget.title, ids: revisionTarget.ids, share: byId('revision-share').checked });
  model.revisions = model.revisions.slice(-12);
  invalidateStory(model);
  byId('revision-dialog').close();
  const updated = await refresh(model, true);
  if (workspace() === model) notify(updated ? 'Refinement saved. Findings and the year-ahead plan were updated.' :
    'Refinement saved. Refresh findings to update the review and plan.', updated ? 'success' : 'error');
});

render();
try {
  const config = await api('config');
  state.configured = config.geminiConfigured;
  state.limit = config.maxRecords;
} catch (error) { notify(error.message, 'error'); }
await switchSpace(state.active);
