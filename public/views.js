import { button, chip, dateLabel, empty, icon, link, node, sourceStyle } from './ui.js';

const months = Array.from({ length: 12 }, (_, index) => ({
  month: index + 1, label: new Date(2026, index, 1).toLocaleString('en', { month: 'long' }),
}));
const count = (value, unit) => value + ' ' + unit + (value === 1 ? '' : 's');
const pageHeading = (eyebrow, title, subtitle, action) => node('header', { class: 'page-heading' },
  node('div', {}, node('p', { class: 'eyebrow' }, eyebrow), node('h1', {}, title), node('p', { class: 'lede' }, subtitle)), action);
const sectionHeading = (title, detail, action) => node('div', { class: 'section-heading' },
  node('div', {}, node('h2', {}, title), detail && node('p', {}, detail)), action);
const sourceIcon = (type) => {
  const [glyph, color] = sourceStyle(type);
  return node('span', { class: 'round-icon ' + color }, icon(glyph));
};

function groups(records) {
  const values = new Map();
  for (const record of records) {
    const key = record.id.slice(0, record.id.lastIndexOf('-'));
    const current = values.get(key) || { name: record.source, type: record.sourceType, records: [] };
    current.records.push(record);
    values.set(key, current);
  }
  return [...values.values()];
}

