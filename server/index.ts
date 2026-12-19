import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { basename, extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseSource } from './parse.ts';
import { sample } from './samples.ts';
import { MAX_RECORDS, object } from './types.ts';
import { readInput, Workflow } from './workflow.ts';

const maxRequest = 5 * 1024 * 1024;
const maxFile = 750 * 1024;
const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2',
};

class RequestError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

async function readBody(request: IncomingMessage) {
  if (request.headers['sec-fetch-site'] === 'cross-site') throw new RequestError('Cross-site requests are unavailable.', 403);
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError('Content-Type must be application/json.', 415);
  }
  if (Number(request.headers['content-length']) > maxRequest) {
    request.resume();
    throw new RequestError('Request exceeds the 5 MB limit.', 413);
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += bytes.length;
    if (size > maxRequest) {
      request.resume();
      throw new RequestError('Request exceeds the 5 MB limit.', 413);
    }
    chunks.push(bytes);
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
    return object(value);
  } catch { throw new RequestError('Expected a JSON object.'); }
}

function ingest(body: Record<string, unknown>) {
  if (!Array.isArray(body.files) || body.files.length < 1 || body.files.length > 8) throw new Error('Add between one and eight files.');
  const errors: Array<{ name: string; message: string }> = [];
  const records = body.files.flatMap(value => {
    const file = object(value);
    const name = typeof file.name === 'string' ? basename(file.name.replaceAll('\\', '/')).slice(0, 120) : 'Source';
    try {
      if (typeof file.content !== 'string') throw new Error('Expected a UTF-8 text file.');
      if (Buffer.byteLength(file.content) > maxFile) throw new Error('This file exceeds the 750 KB limit.');
      return parseSource(name, file.content);
    } catch (error) {
      errors.push({ name, message: error instanceof Error ? error.message : 'Unable to read the file.' });
      return [];
    }
  });
  if (records.length > MAX_RECORDS) throw new Error('This import exceeds the ' + MAX_RECORDS + ' record limit.');
  return { records, errors };
}

function json(response: ServerResponse, status: number, value: unknown) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function staticFile(response: ServerResponse, path: string, head: boolean) {
  const filename = path === '/' ? 'index.html' : path.slice(1);
  if (!/^[\w.-]+\.(?:html|js|css|woff2)$/.test(filename) || !mime[extname(filename)]) {
    return json(response, 404, { error: 'Page not found.' });
  }
  try {
    const content = await readFile(new URL('../public/' + filename, import.meta.url));
    response.writeHead(200, { 'content-type': mime[extname(filename)], 'content-length': content.length, 'cache-control': 'no-cache' });
    response.end(head ? undefined : content);
  } catch { json(response, 404, { error: 'Page not found.' }); }
}

export function makeServer(workflow = new Workflow()) {
  const server = createServer(async (request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    try {
      const url = new URL(request.url || '/', 'http://localhost');
      const path = url.pathname;
      if (request.method === 'GET' && path === '/api/config') return json(response, 200, { geminiConfigured: workflow.gemini.configured, maxRecords: MAX_RECORDS });
      if (request.method === 'GET' && path === '/api/sample') return json(response, 200, await sample(url.searchParams.get('persona') === 'team' ? 'team' : 'personal'));
      if (request.method === 'POST' && ['/api/ingest', '/api/review', '/api/ask', '/api/story'].includes(path)) {
        const body = await readBody(request);
        if (path === '/api/ingest') return json(response, 200, ingest(body));
        const input = readInput(body);
        if (path === '/api/review') return json(response, 200, await workflow.review(input));
        if (path === '/api/ask') return json(response, 200, await workflow.ask(input, body));
        return json(response, 200, await workflow.story(input, body.terms));
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && !path.startsWith('/api/')) {
        return await staticFile(response, path, request.method === 'HEAD');
      }
      return json(response, 404, { error: 'Endpoint not found.' });
    } catch (error) {
      if (response.destroyed || response.headersSent) return;
      const expected = error instanceof RequestError || (error instanceof Error && request.method === 'POST');
      return json(response, error instanceof RequestError ? error.status : expected ? 400 : 500, {
        error: expected && error instanceof Error ? error.message : 'The request could not be completed.',
      });
    }
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 12000;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || '127.0.0.1';
  makeServer().listen(port, host, () => {
    console.log('Yearfold is listening on http://' + host + ':' + port);
  });
}
