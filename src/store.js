// A JSON-file store, so the template runs with nothing but Node. Swap it for a real database
// (the original ran on Cloudflare D1) by keeping the same shape: leads, notes, events, writes.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';

export function openStore(file, seedFile) {
  let data;
  if (file && existsSync(file)) data = JSON.parse(readFileSync(file, 'utf8'));
  else if (seedFile) data = fromSeed(JSON.parse(readFileSync(seedFile, 'utf8')));
  else data = { leads: [], notes: [], events: [], writes: [] };
  const store = {
    ...data,
    newId: () => randomUUID(),
    save() {
      if (!file) return;
      mkdirSync(dirname(file), { recursive: true });
      const { leads, notes, events, writes } = store;
      writeFileSync(file, JSON.stringify({ leads, notes, events, writes }, null, 2));
    },
  };
  return store;
}

// The seed lists leads with optional notes; ids and dedupe keys are filled in here.
function fromSeed(seed) {
  const leads = [], notes = [], events = [];
  for (const s of seed.leads) {
    const { notes: sn = [], ...rest } = s;
    const l = { archived: false, is_test: false, owner: '', status: 'New', status_changed_at: null, owner_changed_at: null,
      last_note_at: null, next_action_at: null, updated_at: s.created_at, ...rest };
    l.dedupe_key = (l.is_test ? 'test:' : '') + (String(l.phone || '').replace(/\D/g, '').slice(-10) || String(l.email || '').toLowerCase());
    leads.push(l);
    events.push({ lead_id: l.id, at: l.created_at, actor: 'seed', type: 'arrived', detail: l.channel || '' });
    for (const n of sn) {
      notes.push({ id: randomUUID(), lead_id: l.id, author: n.author, created_at: n.at, text: n.text });
      l.last_note_at = [l.last_note_at, n.at].filter(Boolean).sort().pop();
    }
  }
  return { leads, notes, events, writes: [] };
}
