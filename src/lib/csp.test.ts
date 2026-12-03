import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// EPUBs can contain scripts; the security policy in vercel.json blocks every script except the app's own.
// If the little theme script in index.html changes, its hash in vercel.json must change too, or the app breaks.
describe('content security policy', () => {
  it('allows exactly the inline scripts in index.html', () => {
    const html = readFileSync('index.html', 'utf8');
    const csp = JSON.stringify(JSON.parse(readFileSync('vercel.json', 'utf8')).headers);
    for (const [, body] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
      const h = `sha256-${createHash('sha256').update(body).digest('base64')}`;
      expect(csp).toContain(h);
    }
  });
});
