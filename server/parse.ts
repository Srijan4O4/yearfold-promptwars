import { randomUUID } from 'node:crypto';
import { extname } from 'node:path';
import { clean, MAX_RECORDS, MONTHS, object } from './types.ts';
import type { RecordItem, SourceType } from './types.ts';

export const allowedExtensions = new Set(['.csv', '.json', '.ics', '.md', '.txt']);
export const privateMarker = /\[private\]|(?:^|\s)#private\b|^\s*private\s*:/im;
const datePattern = /\b(\d{4})-(\d{2})(?:-(\d{2}))?(?=\b|T\d)/;
const reserved = new Set(['title', 'summary', 'event', 'activity', 'merchant', 'project', 'description', 'note', 'notes', 'text', 'details',
  'date', 'start', 'start_date', 'timestamp', 'month', 'day', 'energy', 'mood', 'rating', 'score', 'amount', 'cost', 'spend',
  'private', 'is_private', 'visibility', 'class', 'classification', 'category', 'type', 'tags', 'currency']);
const namedDate = new RegExp(
  '\\b(' + MONTHS.join('|') + ')(?:\\s+(\\d{1,2}),?)?\\s+(\\d{4})\\b', 'i',
);

export function parseDate(value: unknown): string {
  let text = typeof value === 'string' ? value : clean(object(value).dateTime || object(value).date);
  text = text.replace(/^(\d{4})(\d{2})(\d{2})(?=T|$)/, '$1-$2-$3');
  const iso = text.match(datePattern);
  const named = iso ? null : text.match(namedDate);
  if (!iso && !named) {
    const slash = text.match(/^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?=\s|$)/);
    return slash ? parseDate([slash[3], slash[1].padStart(2, '0'), slash[2].padStart(2, '0')].join('-')) : '';
  }
  const year = Number(iso?.[1] ?? named?.[3]);
  const month = iso ? Number(iso[2]) : MONTHS.findIndex(name => name.toLowerCase() === named?.[1].toLowerCase()) + 1;
  const dayText = iso ? iso[3] : named?.[2];
  const day = Number(dayText || 1);
  if (year < 1900 || year > 2199 || month < 1 || month > 12 || day < 1 || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return '';
  return [year, String(month).padStart(2, '0'), ...(dayText ? [String(day).padStart(2, '0')] : [])].join('-');
}

function rowNumber(value: unknown): number | null {
  const input = typeof value === 'number' ? value : clean(value).replace(/^[₹$€£]\s*/, '').replace(/,/g, '');
  if (input === '' || !Number.isFinite(Number(input))) return null;
  return Number(input);
}

function rating(value: unknown): number | null {
  const number = rowNumber(typeof value === 'string' ? value.replace(/\s*\/\s*5$/, '') : value);
  return number !== null && number >= 1 && number <= 5 ? number : null;
}

function isPrivate(value: unknown): boolean {
  return value === true || value === 1 || /^(true|yes|1|private|confidential)$/i.test(clean(value));
}

function basename(filename: string): string {
  return clean(filename.split(/[\\/]/).pop(), 120).replace(/^\.{2,}/, '');
}

type Parsed = Omit<RecordItem, 'id' | 'source' | 'sourceType'> & { sourceType?: SourceType };
type RecordDraft = Pick<Parsed, 'text' | 'location'> & Partial<Parsed>;

