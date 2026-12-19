import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { Gemini } from '../server/gemini.ts';
import { makeServer } from '../server/index.ts';
import { Workflow } from '../server/workflow.ts';

test('HTTP routes connect import, review, Q&A, revision, and verified story', async context => {
  const app = makeServer(new Workflow(new Gemini('')));
  app.listen(0, '127.0.0.1');
  await once(app, 'listening');
  context.after(() => new Promise(resolve => app.close(resolve)));
  const base = 'http://127.0.0.1:' + app.address().port;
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
