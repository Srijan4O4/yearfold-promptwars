import { RequestError } from './errors.ts';
import { privateMarker } from './parse.ts';
import type { RecordItem, Revision, Story } from './types.ts';

const currencyCode = '(?:USD|INR|EUR|GBP|CAD|AUD)';
const amount = '[+-]?\\d+(?:[,\\s]\\d{2,3})*(?:\\.\\d+)?';
const email = /\b[\w.!#$%&'*+/=?^_{}|~-]+@[\p{L}\d.-]+\.[\p{L}]{2,}\b/giu;
const numericIdentifiers = [
  /(?<![\d-])(?:\+\d{1,3}[.\s-]?)?(?:\(\d{2,4}\)|\d{2,4})[.\s-]\d{3,4}[.\s-]\d{3,4}\b/g,
  /(?<![\d-])\+?\d{10,15}\b/g,
  new RegExp('(?:\\b' + currencyCode + '[\\s]*|\\bRs\\.?[\\s]*|[$₹€£]\\s*|\\bAmount:\\s*)' + amount + '(?![\\p{L}\\d])|(?<![\\p{L}\\d])' + amount + '\\s*' + currencyCode + '\\b', 'giu'),
];
const marker = '⟦redacted⟧';
const markerPattern = /⟦\s*redacted\s*⟧/iu;
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

function normalized(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/\p{Cf}/gu, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function privacyTerms(value: unknown): string[] {
  if (value == null) return [];
  if (typeof value !== 'string' || value.length > 1600) throw new RequestError('Enter private terms as text up to 1,600 characters.');
  return [...new Set(value.split(/[,;\n]/).map(normalized).filter(Boolean))];
}

function mask(value: string): string {
  const text = value.includes('@') ? value.replace(email, marker) : value;
  if (!/\d/.test(text)) return text;
  return numericIdentifiers.reduce((out, pattern) => out.replace(pattern, marker), text);
}

function shareText(value: string, repeated: (text: string) => boolean): string {
  if (!value) return '';
  const text = mask(value.normalize('NFKC'));
  if (!markerPattern.test(text) && !repeated(text)) return text;
  const parts = text.split(' · ').map(part => Array.from(sentences.segment(part), item => item.segment.trim())
    .filter(sentence => sentence && !markerPattern.test(sentence) && !repeated(sentence)).join(' '));
  const result = parts.filter(Boolean).join(' · ');
  return repeated(result) ? '' : result;
}

function privatePassages(records: RecordItem[]) {
  // Compare overlapping phrases so a copy of a private passage in another source
  // cannot re-enter the public corpus just because that copy lacked a privacy flag.
  const phrases = new Map<number, Set<string>>();
  function index(text: string) {
    const words = normalized(text).split(' ').filter(Boolean);
    if (!words.length) return;
    const length = Math.min(words.length, 5);
    const group = phrases.get(length) ?? new Set<string>();
    for (let i = 0; i <= words.length - length; i++) group.add(words.slice(i, i + length).join(' '));
    phrases.set(length, group);
  }
  for (const record of records) {
    const visibleText = record.text.replace(/^\d{4}-\d{2}-\d{2}\s*:\s*/, '')
      .replace(/(?:^|\s)#[\p{L}\d_-]+/gu, '').replace(/\[private\]/gi, '').replace(/^\s*private\s*:/i, '');
    index(visibleText);
    // Protect short sentences too, even when the rest of a copied note is omitted.
    for (const part of visibleText.split(' · ')) {
      for (const { segment } of sentences.segment(part)) {
        if (segment.length < visibleText.length) index(segment);
      }
    }
  }
  return (value: string) => {
    if (!phrases.size) return false;
    const words = normalized(value).split(' ');
    for (const [length, group] of phrases) {
      for (let i = 0; i <= words.length - length; i++) {
        if (group.has(words.slice(i, i + length).join(' '))) return true;
      }
    }
    return false;
  };
}

export function publicEvidence(records: RecordItem[], terms: string[], revisions: Revision[]) {
  const flagged = records.filter(record => record.private || privateMarker.test(record.text));
  const repeated = privatePassages(flagged);
  const keywords = terms.map(normalized).filter(Boolean);
  const folded = keywords.map(word => word.replaceAll(' ', '')).filter(word => word.length >= 5);
  const matchesTerm = (value: string) => {
    if (!keywords.length) return false;
    const haystack = normalized(value);
    if (keywords.some(word => haystack.includes(word))) return true;
    if (folded.length) {
      const compact = haystack.replaceAll(' ', '');
      if (folded.some(word => compact.includes(word))) return true;
    }
    return false;
  };
  const published: RecordItem[] = [];
  for (const record of records) {
    if (record.private || privateMarker.test(record.text)) continue;
    if (keywords.length && matchesTerm([record.id, record.source, record.location, record.date, record.text, ...record.tags].join('\n'))) continue;
    const text = shareText(record.text, repeated);
    if (!text || (text !== record.text && matchesTerm(text))) continue;
    const tags = record.tags.filter(tag => /^(win|turning[_-]point|milestone)$/i.test(tag));
    published.push({ ...record, source: '', location: '', text, energy: null, amount: null, currency: '', tags });
  }
  const publicIds = new Set(published.map(record => record.id));
  const hints = revisions.flatMap(revision => {
    const focus = revision.ids.filter(id => publicIds.has(id));
    if (!focus.length) return [];
    const share = revision.share && focus.length === revision.ids.length && !matchesTerm(revision.note)
      && !privateMarker.test(revision.note) && !repeated(revision.note);
    const note = share ? shareText(revision.note, repeated) : '';
    return [{ ids: focus, note }];
  });
  return {
    records: published, hints, publicIds,
    excluded: records.length - published.length,
    verify(story: Story) {
      const text = [story.title, ...story.sections.map(section => section.text)].join('\n').normalize('NFKC');
      return Boolean(story.title && story.sections.length)
        && story.sections.every(section => section.ids.length && section.ids.every(id => publicIds.has(id)))
        && !matchesTerm(text) && !repeated(text) && !privateMarker.test(text) && !markerPattern.test(text) && mask(text) === text;
    },
  };
}
