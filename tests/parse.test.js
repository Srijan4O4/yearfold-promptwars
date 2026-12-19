import assert from 'node:assert/strict';
import test from 'node:test';
import { parseDate, parseSource } from '../server/parse.ts';
import { summarize } from '../server/evidence.ts';

test('CSV preserves escaped quotes, multiline descriptions, type, and source position', () => {
  const csv = '\uFEFFdate,description,amount,currency,energy,private\r\n2026-04-06,"One, ""two""\r\nthree",0,USD,2.5,true';
  const [record] = parseSource('../example.csv', csv, 'csv');
  assert.equal(record.location, 'Row 2');
  assert.equal(record.source, 'example.csv');
  assert.equal(record.sourceType, 'spreadsheet');
  assert.match(record.text, /One, "two"\s+three/);
  assert.equal(record.amount, 0);
  assert.equal(record.energy, 2.5);
  assert.equal(record.private, true);
  assert.throws(() => parseSource('bad.csv', 'date,text\n2026-05-01,"incomplete'), /unclosed/);
  assert.throws(() => parseSource('bad.csv', 'date,text,text\n2026-05-01,a,b'), /unique/);
});

test('Google calendar JSON and folded iCalendar records retain UTC calendar day and private status', () => {
  const [event] = parseSource('Calendar.json', JSON.stringify({
    items: [{ start: { dateTime: '2026-09-09T23:30:00-07:00' }, summary: 'Late review', visibility: 'private' }],
  }));
  assert.equal(event.date, '2026-09-09');
  assert.equal(event.private, true);
  const [folded] = parseSource('Calendar.ics', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20260203\r\nCLASS:CONFIDENTIAL\r\nSUMMARY:Issue re\r\n view\r\nDESCRIPTION:One\\, two\r\nEND:VEVENT\r\nEND:VCALENDAR');
  assert.equal(folded.date, '2026-02-03');
  assert.equal(folded.private, true);
  assert.equal(folded.text, 'Issue review · One, two');
});

test('notes inherit heading dates and privacy through nested headings', () => {
  const records = parseSource('journal.md', '# Journal\n## February 2026 [private]\n### Decisions\n- Made a confidential decision.\n## March 2026\n- Open summary. energy=4');
  assert.ok(records.filter(record => record.date === '2026-02').every(record => record.private));
  assert.equal(records.at(-1).private, false);
  assert.equal(records.at(-1).date, '2026-03');
  assert.equal(records.at(-1).energy, 4);
});

test('invalid dates remain undated, cross-year records stay outside the selected review', () => {
  assert.equal(parseDate('2026-02-30'), '');
  assert.equal(parseDate('2024-02-29'), '2024-02-29');
  assert.equal(parseDate('February 31, 2026'), '');
  const records = parseSource('journal.txt', '2025-01-12: Last year\n2026-02-12: This year\n\nUndated idea');
  const coverage = summarize(records, 2026);
  assert.equal(coverage.outside, 1);
  assert.equal(coverage.undated, 1);
  assert.equal(coverage.months[1].count, 1);
  assert.equal(coverage.months[0].count, 0);
  assert.throws(() => parseSource('wrong.json', '[broken'), /Invalid JSON/);
  assert.throws(() => parseSource('unknown.exe', 'plain text'), /Use CSV/);
});
