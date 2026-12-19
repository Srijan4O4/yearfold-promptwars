import { relevant, quote, chooseContext } from './evidence.ts';
import type { Answer, Finding, Metrics, RecordItem, Review, Revision, Story } from './types.ts';

function ids(records: RecordItem[], count = 4): string[] {
  return [...new Set(records.map(record => record.id))].slice(0, count);
}

function coverageText(metrics: Metrics): string {
  if (!metrics.year) return 'There are no dated records for a month-by-month comparison.';
  const empty = metrics.months.filter(month => !month.count).map(month => month.label);
  const thin = metrics.months.filter(month => month.count === 1).map(month => month.label);
  return [
    empty.length ? 'No records for ' + empty.join(', ') + '.' : 'Every month has at least one record.',
    thin.length ? 'Only one record for ' + thin.join(', ') + '.' : '',
    metrics.undated ? metrics.undated + ' undated records are outside the monthly counts.' : '',
  ].filter(Boolean).join(' ');
}

function ratedMonths(metrics: Metrics) {
  return metrics.months.filter(month => month.ratings >= 2).sort((first, second) => (first.energy ?? 0) - (second.energy ?? 0));
}

function monthRecords(records: RecordItem[], months: number[], rated = false): RecordItem[] {
  return months.flatMap(month => records.filter(record => Number(record.date.slice(5, 7)) === month && (!rated || record.energy !== null)).slice(0, 2));
}

