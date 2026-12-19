import assert from 'node:assert/strict';
import test from 'node:test';
import { chooseContext, summarize } from '../server/evidence.ts';
import { parseSource } from '../server/parse.ts';
import { readInput, Workflow } from '../server/workflow.ts';
import { MAX_RECORDS } from '../server/types.ts';

test('full workspace preserves sparse sources, focus, counts and rating denominators', () => {
  const [example] = parseSource('journal.txt', '2026-01-02: First note.');
  const records = Array.from({ length: MAX_RECORDS - 1 }, (_, index) => ({
    ...example, id: 'row-' + index, energy: index < 3 ? index + 1 : null,
  }));
  const [sparse] = parseSource('retro.md', '2026-12-02: A rare observation.');
  records.push(sparse);
  const metrics = summarize(records, 2026);
  assert.equal(metrics.total, MAX_RECORDS);
  assert.equal(metrics.months[0].ratings, 3);
  assert.equal(metrics.months[0].energy, 2);
  assert.equal(metrics.months[11].energy, null);
  for (const size of [72, 54]) {
    const selected = chooseContext(records, [records[900]], size);
    assert.equal(selected[0], records[900]);
    assert.ok(selected.includes(sparse));
    assert.equal(new Set(selected).size, size);
  }
});

test('privacy terms after the fortieth are enforced and overlong policies fail closed', async () => {
  const input = readInput({ records: parseSource('notes.txt', 'Project Violet was underway.') });
  const terms = Array.from({ length: 40 }, (_, index) => 'topic' + index);
  const workflow = new Workflow();
  const result = await workflow.story(input, [...terms, 'Violet'].join(','));
  assert.equal(result.excluded, 1);
  assert.equal(result.story, null);
  await assert.rejects(workflow.story(input, 'x'.repeat(1601)), /1,600/);
});
