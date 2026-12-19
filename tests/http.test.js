import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { Gemini } from '../server/gemini.ts';
import { makeServer, MAX_REQUEST } from '../server/index.ts';
import { PostLimit } from '../server/request-limits.ts';
import { Workflow } from '../server/workflow.ts';
import vercelHandler from '../api/handler.ts';
import { appendRecords, createWorkspace, payload } from '../public/workspace.js';

test('compact sample requests respect privacy overrides without mutating other workspaces', async context => {
  const base = await listen(makeServer(new Workflow(new Gemini(''))), context);
  const demo = await (await fetch(base + '/api/sample')).json();
  const model = createWorkspace('personal');
  appendRecords(model, demo.records);
  const story = body => fetch(base + '/api/story', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const original = payload(model, false);
  assert.ok(JSON.stringify(original).length < 256);
  const before = await (await story(original)).json();
  assert.ok(before.verified);
  const id = before.story.sections[0].ids[0];
  model.byId.get(id).private = true;
  const changed = payload(model, false);
  assert.deepEqual(changed.privateIds, [id]);
  const after = await (await story(changed)).json();
  assert.ok(after.verified && after.publicCount < before.publicCount);
  assert.ok(after.story.sections.every(section => !section.ids.includes(id)));
  assert.deepEqual(await (await story(original)).json(), before);
  for (const patch of [{ privateIds: ['missing'] }, { records: [] }, { sample: 'other' }]) {
    const invalid = await story({ ...original, ...patch });
    assert.equal(invalid.status, 400);
    await invalid.text();
  }
});

test('repeated imports are throttled independently of analysis', async context => {
  const base = await listen(makeServer(new Workflow(new Gemini(''))), context);
  async function post(route, body) {
    const response = await fetch(base + '/api/' + route, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    await response.text();
    return response.status;
  }
  const upload = { files: [{ name: 'entry.txt', content: 'The seedlings sprouted.' }] };
  for (let i = 0; i < 15; i++) assert.equal(await post('ingest', upload), 200);
  assert.equal(await post('ingest', upload), 429);
  assert.equal(await post('review', { records: [] }), 200);
});

test('unexpected server errors stay out of API responses', async context => {
  const workflow = new Workflow(new Gemini(''));
  workflow.review = async () => { throw new Error('internal diagnostic'); };
  const base = await listen(makeServer(workflow), context);
  const result = await fetch(base + '/api/review', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"records":[]}',
  });
  assert.equal(result.status, 500);
  assert.doesNotMatch(await result.text(), /internal diagnostic/);
});

async function listen(app, context) {
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  context.after(() => new Promise(resolve => app.close(resolve)));
  return 'http://127.0.0.1:' + app.address().port;
}

