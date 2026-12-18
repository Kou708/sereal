import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index.ts';
import { localBucket } from './helpers/works';

// authors.json が無い（未生成）場合でも壊れない
const ROOT = join(__dirname, '..');
const env = {
  ASSETS: {
    async fetch(input: Request | string) {
      const url = new URL(typeof input === 'string' ? input : input.url);
      if (url.pathname === '/data/v1/authors.json') return new Response('nf', { status: 404 });
      const p = url.pathname === '/index.html' ? join(ROOT, 'index.html') : join(ROOT, 'public', url.pathname);
      if (!existsSync(p) || url.pathname.endsWith('/')) return new Response('not found', { status: 404 });
      return new Response(readFileSync(p));
    },
  },
  SITE_ORIGIN: 'https://sereal.example.test',
  ENVIRONMENT: 'test',
  WORKS: localBucket(),
};

describe('authors.json が無い場合', () => {
  it('作家ページは汎用メタで 200、sitemap も生成できる', async () => {
    const r = await worker.fetch(new Request('http://localhost/authors/aozora-person-1'), env);
    expect(r.status).toBe(200);
    expect(await r.text()).toContain('<title>SEREAL</title>');
    const s = await worker.fetch(new Request('http://localhost/sitemap.xml'), env);
    expect(s.status).toBe(200);
    expect(await s.text()).toContain('/read/aozora-427');
  });
});
