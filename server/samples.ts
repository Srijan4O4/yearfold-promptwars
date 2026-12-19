import { readFile } from 'node:fs/promises';
import { parseSource } from './parse.ts';
import { RequestError } from './errors.ts';
import type { Persona } from './types.ts';

const samples: Record<Persona, Array<[string, string]>> = {
  personal: [
    ['personal_journal.md', 'Journal.md'],
    ['personal_calendar.json', 'Calendar.json'],
    ['personal_expenses.csv', 'Expenses.csv'],
  ],
  team: [
    ['team_retro.md', 'Team retrospective.md'],
    ['team_2026_calendar.ics', 'Team calendar.ics'],
    ['team_2026_delivery.csv', 'Delivery metrics.csv'],
  ],
};

async function loadSample(persona: Persona) {
  const results = await Promise.all(samples[persona].map(async ([filename, label], index) => {
    const file = new URL('../sample_data/' + filename, import.meta.url);
    return parseSource(label, await readFile(file, 'utf8'), persona + '-' + (index + 1));
  }));
  return { persona, records: results.flat() };
}

// Only the two bundled datasets are shared. User-specific flags are applied to copies.
const datasets = new Map<Persona, ReturnType<typeof loadSample>>();

export function sample(persona: Persona) {
  const existing = datasets.get(persona);
  if (existing) return existing;
  const pending = loadSample(persona).catch(error => {
    datasets.delete(persona);
    throw error;
  });
  datasets.set(persona, pending);
  return pending;
}

export async function resolveSample(body: Record<string, unknown>) {
  if (body.sample === undefined) return body;
  if (body.records !== undefined || (body.sample !== 'personal' && body.sample !== 'team')) {
    throw new RequestError('Choose one sample or provide your own records.');
  }
  const data = await sample(body.sample);
  const ids = body.privateIds ?? [];
  const known = new Set(data.records.map(record => record.id));
  if (!Array.isArray(ids) || ids.length > known.size || !ids.every(id => known.has(id))) {
    throw new RequestError('Reload this sample to update its privacy settings.');
  }
  const hidden = new Set(ids);
  const records = data.records.map(record => hidden.has(record.id) ? { ...record, private: true } : record);
  return { ...body, persona: data.persona, records };
}
