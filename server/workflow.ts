import { RequestError } from './errors.ts';
import { availableYears, chooseContext, relevant, scope, summarize } from './evidence.ts';
import { Gemini, enumString, list, shape, string } from './gemini.ts';
import { localAnswer, localReview, localStory } from './local.ts';
import { parseDate, privateMarker } from './parse.ts';
import { privacyTerms, publicEvidence } from './privacy.ts';
import { clean, MAX_RECORDS, object } from './types.ts';
import type { Action, Answer, Engine, Finding, RecordItem, Review, ReviewInput, Revision, SourceType, Story } from './types.ts';

const kinds = ['Pattern', 'Turning point', 'Blind spot'] as const;
const confidenceLevels = ['Strong', 'Moderate', 'Thin'] as const;
const quarters = ['Q1', 'Q2', 'Q3', 'Q4'] as const;
const sources: SourceType[] = ['journal', 'calendar', 'spreadsheet', 'project', 'notes'];
const withIds = { ids: list(string) };
const schemas = {
  review: shape({
    findings: list(shape({ kind: enumString(...kinds), title: string, text: string, limitation: string, confidence: enumString(...confidenceLevels), ...withIds })),
    actions: list(shape({ period: enumString(...quarters), title: string, step: string, measure: string, ...withIds })),
  }),
  ask: shape({ text: string, limitation: string, ...withIds }),
  story: shape({ title: string, sections: list(shape({ text: string, ...withIds })) }),
};

function recordIds(value: unknown, allowed: Set<string>, max = 10): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === 'string' && allowed.has(id)))].slice(0, max) : [];
}

function verifiedIds(value: unknown, allowed: Set<string>): string[] {
  return Array.isArray(value) && value.every(id => typeof id === 'string' && allowed.has(id)) ? recordIds(value, allowed) : [];
}

export function readInput(value: unknown): ReviewInput {
  const input = object(value);
  if (!Array.isArray(input.records) || input.records.length > MAX_RECORDS) throw new RequestError('Send a list with at most ' + MAX_RECORDS + ' evidence records.');
  const seen = new Set<string>();
  const records = input.records.map((item): RecordItem => {
    const data = object(item);
    const id = clean(data.id, 60);
    const text = clean(data.text);
    if (!/^[\w-]+$/.test(id) || seen.has(id) || !text) throw new RequestError('Every record must have a unique ID and text.');
    seen.add(id);
    const energy = typeof data.energy === 'number' && data.energy >= 1 && data.energy <= 5 ? data.energy : null;
    const amount = typeof data.amount === 'number' && Number.isFinite(data.amount) ? data.amount : null;
    const sourceType = sources.find(source => source === data.sourceType) || 'notes';
    return {
      id, text, energy, amount, sourceType,
      source: clean(data.source, 120) || 'Source', location: clean(data.location, 70),
      currency: clean(data.currency, 12), date: parseDate(data.date),
      tags: Array.isArray(data.tags) ? data.tags.slice(0, 12).map(tag => clean(tag, 80)).filter(Boolean) : [],
      private: data.private === true || privateMarker.test(text) || (typeof data.text === 'string' && data.text.length > text.length && privateMarker.test(data.text)),
    };
  });
  const years = availableYears(records);
  const requested = typeof input.year === 'number' && years.includes(input.year) ? input.year : null;
  const year = requested || years[0] || null;
  const ids = new Set(scope(records, year).map(record => record.id));
  const revisions: Revision[] = Array.isArray(input.revisions) ? input.revisions.slice(-12).flatMap(item => {
    const revision = object(item);
    const note = clean(revision.note, 850);
    const refs = recordIds(revision.ids, ids);
    return note && refs.length ? [{ note, ids: refs, title: clean(revision.title, 130) || 'your findings', share: revision.share === true }] : [];
  }) : [];
  return { records, year, revisions, ai: input.ai === true, persona: input.persona === 'team' ? 'team' : 'personal' };
}

function readReview(value: unknown, allowed: Set<string>): Review | null {
  const output = object(value);
  const findings = Array.isArray(output.findings) ? output.findings.slice(0, 5).flatMap((item, index): Finding[] => {
    const data = object(item);
    const ids = verifiedIds(data.ids, allowed);
    const kind = kinds.find(kind => kind === data.kind);
    const confidence = confidenceLevels.find(level => level === data.confidence);
    const title = clean(data.title, 120), text = clean(data.text, 900), limitation = clean(data.limitation, 430);
    if (!kind || !confidence || !ids.length || !title || !text || !limitation) return [];
    return [{ id: 'finding-' + (index + 1), kind, confidence: ids.length === 1 ? 'Thin' : confidence, title, text, limitation, ids }];
  }) : [];
  const actions = Array.isArray(output.actions) ? output.actions.slice(0, 4).flatMap((item): Action[] => {
    const data = object(item);
    const ids = verifiedIds(data.ids, allowed);
    const period = quarters.find(period => period === data.period);
    const title = clean(data.title, 120), step = clean(data.step, 650), measure = clean(data.measure, 430);
    return period && title && step && measure && ids.length ? [{ period, title, step, measure, ids }] : [];
  }) : [];
  return findings.length && actions.length ? { findings, actions } : null;
}

