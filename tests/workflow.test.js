import assert from 'node:assert/strict';
import test from 'node:test';
import { Gemini } from '../server/gemini.ts';
import { parseSource } from '../server/parse.ts';
import { sample } from '../server/samples.ts';
import { publicEvidence } from '../server/privacy.ts';
import { readInput, Workflow } from '../server/workflow.ts';

const response = value => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ text: JSON.stringify(value) }] } }],
}));

test('duplicate sentences stay private while independent public evidence survives', () => {
  const shared = 'The same five words recur here.';
  const records = parseSource('notes.md', '- [private] ' + shared + ' Blue Lake.\n- ' + shared + ' Published the guide.\n- Blue Lake.');
  const policy = publicEvidence(records, [], [{ ids: [records[0].id, records[1].id], share: true, note: 'Do not pass along' }]);
  assert.deepEqual(policy.records.map(record => record.text), ['Published the guide.']);
  assert.deepEqual(policy.hints, [{ ids: [records[1].id], note: '' }]);
  assert.equal(policy.verify({ title: 'Blue Lake', sections: [{ ids: [records[1].id], text: 'The guide' }] }), false);
});

test('busy Gemini client falls back immediately and releases capacity after errors', async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const client = new Gemini('test-key', 'gemini-test', async () => {
    calls++;
    await gate.promise;
    throw new Error('Mock network interruption');
  });
  const workflow = new Workflow(client);
  const input = readInput({ ai: true, records: parseSource('entry.txt', 'A garden journal') });
  const pending = Array.from({ length: 8 }, () => workflow.review(input));
  assert.equal(client.available, false);
  try {
    assert.equal((await workflow.review(input)).engine, 'local');
    assert.equal(calls, 8);
  } finally {
    gate.resolve();
    await Promise.all(pending);
  }
  assert.equal(client.available, true);
});

test('both fictional profiles provide multiple formats, evidence gaps, and grounded actions', async () => {
  const workflow = new Workflow(new Gemini(''));
  for (const persona of ['personal', 'team']) {
    const data = await sample(persona);
    const evidence = new Set(data.records.map(record => record.id));
    assert.equal(data.records.length, evidence.size);
    assert.ok(new Set(data.records.map(record => record.sourceType)).size >= 3);
    const input = readInput(data);
    const review = await workflow.review(input);
    assert.equal(review.engine, 'local');
    assert.equal(review.metrics.months[5].count, 0);
    assert.equal(review.metrics.months[7].count, 0);
    assert.ok(review.actions.length > 1);
    for (const claim of [...review.findings, ...review.actions]) {
      assert.ok(claim.ids.length);
      assert.ok(claim.ids.every(id => evidence.has(id)));
    }
  }
});

test('local comparisons use both requested months and acknowledge missing comparisons', async () => {
  const workflow = new Workflow(new Gemini(''));
  const records = parseSource('energy.csv', 'date,text,energy\n2026-01,A,1\n2026-01,B,1\n2026-02,C,2\n2026-02,D,3\n2026-03,E,4\n2026-03,F,5');
  const input = readInput({ records });
  const comparison = await workflow.ask(input, { question: 'Compare energy in March and February' });
  assert.match(comparison.text, /February averaged 2.5.+March averaged 4.5/);
  assert.deepEqual(comparison.ids, records.slice(2).map(record => record.id));
  const thin = await workflow.ask(input, { question: 'Compare energy in February and April' });
  assert.match(thin.limitation, /too little evidence/);
});

test('thin evidence is explicit and spend never mixes named currencies', async () => {
  const workflow = new Workflow(new Gemini(''));
  const records = parseSource('records.csv', 'date,text,amount,currency\n2026-03-04,First,20,USD\n2026-09-08,Second,10,EUR');
  const input = readInput({ records });
  const thin = await workflow.ask(input, { question: 'Which months drained me most?' });
  assert.match(thin.text, /cannot determine/);
  assert.deepEqual(thin.ids, []);
  const spend = await workflow.ask(input, { question: 'How much did I spend?' });
  assert.match(spend.text, /20 \(USD\) and 10 \(EUR\)/);
  assert.equal(spend.ids.length, 2);
});

test('a user refinement changes the finding, plan and newly built story', async () => {
  const workflow = new Workflow(new Gemini(''));
  const data = await sample('personal');
  const base = readInput(data);
  const before = await workflow.review(base);
  const storyBefore = await workflow.story(base, '');
  const finding = before.findings[0];
  const revision = {
    title: finding.title,
    note: 'Repeated evening handoffs are the hypothesis I want to test.',
    ids: finding.ids,
    share: true,
  };
  const after = readInput({ ...data, revisions: [revision] });
  const updated = await workflow.review(after);
  assert.equal(updated.revisionCount, 1);
  assert.match(updated.findings[0].text, /evening handoffs/);
  assert.match(updated.actions[0].step, /evening handoffs/);
  const storyAfter = await workflow.story(after, '');
  assert.ok(storyAfter.verified);
  assert.notDeepEqual(storyAfter.story, storyBefore.story);
  assert.match(storyAfter.story.sections[0].text, /evening handoffs/);
  const privateRevision = await workflow.story(readInput({ ...data, revisions: [{ ...revision, share: false }] }), '');
  assert.doesNotMatch(JSON.stringify(privateRevision.story), /hypothesis I want to test/);
});