test('HTTP routes connect import, review, Q&A, revision, and verified story', async context => {
  const app = makeServer(new Workflow(new Gemini('')));
  const base = await listen(app, context);
  const get = path => fetch(base + path);
  const post = async (path, body) => {
    const result = await fetch(base + '/api/' + path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    assert.equal(result.status, 200);
    return result.json();
  };
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-security-policy'), /script-src 'self'/);
  assert.match(await page.text(), /Yearfold/);
  const sample = await (await get('/api/sample?persona=team')).json();
  assert.equal(sample.persona, 'team');
  assert.ok(sample.records.length >= 20);
  const ingest = await post('ingest', { files: [
    { name: 'notes.json', content: '{no}' },
    { name: 'My journal.md', content: '## September 2026\n- Weekend release checks were tiring. energy=1\n- Late alerts interrupted sleep. energy=2\n## October 2026\n- Named a release owner. energy=5 #turning_point\n- Protected a recovery day after the release. energy=4\n- [private] Blue Thistle should stay private.' },
  ] });
  assert.equal(ingest.errors.length, 1);
  const review = await post('review', { records: ingest.records });
  const answer = await post('ask', { records: ingest.records, question: 'Which month drained me most?' });
  assert.match(answer.text, /September averaged 1.5\/5/);
  assert.ok(answer.ids.length >= 2);
  const revisions = [{
    note: 'Investigate whether ownership uncertainty mattered more than the number of alerts.',
    title: review.findings[0].title, ids: review.findings[0].ids, share: true,
  }];
  const after = await post('review', { records: ingest.records, revisions });
  assert.match(after.actions[0].step, /ownership uncertainty/);
  const publicStory = await post('story', { records: ingest.records, revisions, terms: 'Blue Thistle' });
  assert.ok(publicStory.verified);
  assert.equal(publicStory.excluded, 1);
  assert.doesNotMatch(JSON.stringify(publicStory.story), /Blue Thistle/i);
  const invalid = await fetch(base + '/api/ingest', {
    method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'not json',
  });
  assert.equal(invalid.status, 415);
  await invalid.text();
});

test('HTTP rejects cross-site, oversized, malformed, and traversal-shaped requests', async context => {
  const app = makeServer(new Workflow(new Gemini('')));
  const base = await listen(app, context);
  const post = (body, headers = {}, extra = {}) => fetch(base + '/api/review', {
    method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body, ...extra,
  });
  const crossSite = await post('{}', { 'sec-fetch-site': 'cross-site' });
  assert.equal(crossSite.status, 403);
  assert.match((await crossSite.json()).error, /Cross-site/);
  const malformed = await post('{broken');
  assert.equal(malformed.status, 400);
  assert.match((await malformed.json()).error, /JSON object/);
  const oversized = await post('x'.repeat(MAX_REQUEST + 1));
  assert.equal(oversized.status, 413);
  assert.match((await oversized.json()).error, /4 MiB/);
  async function* chunked() {
    yield Buffer.alloc(MAX_REQUEST);
    yield Buffer.from('x');
  }
  const streamed = await post(chunked(), {}, { duplex: 'half' });
  assert.equal(streamed.status, 413);
  await streamed.text();
  const traversal = await new Promise((resolve, reject) => {
    request(base, { path: '/%2e%2e/index.html' }, response => {
      response.resume();
      response.once('end', () => resolve(response.statusCode));
    }).once('error', reject).end();
  });
  assert.equal(traversal, 404);
});

test('analysis routes share a per-address window and emit Retry-After', async context => {
  let time = 0;
  const workflow = new Workflow(new Gemini(''));
  const base = await listen(makeServer(workflow, { rateLimit: new PostLimit(2, 60000, () => time) }), context);
  const run = async (path, extras = {}) => {
    const response = await fetch(base + '/api/' + path, {
      method: 'POST', headers: { 'content-type': 'application/json', ...extras },
      body: JSON.stringify(path === 'ask' ? { records: [], question: 'What changed?' } : { records: [] }),
    });
    await response.text();
    return response;
  };
  assert.equal((await run('review')).status, 200);
  assert.equal((await run('ask')).status, 200);
  const throttled = await run('story', { 'x-forwarded-for': '203.0.113.4', 'x-vercel-forwarded-for': '203.0.113.4' });
  assert.equal(throttled.status, 429);
  assert.equal(throttled.headers.get('retry-after'), '60');
  time = 60000;
  assert.equal((await run('story')).status, 200);
  const vercelBase = await listen(makeServer(workflow, { vercel: true, rateLimit: new PostLimit(1, 60000, () => time) }), context);
  const callVercel = forwarded => fetch(vercelBase + '/api/handler?endpoint=review', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-vercel-forwarded-for': forwarded },
    body: JSON.stringify({ records: [] }),
  });
  const firstClient = await callVercel('203.0.113.4, 10.0.0.1');
  assert.equal(firstClient.status, 200);
  await firstClient.text();
  const secondClient = await callVercel('203.0.113.5, 10.0.0.1');
  assert.equal(secondClient.status, 200);
  await secondClient.text();
  const repeatFirst = await callVercel('203.0.113.4, 10.0.0.2');
  assert.equal(repeatFirst.status, 429);
  await repeatFirst.text();
});

test('HTTP review reuses Gemini output only for identical, consented requests from the same workspace', async context => {
  let calls = 0;
  const gemini = new Gemini('test-key', 'gemini-test', async (_url, options) => {
    calls++;
    const input = JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    const ids = [input.records[0].id];
    const payload = {
      findings: [{ kind: 'Pattern', title: 'Started a log', text: 'One entry exists.', limitation: 'Only one entry.', confidence: 'Thin', ids }],
      actions: [{ period: 'Q1', title: 'Keep the log', step: 'Add an entry next week.', measure: 'Two entries.', ids }],
    };
    return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
  });
  const base = await listen(makeServer(new Workflow(gemini)), context);
  const records = [{ id: 'note-1', date: '2026-01-02', text: 'Started a log.' }];
  const scope = '38fd1d63-bf76-45ae-8736-78026e40b511';
  const run = async (extra = {}) => {
    const response = await fetch(base + '/api/review', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ records, ai: true, cacheScope: scope, ...extra }),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  assert.equal((await run()).engine, 'gemini');
  assert.equal((await run()).engine, 'gemini');
  assert.equal(calls, 1);
  assert.equal((await run({ ai: false })).engine, 'local');
  assert.equal(calls, 1);
  await run({ cacheScope: '38fd1d63-bf76-45ae-8736-78026e40b522' });
  assert.equal(calls, 2);
});

test('Vercel entry point uses the shared API and resolves the rewritten route', async context => {
  const base = await listen(createServer(vercelHandler), context);
  const response = await fetch(base + '/api/handler?endpoint=sample&persona=team');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const data = await response.json();
  assert.equal(data.persona, 'team');
  assert.ok(data.records.length >= 20);
  const result = await fetch(base + '/api/handler?endpoint=review', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ records: data.records }),
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).engine, 'local');
});
