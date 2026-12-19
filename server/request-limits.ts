import { createHash } from 'node:crypto';

type Entry = { value: unknown; until: number; expires: ReturnType<typeof setTimeout> };

export function cacheKey(path: string, body: Record<string, unknown>): string | null {
  if (body.ai !== true) return null;
  // Share only the initial public demo review across tabs. Any custom evidence,
  // private selections, questions and refinements must stay workspace-specific.
  if (path === '/api/review' && (body.sample === 'team' || body.sample === 'personal')
    && body.records === undefined && Array.isArray(body.privateIds) && !body.privateIds.length
    && Array.isArray(body.revisions) && !body.revisions.length && Number.isInteger(body.year)) {
    return 'demo:' + body.sample + ':' + body.year;
  }
  if (typeof body.cacheScope !== 'string'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(body.cacheScope)) return null;
  return createHash('sha256').update(JSON.stringify([path, body])).digest('hex');
}

export class ResponseCache {
  private readonly entries = new Map<string, Entry>();
  private readonly pending = new Map<string, Promise<unknown>>();
  private readonly capacity: number;
  private readonly ttlMs: number;

  constructor(capacity = 64, ttlMs = 180_000) {
    this.capacity = capacity;
    this.ttlMs = ttlMs;
  }

  async run(key: string | null, generate: () => Promise<unknown>): Promise<unknown> {
    if (!key) return generate();
    const hit = this.entries.get(key);
    if (hit && hit.until > Date.now()) {
      this.entries.delete(key);
      this.entries.set(key, hit);
      return hit.value;
    }
    if (hit) this.remove(key);
    const running = this.pending.get(key);
    if (running) return running;
    if (this.pending.size >= this.capacity) return generate();
    const result = generate();
    this.pending.set(key, result);
    try {
      const value = await result;
      if (value && typeof value === 'object' && 'engine' in value && value.engine === 'gemini') {
        const oldest = this.entries.keys().next().value;
        if (this.entries.size >= this.capacity && oldest !== undefined) this.remove(oldest);
        const expires = setTimeout(() => this.remove(key), this.ttlMs).unref();
        this.entries.set(key, { value, expires, until: Date.now() + this.ttlMs });
      }
      return value;
    } finally {
      this.pending.delete(key);
    }
  }

  private remove(key: string) {
    clearTimeout(this.entries.get(key)?.expires);
    this.entries.delete(key);
  }
}

export class PostLimit {
  private readonly buckets = new Map<string, { count: number; until: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(limit = 30, windowMs = 60_000, now = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  retryIn(ip: string): number {
    const now = this.now();
    const bucket = this.buckets.get(ip);
    if (bucket && bucket.until > now) {
      if (bucket.count >= this.limit) return Math.ceil((bucket.until - now) / 1000);
      bucket.count++;
      return 0;
    }
    if (this.buckets.size >= 4096) {
      for (const [key, value] of this.buckets) if (value.until <= now) this.buckets.delete(key);
      if (this.buckets.size >= 4096) return Math.ceil(this.windowMs / 1000);
    }
    this.buckets.set(ip, { count: 1, until: now + this.windowMs });
    return 0;
  }
}
