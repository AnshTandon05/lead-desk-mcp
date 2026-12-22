/* Nirad Pipelines: Admin view (erase requests, then read-only stats and email totals). Loaded by index.html; uses the
   board's helpers through window.NLD and calls the erase actions plus /api/ad_stats, /api/ad_timeline and /api/ad_mail.
   Erase rights and reports permission are checked separately; pipeline access applies to stats and timeline, while
   ad_mail gives one board-wide total. Everything reaches the page through textContent and DOM nodes: never innerHTML. */
(function () {
  "use strict";
  var N = window.NLD;
  if (!N) return;
  var $ = function (id) { return document.getElementById(id); };
  var FLOOR = "2026-11-24", IST = 330 * 60000;
  var COLS = {
    sales: [["owned", "Owned (open)"], ["added", "Added"], ["archived", "Archived"], ["restored", "Restored"], ["status_changes", "Status changes"],
      ["owner_changes", "Owner changes"], ["notes", "Notes"], ["via_claude", "Via Claude"], ["connector_calls", "AI app calls"], ["forward", "Moved forward"], ["won", "Won"], ["lost", "Lost"],
      ["idle", "Idle over 3 days"], ["first_action_median_hours", "Median to first action"]],
    govt: [["owned", "Owned (open)"], ["added", "Added"], ["archived", "Archived"], ["restored", "Restored"], ["stage_changes", "Stage changes"],
      ["owner_changes", "Owner changes"], ["notes", "Notes"], ["connector_calls", "AI app calls"], ["forward", "Moved forward"], ["won", "Won"], ["lost", "Lost"], ["idle", "Idle over 7 days"]]
  };
  var SORTABLE = { sales: COLS.sales.map(function (c) { return c[0]; }).concat(["name"]), govt: COLS.govt.map(function (c) { return c[0]; }).concat(["name"]) };
  var ERR = { no_access: "You don't have access to the admin dashboard", bad_range: "Pick a range from 24 Nov 2026 to today (at most a year)", not_found: "That person no longer exists" };
  var S = { shown: false, data: null, erase: null, opp: null, partner: null, partnerStatus: "", partnerConverting: false, gen: 0, eraseGen: 0, mailGen: 0, oppGen: 0, partnerGen: 0,
    sort: { sales: { key: "name", dir: 1 }, govt: { key: "name", dir: 1 } } };

  function el(tag, cls, text, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  if (!$("adMail")) $("adminView").appendChild(el("div", null, null, { id: "adMail" }));
  if (!$("adOppStatus")) $("adminView").insertBefore(el("div", null, null, { id: "adOppStatus" }), $("adMail"));
  function fail(e, fallback) {
    var c = e && e.error;
    if (c === "no_access") { if (window.ADMIN) window.ADMIN.hide(); }
    if (ERR[c]) { N.toast(ERR[c], true); return; }
    N.writeFailed(e, fallback);
  }
  function istToday() { return new Date(Date.now() + IST).toISOString().slice(0, 10); }
  function when(iso) { return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST"; }
  function cell(stats, key, calls) {
    if (!stats) return "—";
    if (key === "owned") return stats.owned + " (" + stats.owned_open + ")";
    if (key === "first_action_median_hours") return stats.first_action_median_hours == null ? "—" : stats.first_action_median_hours + " h (" + stats.first_action_samples + ")";
    if (key === "connector_calls") return calls || 0;
    return stats[key];
  }
  function sortVal(p, pipe, key) { if (key === "name") return p.name.toLowerCase(); if (key === "connector_calls") return p.connector_calls || 0; var v = p[pipe] ? p[pipe][key] : null; return v == null ? -1 : v; }

  /* ---------- render ---------- */
  function renderErase() {
    var root = $("adErase"), d = S.erase, box, head, pending, recent;
    clear(root);
    if (!d) { root.style.display = "none"; return; }
    root.style.display = "";
    box = el("div", "table-card ad-card");
    head = el("div", "ad-head"); head.appendChild(el("b", null, "Erase requests"));
    head.appendChild(el("span", "hint", "Reply within 30 days")); box.appendChild(head);
    pending = el("div", null); pending.style.padding = "0 1rem 1rem";
    if (!d.pending.length) pending.appendChild(el("div", "hint", "No requests are waiting for approval."));
    d.pending.forEach(function (r) {
      var card = el("div", "note"), title = el("div", "lead-name", (r.name || "Lead") + " · " + (r.contact_mask || "no contact"));
      var meta = el("div", "meta", "Requested by " + r.requested_by + " · " + when(r.requested_at));
      var age = el("span", null, " · " + r.age_days + " days old");
      if (r.age_days >= 25) age.style.color = "var(--red)";
      meta.appendChild(age); card.appendChild(title); card.appendChild(meta);
      card.appendChild(el("div", "body", r.reason));
      card.appendChild(el("div", "hint", "Before approving: delete this person's row in the lead sheet and their arrival-alert emails. The board can't reach those."));
      if (d.rights.approve) {
        var actions = el("div", "actions"), approve = el("button", "btn btn-primary btn-sm", "Approve", { type: "button", "data-erase-approve": r.id });
        var reject = el("button", "btn btn-ghost btn-sm", "Reject", { type: "button", "data-erase-reject": r.id });
        actions.appendChild(approve); actions.appendChild(reject); card.appendChild(actions);
      }
      pending.appendChild(card);
    });
    box.appendChild(pending);
    recent = el("div", null); recent.style.padding = "0 1rem 1rem"; recent.appendChild(el("b", null, "Recent decisions"));
    if (!d.recent.length) recent.appendChild(el("div", "hint", "No decided requests yet."));
    d.recent.forEach(function (r) {
      var label = (r.name ? r.name + " · " : "") + (r.contact_mask || "no contact");
      recent.appendChild(el("div", "ev", r.status + " · " + label + " · " + (r.decided_by || "") + " · " + when(r.decided_at)));
    });
    box.appendChild(recent); root.appendChild(box);
  }
  function renderTable(pipe) {
    var d = S.data, box = el("div", "table-card ad-card");
    var head = el("div", "ad-head"); head.appendChild(el("b", null, pipe === "sales" ? "Enterprise Pipeline" : "Govt Pipeline"));
    head.appendChild(el("span", "hint", pipe === "sales" ? "Board actions by each editor; via Claude counted separately; AI app calls count all tools, not this pipeline" :
      "Board actions by each editor; AI app calls count all tools, not this pipeline"));
    box.appendChild(head);
    var scroll = el("div", "table-scroll"), table = el("table", "ad-table"), thead = el("thead"), tr = el("tr");
    var sort = S.sort[pipe];
    [["name", "Person"]].concat(COLS[pipe]).forEach(function (c) {
      var th = el("th", null, c[1], { "data-adsort": c[0], "data-pipe": pipe });
      if (sort.key === c[0]) th.appendChild(el("span", "arrow", sort.dir > 0 ? " ▲" : " ▼"));
      tr.appendChild(th);
    });
    thead.appendChild(tr); table.appendChild(thead);
    var tbody = el("tbody"), rows = d.people.filter(function (p) { return p[pipe]; }).slice();
    rows.sort(function (a, b) { var x = sortVal(a, pipe, sort.key), y = sortVal(b, pipe, sort.key); return x < y ? -sort.dir : x > y ? sort.dir : 0; });
    rows.forEach(function (p) {
      var r = el("tr", null, null, { "data-person": p.name, title: "Click for " + p.name + "'s activity" });
      var c0 = el("td", "c-lead"); c0.appendChild(el("div", "lead-name", p.name)); if (!p.active) c0.appendChild(el("div", "lead-company", "inactive"));
      r.appendChild(c0);
      COLS[pipe].forEach(function (c) { r.appendChild(el("td", "when", cell(p[pipe], c[0], p.connector_calls))); });
      tbody.appendChild(r);
    });
    var t = el("tr", "ad-team"); t.appendChild(el("td", null, "Team"));
    COLS[pipe].forEach(function (c) { t.appendChild(el("td", "when", cell(d.team[pipe], c[0], d.team.connector_calls))); });
    tbody.appendChild(t);
    table.appendChild(tbody); scroll.appendChild(table); box.appendChild(scroll);
    return box;
  }
  function istDateOf(ms) { return new Date(ms + IST).toISOString().slice(0, 10); }
  function wholeDays(iso) {
    var a = istDateOf(Date.parse(iso)), b = istToday();
    return Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);
  }
  function relWhen(iso) {
    if (!iso) return "—";
    var ms = Date.parse(iso), days = wholeDays(iso), rel, sec;
    var date = new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    if (days <= 0) {
      sec = (Date.now() - ms) / 1000;
      if (sec < 60) rel = "just now";
      else if (sec < 3600) rel = Math.floor(sec / 60) + "m ago";
      else rel = Math.floor(sec / 3600) + "h ago";
    } else rel = days + "d ago";
    return rel + " · " + date;
  }
  function actSort(a, b) {
    var aa = a.activity, bb = b.activity;
    if (aa.active_days !== bb.active_days) return aa.active_days - bb.active_days;
    if (aa.quiet_days == null && bb.quiet_days != null) return -1;
    if (bb.quiet_days == null && aa.quiet_days != null) return 1;
    if (aa.quiet_days != null && bb.quiet_days != null && aa.quiet_days !== bb.quiet_days) return bb.quiet_days - aa.quiet_days;
    var an = a.name.toLowerCase(), bn = b.name.toLowerCase();
    return an < bn ? -1 : an > bn ? 1 : 0;
  }
  function bars(daily) {
    var wrap = el("div", "ad-bars"), max = 0, i, d, h, bar;
    for (i = 0; i < daily.length; i++) if (daily[i].n > max) max = daily[i].n;
    for (i = 0; i < daily.length; i++) {
      d = daily[i];
      h = !d.n || !max ? 2 : Math.max(2, Math.round(d.n / max * 26));
      bar = el("span", "ad-bar", null, { title: d.date + ": " + d.n });
      bar.style.height = h + "px";
      if (!d.n) bar.style.opacity = "0.35";
      wrap.appendChild(bar);
    }
    return wrap;
  }
  function renderActivity() {
    var d = S.data, box = el("div", "table-card ad-card"), head = el("div", "ad-head");
    head.appendChild(el("b", null, "Activity"));
    head.appendChild(el("span", "hint", "Board actions only, least active first"));
    box.appendChild(head);
    var scroll = el("div", "table-scroll"), table = el("table", "ad-table ad-activity"), thead = el("thead"), hr = el("tr");
    ["Person", "Last active", "Active days", "Leads touched", "Last 14 days", "Last unlock"].forEach(function (label) {
      hr.appendChild(el("th", null, label));
    });
    thead.appendChild(hr); table.appendChild(thead);
    var tbody = el("tbody"), rows = d.people.slice().sort(actSort);
    rows.forEach(function (p) {
      var a = p.activity, r = el("tr", null, null, { "data-person": p.name, title: "Click for " + p.name + "'s activity" });
      var c0 = el("td", "c-lead");
      c0.appendChild(el("div", "lead-name", p.name));
      if (!p.active) c0.appendChild(el("div", "lead-company", "inactive"));
      r.appendChild(c0);
      var last = el("td");
      if (!a.last_action_at) last.appendChild(el("div", null, "No board actions yet"));
      else last.appendChild(el("div", null, relWhen(a.last_action_at)));
      if (a.quiet_days >= 3) {
        var q = el("div", "ad-quiet");
        q.appendChild(el("span", "idle idle-amber", "Quiet " + a.quiet_days + " days"));
        last.appendChild(q);
      }
      r.appendChild(last);
      r.appendChild(el("td", "when", a.active_days + " / " + a.range_days));
      r.appendChild(el("td", "when", a.leads_touched));
      var barsTd = el("td"); barsTd.appendChild(bars(a.daily)); r.appendChild(barsTd);
      r.appendChild(el("td", "when", relWhen(a.last_unlock_at)));
      tbody.appendChild(r);
    });
    table.appendChild(tbody); scroll.appendChild(table); box.appendChild(scroll);
    return box;
  }
  function render() {
    var out = $("adTables"), act = $("adActivity");
    clear(out); clear(act);
    if (!S.data) return;
    $("adRangeLabel").textContent = S.data.range.from + " to " + S.data.range.to + " (IST)";
    act.appendChild(renderActivity());
    if (S.data.orphan_deals && S.data.orphan_deals.length) {
      var box = el("div", "table-card ad-card"), head = el("div", "ad-head"), body = el("div", null);
      head.appendChild(el("b", null, "Deals with no customer and no partner")); box.appendChild(head);
      body.style.padding = "0 1rem 1rem";
      S.data.orphan_deals.forEach(function (o) {
        body.appendChild(el("div", "ev", (o.title || "Untitled deal") + " · " + o.status + " · " + (o.owner || "Unassigned") + " · " + o.id));
      });
      box.appendChild(body); out.appendChild(box);
    }
    S.data.pipelines.forEach(function (p) { out.appendChild(renderTable(p)); });
  }
  function renderMail(d) {
    var out = $("adMail"), box = el("div", "table-card ad-card"), head = el("div", "ad-head"), today = null;
    clear(out);
    head.appendChild(el("b", null, "Email from the Lead Desk (last 14 days, IST)")); box.appendChild(head);
    d.days.forEach(function (x) { if (x.day === d.today) today = x; });
    if (today && today.quota_refused) {
      var notice = el("div", "st-red", "Google refused " + today.quota_refused + " Lead Desk " + (today.quota_refused === 1 ? "email" : "emails") + " today for the daily email quota, the last at " + when(d.last_quota_refusal) + ". Emails after that may also fail until Google's quota frees up (it recovers over 24 hours).", { role: "alert" });
      notice.style.margin = ".8rem 1rem 0"; notice.style.padding = ".7rem .85rem"; notice.style.borderRadius = "8px";
      box.appendChild(notice);
    } else if (d.last_quota_refusal) {
      var last = el("div", "hint", "Last refused for quota: " + when(d.last_quota_refusal)); last.style.margin = ".8rem 1rem 0"; box.appendChild(last);
    }
    var scroll = el("div", "table-scroll"), table = el("table", "ad-table ad-activity"), thead = el("thead"), hr = el("tr"), tbody = el("tbody");
    ["Day", "Emails", "Recipients", "Failed", "Refused for quota", "Held by the caps"].forEach(function (label) { hr.appendChild(el("th", null, label)); });
    thead.appendChild(hr); table.appendChild(thead);
    d.days.forEach(function (x) {
      var r = el("tr");
      [x.day, x.emails, x.recipients, x.failed, x.quota_refused, x.held].forEach(function (v) { r.appendChild(el("td", "when", v)); });
      tbody.appendChild(r);
    });
    table.appendChild(tbody); scroll.appendChild(table); box.appendChild(scroll);
    if (d.truncated) {
      var limited = el("div", "hint", "Counts cover only the newest 5,000 email records."); limited.style.padding = ".8rem 1rem 0"; box.appendChild(limited);
    }
    var note = "Counts the Lead Desk's own email only. The webhook's lead emails and the daily ads report use the same Google account's quota, so the account sends more than this.";
    if (d.remaining) note += " Google reported " + d.remaining.n + " recipients left at " + when(d.remaining.at) + ".";
    var foot = el("div", "hint", note); foot.style.padding = ".8rem 1rem"; box.appendChild(foot);
    out.appendChild(box);
  }
  function renderOppStatus() {
    var out = $("adOppStatus"), d = S.opp, box, head, body;
    clear(out);
    if (!d) return;
    box = el("div", "table-card ad-card"); head = el("div", "ad-head");
    head.appendChild(el("b", null, d.done ? "Customers and opportunities are live" : d.conflicts.count + " contact " + (d.conflicts.count === 1 ? "clash" : "clashes") + " to resolve before the switch"));
    if (!d.done && N.state.role === "admin") {
      var convert = el("button", "btn btn-primary btn-sm", "Convert now", { type: "button", "data-opp-convert": "1" });
      if (d.conflicts.count) convert.disabled = true;
      head.appendChild(convert);
    }
    box.appendChild(head); body = el("div", null); body.style.padding = "0 1rem 1rem";
    d.conflicts.items.forEach(function (x) {
      var row = el("div", "ev"), link = el("button", "btn btn-ghost btn-sm", "Open lead · " + x.value_kind, { type: "button", "data-opp-lead": x.lead_id });
      row.appendChild(link); body.appendChild(row);
    });
    if (d.conflicts.count > d.conflicts.items.length) body.appendChild(el("div", "hint", "Showing 50 of " + d.conflicts.count + " clashes."));
    d.rebuild_warnings.forEach(function (w) {
      body.appendChild(el("div", "st-red", "Schema rebuild refused for " + w.table + " at " + when(w.at) + ": " + w.detail, { role: "alert" }));
    });
    if (d.last_gate_failure) body.appendChild(el("div", "hint", "Last conversion gate failure: " + d.last_gate_failure.reason + " · " + when(d.last_gate_failure.at)));
    box.appendChild(body); out.appendChild(box);
  }

  /* ---------- data ---------- */
  function params() { return { session: N.state.session, from: $("adFrom").value || FLOOR, to: $("adTo").value || istToday(), pipeline: $("adPipe").value }; }
  function loadStats() {
    if (!S.shown) return;
    var gen = ++S.gen;   // only the newest request may render
    var mailGen = ++S.mailGen;
    N.rpc("ad_stats", params()).then(function (d) {
      if (!S.shown || gen !== S.gen) return;
      S.data = d; render();
    }).catch(function (e) { fail(e, "Couldn't load the stats"); });
    N.rpc("ad_mail", { session: N.state.session }).then(function (d) {
      if (!S.shown || mailGen !== S.mailGen) return;
      renderMail(d);
    }).catch(function (e) {
      if (!S.shown || mailGen !== S.mailGen) return;
      fail(e, "Couldn't load the email counts");
    });
    loadOppStatus();
  }
  function loadOppStatus() {
    if (!S.shown) return;
    var gen = ++S.oppGen;
    N.rpc("ad_opp_status", { session: N.state.session }).then(function (d) {
      if (!S.shown || gen !== S.oppGen) return;
      S.opp = d; renderOppStatus();
    }).catch(function (e) { fail(e, "Couldn't load the opportunity migration status"); });
  }
  function loadErase() {
    if (!S.shown || !(N.state.erase && (N.state.erase.request || N.state.erase.approve))) return;
    var gen = ++S.eraseGen;
    N.rpc("ad_erase_list", { session: N.state.session }).then(function (d) {
      if (!S.shown || gen !== S.eraseGen) return;
      S.erase = d; renderErase();
    }).catch(function (e) { fail(e, "Couldn't load the erase requests"); });
  }
  function decide(requestId, decision) {
    if (decision === "approve" && !confirm("Approve this permanent erase? First delete the person's lead-sheet row and arrival-alert emails.")) return;
    N.rpc("ld_erase_decide", { session: N.state.session, request_id: requestId, decision: decision }).then(function () {
      N.toast(decision === "approve" ? "Lead erased" : "Erase request rejected");
      loadErase(); N.reload();
    }).catch(function (e) { fail(e, "Couldn't decide the erase request"); });
  }
  function openTimeline(name, title) {
    var gen = S.gen, p = params(); p.name = name; p.limit = 300;
    N.rpc("ad_timeline", p).then(function (d) {
      if (!S.shown || gen !== S.gen) return;
      $("adTlTitle").textContent = title || (d.name + ": activity " + d.range.from + " to " + d.range.to);
      var list = $("adTl"); clear(list);
      if (!d.items.length) list.appendChild(el("div", "hint", "No counted actions in this range."));
      d.items.forEach(function (x) {
        var ev = el("div", "ev");
        ev.appendChild(el("div", "what", (x.pipeline === "govt" ? "Govt · " : "Enterprise · ") + x.type + (x.detail ? ": " + x.detail : "") + (x.via_claude ? " (via Claude)" : "")));
        ev.appendChild(el("div", "meta", when(x.at) + (x.item ? " · " + x.item : "")));
        list.appendChild(ev);
      });
      N.openScrim("adTlScrim");
    }).catch(function (e) { fail(e, "Couldn't load the activity"); });
  }

  /* ---------- CSV (formula-neutralised) ---------- */
  function q(v) { v = v == null ? "" : String(v); if (/^\s*[=+\-@\t\r]/.test(v) && !/^\+?[\d\s()\-]+$/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  function exportCsv() {
    if (!S.data) { N.toast("Load the stats first", true); return; }
    var lines = [];
    S.data.pipelines.forEach(function (pipe) {
      var keys = COLS[pipe].map(function (c) { return c[0]; });
      lines.push(["Pipeline", "Person"].concat(COLS[pipe].map(function (c) { return c[1]; })).concat(pipe === "sales" ? ["First-action samples", "Awaiting first action"] : []).map(q).join(","));
      S.data.people.concat([{ name: "Team", sales: S.data.team.sales, govt: S.data.team.govt, connector_calls: S.data.team.connector_calls }]).forEach(function (p) {
        var s = p[pipe]; if (!s) return;
        var row = [pipe, p.name].concat(keys.map(function (k) { return k === "owned" ? s.owned + " (" + s.owned_open + " open)" : (k === "connector_calls" ? (p.connector_calls || 0) : s[k]); }));
        if (pipe === "sales") row = row.concat([s.first_action_samples, s.awaiting_first_action]);
        lines.push(row.map(q).join(","));
      });
      lines.push("");
    });
    try {
      var blob = new Blob(["﻿" + lines.join("\n")], { type: "text/csv;charset=utf-8" }), url = URL.createObjectURL(blob), a = document.createElement("a");
      a.href = url; a.download = "nirad-team-stats-" + S.data.range.from + "-to-" + S.data.range.to + ".csv"; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
      N.toast("Exported the stats");
    } catch (e) { N.toast("Export not available here", true); }
  }

  function enterpriseAdmin() { return N.state.role === "admin" && (N.state.access || []).indexOf("sales") >= 0; }
  function dupeMeta(side) {
    var n = Number(side && side.open_opportunities) || 0;
    return (side && side.account_owner || "Unassigned") + ", " + n + " open deal" + (n === 1 ? "" : "s") + (side && side.archived ? " (archived)" : "");
  }
  function renderDupesPrompt() {
    var root = $("adDupes"), box, head, body, find;
    if (!root) return;
    clear(root);
    if (!enterpriseAdmin()) { root.style.display = "none"; return; }
    root.style.display = "";
    box = el("div", "table-card ad-card"); head = el("div", "ad-head");
    head.appendChild(el("b", null, "Possible duplicates")); box.appendChild(head);
    body = el("div", null); body.style.padding = "0 1rem 1rem";
    body.appendChild(el("div", "hint", "Company names that look the same, or customers that share an email domain."));
    find = el("button", "btn btn-ghost", "Find possible duplicates", { type: "button", id: "adDupesFind" });
    find.style.minHeight = "44px"; body.appendChild(find); box.appendChild(body); root.appendChild(box);
  }
  function renderDupes(d) {
    var root = $("adDupes"), box, head, body, pairs;
    if (!root) return;
    clear(root); root.style.display = "";
    box = el("div", "table-card ad-card"); head = el("div", "ad-head");
    head.appendChild(el("b", null, "Possible duplicates")); box.appendChild(head);
    body = el("div", null); body.style.padding = "0 1rem 1rem";
    pairs = (d && d.pairs) || [];
    if (!pairs.length) body.appendChild(el("div", "hint", "No possible duplicates."));
    pairs.forEach(function (p) {
      var card = el("div", "note"), actions = el("div", "actions");
      actions.style.display = "flex"; actions.style.flexWrap = "wrap"; actions.style.gap = "8px";
      card.appendChild(el("div", "lead-name", ((p.a && p.a.name) || "Unnamed") + " and " + ((p.b && p.b.name) || "Unnamed")));
      card.appendChild(el("div", "meta", dupeMeta(p.a) + " · " + dupeMeta(p.b) + " · " + (p.reason || "")));
      ["a", "b"].forEach(function (side) {
        var row = p[side] || {}, btn = el("button", "btn btn-ghost btn-sm", "Open " + (row.name || "Unnamed"), { type: "button", "data-dupe-open": row.id || "" });
        btn.style.minHeight = "44px"; actions.appendChild(btn);
      });
      card.appendChild(actions); body.appendChild(card);
    });
    if (d && d.more) body.appendChild(el("div", "hint", "and " + d.more + " more"));
    box.appendChild(body); root.appendChild(box);
  }
  function partnerCounts(g) {
    var parts = [];
    if (g.deal_count) parts.push(g.deal_count + " deal" + (g.deal_count === 1 ? "" : "s"));
    if (g.archived_deal_count) parts.push(g.archived_deal_count + " archived deal" + (g.archived_deal_count === 1 ? "" : "s"));
    if (g.tender_count) parts.push(g.tender_count + " tender" + (g.tender_count === 1 ? "" : "s"));
    if (g.archived_tender_count) parts.push(g.archived_tender_count + " archived tender" + (g.archived_tender_count === 1 ? "" : "s"));
    if (g.partly_linked_deal_count) parts.push(g.partly_linked_deal_count + " partly linked deal" + (g.partly_linked_deal_count === 1 ? "" : "s"));
    if (g.partly_linked_tender_count) parts.push(g.partly_linked_tender_count + " partly linked tender" + (g.partly_linked_tender_count === 1 ? "" : "s"));
    return parts.join(" · ");
  }
  function renderPartnerReview() {
    var root = $("adPartner"), box, head, body, groups = S.partner && S.partner.groups || [], canConvert = groups.some(function (g) { return g.deal_count || g.archived_deal_count || g.tender_count || g.archived_tender_count; });
    if (!root) return;
    clear(root);
    if (!enterpriseAdmin()) { root.style.display = "none"; return; }
    root.style.display = ""; box = el("div", "table-card ad-card"); head = el("div", "ad-head");
    head.appendChild(el("b", null, "Partner list"));
    if (canConvert) head.appendChild(el("button", "btn btn-primary btn-sm", "Convert", { type: "button", "data-partner-convert": "1" }));
    if (S.partnerConverting && head.querySelector("[data-partner-convert]")) head.querySelector("[data-partner-convert]").disabled = true;
    head.appendChild(el("span", "hint", S.partnerStatus, { id: "adPartnerProgress", role: "status" }));
    box.appendChild(head); body = el("div", null); body.style.padding = "0 1rem 1rem";
    if (!S.partner) body.appendChild(el("div", "hint", "Loading partner names…"));
    else if (!groups.length) body.appendChild(el("div", "hint", "No unlinked partner text to review."));
    groups.forEach(function (g, i) {
      var card = el("div", "note", null, { "data-partner-group": i }), title = el("div", "lead-name", g.text), meta = partnerCounts(g), convertible = g.deal_count || g.archived_deal_count || g.tender_count || g.archived_tender_count, existing, existingField, newName, newField, clearText, skip, exact;
      if (g.is_test) title.appendChild(el("span", "chan-pill", " Test"));
      card.appendChild(title); card.appendChild(el("div", "meta", meta + (g.may_name_several ? " · may name several partners" : "")));
      if (!convertible) { body.appendChild(card); return; }
      existing = el("select", null, null, { "data-partner-existing": "1" }); existing.appendChild(el("option", null, "Choose an existing company", { value: "" }));
      (N.state.customers || []).filter(function (c) { return c.kind === "company" && !c.erased && !!c.is_test === !!g.is_test; }).forEach(function (c) {
        existing.appendChild(el("option", null, c.name, { value: c.id }));
      });
      exact = (g.suggestions || []).filter(function (p) { return p.match === "exact"; })[0];
      if (exact && Array.prototype.some.call(existing.options, function (o) { return o.value === exact.id; })) existing.value = exact.id;
      existingField = el("div", "field"); existingField.appendChild(existing); card.appendChild(existingField);
      newName = el("input", null, null, { type: "text", maxlength: "120", placeholder: "Or create a new partner", "data-partner-new": "1" });
      newField = el("div", "field"); newField.appendChild(newName); card.appendChild(newField);
      clearText = el("label", "different-company"); clearText.appendChild(el("input", null, null, { type: "checkbox", "data-partner-clear": "1" })); clearText.appendChild(el("span", null, "Not a partner: clear the text")); card.appendChild(clearText);
      skip = el("label", "different-company"); skip.appendChild(el("input", null, null, { type: "checkbox", "data-partner-skip": "1" })); skip.appendChild(el("span", null, "Skip")); card.appendChild(skip);
      body.appendChild(card);
    });
    box.appendChild(body); root.appendChild(box);
  }
  function loadPartnerReview() {
    if (!S.shown || !enterpriseAdmin()) return;
    var gen = ++S.partnerGen; S.partner = null; renderPartnerReview();
    N.rpc("ld_partner_review", { session: N.state.session }).then(function (d) {
      if (!S.shown || gen !== S.partnerGen) return; S.partner = d; renderPartnerReview();
    }).catch(function (e) { fail(e, "Couldn't load the partner list"); });
  }
  function selectedPartnerGroups() {
    var out = [], groups = S.partner && S.partner.groups || [], cards = $("adPartner").querySelectorAll("[data-partner-group]");
    [].forEach.call(cards, function (card) {
      var g = groups[Number(card.getAttribute("data-partner-group"))], targets = [], existing = card.querySelector("[data-partner-existing]"), fresh = card.querySelector("[data-partner-new]"), clearText = card.querySelector("[data-partner-clear]"), skip = card.querySelector("[data-partner-skip]");
      if (!(g.deal_count || g.archived_deal_count || g.tender_count || g.archived_tender_count)) return;
      if (existing && existing.value) targets.push(existing.value);
      if (fresh && fresh.value.trim()) targets.push({ new: fresh.value.trim() });
      out.push({ is_test: !!g.is_test, text: g.text, targets: targets, clear: !!(clearText && clearText.checked), skip: !!(skip && skip.checked) });
    });
    return out;
  }
  function convertPartners() {
    var groups = selectedPartnerGroups(), chosen = groups.filter(function (g) { return !g.skip && (g.clear || g.targets.length); }).length, progress = $("adPartnerProgress"), button = document.querySelector("#adPartner [data-partner-convert]"), review = S.partner && S.partner.groups || [], total = 0, lines = [];
    if (!chosen) { N.toast("Choose a partner or tick Skip", true); return; }
    function reviewed(g) { return review.filter(function (x) { return !!x.is_test === !!g.is_test && String(x.text || "").trim().toLowerCase().replace(/\s+/g, " ") === String(g.text || "").trim().toLowerCase().replace(/\s+/g, " "); })[0] || {}; }
    function targetName(t) { var c; if (typeof t !== "string") return t && t.new || "new partner"; c = (N.state.customers || []).filter(function (x) { return x.id === t; })[0]; return c && c.name || "partner"; }
    groups.forEach(function (g) {
      var source = reviewed(g), deals = Number(source.deal_count || 0) + Number(source.archived_deal_count || 0), tenders = Number(source.tender_count || 0) + Number(source.archived_tender_count || 0), count = deals + tenders,
        archived = Number(source.archived_deal_count || 0) + Number(source.archived_tender_count || 0), what = deals && tenders ? count + " rows (" + deals + " deal" + (deals === 1 ? "" : "s") + ", " + tenders + " tender" + (tenders === 1 ? "" : "s") + ")" : deals ? deals + " deal" + (deals === 1 ? "" : "s") : tenders + " tender" + (tenders === 1 ? "" : "s"), names;
      if (g.skip) { lines.push("Skip " + g.text); return; }
      if (g.clear) { lines.push("Clear the text on " + what + " (not a partner)" + (archived ? " (" + archived + " archived)" : "")); total += count; return; }
      if (!g.targets.length) return;
      names = g.targets.map(targetName).join(" and ");
      if (g.targets.length === 1 && typeof g.targets[0] !== "string") lines.push("Create the partner " + names + " and link " + what + (archived ? " (" + archived + " archived)" : ""));
      else lines.push("Link " + what + " to " + names + (archived ? " (" + archived + " archived)" : ""));
      total += count;
    });
    if (!confirm(lines.join("\n") + "\n\nUntouched groups stay as they are.")) return;
    S.partnerConverting = true; S.partnerStatus = "Converting… 0 of " + total; if (button) button.disabled = true; if (progress) progress.textContent = S.partnerStatus;
    function chunk(cursor, converted) {
      S.partnerStatus = "Converting… " + converted + " of " + total; if (progress) progress.textContent = S.partnerStatus;
      N.rpc("ld_partner_convert", { session: N.state.session, groups: groups, cursor: cursor || "" }).then(function (d) {
        converted += Number(d.converted) || 0;
        if (!d.done) { chunk(d.cursor, converted); return; }
        S.partnerConverting = false; S.partnerStatus = "Done: " + converted + " converted"; if (progress) { progress.textContent = S.partnerStatus; progress.scrollIntoView({ block: "nearest" }); }
        N.toast(S.partnerStatus); N.reload(); loadPartnerReview();
      }).catch(function (e) { S.partnerConverting = false; S.partnerStatus = ""; if (button) button.disabled = false; if (progress) progress.textContent = ""; fail(e, "Couldn't convert the partner list"); });
    }
    chunk("", 0);
  }

  /* ---------- wiring ---------- */
  $("adRefresh").addEventListener("click", loadStats);
  $("adExport").addEventListener("click", exportCsv);
  $("adPipe").addEventListener("change", loadStats);
  if ($("adDupes")) $("adDupes").addEventListener("click", function (e) {
    var find = e.target.closest && e.target.closest("#adDupesFind"), open = e.target.closest && e.target.closest("[data-dupe-open]");
    if (find) {
      find.disabled = true;
      N.rpc("ld_customer_lookalikes", { session: N.state.session }).then(function (d) { renderDupes(d); }, function (err) { find.disabled = false; fail(err, "Couldn't look for duplicates"); });
      return;
    }
    if (open && N.openCustomer) { if (N.state) N.state.dupeReturn = true; N.openCustomer(open.getAttribute("data-dupe-open")); }
  });
  if ($("adPartner")) $("adPartner").addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest("[data-partner-convert]")) convertPartners();
  });
  if ($("adPartner")) $("adPartner").addEventListener("change", function (e) {
    var card = e.target.closest && e.target.closest("[data-partner-group]"), existing, fresh, clearText, skip;
    if (!card) return; existing = card.querySelector("[data-partner-existing]"); fresh = card.querySelector("[data-partner-new]"); clearText = card.querySelector("[data-partner-clear]"); skip = card.querySelector("[data-partner-skip]");
    if (e.target.hasAttribute("data-partner-clear") && e.target.checked) {
      if (existing) existing.value = ""; if (fresh) fresh.value = ""; if (skip) skip.checked = false;
    } else if (e.target.hasAttribute("data-partner-skip") && e.target.checked) {
      if (existing) existing.value = ""; if (fresh) fresh.value = ""; if (clearText) clearText.checked = false;
    } else if (e.target.hasAttribute("data-partner-existing") && e.target.value) {
      if (fresh) fresh.value = ""; if (clearText) clearText.checked = false; if (skip) skip.checked = false;
    }
  });
  if ($("adPartner")) $("adPartner").addEventListener("input", function (e) {
    var card = e.target.closest && e.target.closest("[data-partner-group]"), existing, clearText, skip;
    if (!card || !e.target.hasAttribute("data-partner-new") || !e.target.value.trim()) return;
    existing = card.querySelector("[data-partner-existing]"); clearText = card.querySelector("[data-partner-clear]"); skip = card.querySelector("[data-partner-skip]");
    if (existing) existing.value = ""; if (clearText) clearText.checked = false; if (skip) skip.checked = false;
  });
  $("adErase").addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-erase-approve]"), r = e.target.closest && e.target.closest("[data-erase-reject]");
    if (a) decide(a.getAttribute("data-erase-approve"), "approve");
    else if (r) decide(r.getAttribute("data-erase-reject"), "reject");
  });
  $("adTables").addEventListener("click", function (e) {
    var th = e.target.closest && e.target.closest("th[data-adsort]");
    if (th) {
      var pipe = th.getAttribute("data-pipe"), key = th.getAttribute("data-adsort");
      if (!SORTABLE[pipe] || SORTABLE[pipe].indexOf(key) < 0) return;   // fixed allowlist
      var s = S.sort[pipe]; if (s.key === key) s.dir = -s.dir; else S.sort[pipe] = { key: key, dir: key === "name" ? 1 : -1 };
      render(); return;
    }
    var tr = e.target.closest && e.target.closest("tr[data-person]");
    if (tr) openTimeline(tr.getAttribute("data-person"));
  });
  $("adActivity").addEventListener("click", function (e) {
    var tr = e.target.closest && e.target.closest("tr[data-person]");
    if (tr) openTimeline(tr.getAttribute("data-person"), tr.getAttribute("data-person") + ": all logged actions (the activity numbers count board actions only)");
  });
  $("adOppStatus").addEventListener("click", function (e) {
    var convert = e.target.closest && e.target.closest("[data-opp-convert]");
    if (convert) {
      if (!confirm("Convert eligible leads to customers and opportunities now? This one-time switch cannot be undone from the board.")) return;
      convert.disabled = true;
      N.rpc("ld_convert_now", { session: N.state.session }).then(function (d) {
        if (!d.done) { fail(d, "Conversion did not pass its safety gate"); loadOppStatus(); return; }
        N.toast("Customers and opportunities are live"); loadOppStatus(); loadStats(); N.reload();
      }).catch(function (err) { fail(err, "Couldn't run the conversion"); loadOppStatus(); });
      return;
    }
    var b = e.target.closest && e.target.closest("[data-opp-lead]");
    if (!b) return;
    var id = b.getAttribute("data-opp-lead");
    N.showSalesPage("inbox", function () {
      N.state.showArchived = true; N.state.showTests = true;
      if ($("fArch")) $("fArch").checked = true;
      if ($("fTests")) $("fTests").checked = true;
      return N.reload().then(function () {
        var row = document.querySelector('#salesView [data-id="' + CSS.escape(id) + '"]');
        if (row) row.click(); else N.toast("That lead is outside the current list", true);
      });
    });
  });

  window.ADMIN = {
    refreshDupes: function () {
      N.rpc("ld_customer_lookalikes", { session: N.state.session }).then(function (d) {
        renderDupes(d);
        var root = $("adDupes");
        if (root && root.scrollIntoView) root.scrollIntoView({ block: "nearest" });
      }, function (err) { fail(err, "Couldn't look for duplicates"); });
    },
    show: function () {
      if (S.shown) return;
      S.shown = true; $("adminView").style.display = "";
      var today = istToday(), reports = (N.state.perms || []).indexOf("reports") >= 0;
      $("adStatsView").style.display = reports ? "" : "none";
      if (N.state.erase && (N.state.erase.request || N.state.erase.approve)) loadErase();
      else { S.erase = null; renderErase(); }
      if (enterpriseAdmin()) renderDupesPrompt();
      else if ($("adDupes")) { clear($("adDupes")); $("adDupes").style.display = "none"; }
      if (enterpriseAdmin()) loadPartnerReview();
      else if ($("adPartner")) { clear($("adPartner")); $("adPartner").style.display = "none"; }
      if (!reports) return;
      $("adFrom").min = FLOOR; $("adFrom").max = today; $("adTo").min = FLOOR; $("adTo").max = today;
      if (!$("adFrom").value) $("adFrom").value = FLOOR;
      if (!$("adTo").value) $("adTo").value = today;
      var acc = N.state.access || [], sel = $("adPipe"); clear(sel);
      [["all", "Both pipelines"], ["sales", "Enterprise"], ["govt", "Govt"]].forEach(function (o) {
        if (o[0] === "all" ? acc.length > 1 : acc.indexOf(o[0]) >= 0) sel.appendChild(el("option", null, o[1], { value: o[0] }));
      });
      loadStats();
    },
    hide: function () {
      S.shown = false; S.gen++; S.eraseGen++; S.mailGen++; S.oppGen++; S.partnerGen++; S.data = null; S.erase = null; S.opp = null; S.partner = null; $("adminView").style.display = "none";
      if ($("adTlScrim").classList.contains("show")) N.closeScrims();
      clear($("adErase")); if ($("adDupes")) clear($("adDupes")); if ($("adPartner")) clear($("adPartner")); clear($("adTables")); clear($("adActivity")); clear($("adOppStatus")); clear($("adMail")); clear($("adTl")); $("adTlTitle").textContent = ""; $("adRangeLabel").textContent = "";
    }
  };
  if (N.view && N.view() === "admin") window.ADMIN.show();
})();
