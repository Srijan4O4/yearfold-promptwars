// Exercise the actual HTTP handlers, including serialization and validation, without a model key.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendRecords, createWorkspace, payload } from '../public/workspace.js';
import { Gemini } from '../server/gemini.ts';
import { makeServer } from '../server/index.ts';
import { Workflow } from '../server/workflow.ts';

const rows = Array.from({ length: 1200 }, (_, i) => {
  const month = String(i % 12 + 1).padStart(2, '0');
  return `2026-${month}-02,Observed a new leaf on plant ${i} and reviewed watering schedule ${i} in the garden.,${1 + i % 5},false`;
});
const content = ['date,description,energy,private', ...rows].join('\n');
const server = makeServer(new Workflow(new Gemini('')));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = 'http://127.0.0.1:' + server.address().port + '/api/';
const times = new Map();

async function post(path, data) {
  const start = performance.now();
  const response = await fetch(base + path, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json();
  assert.equal(response.status, 200, result.error);
  if (!times.has(path)) times.set(path, []);
  times.get(path).push(performance.now() - start);
  return result;
}

try {
  const sample = await (await fetch(base + 'sample')).json();
  const model = createWorkspace('personal');
  appendRecords(model, sample.records);
  const { sample: reference, privateIds, ...common } = payload(model, true);
  const bytes = body => Buffer.byteLength(JSON.stringify(body));
  console.log('Personal review request bytes', {
    full: bytes({ records: model.records, ...common }), compact: bytes({ sample: reference, privateIds, ...common }),
  });
  for (let i = 0; i < 9; i++) {
    const { records } = await post('ingest', { files: [{ name: 'log.csv', content }] });
    assert.equal(records.length, rows.length);
    const data = { records, ai: false, year: 2026 };
    const review = await post('review', data);
    const answer = await post('ask', { ...data, question: 'Which months drained me most?' });
    const story = await post('story', { ...data, terms: 'violet,fern' });
    assert.ok(review.findings.length && answer.ids.length && story.verified);
  }
  console.log('Median local HTTP time in ms, 9 runs at 1,200 records');
  for (const [path, values] of times) {
    values.sort((a, b) => a - b);
    console.log(path, values[Math.floor(values.length / 2)].toFixed(1));
  }
} finally {
  server.close();
}