export function localReview(records: RecordItem[], metrics: Metrics, revisions: Revision[]): Review {
  if (!records.length) return { findings: [], actions: [] };
  const months = ratedMonths(metrics);
  const low = months[0];
  const high = months.at(-1);
  const sorted = [...records].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'));
  const explicitlyChanged = sorted.filter(record => record.tags.some(tag => /^(turning[_-]point|process[_-]change|milestone)$/.test(tag)));
  const explicitGap = sorted.filter(record => record.tags.some(tag => /^(blind[_-]spot|unknown|risk)$/.test(tag)));
  const tagCounts = new Map<string, RecordItem[]>();
  for (const record of records) for (const tag of record.tags) {
    if (/^(private|confidential|work|personal|turning[_-]point|blind[_-]spot)$/.test(tag)) continue;
    const sameTag = tagCounts.get(tag) || [];
    sameTag.push(record);
    tagCounts.set(tag, sameTag);
  }
  const repeated = [...tagCounts].filter(([, group]) => group.length >= 2).sort((a, b) => b[1].length - a[1].length)[0];
  const findings: Finding[] = [];
  if (low && high && low !== high && low.energy !== high.energy) {
    findings.push({
      id: 'energy', kind: 'Pattern', title: low.label + ' was among the lowest-energy months',
      text: low.label + ' averaged ' + low.energy + '/5 across ' + low.ratings + ' ratings. ' + high.label + ' averaged ' + high.energy + '/5 across ' + high.ratings + '. Compare the cited entries for what changed around those periods.',
      limitation: 'The comparison includes months with two or more ratings. These are self-reported ratings from available entries, so they cannot establish a cause.',
      confidence: 'Moderate', ids: ids(monthRecords(records, [low.month, high.month], true)),
    });
  } else if (repeated) {
    const [tag, group] = repeated;
    findings.push({
      id: 'repeat', kind: 'Pattern', title: '“' + tag.replaceAll('_', ' ') + '” recurs in the records',
      text: group.length + ' records carry this tag across ' + new Set(group.map(record => record.source)).size + ' sources. The examples show how it was recorded.',
      limitation: 'Tag frequency depends on what was logged and how entries were labeled.',
      confidence: group.length > 3 ? 'Moderate' : 'Thin', ids: ids(group),
    });
  }
  if (explicitlyChanged.length) {
    const event = explicitlyChanged.find(record => record.energy !== null && record.energy >= 4) || explicitlyChanged[0];
    const next = sorted.find(record => record.date > event.date && record.energy !== null && !record.private && record.source === event.source);
    findings.push({
      id: 'change', kind: 'Turning point', title: 'A change you marked as significant',
      text: 'The ' + (event.date || 'undated') + ' entry records a shift: “' + quote(event) + '”',
      limitation: 'A dated decision or milestone is evidence that a change was recorded. Follow-up entries would help establish whether its effects lasted.',
      confidence: next ? 'Moderate' : 'Thin', ids: ids(next ? [event, next] : [event]),
    });
  }
  findings.push({
    id: 'coverage', kind: 'Blind spot', title: explicitGap.length ? 'A question the records leave open' : 'Some parts of the year are harder to assess',
    text: explicitGap.length ? 'One entry identifies an unresolved issue: “' + quote(explicitGap[0]) + '” ' + coverageText(metrics) : coverageText(metrics),
    limitation: 'A missing entry only tells us about coverage. It cannot establish what happened during that period.',
    confidence: 'Thin', ids: ids(explicitGap.length ? explicitGap : [sorted[0], sorted.at(-1)!], 2),
  });
  const latest = revisions.at(-1);
  if (latest) {
    const evidence = relevant(records, latest.note, latest.ids);
    const revision: Finding = {
      id: 'revision', kind: 'Pattern', title: 'Revisiting ' + latest.title.replace(/^Revisiting /, ''),
      text: 'Your interpretation: “' + latest.note + '” The cited entries give a starting point for testing it.',
      limitation: 'Your revision is context you supplied. The available records do not independently establish this interpretation.',
      confidence: 'Thin', ids: ids(evidence.length ? evidence : sorted, 3),
    };
    const replaced = findings.findIndex(finding => finding.title === latest.title);
    if (replaced >= 0) findings.splice(replaced, 1);
    findings.unshift(revision);
  }
  const actions: Review['actions'] = [];
  const first = findings[0];
  if (latest) actions.push({
    period: 'Q1', title: 'Test your revised interpretation',
    step: 'Write down an observable prediction from your revision (“' + latest.note + '”). Keep a weekly log of when it holds and what contradicts it.',
    measure: 'Collect four weekly entries with at least one counterexample or a note that none was observed.', ids: first.ids,
  });
  else if (low && high && low !== high && low.energy !== high.energy) actions.push({
    period: 'Q1', title: 'Track what precedes low-energy weeks',
    step: 'Set a five-minute Friday check-in. Record your energy, the week’s biggest demand, and one activity that helped you recover.',
    measure: 'Complete six check-ins and compare weeks with similar demands by the end of Q1.', ids: ids(monthRecords(records, [low.month, high.month], true)),
  });
  if (explicitlyChanged.length) actions.push({
    period: 'Q2', title: 'Retest one change that mattered',
    step: 'Choose one recorded turning point and run the same practice for four weeks. Write down the hoped-for outcome before beginning.',
    measure: 'Review the four weekly observations and decide whether to keep, adapt, or drop the practice.', ids: ids(explicitlyChanged, 2),
  });
  actions.push({
    period: actions.length ? 'Q3' : 'Q1', title: 'Fill the biggest evidence gap',
    step: 'Review the unresolved question in the cited notes. During the next comparable period, collect one dated observation each week that could help answer it.',
    measure: 'Log four dated observations and revisit the question at the end of the month.', ids: findings.at(-1)!.ids,
  });
  if (actions.length > 1) actions.push({
    period: 'Q4', title: 'Schedule a shorter review',
    step: 'Compare your current notes with the evidence in this review. Identify a practice to keep and one question to carry forward.',
    measure: 'Reserve 30 minutes and leave with two written decisions.', ids: first.ids,
  });
  return { findings, actions };
}

