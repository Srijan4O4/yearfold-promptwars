export function createWorkspace(id) {
  return {
    id, persona: id === 'team' ? 'team' : 'personal', records: [], byId: new Map(), years: [],
    year: null, ai: id !== 'custom', cacheScope: globalThis.crypto?.randomUUID?.(),
    loading: false, reviewing: false, storing: false, asking: false, loaded: id === 'custom',
    revisions: [], review: null, chats: [], story: null, askDraft: '', askFocus: [], terms: '',
    monthFilter: '', sourceFilter: '', search: '', reviewToken: 0, storyToken: 0, chatToken: 0, revisionsByYear: new Map(),
  };
}

export function appendRecords(model, records) {
  const years = new Set(model.years);
  for (const source of records) {
    const record = { ...source, privateLocked: source.private };
    model.records.push(record);
    model.byId.set(record.id, record);
    if (record.date) years.add(Number(record.date.slice(0, 4)));
  }
  model.years = [...years].sort((a, b) => b - a);
  model.year ??= model.years[0] || null;
}

export function payload(model, configured) {
  const evidence = model.id === 'custom' ? { records: model.records } : {
    sample: model.id,
    privateIds: model.records.filter(record => record.private && !record.privateLocked).map(record => record.id),
  };
  return {
    ...evidence, persona: model.persona, year: model.year, revisions: model.revisions,
    ai: model.ai && configured, cacheScope: model.cacheScope,
  };
}

export function invalidateStory(model) {
  model.storyToken++;
  model.storing = false;
  model.story = null;
}

export function selectYear(model, year) {
  model.revisionsByYear.set(model.year, model.revisions);
  model.year = year;
  model.monthFilter = '';
  model.reviewToken++;
  model.review = null;
  model.reviewing = false;
  model.chatToken++;
  model.chats = [];
  model.askDraft = '';
  model.asking = false;
  model.askFocus = [];
  model.revisions = model.revisionsByYear.get(year) || [];
  invalidateStory(model);
}