test('Gemini outputs are used when grounded and invalid references degrade to local evidence', async () => {
  const records = parseSource('journal.md', '2026-04-02: Finished review and documented one lesson.');
  const id = records[0].id;
  let sent;
  const gemini = new Gemini('test-key', 'gemini-test', async (url, options) => {
    assert.match(url, /gemini-test:generateContent$/);
    assert.equal(options.headers['x-goog-api-key'], 'test-key');
    sent = JSON.parse(options.body);
    return response({
      findings: [{ kind: 'Pattern', title: 'The lesson was documented', text: 'One entry documents the completion of a review.', limitation: 'Only one record is available.', confidence: 'Strong', ids: [id] }],
      actions: [{ period: 'Q1', title: 'Repeat the review', step: 'Write one lesson each month.', measure: 'Three lessons by Q1 end.', ids: [id] }],
    });
  });
  const input = readInput({ records, ai: true });
  const valid = await new Workflow(gemini).review(input);
  assert.equal(valid.engine, 'gemini');
  assert.equal(valid.findings[0].confidence, 'Thin');
  assert.equal(sent.generationConfig.responseMimeType, 'application/json');
  assert.ok(sent.generationConfig.responseJsonSchema.properties.findings);

  const bad = new Workflow(new Gemini('test-key', 'gemini-test', async () => response({
    text: 'An unsupported answer.', limitation: 'Unknown.', ids: [id, 'invented-id'],
  })));
  const fallback = await bad.ask(input, { question: 'What lesson was documented?' });
  assert.equal(fallback.engine, 'local');
  assert.deepEqual(fallback.ids, [id]);
});

test('share requests exclude private records, repeated passages, matched metadata, and unsafe refinement text', async () => {
  const secret = 'A violet lantern hides the lake map';
  const records = [
    ...parseSource('private.md', '2026-03-04: [private] ' + secret),
    ...parseSource('Copied notes.txt', '2026-06-04: In another log: ' + secret + ' by the gate'),
    ...parseSource('Project-Helio.csv', 'date,text\n2026-06-05,Secret item in the filename'),
    ...parseSource('public.log.txt', '2026-06-04: Finished the draft. Contact demo@example.test or +1 415-555-0132. Cost $104.'),
  ];
  const publicId = records.at(-1).id;
  const input = readInput({ records, ai: true, revisions: [{
    note: 'Link this conclusion to PＲＯＪＥＣＴ Helio.',
    title: 'Private analysis title',
    ids: [publicId],
    share: true,
  }] });
  let prompt;
  const gemini = new Gemini('test-key', 'gemini-test', async (_url, options) => {
    prompt = JSON.parse(options.body).contents[0].parts[0].text;
    return response({ title: 'A YEAR IN REVIEW', sections: [{ text: secret, ids: [publicId] }] });
  });
  const result = await new Workflow(gemini).story(input, 'Project Helio');
  assert.ok(result.verified);
  assert.equal(result.excluded, 3);
  assert.equal(result.engine, 'local', 'block model output containing the private passage');
  assert.doesNotMatch(prompt, /violet lantern|helio|demo@example|415-555|\\?\$104|public\.log|Private analysis title/iu);
  assert.doesNotMatch(JSON.stringify(result.story), /violet lantern|helio|demo@example|415-555|\\?\$104|private analysis title/iu);
});

test('sharing fails closed when everything is marked private', async () => {
  const records = parseSource('notes.txt', '[private] A brief note.');
  const input = readInput({ records });
  const story = await new Workflow(new Gemini('')).story(input, '');
  assert.equal(story.verified, false);
  assert.equal(story.story, null);
});

test('story removes suffix currencies and rupee formats, and rejects model redaction markers', async () => {
  const records = [
    ...parseSource('journal.md', '2026-06-04: Finished the draft. Paid 42 USD. Dinner cost 500 INR. Materials were Rs. 500. The total was ₹1,25,000.'),
    ...parseSource('budget.csv', 'date,description,amount,currency\n2026-07-01,Logged the materials,125000,INR'),
  ];
  let prompt;
  const gemini = new Gemini('test-key', 'gemini-test', async (_url, options) => {
    prompt = JSON.parse(options.body).contents[0].parts[0].text;
    return response({ title: 'A year in progress', sections: [{ text: 'Finished the draft. ⟦redacted⟧', ids: [records[0].id] }] });
  });
  const result = await new Workflow(gemini).story(readInput({ records, ai: true }), '');
  assert.doesNotMatch(prompt, /42 USD|500 INR|Rs\.\s*500|1,25,000|125000|⟦redacted⟧/i);
  assert.equal(result.engine, 'local');
  assert.ok(result.verified);
  const story = JSON.stringify(result.story);
  assert.match(story, /Finished the draft/);
  assert.doesNotMatch(story, /42 USD|500 INR|Rs\.\s*500|1,25,000|125000|⟦redacted⟧/i);
});

test('Gemini backs off after a 429 and resumes at the end of the cooldown', async context => {
  context.mock.timers.enable({ apis: ['Date'] });
  let calls = 0;
  const gemini = new Gemini('test-key', 'gemini-test', async () => {
    if (++calls === 1) return new Response(null, { status: 429 });
    return response({ text: 'available' });
  });
  const schema = { type: 'object' };
  assert.equal(await gemini.generate('ask', {}, schema), null);
  context.mock.timers.tick(24_999);
  assert.equal(await gemini.generate('ask', {}, schema), null);
  assert.equal(calls, 1);
  context.mock.timers.tick(1);
  assert.deepEqual(await gemini.generate('ask', {}, schema), { text: 'available' });
});
