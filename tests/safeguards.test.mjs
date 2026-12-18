import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openStore } from '../src/store.js';
import { TOOLS } from '../src/tools.js';
import { config, notePii, isTest, UNTRUSTED_MARK } from '../src/core.js';
import { handle } from '../src/mcp-server.js';
import { buildDigest } from '../src/nudge.js';
import { makeHandler } from '../src/http-server.js';

const SEED = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed', 'leads.json');
const NOW = Date.parse('2026-12-15T06:00:00Z');
const fresh = () => openStore(null, SEED);              // in-memory: save() is a no-op without a file
const ctx = (over = {}) => ({ user: 'Tester', cfg: config({}), now: () => NOW, ...over });
const run = (store, name, args = {}, c = ctx()) => TOOLS.find((t) => t.name === name).run(store, c, args);

test('seed has 15 leads, all fake', () => {
  const s = fresh();
  assert.equal(s.leads.length, 15);
  for (const l of s.leads) {
    if (l.email) assert.match(l.email, /@example\.com$/);
    if (l.phone) assert.match(l.phone.replace(/\D/g, ''), /^9190000000\d\d$/);
  }
});

test('reads hide test and archived leads unless asked', () => {
  const s = fresh();
  const ids = run(s, 'search_leads', { limit: 100 }).leads.map((l) => l.id);
  assert.ok(!ids.includes('lead-13') && !ids.includes('lead-14') && !ids.includes('lead-15'));
  const all = run(s, 'search_leads', { limit: 100, include_tests: true, include_archived: true });
  assert.equal(all.count, 15);
  assert.match(run(s, 'get_lead', { id: 'lead-15' }).error, /^test_lead/);
  assert.match(run(s, 'get_lead', { id: 'lead-13' }).error, /^archived/);
  assert.equal(run(s, 'get_lead', { id: 'lead-15', include_tests: true }).ok, true);
});

test('lead fields come back inside the untrusted envelope with a data notice', () => {
  const s = fresh();
  const r = run(s, 'get_lead', { id: 'lead-01' });
  assert.ok(r.data_notice);
  assert.equal(r.lead.untrusted._, UNTRUSTED_MARK);
  assert.equal(r.lead.untrusted.name, 'Anita Rao');
  assert.equal(r.lead.name, undefined);
  assert.equal(r.notes[0].untrusted._, UNTRUSTED_MARK);
});

test('writes need confirmed: true', () => {
  const s = fresh();
  const before = s.notes.length;
  assert.match(run(s, 'add_note', { id: 'lead-02', text: 'Called, no answer.' }).error, /^confirmation_required/);
  assert.match(run(s, 'add_lead', { name: 'New Person', phone: '+91 90000 00020' }).error, /^confirmation_required/);
  assert.equal(s.notes.length, before);
  assert.equal(run(s, 'add_note', { id: 'lead-02', text: 'Called, no answer.', confirmed: true }).ok, true);
  assert.equal(s.notes.length, before + 1);
  assert.equal(s.notes.at(-1).author, 'Tester (via Claude)');
});

test('notes refuse phone numbers and email addresses, allow masked references', () => {
  const refused = ['call him on 9000000021', 'ph +91 90000 00021', '+44 20 7946 0000', 'mail priya@example.com', 'landline 022 1234 5678', '90000-00021'];
  const allowed = ['lead …0021 asked for a callback', 'PO 450012 expected by 20 Dec', 'Budget ₹4,50,000 for 15 sites', 'Meeting 2026-12-20 10:30'];
  for (const t of refused) assert.ok(notePii(t), 'should refuse: ' + t);
  for (const t of allowed) assert.equal(notePii(t), null, 'should allow: ' + t);
  const s = fresh();
  assert.match(run(s, 'add_note', { id: 'lead-02', text: 'his number is 9000000021', confirmed: true }).error, /^contains_contact_details/);
});

