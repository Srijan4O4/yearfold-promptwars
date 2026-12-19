import { RequestError } from './errors.ts';
import { privateMarker } from './parse.ts';
import type { RecordItem, Revision, Story } from './types.ts';

const currencyCode = '(?:USD|INR|EUR|GBP|CAD|AUD)';
const amount = '[+-]?\\d+(?:[,\\s]\\d{2,3})*(?:\\.\\d+)?';
const identifiers = [
  /\b[\w.!#$%&'*+/=?^_{}|~-]+@[\p{L}\d.-]+\.[\p{L}]{2,}\b/giu,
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
  return identifiers.reduce((out, pattern) => out.replace(pattern, marker), value);
}

function shareText(value: string): string {
  if (!value) return '';
  const text = mask(value.normalize('NFKC'));
  if (!markerPattern.test(text)) return text;
  return text.split(' · ').flatMap(part => Array.from(sentences.segment(part), item => item.segment.trim())
    .filter(sentence => sentence && !markerPattern.test(sentence)).join(' ') || []).join(' · ');
}

function privatePassages(records: RecordItem[]): Set<string> {
  // Compare overlapping phrases so a copy of a private passage in another source
  // cannot re-enter the public corpus just because that copy lacked a privacy flag.
  return new Set(records.flatMap(record => {
    const visibleText = record.text.replace(/^\d{4}-\d{2}-\d{2}\s*:\s*/, '')
      .replace(/\s+#[\p{L}\d_-]+/gu, '').replace(/\[private\]/gi, '').replace(/^\s*private\s*:/i, '');
    const words = normalized(visibleText).split(' ').filter(Boolean);
    if (words.length <= 5) return words.length ? [words.join(' ')] : [];
    return words.slice(0, -4).map((_, index) => words.slice(index, index + 5).join(' '));
  }));
}

export function publicEvidence(records: RecordItem[], terms: string[], revisions: Revision[]) {
  const flagged = records.filter(record => record.private || privateMarker.test(record.text));
  const passages = privatePassages(flagged);
  const keywords = terms.map(normalized).filter(Boolean);
  const folded = keywords.map(word => word.replaceAll(' ', '')).filter(word => word.length >= 5);
  const forbidden = (value: string) => {
    if (!keywords.length && !passages.size) return false;
    const haystack = normalized(value);
    if (keywords.some(word => haystack.includes(word))) return true;
    if (folded.length) {
      const compact = haystack.replaceAll(' ', '');
      if (folded.some(word => compact.includes(word))) return true;
    }
    if (!passages.size) return false;
    const words = haystack.split(' ');
    return words.some((_, index) => {
      for (let length = 1; length <= 5 && index + length <= words.length; length++) {
        if (passages.has(words.slice(index, index + length).join(' '))) return true;
      }
      return false;
    });
  };
  const allowed = records.filter(record => !record.private && !privateMarker.test(record.text)
    && !forbidden([record.id, record.source, record.location, record.date, record.text, ...record.tags].join('\n')));
  const published = allowed.map(record => ({
    ...record, source: '', location: '', text: shareText(record.text), energy: null, amount: null, currency: '',
    tags: record.tags.map(shareText).filter(Boolean),
  })).filter(record => record.text);
  const publicIds = new Set(published.map(record => record.id));
  const hints = revisions.flatMap(revision => {
    const focus = revision.ids.filter(id => publicIds.has(id));
    if (!focus.length) return [];
    const note = revision.share && !forbidden(revision.note) && !privateMarker.test(revision.note) ? shareText(revision.note) : '';
    return [{ ids: focus, note }];
  });
  return {
    records: published, hints, publicIds,
    excluded: records.length - published.length,
    verify(story: Story) {
      const text = [story.title, ...story.sections.map(section => section.text)].join('\n').normalize('NFKC');
      return Boolean(story.title && story.sections.length)
        && story.sections.every(section => section.ids.length && section.ids.every(id => publicIds.has(id)))
        && !forbidden(text) && !privateMarker.test(text) && !markerPattern.test(text) && mask(text) === text;
    },
  };
}
