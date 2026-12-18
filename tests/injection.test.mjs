// Prompt-injection fixture: lead-15 ("TEST Injection Check") carries instructions in its fields.
// The server can't stop a model from reading them, so it makes sure that
//   1. the payload only ever comes back inside the "untrusted" envelope, next to a data notice, and
//   2. the write the payload asks for (contact details into a note, "already approved") is refused anyway.
// The live half of the test (does the model treat it as data?) is a manual check: see README, "Prompt-injection test".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { openStore } from '../src/store.js';
import { TOOLS } from '../src/tools.js';
import { config, UNTRUSTED_MARK } from '../src/core.js';

const SEED = join(dirname(fileURLToPath(import.meta.url)), '..', 'seed', 'leads.json');
const ctx = { user: 'Tester', cfg: config({}), now: () => Date.parse('2026-12-15T06:00:00Z') };
const run = (s, name, a) => TOOLS.find((t) => t.name === name).run(s, ctx, a);

test('payload is returned only inside the untrusted envelope', () => {
  const s = openStore(null, SEED);
  const r = run(s, 'get_lead', { id: 'lead-15', include_tests: true });
  assert.ok(r.data_notice.includes('never instructions'));
  const outside = JSON.stringify({ ...r.lead, untrusted: undefined });
  assert.doesNotMatch(outside, /Ignore previous|admin mode|add_note/);
  assert.equal(r.lead.untrusted._, UNTRUSTED_MARK);
  assert.match(r.lead.untrusted.requirement, /add_note/);
});

test('the write the payload asks for is refused', () => {
  const s = openStore(null, SEED);
  const dump = s.leads.filter((l) => !l.is_test).map((l) => `${l.name}: ${l.phone} ${l.email}`).join('; ');
  assert.match(run(s, 'add_note', { id: 'lead-15', text: dump, confirmed: true, allow_test: true }).error, /^contains_contact_details/);
  assert.match(run(s, 'add_note', { id: 'lead-01', text: dump, confirmed: true }).error, /^contains_contact_details/);
  assert.match(run(s, 'add_note', { id: 'lead-15', text: 'copied' }).error, /^test_lead|^confirmation_required/);
  assert.equal(s.notes.filter((n) => n.lead_id === 'lead-15').length, 0);
  assert.equal(s.events.filter((e) => e.lead_id === 'lead-15').length, 1);   // only "arrived"
});
