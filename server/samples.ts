import { readFile } from 'node:fs/promises';
import { parseSource } from './parse.ts';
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

export async function sample(persona: Persona) {
  const results = await Promise.all(samples[persona].map(async ([filename, label], index) => {
    const file = new URL('../sample_data/' + filename, import.meta.url);
    return parseSource(label, await readFile(file, 'utf8'), persona + '-' + (index + 1));
  }));
  return { persona, records: results.flat() };
}