test('test leads need allow_test to be written to or added', () => {
  const s = fresh();
  assert.match(run(s, 'add_note', { id: 'lead-14', text: 'checked', confirmed: true }).error, /^test_lead/);
  assert.equal(run(s, 'add_note', { id: 'lead-14', text: 'checked', confirmed: true, allow_test: true }).ok, true);
  assert.ok(isTest({ name: 'TEST form' }, config({})));
  assert.match(run(s, 'add_lead', { name: 'TEST lead', phone: '+91 90000 00030', confirmed: true }).error, /^test_lead/);
  const ok = run(s, 'add_lead', { name: 'TEST lead', phone: '+91 90000 00030', confirmed: true, allow_test: true });
  assert.equal(ok.is_test, true);
});

test('add_lead dedupes on phone and only fills blank fields', () => {
  const s = fresh();
  const r = run(s, 'add_lead', { name: 'Someone Else', phone: '90000 00004', email: 'rahul@example.com', confirmed: true });
  assert.equal(r.created, false);
  assert.deepEqual(r.filled, ['email']);
  const l = s.leads.find((x) => x.id === 'lead-04');
  assert.equal(l.name, 'Rahul Menon');
  assert.equal(l.status, 'New');
});

test('writes are rate limited per user', () => {
  const s = fresh();
  const c = ctx({ cfg: { ...config({}), writesPer10Min: 2 } });
  assert.equal(run(s, 'add_note', { id: 'lead-02', text: 'one', confirmed: true }, c).ok, true);
  assert.equal(run(s, 'add_note', { id: 'lead-02', text: 'two', confirmed: true }, c).ok, true);
  assert.match(run(s, 'add_note', { id: 'lead-02', text: 'three', confirmed: true }, c).error, /^rate_limited/);
});

test('pipeline_summary counts real, unarchived leads and lists idle ones', () => {
  const r = run(fresh(), 'pipeline_summary');
  assert.equal(r.total_leads, 12);
  const idleIds = r.idle_over_3_days.leads.map((l) => l.id);
  assert.ok(idleIds.includes('lead-04'));          // New since 3 Dec, no activity
  assert.ok(!idleIds.includes('lead-03'));         // has a planned next action
  assert.ok(!idleIds.includes('lead-08'));         // Won is closed
});

test('MCP protocol: initialize, tools/list, unknown arguments refused', () => {
  const s = fresh(), c = ctx();
  const init = handle(s, c, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.match(init.result.instructions, /^SECURITY/);
  const names = handle(s, c, { jsonrpc: '2.0', id: 2, method: 'tools/list' }).result.tools.map((t) => t.name);
  assert.deepEqual(names.sort(), ['add_lead', 'add_note', 'get_lead', 'pipeline_summary', 'search_leads']);
  const bad = handle(s, c, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_lead', arguments: { id: 'lead-01', sql: 'x' } } });
  assert.equal(bad.result.isError, true);
});

test('nudge digest masks phones and skips test, archived and closed leads', () => {
  const d = buildDigest(fresh(), NOW, config({}));
  assert.ok(d.needs_owner >= 2 && d.going_stale >= 1 && d.follow_ups_due === 1);
  assert.doesNotMatch(d.text, /9000000|@example/);
  assert.doesNotMatch(d.text, /TEST|Old Enquiry|Arjun/);
});

test('ingest endpoint: same 401 for missing and wrong secret, then ingests', async () => {
  const s = fresh(), h = makeHandler(s, { INGEST_SECRET: 's3cret-for-tests' });
  const call = (headers, body) => new Promise((resolve) => {
    const res = { writeHead(code) { this.code = code; }, end(b) { resolve({ code: this.code, body: JSON.parse(b) }); } };
    h({ method: 'POST', url: '/api/ingest', headers }, res, JSON.stringify(body));
  });
  assert.equal((await call({}, { name: 'A' })).code, 401);
  assert.equal((await call({ 'x-ingest-secret': 'wrong-secret-xxx' }, { name: 'A' })).code, 401);
  const ok = await call({ 'x-ingest-secret': 's3cret-for-tests' }, { source: 'website', name: 'New Web Lead', phone: '+91 90000 00040' });
  assert.equal(ok.code, 200);
  assert.equal(ok.body.results[0].created, true);
});
