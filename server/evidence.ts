import { MONTHS } from './types.ts';
import type { Metrics, RecordItem } from './types.ts';

export function scope(records: RecordItem[], year: number | null): RecordItem[] {
  return records.filter(record => !year || !record.date || Number(record.date.slice(0, 4)) === year);
}

export function availableYears(records: RecordItem[]): number[] {
  return [...new Set(records.filter(record => record.date).map(record => Number(record.date.slice(0, 4))))].sort((a, b) => b - a);
}

export function summarize(records: RecordItem[], year: number | null): Metrics {
  const months: Metrics['months'] = MONTHS.map((label, index) => ({
    label, month: index + 1, count: 0, ratings: 0, energy: null, ids: [],
  }));
  const sources = new Set<string>();
  let outside = 0;
  let undated = 0;
  for (const record of records) {
    if (year && record.date && Number(record.date.slice(0, 4)) !== year) {
      outside++;
      continue;
    }
    sources.add(record.source);
    const month = months[Number(record.date.slice(5, 7)) - 1];
    if (!month) {
      undated++;
      continue;
    }
    month.count++;
    month.ids.push(record.id);
    if (record.energy !== null) {
      month.energy = (month.energy ?? 0) + record.energy;
      month.ratings++;
    }
  }
  for (const month of months) {
    if (month.energy !== null) month.energy = Math.round(10 * month.energy / month.ratings) / 10;
  }
  return {
    year, months, total: records.length - outside, sources: sources.size, undated, outside,
  };
}

const commonWords = new Set('about after again also among and any are been before being but can did does during each from had has have how into just like more most much only other our over same some than that the their them then there these they this those through time very was were what when where which while who why will with would year you your'.split(' '));

function tokens(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\d]{3,}/gu) || []).map(word => word.replace(/s$/, '')).filter(word => !commonWords.has(word));
}

export function relevant(records: RecordItem[], query: string, preferred: string[] = []): RecordItem[] {
  const terms = [...new Set(tokens(query))];
  const known = new Set(preferred);
  if (!terms.length) return known.size ? records.filter(record => known.has(record.id)) : [];
  return records.map(record => {
    const labels = MONTHS[Number(record.date.slice(5, 7)) - 1] || '';
    const haystack = new Set(tokens([record.text, record.tags.join(' '), record.date, labels, record.source].join(' ')));
    const score = terms.reduce((sum, term) => sum + Number(haystack.has(term)), 0) + Number(known.has(record.id)) * 4;
    return { record, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score).map(item => item.record);
}

export function chooseContext(records: RecordItem[], focus: RecordItem[] = [], limit = 72): RecordItem[] {
  const selected = new Map(focus.slice(0, Math.min(30, limit)).map(record => [record.id, record]));
  const groups = new Map<string, RecordItem[]>();
  for (const record of records) {
    const bucket = record.date.slice(0, 7) + '/' + record.source;
    const group = groups.get(bucket) || [];
    group.push(record);
    groups.set(bucket, group);
  }
  // Round-robin keeps a dense calendar export from crowding out sparse journals.
  for (let i = 0; selected.size < limit; i++) {
    let any = false;
    for (const group of groups.values()) {
      if (!group[i]) continue;
      any = true;
      selected.set(group[i].id, group[i]);
      if (selected.size >= limit) break;
    }
    if (!any) break;
  }
  return [...selected.values()];
}

export function quote(record: RecordItem, length = 170): string {
  const text = record.text.replace(/\s+/g, ' ').replace(/^\d{4}-\d{2}-\d{2}\s*:\s*/, '')
    .replace(/\s+(?:energy|mood|rating)\s*[:=]\s*[1-5](?:\.\d+)?\b.*$/i, '')
    .replace(/(?:\s+#[\p{L}\d_-]+)+$/gu, '').trim();
  return text.length > length ? text.slice(0, length - 1).trimEnd() + '…' : text;
}