export function localAnswer(records: RecordItem[], metrics: Metrics, question: string, preferred: string[]): Answer {
  const asked = question.toLowerCase();
  const words = new Set(asked.match(/[a-z]+/g));
  const named = metrics.months.filter(item => words.has(item.label.toLowerCase()));
  const months = new Set(named.map(item => item.month));
  const scoped = months.size ? records.filter(record => months.has(Number(record.date.slice(5, 7)))) : records;
  if (/\b(drain\w*|energ\w*|mood|rating\w*|tired|exhaust\w*)\b/.test(asked)) {
    const highest = /\b(peak|high(?:est)?|best|energi[sz]ed|recharg\w*)\b/.test(asked) && !/\b(drain\w*|tired|low(?:est)?)\b/.test(asked);
    const rated = named.length === 1 ? named.filter(item => item.ratings)
      : ratedMonths(metrics).filter(item => !months.size || months.has(item.month));
    if (highest) rated.reverse();
    const focused = rated.slice(0, 2);
    if (!focused.length) return { text: 'I cannot determine which period was most draining from the available ratings.', limitation: coverageText(metrics) + ' Comparing months requires at least two ratings per month.', ids: [] };
    const selected = monthRecords(records, focused.map(item => item.month), true);
    return {
      text: focused.map(item => item.label + ' averaged ' + item.energy + '/5 (' + item.ratings + (item.ratings === 1 ? ' rating).' : ' ratings).')).join(' ')
        + ' The entries describe what was happening around those ratings:\n\n'
        + selected.slice(0, 4).map(record => '“' + quote(record, 145) + '”').join('\n\n'),
      limitation: (focused.length < 2 ? 'There is too little evidence here to compare months. ' : '')
        + 'Energy ratings describe the records you have. They do not establish a cause.',
      ids: ids(selected),
    };
  }
  if (/\b(gap\w*|missing|coverage|thin|blind spot\w*)\b/.test(asked)) {
    return { text: coverageText(metrics), limitation: 'Coverage measures how much was logged. It cannot tell us what happened when no entries are present.', ids: ids(chooseContext(scoped, [], 2)) };
  }
  if (/\b(spend\w*|expenses?|spent|cost\w*|budget)\b/.test(asked)) {
    const rows = scoped.filter(record => record.amount !== null);
    const totals = new Map<string, number>();
    for (const record of rows) {
      const unit = record.currency || 'currency unspecified';
      totals.set(unit, (totals.get(unit) || 0) + record.amount!);
    }
    if (rows.length) return {
      text: 'Recorded amounts total ' + [...totals].map(([unit, value]) => value.toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' (' + unit + ')').join(' and ') + ' across ' + rows.length + ' records.',
      limitation: 'These totals cover the uploaded amounts only. Unspecified currencies cannot be verified as comparable.',
      ids: ids(rows, 12),
    };
  }
  const matches = relevant(scoped, question, preferred);
  const evidence = matches.length ? matches : months.size ? scoped : [];
  if (!evidence.length) return { text: 'I found too little evidence to answer that question.', limitation: 'Try a date, a phrase from a record, or add the source that would answer it. Gemini can interpret broader phrasing when configured.', ids: [] };
  return {
    text: evidence.slice(0, 3).map(record => '“' + quote(record) + '”').join('\n\n'),
    limitation: 'These entries match the terms or evidence you selected. They are a starting point for your interpretation.',
    ids: ids(evidence, 3),
  };
}

export function localStory(records: RecordItem[], year: number | null, focus: string[]): Story {
  const selected = new Map(records.map(record => [record.id, record]));
  const ordered = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const focused = focus.flatMap(id => selected.get(id) ? [selected.get(id)!] : []);
  const quarterly = [0, 1, 2, 3].flatMap(quarter => {
    const entries = ordered.filter(record => record.date && Math.floor((Number(record.date.slice(5, 7)) - 1) / 3) === quarter);
    const landmark = entries.find(record => record.tags.some(tag => /win|turning[_-]point|milestone/i.test(tag)));
    return landmark || entries[0] ? [landmark || entries[0]] : [];
  });
  const arranged = [...new Map([...focused.slice(0, 2), ...quarterly, ...ordered].map(record => [record.id, record])).values()].slice(0, 4);
  return {
    title: year ? 'Looking Back on ' + year : 'Looking Back',
    sections: arranged.map((record, index) => {
      const frame = index === 0 && focused.length ? 'One moment worth revisiting: ' : record.date ? 'A moment from ' + record.date.slice(0, 7) + ': ' : 'From the notes: ';
      return { text: frame + '“' + quote(record, 280) + '”', ids: [record.id] };
    }),
  };
}
