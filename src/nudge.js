// Daily nudge: one digest of open leads that need someone, so follow-up doesn't slip.
//   needs owner   open real leads with no owner
//   going stale   open leads with no plan and no activity for more than idleDays
//   due           open leads whose next-action date is today or earlier
import { CLOSED, planState, daysIdle, maskPhone } from './core.js';

export function buildDigest(store, nowMs, cfg) {
  const open = store.leads.filter((l) => !l.is_test && !l.archived && !CLOSED.includes(l.status));
  const today = new Date(nowMs).toISOString().slice(0, 10);
  const unowned = open.filter((l) => !l.owner);
  const stale = open.filter((l) => planState(l, nowMs, cfg.idleDays) === 'idle').sort((a, b) => daysIdle(b, nowMs) - daysIdle(a, nowMs));
  const due = open.filter((l) => l.next_action_at && l.next_action_at <= today);
  // The email names leads by name, company and masked phone only: no full phone numbers or addresses in mail.
  const line = (l) => `- ${l.name || '(no name)'}${l.company ? ', ' + l.company : ''} ${maskPhone(l.phone)} · ${l.status} · ${l.owner || 'no owner'} · idle ${daysIdle(l, nowMs)}d`;
  const sections = [
    ['Needs an owner', unowned], ['Going stale (no activity for more than ' + cfg.idleDays + ' days)', stale], ['Follow-ups due', due],
  ].filter(([, list]) => list.length);
  const text = sections.length
    ? sections.map(([title, list]) => `${title} (${list.length})\n${list.map(line).join('\n')}`).join('\n\n')
    : 'Nothing to chase today.';
  return { for_day: today, needs_owner: unowned.length, going_stale: stale.length, follow_ups_due: due.length,
    subject: `Lead Desk: ${stale.length} going stale, ${unowned.length} need an owner`, text };
}

// Sending is left to you: post the digest to any mail webhook (Apps Script, a transactional mail API...).
export async function sendDigest(digest, env = process.env) {
  if (!env.MAIL_WEBHOOK_URL) return { sent: false, reason: 'MAIL_WEBHOOK_URL not set (dry run)' };
  const res = await fetch(env.MAIL_WEBHOOK_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: env.DIGEST_TO, subject: digest.subject, text: digest.text }) });
  return { sent: res.ok, status: res.status };
}