function concise(record: RecordItem, publicOnly = false) {
  const base = { id: record.id, date: record.date || undefined, text: record.text.slice(0, 760) };
  return publicOnly ? base : {
    ...base, type: record.sourceType,
    tags: record.tags.length ? record.tags : undefined,
    energy: record.energy ?? undefined, amount: record.amount ?? undefined, currency: record.currency || undefined,
  };
}

function coverage(metrics: ReturnType<typeof summarize>) {
  return { ...metrics, months: metrics.months.map(({ ids, ...month }) => month) };
}

function readStory(value: unknown, allowed: Set<string>): Story | null {
  const result = object(value);
  const title = clean(result.title, 120);
  if (!title || !Array.isArray(result.sections) || result.sections.length > 4) return null;
  const sections = result.sections.flatMap(item => {
    const section = object(item);
    const ids = verifiedIds(section.ids, allowed);
    const text = clean(section.text, 900);
    return text && ids.length ? [{ text, ids }] : [];
  });
  return sections.length && sections.length === result.sections.length ? { title, sections } : null;
}

export class Workflow {
  readonly gemini: Gemini;

  constructor(gemini = new Gemini()) { this.gemini = gemini; }

  async review(input: ReviewInput) {
    const { year, persona, revisions } = input;
    const records = scope(input.records, year);
    const metrics = summarize(input.records, year);
    let engine: Engine = 'local';
    let review: Review | null = null;
    if (input.ai && this.gemini.available && records.length) {
      const latest = revisions.at(-1);
      const focus = latest ? relevant(records, latest.note, latest.ids) : [];
      const context = chooseContext(records, focus);
      const output = await this.gemini.generate('review', { year, persona, coverage: coverage(metrics), records: context.map(record => concise(record)), revisions }, schemas.review);
      review = readReview(output, new Set(context.map(record => record.id)));
      if (review) engine = 'gemini';
    }
    review ??= localReview(records, metrics, revisions);
    return { ...review, metrics, years: availableYears(input.records), engine, revisionCount: revisions.length };
  }

  async ask(input: ReviewInput, body: Record<string, unknown>) {
    const question = clean(body.question, 950);
    if (!question) throw new RequestError('Enter a question first.');
    const records = scope(input.records, input.year);
    const metrics = summarize(input.records, input.year);
    const selected = recordIds(body.focus, new Set(records.map(record => record.id)));
    const history = Array.isArray(body.history) ? body.history.slice(-4).map(item => {
      const entry = object(item);
      return { question: clean(entry.question, 500), answer: clean(entry.answer, 450) };
    }) : [];
    if (input.ai && this.gemini.available && records.length) {
      const query = [history.at(-1)?.question, question].filter(Boolean).join(' ');
      const context = chooseContext(records, relevant(records, query, selected));
      const result = object(await this.gemini.generate('ask', {
        persona: input.persona, year: input.year, coverage: coverage(metrics), question, history,
        records: context.map(record => concise(record)), revisions: input.revisions, focus: selected,
      }, schemas.ask));
      const ids = verifiedIds(result.ids, new Set(context.map(record => record.id)));
      const text = clean(result.text, 2400), limitation = clean(result.limitation, 500);
      if (text && limitation && (ids.length || (Array.isArray(result.ids) && result.ids.length === 0 && /\b(cannot|insufficient|inconclusive|not enough|too little|can't|do not have)\b/i.test(text)))) {
        return { text, limitation, ids, engine: 'gemini' as const };
      }
    }
    const answer: Answer = localAnswer(records, metrics, question, selected);
    return { ...answer, engine: 'local' as const };
  }

  async story(input: ReviewInput, terms: unknown) {
    // Build the privacy policy against every imported record before applying the year filter.
    const scoped = scope(input.records, input.year);
    const active = new Set(scoped.map(record => record.id));
    const publicData = publicEvidence(input.records, privacyTerms(terms), input.revisions);
    const records = publicData.records.filter(record => active.has(record.id));
    const excluded = scoped.length - records.length;
    const focus = [...new Set([...publicData.hints].reverse().flatMap(hint => hint.ids))];
    if (!records.length) return { story: null, verified: false, excluded, publicCount: 0, engine: 'local' as const };
    let story: Story | null = null;
    let engine: Engine = 'local';
    if (input.ai && this.gemini.available) {
      const context = chooseContext(records, relevant(records, '', focus), 54);
      const proposal = await this.gemini.generate('story', {
        year: input.year, persona: input.persona, records: context.map(record => concise(record, true)),
        revisions: publicData.hints,
      }, schemas.story);
      const candidate = readStory(proposal, new Set(context.map(record => record.id)));
      if (candidate && publicData.verify(candidate)) {
        story = candidate;
        engine = 'gemini';
      }
    }
    if (!story) {
      const draft = localStory(records, input.year, focus);
      const cue = publicData.hints.at(-1);
      if (cue?.note) draft.sections.unshift({ text: 'One interpretation I’m carrying forward: “' + cue.note + '”', ids: cue.ids });
      if (publicData.verify(draft)) story = draft;
    }
    return { story, verified: Boolean(story), excluded, publicCount: records.length, engine };
  }
}
