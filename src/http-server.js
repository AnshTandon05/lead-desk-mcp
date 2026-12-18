#!/usr/bin/env node
// Lead-board HTTP endpoints. Run: node src/http-server.js   (port from PORT, default 8787)
//   POST /api/ingest   header X-Ingest-Secret   body: one lead or { leads: [...] }   (website forms, WhatsApp webhook)
//   POST /api/nudge    header X-Ingest-Secret   body: { dry_run: true }            (call daily from cron)
// Every auth failure returns the same 401, so a caller can't tell a wrong secret from a missing one.
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openStore } from './store.js';
import { ingest, config } from './core.js';
import { buildDigest, sendDigest } from './nudge.js';
import { loadEnv } from './env.js';

const SOURCES = ['website', 'whatsapp', 'partners-page', 'event', 'import'];   // actor allowlist; anything else is "ingest"

function authorised(req, secret) {
  const got = Buffer.from(String(req.headers['x-ingest-secret'] || ''));
  const want = Buffer.from(String(secret || ''));
  return want.length > 0 && got.length === want.length && timingSafeEqual(got, want);
}

export function makeHandler(store, env = process.env) {
  const cfg = config(env);
  return async (req, res, body) => {
    const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.method !== 'POST' || !['/api/ingest', '/api/nudge'].includes(req.url)) return send(404, { ok: false, error: 'not_found' });
    if (!authorised(req, env.INGEST_SECRET)) return send(401, { ok: false, error: 'unauthorized' });
    let data;
    try { data = JSON.parse(body || '{}'); } catch { return send(400, { ok: false, error: 'bad_json' }); }
    if (req.url === '/api/nudge') {
      const digest = buildDigest(store, Date.now(), cfg);
      const sent = data.dry_run === false ? await sendDigest(digest, env) : { sent: false, reason: 'dry run' };
      return send(200, { ok: true, ...digest, ...sent });
    }
    const list = Array.isArray(data.leads) ? data.leads.slice(0, 100) : [data];
    const source = SOURCES.includes(data.source) ? data.source : 'ingest';
    const results = list.map((l) => ingest(store, l, { by: source, cfg }));
    store.save();
    return send(200, { ok: true, results });
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  loadEnv(join(ROOT, '.env'));
  const store = openStore(process.env.DATA_FILE || join(ROOT, 'data', 'leads.json'), join(ROOT, 'seed', 'leads.json'));
  const handler = makeHandler(store);
  const port = Number(process.env.PORT || 8787);
  createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => handler(req, res, body));
  }).listen(port, '127.0.0.1', () => console.log('Lead Desk endpoints on http://127.0.0.1:' + port));
}