function sorted(records) {
  return [...records].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

function citations(ids, available, show, maximum = 4) {
  const citations = ids.flatMap((id, index) => {
    const record = available.get(id);
    if (!record) return [];
    const label = record.source + ' · ' + dateLabel(record.date);
    return [node('button', { class: 'citation', type: 'button', title: label, 'aria-label': 'View evidence ' + (index + 1) + ', ' + label, onclick: () => show(id) },
      icon('file', 13), label)];
  });
  return citations.length ? node('div', { class: 'citations' }, citations.slice(0, maximum),
    citations.length > maximum && node('details', { class: 'more-citations' }, node('summary', {}, '+' + (citations.length - maximum) + ' more'), node('div', {}, citations.slice(maximum)))) : null;
}

function noRecords(actions) {
  return empty('Bring your year into focus', 'Add a journal, calendar, spreadsheet, or project log to build your review.',
    button('Add sources', { style: 'primary', icon: 'plus', onClick: actions.add }));
}

function busy(text) {
  return node('div', { class: 'loading', role: 'status' }, node('span', { class: 'spinner', 'aria-hidden': 'true' }), text);
}

function stats(metrics, findingCount) {
  const months = metrics.months.filter(month => month.count).length;
  return node('div', { class: 'stats' },
    [
      ['layers', 'lavender', metrics.sources, 'Sources', 'Files and pasted notes'],
      ['file', 'blue', metrics.total, 'Evidence records', 'Traceable to original entries'],
      ['calendar', 'mint', metrics.year ? months + '/12' : '—', 'Months covered', metrics.year ? 'Dated records in this year' : 'No dated records'],
      ['sparkle', 'sun', findingCount ?? '—', 'Key insights', 'Patterns, shifts, and blind spots'],
    ].map(([glyph, color, value, label, extra]) => node('article', { class: 'card stat' },
      node('span', { class: 'round-icon ' + color }, icon(glyph, 18)),
      node('span', { class: 'stat-number' }, value), node('h2', {}, label), node('p', {}, extra))));
}

function monthlyTable(months) {
  const details = node('details', { class: 'month-table' }, node('summary', {}, 'View monthly counts and energy'));
  details.addEventListener('toggle', () => {
    details.append(node('table', {},
      node('caption', {}, 'Monthly evidence and average energy out of 5'),
      node('thead', {}, node('tr', {}, ['Month', 'Records', 'Ratings', 'Energy'].map(label => node('th', { scope: 'col' }, label)))),
      node('tbody', {}, months.map(month => node('tr', {},
        node('th', { scope: 'row' }, month.label), node('td', {}, month.count),
        node('td', {}, month.ratings), node('td', {}, month.energy ?? 'None'))))));
  }, { once: true });
  return details;
}

function timeline(metrics, actions) {
  const max = Math.max(4, ...metrics.months.map(month => month.count));
  const step = Math.max(1, Math.ceil(max / 4));
  const covered = metrics.months.filter(month => month.count).length;
  const high = Math.max(...metrics.months.map(month => month.count));
  const marks = [4, 3, 2, 1, 0].map(level => node('div', { class: 'gridline' }, node('span', {}, level * step)));
  const bars = metrics.months.map(month => {
    const control = node('button', {
      class: 'bar-control' + (month.count === high && high > 0 ? ' high' : ''),
      title: month.label + ' · ' + count(month.count, 'record'), type: 'button',
      'aria-label': month.label + ', ' + count(month.count, 'record') + '. View records.',
      onclick: () => actions.month(month.month),
    }, node('span', { class: 'bar-fill' }));
    control.style.setProperty('--bar-height', (100 * month.count / (step * 4)) + '%');
    return node('div', { class: 'bar-column' }, control, node('span', { class: 'month-label' }, month.label.slice(0, 3)));
  });
  return node('section', { class: 'card timeline' },
    sectionHeading('Evidence timeline', 'How much you recorded each month',
      chip('By month', 'neutral', 'chart')),
    node('div', { class: 'chart' }, marks, node('div', { class: 'bars' }, bars)),
    node('div', { class: 'chart-footer' }, node('span', { class: 'legend-square' }), 'Records imported',
      node('span', { class: 'coverage-label' }, metrics.year ? count(covered, 'month') + ' of evidence' : 'No dated evidence')),
    metrics.year && monthlyTable(metrics.months));
}

function sourceSummary(records) {
  return node('section', { class: 'card source-summary' },
    sectionHeading('Your sources', 'The records behind this review'),
    node('div', { class: 'source-summary-list' }, groups(records).slice(0, 4).map(group => node('div', { class: 'source-summary-row' },
      sourceIcon(group.type),
      node('div', { class: 'source-label' }, node('strong', {}, group.name), node('span', {}, count(group.records.length, 'record'))),
      node('span', { class: 'source-check', title: 'Imported' }, icon('check', 14))))),
    link('Manage sources', 'sources'));
}

function findingCard(finding, model, actions, compact = false) {
  const tone = finding.kind === 'Pattern' ? 'lavender' : finding.kind === 'Turning point' ? 'mint' : 'sun';
  const glyph = finding.kind === 'Pattern' ? 'chart' : finding.kind === 'Turning point' ? 'bolt' : 'target';
  return node('article', { class: 'card finding' + (compact ? ' compact' : '') },
    node('div', { class: 'finding-top' }, chip(finding.kind, tone, glyph),
      chip(finding.confidence + ' evidence', 'neutral')),
    node(compact ? 'h3' : 'h2', {}, finding.title),
    node('p', { class: 'finding-text' }, finding.text),
    citations(finding.ids, model.byId, actions.evidence, compact ? 1 : 4),
    !compact && node('p', { class: 'limitation' }, icon('info', 16), finding.limitation),
    !compact && node('div', { class: 'finding-actions' },
      button('Challenge finding', { icon: 'pencil', style: 'quiet', onClick: () => actions.revise(finding), disabled: model.reviewing }),
      button('Ask about this', { icon: 'message', style: 'quiet', onClick: () => actions.askAbout(finding) })));
}

export function overview(model, actions) {
  const review = model.review;
  const year = review?.metrics.year || model.year;
  const sample = model.id !== 'custom';
  return node('div', { class: 'page overview-page' },
    pageHeading('Year in review', 'Your year, in perspective.',
      sample ? 'Explore what changed, what mattered, and what your records can tell you.' : 'Explore patterns, revisit turning points, and decide what to carry forward.',
      button('Add sources', { style: 'primary', icon: 'plus', onClick: actions.add })),
    node('section', { class: 'hero' },
      node('div', { class: 'hero-art', 'aria-hidden': 'true' }, node('div', { class: 'orbit orbit-one' }), node('div', { class: 'orbit orbit-two' }),
        node('div', { class: 'orbit orbit-three' }), node('i', { class: 'star star-one' }), node('i', { class: 'star star-two' }), node('i', { class: 'star star-three' })),
      node('div', { class: 'hero-content' },
        node('span', { class: 'hero-label' }, icon('sparkle', 16), sample ? (model.persona === 'team' ? 'TEAM REVIEW' : 'PERSONAL REVIEW') : 'YOUR REVIEW'),
        node('h2', {}, year ? 'A closer look at ' + year : 'A closer look at your year'),
        node('p', {}, sample ? 'Follow the evidence from everyday entries to the moments that shaped the year.' : 'Connect your records and explore what they reveal about the year.'),
        node('div', { class: 'hero-actions' },
          model.records.length ? node('a', { class: 'button hero-primary', href: '#insights' }, 'Explore insights', icon('arrow-right', 17))
            : button('Add sources', { style: 'hero-primary', onClick: actions.add, icon: 'plus' }),
          model.records.length && node('a', { class: 'button hero-secondary', href: '#ask' }, 'Ask a question')))),
    review ? [
      stats(review.metrics, review.findings.length),
      node('div', { class: 'overview-grid' }, timeline(review.metrics, actions), sourceSummary(model.records)),
      sectionHeading('What stands out', 'A few conclusions to examine and refine.', link('View all insights', 'insights')),
      node('div', { class: 'findings-grid' }, review.findings.slice(0, 3).map(item => findingCard(item, model, actions, true))),
    ] : model.reviewing || model.loading ? busy('Reading your evidence…') : (model.records.length ?
      empty('Your review is ready to run', 'Generate findings and a plan from the records in this workspace.', button('Run review', { style: 'primary', onClick: actions.refresh })) : noRecords(actions)));
}

function recordRow(record, actions) {
  const privacyLabel = () => (record.private ? 'Private' : 'Mark private') + ' · ' + record.source + ' ' + record.location;
  return node('article', { class: 'record-row' },
    sourceIcon(record.sourceType),
    node('div', { class: 'record-main' },
      node('button', { class: 'record-link', type: 'button', onclick: () => actions.evidence(record.id) }, record.text.replace(/\s+/g, ' ').slice(0, 156)),
      node('p', {}, dateLabel(record.date), ' · ', record.source, ' · ', record.location)),
    button(record.private ? 'Private' : 'Mark private', { icon: 'lock', style: record.private ? 'privacy private' : 'privacy',
      disabled: record.privateLocked, title: record.privateLocked ? 'Marked private in the original source' : undefined,
      onClick: event => {
        const updated = actions.privacy(record.id);
        if (!updated) return;
        const control = event.currentTarget;
        control.setAttribute('aria-pressed', String(updated.private));
        control.setAttribute('aria-label', privacyLabel());
        control.classList.toggle('private', updated.private);
        control.replaceChildren(icon('lock', 16), updated.private ? 'Private' : 'Mark private');
      }, 'aria-pressed': String(record.private), 'aria-label': privacyLabel() }));
}

export function sourcesView(model, actions) {
  const heading = pageHeading('Evidence library', 'Sources', 'Trace findings to the original records and mark what should stay private.',
    button('Add sources', { icon: 'plus', style: 'primary', onClick: actions.add }));
  if (!model.records.length) return node('div', { class: 'page' }, heading, noRecords(actions));
  const records = sorted(model.records);
  const sourceOptions = [...new Set(records.map(record => record.source))];
  const select = node('select', { 'aria-label': 'Filter by source' }, node('option', { value: '' }, 'All sources'),
    sourceOptions.map(source => node('option', { value: source, selected: model.sourceFilter === source }, source)));
  const month = node('select', { 'aria-label': 'Filter by month' },
    node('option', { value: '' }, 'All months'), months.map(item => node('option', {
      value: item.month, selected: Number(model.monthFilter) === item.month,
    }, item.label)));
  const search = node('input', { type: 'search', placeholder: 'Search records', 'aria-label': 'Search records', value: model.search });
  const list = node('div', { class: 'record-list' });
  const summary = node('p', { class: 'field-hint', role: 'status' });
  let visibleLimit = 35;
  function renderRecords() {
    const query = search.value.trim().toLowerCase();
    const chosenMonth = Number(month.value);
    const filtered = records.filter(record => (!select.value || record.source === select.value) &&
      (!chosenMonth || Number(record.date.slice(5, 7)) === chosenMonth && (!model.year || Number(record.date.slice(0, 4)) === model.year)) &&
      (!query || [record.text, record.source, record.date, ...record.tags].join(' ').toLowerCase().includes(query)));
    const shown = filtered.slice(0, visibleLimit);
    summary.textContent = (shown.length < filtered.length ? shown.length + ' of ' : '') + count(filtered.length, 'record');
    list.replaceChildren(...shown.map(record => recordRow(record, actions)));
    if (!shown.length) list.append(node('p', { class: 'list-empty' }, 'No records match these filters.'));
    if (shown.length < filtered.length) list.append(node('div', { class: 'more-row' },
      button('Show more records', { onClick: () => {
        visibleLimit += 35;
        renderRecords();
        list.querySelectorAll('.record-link')[shown.length]?.focus();
      } })));
  }
  function update() {
    model.sourceFilter = select.value;
    model.monthFilter = month.value;
    model.search = search.value;
    visibleLimit = 35;
    renderRecords();
  }
  select.addEventListener('change', update);
  month.addEventListener('change', update);
  search.addEventListener('input', update);
  renderRecords();
  return node('div', { class: 'page' }, heading,
    node('div', { class: 'source-tiles' }, groups(records).map(group => node('button', { class: 'card source-tile', type: 'button', onclick: () => { select.value = group.name; update(); select.focus(); } },
      sourceIcon(group.type), node('span', { class: 'source-label' }, node('strong', {}, group.name), node('span', {}, count(group.records.length, 'record'))), icon('arrow-right', 16)))),
    node('section', { class: 'card record-panel' },
      sectionHeading('Evidence records', '', summary),
      node('div', { class: 'filters' }, node('label', { class: 'search-control' }, icon('search', 17), search), select, month),
      list));
}

export function insightsView(model, actions) {
  const heading = pageHeading('Findings', 'What the year revealed', 'Examine the evidence behind each conclusion and add context the records missed.',
    button('Refresh findings', { icon: 'refresh', onClick: actions.refresh, disabled: model.reviewing || !model.records.length }));
  const review = model.review;
  const gap = review?.metrics.months.filter(item => item.count === 0 || item.count === 1);
  return node('div', { class: 'page' }, heading,
    model.reviewing && busy('Building findings and actions…'),
    review && node('div', { class: 'evidence-note' }, node('span', { class: 'round-icon lavender' }, icon('info')),
      node('div', {}, node('strong', {}, 'Evidence coverage'), node('p', {},
        !review.metrics.year ? 'These records are undated. A month-by-month comparison needs dates.'
          : gap.length ? gap.map(month => month.label + (month.count ? ' (1)' : ' (0)')).join(', ') + '. Low coverage limits what we can conclude about these months.'
            : 'Every month has at least two records. The findings reflect what was recorded.')),
      review.revisionCount > 0 && chip(count(review.revisionCount, 'refinement'), 'lavender')),
    review?.findings.length ? node('div', { class: 'insight-stack' }, review.findings.map(item => findingCard(item, model, actions)))
      : !model.records.length ? noRecords(actions) : null);
}

export function askView(model, actions) {
  const prompts = model.persona === 'team' ? [
    'Which months drained the team most, and why?', 'What changed after we started the interrupt shield?', 'Where is our evidence thin?',
  ] : [
    'Which months drained me most, and why?', 'What changed after I protected focus time?', 'Where is my evidence thin?',
  ];
  const form = node('form', { class: 'ask-form' });
  const input = node('textarea', { rows: 2, maxlength: 950, required: true, placeholder: 'Ask about a pattern, a decision, or a moment…', 'aria-label': 'Ask about your year' }, model.askDraft);
  const submit = node('button', { type: 'submit', class: 'button primary', disabled: model.asking }, icon('arrow-up', 16), 'Send');
  input.addEventListener('input', () => { model.askDraft = input.value; });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) form.requestSubmit();
  });
  form.addEventListener('submit', event => { event.preventDefault(); actions.ask(input.value); });
  form.append(input, submit);
  return node('div', { class: 'page' },
    pageHeading('Explore your evidence', 'Ask Yearfold', 'Ask a follow-up about something that changed, an unlikely pattern, or a gap in your records.'),
    model.records.length ? node('section', { class: 'card chat' },
      node('div', { class: 'chat-log', 'aria-live': 'polite' },
        model.chats.length ? model.chats.map(turn => node('div', { class: 'chat-turn' },
          node('p', { class: 'chat-question' }, turn.question),
          turn.answer ? node('div', { class: 'chat-answer' },
            node('div', { class: 'chat-name' }, icon('sparkle', 17), 'Yearfold', chip(turn.answer.engine === 'gemini' ? 'Gemini' : 'Local analysis', 'neutral')),
            node('p', { class: 'answer-copy' }, turn.answer.text),
            node('p', { class: 'limitation' }, icon('info', 16), turn.answer.limitation),
            citations(turn.answer.ids, model.byId, actions.evidence),
            turn.answer.ids.length && button('Use this to refine the review', { icon: 'pencil', style: 'quiet', onClick: () => actions.revise({ title: 'the answer to your question', ids: turn.answer.ids }) }))
            : turn.error ? node('p', { class: 'form-warning' }, turn.error) : busy('Checking the evidence…')))
          : node('div', { class: 'chat-intro' }, node('span', { class: 'round-icon lavender' }, icon('sparkle', 23)),
            node('h2', {}, 'What are you curious about?'), node('div', { class: 'prompts' }, prompts.map(prompt =>
              button(prompt, { onClick: () => { input.value = prompt; model.askDraft = prompt; input.focus(); }, icon: 'arrow-up-right' }))))),
      model.askFocus.length > 0 && node('div', { class: 'context-strip' },
        chip(count(model.askFocus.length, 'focused record'), 'lavender'), button('Clear focus', { style: 'quiet', onClick: actions.clearFocus })),
      form) : noRecords(actions));
}