function parsed(draft: RecordDraft): Parsed {
  const text = clean(draft.text);
  const tags = [...(draft.tags || []), ...Array.from(text.matchAll(/(?:^|\s)#([\p{L}\d_-]+)/gu), entry => entry[1])];
  return {
    ...draft, text, date: draft.date || parseDate(text),
    energy: draft.energy ?? rating(text.match(/\b(?:energy|mood|rating)\s*[:=]\s*([1-5](?:\.\d+)?)\b/i)?.[1]),
    amount: draft.amount ?? null,
    currency: draft.currency || '',
    tags: [...new Set(tags.map(tag => clean(tag, 80).toLowerCase()).filter(Boolean))].slice(0, 12),
    private: Boolean(draft.private || privateMarker.test(draft.text)),
  };
}

type Cells = { line: number; values: string[] };

function csvRows(text: string): Cells[] {
  const header = text.split(/\r?\n/, 1)[0];
  const delimiter = header.includes('\t') ? '\t' : !header.includes(',') && header.includes(';') ? ';' : ',';
  const rows: Cells[] = [];
  let line = 1, start = 1, quoted = false, closed = false, cell = '', values: string[] = [];
  const finish = () => {
    if (values.length >= 256) throw new Error('CSV exceeds the 256-column limit.');
    values.push(cell.trim());
    cell = '';
    closed = false;
  };
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw new Error('CSV has an unclosed quoted field.');
      if (char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (char === '"') { quoted = false; closed = true; }
      else { cell += char; if (char === '\n') line++; }
      continue;
    }
    if (char === '\r' && text[i + 1] === '\n') continue;
    if (char === undefined || char === '\n' || char === '\r') {
      finish();
      if (values.some(Boolean)) rows.push({ line: start, values });
      if (rows.length > MAX_RECORDS + 1) throw new Error('CSV exceeds the workspace record limit.');
      values = [];
      start = ++line;
    } else if (char === delimiter) finish();
    else if (char === '"' && !cell.trim() && !closed) { quoted = true; cell = ''; }
    else if (!closed || !/\s/.test(char)) cell += char;
  }
  return rows;
}

function key(value: string): string {
  return value.trim().toLowerCase().replace(/[\s-]+/g, '_');
}

function fromFields(fields: Record<string, unknown>, location: string, type?: SourceType): Parsed | null {
  const data = type === 'spreadsheet' ? fields : Object.fromEntries(Object.entries(fields).map(([label, value]) => [key(label), value]));
  const date = parseDate(data.date || data.start || data.start_date || data.timestamp || data.month || data.day);
  const title = clean(data.title || data.summary || data.event || data.activity || data.merchant || data.project);
  const description = clean(data.description || data.note || data.notes || data.text || data.details);
  const category = clean(data.category || data.type, 80);
  const tags = Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === 'string') : clean(data.tags).split(/[,;|#]+/);
  if (category) tags.push(category);
  const isCalendar = Boolean(data.start || data.start_date || data.attendees);
  const extras = Object.entries(data).filter(([name]) => !reserved.has(name)).flatMap(([name, value]) => {
    const scalar = typeof value === 'number' && Number.isFinite(value) ? String(value) : clean(value, 260);
    return scalar ? [name.replaceAll('_', ' ') + ': ' + scalar] : [];
  });
  const amountValue = data.amount ?? data.cost ?? data.spend;
  const amount = rowNumber(amountValue);
  const symbol = clean(amountValue).match(/^[₹$€£]/)?.[0];
  const currency = clean(data.currency, 12).toUpperCase() || symbol || '';
  const charge = amount !== null ? ['Amount: ' + [currency, amount].filter(value => value !== '').join(' ')] : [];
  const text = [title, description, ...extras, ...charge].filter(Boolean).join(' · ') || category;
  if (!text) return null;
  return parsed({
    location, text, date, tags, amount, currency,
    energy: rating(data.energy ?? data.mood ?? data.rating ?? data.score),
    private: [data.private, data.is_private, data.visibility, data.class, data.classification].some(isPrivate)
      || tags.some(tag => /^(private|confidential)$/i.test(tag.trim().replace(/^#/, '')))
      || Object.values(data).some(value => typeof value === 'string' && privateMarker.test(value)),
    sourceType: isCalendar ? 'calendar' : type,
  });
}

function parseCsv(text: string): Parsed[] {
  const [header, ...rows] = csvRows(text);
  if (!header || !rows.length) return [];
  const labels = header.values.map(key);
  if (labels.some(label => label.length > 256)) throw new Error('CSV column names must fit in 256 characters.');
  if (labels.some(label => !label) || new Set(labels).size !== labels.length) throw new Error('CSV column names must be present and unique.');
  return rows.flatMap(row => {
    if (row.values.length > labels.length) throw new Error('CSV row ' + row.line + ' has more cells than the header.');
    const fields: Record<string, string> = Object.create(null);
    for (let i = 0; i < row.values.length; i++) fields[labels[i]] = row.values[i];
    const value = fromFields(fields, 'Row ' + row.line, 'spreadsheet');
    return value ? [value] : [];
  });
}

function parseJson(text: string): Parsed[] {
  let data: unknown;
  try { data = JSON.parse(text); }
  catch { throw new Error('Invalid JSON. Check the file syntax and try again.'); }
  const root = object(data);
  const container = ['events', 'entries', 'records', 'items', 'logs', 'notes'].map(name => root[name]).find(Array.isArray);
  const items = Array.isArray(data) ? data : container || (Object.keys(root).length ? [root] : []);
  if (items.length > MAX_RECORDS) throw new Error('JSON exceeds the workspace record limit.');
  return items.flatMap((item, i) => {
    const location = 'Item ' + (i + 1);
    const value = typeof item === 'string' ? parsed({ text: item, location }) : fromFields(object(item), location);
    return value?.text ? [value] : [];
  });
}

function parseCalendar(text: string): Parsed[] {
  const unwrapped = text.replace(/\r?\n[ \t]/g, '');
  const events = unwrapped.split(/^BEGIN:VEVENT[ \t]*\r?$/im).slice(1);
  if (events.length > MAX_RECORDS) throw new Error('Calendar exceeds the workspace record limit.');
  return events.flatMap((event, i) => {
    const end = event.search(/^END:VEVENT\b/im);
    if (end < 0) throw new Error('Calendar has an incomplete event.');
    const fields: Record<string, string> = {};
    for (const line of event.slice(0, end).split(/\r?\n/)) {
      const match = line.match(/^([^:;]+)(?:;[^:]*)?:(.*)$/);
      if (match) fields[match[1].toUpperCase()] = match[2].replace(/\\([,;\\nN])/g, (_, char: string) => char.toLowerCase() === 'n' ? ' ' : char);
    }
    const text = [fields.SUMMARY, fields.DESCRIPTION, fields.LOCATION].filter(Boolean).join(' · ');
    return text ? [parsed({
      text, location: 'Event ' + (i + 1), sourceType: 'calendar', date: parseDate(fields.DTSTART), private: isPrivate(fields.CLASS),
    })] : [];
  });
}

function parseNotes(text: string): Parsed[] {
  const notes: Parsed[] = [];
  const headings: Array<{ level: number; private: boolean; date: string }> = [];
  let start = 0, lines: string[] = [];
  const flush = () => {
    const body = lines.join('\n').trim();
    if (body && notes.length >= MAX_RECORDS) throw new Error('Source exceeds the workspace record limit.');
    const inherited = headings.findLast(heading => heading.date)?.date;
    if (body) notes.push(parsed({
      text: body, location: 'Line ' + start, date: parseDate(body) || inherited,
      private: headings.some(heading => heading.private),
    }));
    lines = [];
  };
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      flush();
      const level = heading[1].length;
      while (headings.length && headings.at(-1)!.level >= level) headings.pop();
      const date = parseDate(heading[2]);
      const sectionPrivate = privateMarker.test(heading[2]) || /^private\b/i.test(heading[2]);
      headings.push({ level, private: sectionPrivate, date });
      if (!date && level > 1 && !sectionPrivate) {
        start = i + 1;
        lines.push(heading[2]);
      }
      continue;
    }
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+/);
    if (!line || bullet || parseDate(line.slice(0, 35))) flush();
    if (!line) continue;
    if (!lines.length) start = i + 1;
    lines.push(bullet ? line.slice(bullet[0].length) : line);
  }
  flush();
  return notes;
}

export function parseSource(filename: string, content: string, namespace = randomUUID().slice(0, 10)): RecordItem[] {
  const source = basename(filename);
  const extension = extname(source).toLowerCase();
  if (!allowedExtensions.has(extension)) throw new Error('Use CSV, JSON, ICS, Markdown, or plain text.');
  const input = content.replace(/^\uFEFF/, '').trimEnd();
  let entries: Parsed[];
  if (extension === '.csv') entries = parseCsv(input);
  else if (extension === '.json') entries = parseJson(input);
  else if (extension === '.ics') entries = parseCalendar(input);
  else entries = parseNotes(input);
  if (!entries.length) throw new Error('No usable records were found.');
  if (entries.length > MAX_RECORDS) throw new Error('Source exceeds the workspace record limit.');
  const inferred = /retro|project/i.test(source) ? 'project' : /journal/i.test(source) ? 'journal' : 'notes';
  return entries.map((entry, i) => ({
    ...entry, source, sourceType: entry.sourceType || inferred, id: namespace + '-' + (i + 1),
  }));
}
