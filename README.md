# Yearfold

Yearfold turns journals, calendars, expenses, project logs, and retrospectives into an evidence-grounded year in review. It is the final PromptWars submission for the Year-in-Review Analyst challenge.

## Who it’s for

- **Individuals** reflecting on energy, work habits, recovery, and important changes across the year.
- **Teams** reviewing delivery, interruptions, handoffs, and process changes.

The app opens with a fictional personal sample. The workspace selector also has a fictional platform-team sample and a separate **My data** workspace. Both samples combine three source types, include sparse months, and demonstrate private records.

[Open the live Yearfold workspace](https://yearfold-promptwars.vercel.app/)

## Run it

Use Node.js 22.20+ or Node.js 24 LTS. The app has zero runtime package dependencies.

~~~sh
npm start
~~~

Open [Yearfold on localhost](http://127.0.0.1:3000). In a restricted shell, use npm.cmd on Windows.

### Enable Gemini

Copy .env.example to .env and set GEMINI_API_KEY, then restart the server. GEMINI_MODEL defaults to gemini-3.5-flash-lite and can be set to another model available to your project. HOST and PORT default to 127.0.0.1 and 3000. The browser never receives the key.

Gemini is enabled for the fictional samples when configured. For your own data, select **Use Gemini for this import** in **Add sources** or enable it later in **Workspace settings**. Your first import defaults to local analysis. Later imports show your current workspace choice. When enabled, selected evidence, including records marked private for sharing, can be sent to Gemini during review and Q&A. The story request uses only its privacy-filtered input. Local mode remains available without a key, on timeout, or when validated model output is unavailable. The interface displays the review’s engine.

### Deploy to Vercel

Import the GitHub repository into Vercel, select **Other** as the framework preset, and add GEMINI_API_KEY to the deployment’s environment variables. GEMINI_MODEL is optional. The repository configuration serves public/ as static assets and sends the API routes to one Node function with the fictional samples bundled. Use the resulting deployment URL to open the same workspace. [Vercel Node runtime](https://vercel.com/docs/functions/runtimes/node-js)

## Walk through the challenge

1. Open **Personal sample** or **Team sample**, or use **Add sources** to upload or paste your own records. The overview shows the coverage for your selected year.
2. Open **Insights** and select a citation. The evidence dialog shows the actual record with its source, date, and original line, row, item, or calendar event.
3. Use **Ask Yearfold** to ask “Which months drained me most, and why?” Try a follow-up or start from **Ask about this** on an insight.
4. Choose **Challenge finding**. For example, suggest that ownership uncertainty mattered more than the number of alerts. Saving revises the findings and the **Year-ahead plan**, with concrete steps and checks. A refinement can influence the story through its shareable evidence. Opt in on the refinement to make its wording eligible for inclusion.
5. Mark a record private in **Sources**, then enter any private names or phrases in **Shareable story**. Build a preview, inspect it, and copy or download the checked text. Privacy edits and refinements invalidate the previous preview.

## Architecture

| Area | Implementation |
| --- | --- |
| Ingestion | server/parse.ts normalizes CSV, JSON, iCalendar, Markdown, and text. It preserves provenance, tags, optional energy ratings and amounts, and imported privacy marks. Batch import reports per-file failures without losing other valid sources. |
| Evidence | server/evidence.ts calculates monthly coverage and energy from the records. It ranks question and refinement matches, then selects up to 72 records for review and Q&A or 54 for stories using round-robin source and month coverage. |
| Synthesis | server/gemini.ts calls Gemini’s structured-output API with a server-side credential and a timeout. server/workflow.ts validates citations against the exact context before accepting findings, plan items, or answers. server/local.ts computes a traceable fallback from the input data. |
| Story | server/privacy.ts excludes marked records, metadata and text matching private terms, and copies of flagged passages by scanning word windows against a Set. It drops passages with common email, phone, and currency formats. Final text and citations must pass the privacy check before export. |
| Interface | public/ is a responsive, keyboard-accessible browser workspace with isolated tabs for each dataset. Records and results live in browser memory. Switching workspace preserves a loaded review in that tab without additional model calls. |

The server has no database or upload directory. It bounds request size, validates inbound records, serves the browser app with a Content Security Policy, and renders imported and generated text as text. It binds to loopback by default. A hosted instance with an API key should run behind access and quota controls appropriate for its audience.

## Performance and resource limits

- **Startup and interaction.** The browser requests configuration and the selected sample concurrently. Each server instance loads the three files for a sample concurrently and reuses the parsed result. The browser indexes evidence by ID once on import. A background review can finish without replacing the search, chat or story form while someone is typing.
- **Network.** The personal sample review request shrank from 15,657 to 147 UTF-8 bytes in the benchmark. The browser sends a sample name and privacy overrides. Uploaded evidence stays separate and travels with each request, so the server needs no persistent user workspace.
- **Model calls.** A 64-entry LRU holds successful Gemini responses for up to three minutes. Concurrent identical requests share one pending call. Only unchanged fictional sample reviews can reuse a result across tabs. Other requests use a SHA-256 key over the route, full input and random workspace ID. No raw requests or local fallback results enter the cache. Generated results can contain excerpts. Missing workspace IDs disable caching for user data.
- **Bounded work.** Review and Q&A use at most 72 evidence excerpts, stories 54, each capped at 760 characters. The server omits filenames and empty optional fields from these excerpts. At eight concurrent Gemini calls, further requests use local analysis. Each call has a 16-second deadline. Authentication, model availability, quota and service errors (401, 403, 404, 429, 503) trigger a 25-second cooldown. Other failures fall back for that request.
- **Request limits.** Review, Q&A and story POSTs share 30 requests per IP per minute. Imports have a separate 15-request allowance. Throttled requests return 429 with Retry-After. Cache, cooldown and limits are per running instance.

### Reproduce the measurements

Run `npm run benchmark` to generate a 1,200-row CSV and exercise all four HTTP endpoints over loopback with Gemini disabled. The script checks the results and reports the median of nine runs, including JSON transfer and validation. CI also runs it. These are local timings in milliseconds on Node 22.20, using the median of three benchmark runs per revision with varied execution order. Cloud inference time and browser rendering are outside this test.

| Revision | Import | Review | Energy question | Story |
| --- | ---: | ---: | ---: | ---: |
| 1f268be | 16.4 | 7.5 | 11.6 | 22.7 |
| f699cb8 | 14.7 | 7.0 | 8.3 | 14.2 |
| Current implementation | 13.1 | 6.8 | 5.6 | 14.1 |

The energy question now uses the computed monthly ratings directly and skips full-text ranking. The small differences in review and story time against f699cb8 are within run-to-run variation. For cache reuse, isolation and expiration checks, run `node --test tests/cache.test.js tests/http.test.js`.

Gemini integration uses the documented JSON response schema with the Generate Content API. [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output)

## Assumptions

- A review defaults to the newest detected year. Undated records can inform qualitative analysis but are excluded from monthly counts. CSV/text dates support ISO, full English month names with a year, and month/day/year. Calendar timestamps use the date shown in the export.
- The workspace accepts up to 1,200 records, with at most eight sources per import and 750 KiB per file. CSV files support up to 256 columns and 256 characters per normalized column name. The API enforces a 4 MiB streaming request limit. Imports are UTF-8. ICS imports use the VEVENT entries present in the calendar export. Recurrence rules stay unexpanded.
- Energy ratings are optional on a 1–5 scale. Local rankings need at least two ratings for a month comparison. They describe the available ratings and do not establish causation. Spending totals keep currencies separate.
- Privacy terms exclude matching records. Sentences that copy five consecutive words or a complete shorter sentence from private text are removed, so repeated boilerplate can hide otherwise useful evidence. A shared refinement needs all its references to be public before its wording is eligible. Rephrased ideas may evade literal matching. Mark the relevant records, add known aliases and inspect the preview before sharing. Imported privacy flags are locked in the workspace. Export is plain text and omits citations, filenames, and record IDs unless they already occur in eligible source text.
- Browser state lasts until the tab is reloaded or closed. Only the generated story is downloadable.

## Run the checks

~~~sh
npm ci
npm run check
~~~

The combined check runs TypeScript, the Node test suite and a headless Chrome workflow. Install Chrome or set BROWSER_CHANNEL to msedge for an installed Edge browser. Run npm test for the server suite alone or npm run test:browser for the browser checks. GitHub Actions runs the combined check on pushes to main and on pull requests.

The browser test uses keyboard navigation to import, inspect a citation, refine a finding, review the plan, ask a question, and download a privacy-checked story. It checks focus return, export invalidation and page overflow, and runs axe-core across all six views at 320, 401, 621, 861 and 1280 CSS pixels. Automated checks cover a subset of accessibility requirements. For a manual check, use a screen reader to follow the status announcements, inspect the monthly table and open a month from the chart.

The automated suite runs without a Gemini key. It covers parsing, gaps, citations, privacy filtering, refinement propagation, the Vercel entry point, malformed and oversized HTTP requests, per-IP throttling, cache isolation and eviction, and Gemini’s 429 cooldown. To verify with Gemini, configure a key, open a fictional sample, and run a review, question, and story preview.