export function planView(model, actions) {
  const year = model.review?.metrics.year;
  const review = model.review;
  return node('div', { class: 'page' },
    pageHeading('Turn reflection into action', 'Your plan for ' + (year ? year + 1 : 'the year ahead'), 'Small experiments based on what your records and refinements support.', link('Revisit the findings', 'insights')),
    model.reviewing && busy('Updating your plan…'),
    review?.revisionCount > 0 && node('div', { class: 'evidence-note' }, icon('check'), node('div', {}, node('strong', {}, 'Refinements are included'), node('p', {}, 'This plan incorporates ' + count(review.revisionCount, 'saved refinement') + '.'))),
    review?.actions.length ? node('div', { class: 'plan-grid' }, review.actions.map(action => node('article', { class: 'card plan-card' },
      chip(action.period, 'lavender', 'flag'),
      node('h2', {}, action.title), node('p', {}, action.step),
      node('div', { class: 'measure' }, icon('target'), node('div', {}, node('strong', {}, 'How to measure it'), node('p', {}, action.measure))),
      citations(action.ids, model.byId, actions.evidence, 3)))) : !model.records.length ? noRecords(actions) : null);
}

export function storyView(model, actions) {
  const story = model.story;
  const renderPreview = () => model.storing ? busy('Preparing a privacy-checked preview…') :
    story?.verified && story.story ? node('article', { class: 'story-paper' },
      chip('Privacy check passed', 'mint', 'shield'), node('h2', {}, story.story.title), story.story.sections.map(section => node('p', {}, section.text)),
      node('footer', {}, count(story.excluded, 'record') + ' excluded · ' + count(story.publicCount, 'eligible record'))) :
      story ? empty('No story could be verified', 'Check that at least one record can be shared and review the private terms.')
        : empty('Preview your story here', 'Build a preview to check the wording before you copy or download it.');
  const preview = node('div', { class: 'story-preview' }, renderPreview());
  const copy = button('Copy', { icon: 'copy', onClick: () => actions.exportStory(false), disabled: !story?.verified });
  const download = button('Download', { icon: 'download', onClick: () => actions.exportStory(true), disabled: !story?.verified });
  const terms = node('textarea', { id: 'terms', rows: 4, maxlength: 1600, disabled: model.storing, placeholder: 'e.g. Project Juniper, a client name, an email address' }, model.terms);
  terms.addEventListener('input', () => {
    model.terms = terms.value;
    actions.invalidateStory();
    copy.disabled = true;
    download.disabled = true;
    if (story || model.storing) preview.replaceChildren(empty('Preview needs an update', 'Build a new preview after editing the privacy terms.'));
  });
  return node('div', { class: 'page' },
    pageHeading('Export', 'Your shareable story', 'Create a year-in-review narrative from the records you can share.'),
    model.records.length ? node('div', { class: 'story-grid' },
      node('section', { class: 'card privacy-panel' },
        sectionHeading('Privacy settings', 'Your full review stays separate from this preview.'),
        node('div', { class: 'privacy-count' }, icon('lock'), node('span', {}, count(model.records.filter(record => record.private).length, 'private record')), link('Review records', 'sources')),
        node('label', { class: 'field-label', for: 'terms' }, 'Private words, names, and topics'),
        terms, node('p', { class: 'field-hint' }, 'Separate terms with commas or new lines. Matching records are excluded. Passages with common email, phone, and currency formats are removed.'),
        button(model.storing ? 'Building preview…' : 'Build story preview', { icon: 'sparkle', style: 'primary', onClick: actions.story, disabled: model.storing })),
      node('section', { class: 'card story-panel' }, sectionHeading('Story preview', '', node('div', { class: 'inline-actions' }, copy, download)), preview))
      : noRecords(actions));
}
