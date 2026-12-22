/* Nirad Pipelines: Govt pipeline view (tenders). Loaded by index.html, uses the board's helpers through window.NLD
   and talks only to /api/gv_* and the shared /api/ld_export_log. The server checks Govt access on every call. Tender
   data reaches the page only through textContent and DOM nodes: never innerHTML. Links are made only from http(s) URLs.
   List is the default. Board (localStorage nld_gv_mode) reuses the Sales board styles. */
(function () {
  "use strict";
  var N = window.NLD;
  if (!N) return;
  var $ = function (id) { return document.getElementById(id); };
  var DAY = 86400000, IST = 330 * 60000;
  var IDLE_DAYS = 7;   // open tenders: days idle is red after this many days, amber from the day before
  var STAGE_CLS = { "Identified": "st-blue", "DPR / budget approval": "st-blue", "RFP draft (spec input)": "st-blue", "Go/No-go": "st-cyan", "Pre-bid": "st-cyan", "Preparing bid": "st-violet", "Submitted": "st-amber",
    "Technical evaluation": "st-amber", "Financial evaluation": "st-amber", "Won, PO pending": "st-cyan", "PO received": "st-green", "Lost": "st-red", "Cancelled": "st-gray", "No-bid": "st-gray" };
  var PRE_SUBMISSION = ["Identified", "Go/No-go", "Pre-bid", "Preparing bid"];
  var STAGE_HELP = {
    "Identified": "we know about it; no decision yet.",
    "DPR / budget approval": "the department is preparing the project report or getting the budget approved; no RFP yet.",
    "RFP draft (spec input)": "the RFP is being written; we are helping shape the specifications.",
    "Go/No-go": "we are deciding whether to bid.",
    "Pre-bid": "we plan to bid; pre-bid meeting and queries.",
    "Preparing bid": "we are preparing our bid documents and price.",
    "Submitted": "our bid is in; waiting for evaluation.",
    "Technical evaluation": "the department is evaluating the technical bids.",
    "Financial evaluation": "the department is opening and comparing the price bids.",
    "Won, PO pending": "we won; waiting for the purchase order.",
    "PO received": "the purchase order is in. Closed, won.",
    "Lost": "another bidder won, or our bid was rejected. Closed.",
    "Cancelled": "the department cancelled the tender. Closed.",
    "No-bid": "we decided not to bid. Closed."
  };
  var PARTNER_STATUS_LABELS = { active: "Bidding", won: "Won", lost: "Lost", withdrew: "Withdrew" };
  var SORT_KEYS = ["deadline", "ref", "stage", "owner", "next", "value", "arrived", "idle", "change", "note"];   // fixed allowlist; a removed key (department) falls back to deadline
  var LABEL = { ref: "reference", title: "title", department: "department", portal: "portal", si_partner: "SI partner", value_inr: "value",
    emd_inr: "EMD", qty: "quantity", our_value_inr: "Nirad's revenue", po_q: "expected PO quarter", product: "product offered",
    win_pct: "win probability", competitors: "competitors", next_action: "next action", next_action_at: "next action date", arrived_at: "arrived date",
    bid_entity: "bidding entity", use_case: "use case",
    prebid_at: "pre-bid date", submission_at: "submission deadline", opening_at: "bid opening date", docs_url: "documents link",
    email_domains: "email domains", stage: "stage", owner: "owner" };
  var HINT = { value_inr: "a whole amount in rupees, 0 to ₹10,000 Cr", emd_inr: "EMD in rupees, not more than the value", qty: "a whole number from 0 to 10,000,000",
    our_value_inr: "Nirad's share in rupees, not more than the value", po_q: "pick an Indian financial-year quarter", product: "up to 200 characters",
    win_pct: "a whole number from 0 to 100, entered by a person", competitors: "up to 200 characters", next_action: "up to 200 characters",
    next_action_at: "a valid date", arrived_at: "a valid date no later than today", bid_entity: "pick Nirad or Example Group", use_case: "pick a use case or not set",
    prebid_at: "the pre-bid date must be on or before the submission deadline",
    opening_at: "bid opening must be on or after the submission deadline", submission_at: "a valid date", docs_url: "http(s) links only",
    email_domains: "up to 10 registrable domains, not free-mail", ref: "it is required",
    title: "it is required", owner: "pick an editor with Govt access", stage: "pick a stage", portal: "pick a portal" };
  var ERR = { no_access: "You don't have access to the Govt Pipeline", duplicate: "A tender with this portal and reference already exists",
    archived: "Restore this tender before editing it", not_found: "That tender no longer exists",
    conflict: "Someone else changed this tender while you had it open. Close it and open it again to see the latest.", empty: "Write the note first", forbidden: "Only an admin can do that" };
  // Server bad_value field -> the control that shows it. anchor is a wrapper selector; group clears together.
  var BAD_FIELDS = {
    lost_reason: { control: "gv_lost_reason", message: "Say why it was lost" },
    value_inr: { control: "gv_value" }, our_value_inr: { control: "gv_our_value" }, qty: { control: "gv_qty" },
    win_pct: { control: "gv_win_pct", anchor: ".gv-pct" },
    prebid_at: { control: "gv_pre_d", anchor: ".gv-dt", group: ["gv_pre_d", "gv_pre_t"] },
    submission_at: { control: "gv_sub_d", anchor: ".gv-dt", group: ["gv_sub_d", "gv_sub_t"] },
    opening_at: { control: "gv_open_d", anchor: ".gv-dt", group: ["gv_open_d", "gv_open_t"] },
    po_q: { control: "gv_po_q" }, docs_url: { control: "gv_docs" }, email_domains: { control: "gv_email_domains" },
    arrived_at: { control: "gv_arrived_at" }, next_action_at: { control: "gv_next_action_at" },
    emd_inr: { control: "gv_emd" }
  };
  var S = { shown: false, tenders: [], owners: [], stages: [], closed: [], portals: [], showTests: false, showArchived: false,
    q: "", stage: "all", owner: "all", partner: "all", view: "all", sort: { key: "deadline", dir: 1 }, loading: null, lastJson: "", timer: null, visibilityBound: false, openId: "", gen: 0,
    mode: "list", boardStage: "", truncated: false };

  /* ---------- tiny DOM helpers (text only) ---------- */
  function el(tag, cls, text, attrs) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = String(text);
    if (attrs) for (var k in attrs) if (Object.prototype.hasOwnProperty.call(attrs, k)) e.setAttribute(k, attrs[k]);
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function stateBox(icon, title, body) {
    var d = el("div", "state"); d.appendChild(el("div", "em", icon)); d.appendChild(el("div", "big", title)); d.appendChild(el("div", null, body)); return d;
  }
  function fail(e, fallback, noteError) {
    var c = e && e.error, spec, control, anchor, opts, shown, message, lost;
    if (c === "bad_value" && e.field) {
      spec = BAD_FIELDS[e.field]; control = spec && $(spec.control);
      message = (spec && spec.message) || "Check the " + (LABEL[e.field] || "value") + ": " + (HINT[e.field] || "invalid value");
      if (control && N.showFieldError) {
        anchor = spec.anchor && control.closest ? control.closest(spec.anchor) : null;
        opts = {}; if (anchor) opts.anchor = anchor; if (spec.group) opts.group = spec.group;
        shown = N.showFieldError(spec.control, message, opts); if (shown) return;
      }
      N.toast(message, true); return;
    }
    if (c === "no_access" && window.GOVT) { lost = N.dropNoteDrafts("govt"); N.exportDownload.drop("gvExport"); resetOwnerPartner(); window.GOVT.hide(); }   // access removed: clear the view now, not at the next poll
    if (noteError && ["no_access", "no", "locked", "unset"].indexOf(c) < 0) { noteError(); return; }
    if (ERR[c]) { N.toast(lost ? ERR[c] + ". " + N.noteNotSaved : ERR[c], true); return; }
    N.writeFailed(e, fallback);
  }

  /* ---------- dates, money, activity ---------- */
  function istToday() { return new Date(Date.now() + IST).toISOString().slice(0, 10); }
  function istDayOf(iso) { var n = Date.parse(iso); return iso && !isNaN(n) ? new Date(n + IST).toISOString().slice(0, 10) : ""; }
  function daysUntil(s) { return s ? Math.round((Date.parse(s.slice(0, 10) + "T00:00:00+05:30") - Date.parse(istToday() + "T00:00:00+05:30")) / DAY) : null; }
  function fmtDate(s) {
    if (!s) return "—";
    var t = new Date(s.slice(0, 10) + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    return s.length > 10 ? t + ", " + s.slice(11) : t;
  }
  function dayMonth(s) {
    if (!s) return "—";
    return new Date(s.slice(0, 10) + "T12:00:00+05:30").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  }
  function inr(n) { return n == null || n === "" ? "—" : "₹" + Number(n).toLocaleString("en-IN"); }
  function inrShort(n) {
    if (n == null || n === "") return "—";
    n = Number(n) || 0;
    var f = function (x) { return x.toFixed(2).replace(/\.?0+$/, ""); };
    if (n >= 1e7) return "₹" + f(n / 1e7) + " Cr";
    if (n >= 1e5) return "₹" + f(n / 1e5) + " L";
    return "₹" + n.toLocaleString("en-IN");
  }
  function isOpen(t) { return S.closed.indexOf(t.stage) < 0; }
  function preSub(t) { return PRE_SUBMISSION.indexOf(t.stage) >= 0; }
  function nextActionOverdue(t) { return isOpen(t) && !t.archived && (S.showTests || !t.is_test) && !!t.next_action_at && t.next_action_at < istToday(); }
  // Sidebar views are separate from the stage select. The date window is the KPI's; the ticks decide which rows are loaded.
  var GV_VIEWS = [
    { key: "all", label: "All" },
    { key: "open", label: "Open" },
    { key: "due", label: "Bids due in 7 days", title: "Open tenders with a submission deadline in the next 7 days" },
    { key: "overdue", label: "Next action overdue" },
    { key: "closed", label: "Closed" }
  ];
  function viewKey(key) {
    var i;
    for (i = 0; i < GV_VIEWS.length; i++) if (GV_VIEWS[i].key === key) return key;
    return "all";
  }
  function dueIn7(t) {
    var d;
    if (!isOpen(t)) return false;
    d = preSub(t) && t.submission_at ? daysUntil(t.submission_at) : null;
    return d != null && d >= 0 && d <= 7;
  }
  function matchesView(t, key) {
    key = viewKey(key);
    if (key === "open") return isOpen(t);
    if (key === "due") return dueIn7(t);
    if (key === "overdue") return isOpen(t) && !!t.next_action_at && t.next_action_at < istToday();
    if (key === "closed") return !isOpen(t);
    return true;
  }
  // Countdown to the submission deadline at Identified or from Go/No-go while a bid is being prepared: red under 3 days, amber under 7.
  function countdown(t) {
    if (!t.submission_at || !preSub(t) || t.archived) return null;
    var d = daysUntil(t.submission_at);
    if (d < 0) return { text: "passed", cls: "idle idle-red" };
    return { text: d === 0 ? "today" : d === 1 ? "1 day" : d + " days", cls: "idle " + (d < 3 ? "idle-red" : d < 7 ? "idle-amber" : "idle-green") };
  }
  function shortAgo(ts) { var d = (Date.now() - ts) / 1000; if (d < 3600) return Math.max(1, Math.floor(d / 60)) + "m"; if (d < 86400) return Math.floor(d / 3600) + "h"; return Math.floor(d / 86400) + "d"; }
  function ago(ts) {
    var n = typeof ts === "number" ? ts : Date.parse(ts), d;
    if (!ts || isNaN(n)) return "—";
    d = (Date.now() - n) / 1000;
    if (d < 60) return "just now";
    if (d < 3600) return Math.floor(d / 60) + "m ago";
    if (d < 86400) return Math.floor(d / 3600) + "h ago";
    if (d < 604800) return Math.floor(d / 86400) + "d ago";
    return new Date(n).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  }
  function arrivedDate(iso) {
    var n = Date.parse(iso);
    return iso && !isNaN(n) ? new Date(n).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—";
  }
  function idleDays(t) {
    var n = Date.parse(t.last_activity_at || t.created_at);
    return (Date.now() - (isNaN(n) ? Date.now() : n)) / DAY;
  }
  function idleClosed(t) { return !isOpen(t) || t.archived; }
  function idleClass(t) {
    var d;
    if (idleClosed(t)) return "idle-none";
    d = idleDays(t);
    return d > IDLE_DAYS ? "idle-red" : (d >= IDLE_DAYS - 1 ? "idle-amber" : "idle-green");
  }
  function visibleNotes(t) {
    var out = [], i, notes = t.notes || [];
    for (i = 0; i < notes.length; i++) if (!notes[i].redacted) out.push(notes[i]);
    return out;
  }
  function subtitle(t) {
    var a = t.title || "", b = t.department || "";
    if (a && b) return a + " · " + b;
    return a || b;
  }
  function tenderPartnerText(t, withStatus) {
    var links = t && t.partners || [];
    if (links.length) return links.map(function (p) { return p.name + (withStatus ? " (" + (PARTNER_STATUS_LABELS[p.status] || p.status) + ")" : ""); }).join(withStatus ? "; " : ", ");
    return t && t.si_partner || "";
  }
  function when(iso) { return new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }) + " IST"; }
  function quarterStart() { var d = new Date(Date.now() + IST), m = d.getUTCMonth() - d.getUTCMonth() % 3; return Date.parse(d.getUTCFullYear() + "-" + String(m + 1).padStart(2, "0") + "-01T00:00:00+05:30"); }
  function wonAt(t) {
    var i, p, from, to, evs = t.events || [];
    for (i = 0; i < evs.length; i++) {
      if (evs[i].type !== "stage change") continue;
      p = String(evs[i].detail || "").split(" → "); from = p[0]; to = p[1];
      if (to === "Won" || ((to === "Won, PO pending" || to === "PO received") && ["Won", "Won, PO pending", "PO received"].indexOf(from) < 0)) return Date.parse(evs[i].at);
    }
    return NaN;
  }
  function stripLogId(detail) { return String(detail || "").replace(/\s*\[log:[^\]]+\]\s*$/, ""); }
  function evText(e) {
    var to = (e.detail || "").split(" → ").pop();
    if (e.type === "created") return "Created";
    if (e.type === "stage change") return "Stage → " + to;
    if (e.type === "lost reason") return "Lost reason: " + e.detail;
    if (e.type === "owner change") return "Owner → " + to;
    if (e.type === "details edited") return e.detail || "Details edited";
    if (e.type === "note added") return "Note added";
    if (e.type === "note redacted") return "Note redacted";
    if (e.type === "archived") return "Archived";
    if (e.type === "restored") return "Restored";
    if (e.type === "email logged") return stripLogId(e.detail);
    if (e.type === "partner change" || e.type === "partner account") return e.detail || "Partner change";
    if (e.type === "document") return e.detail || "Document link changed";
    return e.type;
  }
  function evFull(e) {
    if (e.type === "email logged") return stripLogId(e.detail);
    if (e.type === "stage change") return "Stage: " + e.detail;
    if (e.type === "lost reason") return evText(e);
    if (e.type === "owner change") return "Owner: " + e.detail;
    if (e.type === "note redacted" && e.detail) return N.shownDetail(e.detail.charAt(0).toUpperCase() + e.detail.slice(1));
    if (e.type === "created" && e.detail) return e.detail;
    return evText(e);
  }

  /* ---------- KPIs ---------- */
  function renderKpis() {
    var L = S.tenders.filter(function (t) { return !t.is_test && !t.archived; });   // test and archived tenders never count
    var open = L.filter(isOpen), value = open.reduce(function (s, t) { return s + (Number(t.value_inr) || 0); }, 0);
    var weighted = open.reduce(function (s, t) { return s + (t.our_value_inr == null || t.win_pct == null ? 0 : Number(t.our_value_inr) * Number(t.win_pct) / 100); }, 0);
    var weightedMissing = open.filter(function (t) { return t.our_value_inr == null || t.win_pct == null; }).length;
    var due = open.filter(function (t) { var d = preSub(t) && t.submission_at ? daysUntil(t.submission_at) : null; return d != null && d >= 0 && d <= 7; }).length;
    var q = quarterStart(), won = L.filter(function (t) { var at = wonAt(t); return (t.stage === "Won, PO pending" || t.stage === "PO received") && !isNaN(at) && at >= q; });
    var wonVal = won.reduce(function (s, t) { return s + (Number(t.our_value_inr) || 0); }, 0);
    var nowQ = N.fyQuarter(new Date()), nextQ = N.qAdd(nowQ, 1);
    var poNow = open.filter(function (t) { return t.po_q === nowQ; }), poNext = open.filter(function (t) { return t.po_q === nextQ; });
    var poNowVal = poNow.reduce(function (s, t) { return s + (Number(t.our_value_inr) || 0); }, 0);
    var poNextVal = poNext.reduce(function (s, t) { return s + (Number(t.our_value_inr) || 0); }, 0);
    var cards = [
      { label: "Open tenders", value: open.length, tick: "var(--blue)", foot: "not PO received, lost, cancelled or no-bid" },
      { label: "Total open value", value: inrShort(value), tick: "var(--violet)", foot: open.length + " open" },
      { label: "Weighted pipeline", value: inrShort(weighted), tick: "var(--violet)", foot: weightedMissing + " missing revenue or probability" },
      { label: "Bids due in 7 days", value: due, tick: "var(--red)", foot: due ? "submission deadlines" : "no submission deadline this week" },
      { label: "Won this quarter", value: won.length, tick: "var(--green)", foot: won.length ? inrShort(wonVal) + " Nirad revenue" : "none yet" },
      { label: "POs expected this quarter", value: inrShort(poNowVal), tick: "var(--cyan)", foot: "Next quarter: " + inrShort(poNextVal) }
    ];
    var box = $("gvKpis"); clear(box);
    cards.forEach(function (c) {
      var k = el("div", "kpi"), lab = el("div", "label"), tick = el("span", "tick");
      tick.style.background = c.tick; lab.appendChild(tick); lab.appendChild(document.createTextNode(c.label));
      k.appendChild(lab); k.appendChild(el("div", "value", c.value)); k.appendChild(el("div", "foot", c.foot));
      box.appendChild(k);
    });
  }

  /* ---------- filters and sort ---------- */
  var filterEditor = "";
  function resetOwnerPartner() {
    S.owner = S.partner = "all";
    $("gvOwner").value = $("gvPartner").value = "all";
  }
  function legacyPartnerKey(t) { return (t.si_partner || "").trim().toLowerCase(); }
  function buildPartnerFilter() {
    var select = $("gvPartner"), accounts = [], legacy = [], seen = {};
    function add(list, key, name) {
      if (seen[key]) return;
      seen[key] = true;
      list.push({ key: key, name: name });
    }
    function group(label, list) {
      if (!list.length) return;
      var g = el("optgroup", null, null, { label: label });
      list.sort(function (a, b) { return a.name.localeCompare(b.name) || a.key.localeCompare(b.key); });
      list.forEach(function (p) { g.appendChild(el("option", null, p.name, { value: p.key })); });
      select.appendChild(g);
    }
    S.tenders.forEach(function (t) {
      var links = t.partners || [], key;
      if (links.length) links.forEach(function (p) { if (p.status !== "withdrew") add(accounts, "id:" + p.id, p.name); });
      else {
        key = legacyPartnerKey(t);
        if (key) add(legacy, "text:" + key, t.si_partner.trim());
      }
    });
    clear(select);
    select.appendChild(el("option", null, "All partners", { value: "all" }));
    group("Partner accounts", accounts);
    group("Not linked yet", legacy);
    if (!seen[S.partner]) S.partner = "all";
    select.value = S.partner;
  }
  function buildFilters() {
    var fs = $("gvStage"), prev = fs.value || S.stage;
    clear(fs); fs.appendChild(el("option", null, "All", { value: "all" }));
    S.stages.forEach(function (s) { fs.appendChild(el("option", null, s, { value: s })); });
    fs.value = S.stages.indexOf(prev) >= 0 ? prev : "all"; S.stage = fs.value;
    var fo = $("gvOwner"), prevO = fo.value || S.owner;
    clear(fo); fo.appendChild(el("option", null, "All", { value: "all" })); fo.appendChild(el("option", null, "Unassigned", { value: "__un" }));
    S.owners.forEach(function (n) { fo.appendChild(el("option", null, n, { value: n })); });
    fo.value = [].slice.call(fo.options).some(function (o) { return o.value === prevO; }) ? prevO : "all"; S.owner = fo.value;
    buildPartnerFilter();
  }
  function searchHit(t, q) {
    if (!q) return true;
    return ((t.ref || "") + " " + (t.title || "") + " " + (t.department || "") + " " + tenderPartnerText(t, false) + " " + (t.product || "") + " " +
      (t.competitors || "") + " " + (t.next_action || "") + " " + (t.use_case || "") + " " + (t.portal || "")).toLowerCase().indexOf(q) >= 0;
  }
  function ownerHit(t, owner) {
    if (owner === "__un") return !t.owner;
    if (owner !== "all") return t.owner === owner;
    return true;
  }
  function passes(t, view, owner) {
    if (!matchesView(t, view)) return false;
    if (S.stage !== "all" && t.stage !== S.stage) return false;
    if (!ownerHit(t, owner)) return false;
    if (S.partner.indexOf("id:") === 0 && !(t.partners || []).some(function (p) { return p.id === S.partner.slice(3) && p.status !== "withdrew"; })) return false;
    if (S.partner.indexOf("text:") === 0 && ((t.partners || []).length || legacyPartnerKey(t) !== S.partner.slice(5))) return false;
    return searchHit(t, S.q.trim().toLowerCase());
  }
  function filtered() { return S.tenders.filter(function (t) { return passes(t, S.view, S.owner); }); }
  function countWhere(view, owner) { return S.tenders.filter(function (t) { return passes(t, view, owner); }).length; }
  function govtSidebarRow(attr, key, label, count, on) {
    var b = el("button", "sidebar-row" + (on ? " on" : ""), null, { type: "button", "aria-pressed": on ? "true" : "false" });
    b.setAttribute(attr, key);
    b.appendChild(el("span", "sidebar-row-label", label));
    b.appendChild(el("span", "sidebar-row-count", String(count)));
    return b;
  }
  var phoneNavView = "";
  var boardChipsNeedReveal = false;
  var boardChipStages = "";
  // These rows scroll away with the page, so this never calls scrollIntoView. It only moves scrollLeft.
  // True only when the row has a width and the chip numbers are real. The view row ignores the result.
  function revealGovtPhoneChip(row, chipSel, checkOnly) {
    var selected, chips, base, left, right, width, scroll;
    if (!row) return false;
    selected = row.querySelector('[aria-pressed="true"]');
    if (!selected) return false;
    chips = row.querySelectorAll(chipSel || ".phone-view");
    if (!chips.length) return false;
    base = chips[0].offsetLeft;
    width = row.clientWidth;
    if (!(width > 0)) return false;
    if (typeof selected.offsetLeft !== "number" || typeof selected.offsetWidth !== "number" || typeof base !== "number") return false;
    if (selected.offsetLeft !== selected.offsetLeft || selected.offsetWidth !== selected.offsetWidth || base !== base) return false;
    left = selected.offsetLeft - base;
    right = left + selected.offsetWidth;
    scroll = row.scrollLeft || 0;
    if (checkOnly) return left >= scroll && right <= scroll + width;
    if (left < scroll) row.scrollLeft = left;
    else if (right > scroll + width) row.scrollLeft = right - width;
    return true;
  }
  function syncMineButton() {
    var mine = S.owners.indexOf(N.state.me) >= 0;
    $("gvMine").style.display = mine ? "" : "none";
    $("gvMine").setAttribute("aria-pressed", mine && S.owner === N.state.me ? "true" : "false");
  }
  function renderNav() {
    var views, owners, phone, list, current, phoneScroll, viewChanged;
    if (!S.shown) return;
    syncMineButton();
    views = $("gvViews"); owners = $("gvOwners"); phone = $("gvPhoneViews");
    if (!views || !owners || !phone) return;
    phoneScroll = phone.scrollLeft || 0;
    clear(views); clear(owners); clear(phone);
    current = viewKey(S.view);
    viewChanged = current !== phoneNavView;
    GV_VIEWS.forEach(function (v) {
      var n = countWhere(v.key, S.owner), on = v.key === current;
      var row = govtSidebarRow("data-gv-view", v.key, v.label, n, on);
      var chip = el("button", "phone-view" + (on ? " on" : ""), v.label + " " + n, { type: "button", "data-gv-view": v.key, "aria-pressed": on ? "true" : "false" });
      if (v.title) { row.setAttribute("title", v.title); chip.setAttribute("title", v.title); }
      views.appendChild(row); phone.appendChild(chip);
    });
    list = S.owners.map(function (name) { return { key: name, label: name }; });
    list.push({ key: "__un", label: "Unassigned" });
    list.forEach(function (o) {
      owners.appendChild(govtSidebarRow("data-gv-owner", o.key, o.label, countWhere(current, o.key), S.owner === o.key));
    });
    phone.scrollLeft = phoneScroll;
    if (viewChanged) revealGovtPhoneChip(phone);
    phoneNavView = current;
  }
  function deadlineKey(t) {   // open bids with a deadline first (nearest first), then other open tenders, then closed / archived
    if (!isOpen(t) || t.archived) return 2e13;
    if (t.submission_at && preSub(t)) return Date.parse(t.submission_at.slice(0, 10) + "T" + (t.submission_at.slice(11) || "23:59") + ":00+05:30");
    return 1e13;
  }
  function sortVal(t, k) {
    var n, notes;
    if (k === "deadline") return deadlineKey(t);
    if (k === "ref") return (t.ref || "").toLowerCase();
    if (k === "stage") return S.stages.indexOf(t.stage);
    if (k === "owner") return (t.owner || "￿").toLowerCase();
    if (k === "next") return t.next_action_at ? Date.parse(t.next_action_at + "T00:00:00+05:30") : 2e13;
    if (k === "value") return Number(t.value_inr) || 0;
    if (k === "arrived") { n = t.arrived_at ? Date.parse(t.arrived_at + "T12:00:00+05:30") : Date.parse(t.created_at); return isNaN(n) ? 0 : n; }
    if (k === "idle") return idleDays(t);
    if (k === "change") return t.events.length ? Date.parse(t.events[0].at) : 0;
    if (k === "note") { notes = visibleNotes(t); n = notes.length ? Date.parse(notes[0].created_at) : 0; return isNaN(n) ? 0 : n; }
    return 0;
  }
  function sorted(rows) {
    var k = SORT_KEYS.indexOf(S.sort.key) >= 0 ? S.sort.key : "deadline", dir = S.sort.dir;
    return rows.slice().sort(function (a, b) {
      var x, y, an, bn;
      if (k === "idle") {
        an = idleClass(a) === "idle-none"; bn = idleClass(b) === "idle-none";
        if (an !== bn) return an ? 1 : -1; // "—" after every open tender, both directions
        if (!an) { x = idleDays(a); y = idleDays(b); }
      } else if (k === "next") {
        an = !a.next_action_at; bn = !b.next_action_at;
        if (an !== bn) return an ? 1 : -1; // undated after dated tenders, both directions
        x = sortVal(a, k); y = sortVal(b, k);
      } else { x = sortVal(a, k); y = sortVal(b, k); }
      if (x < y) return -dir; if (x > y) return dir;
      return Date.parse(b.created_at) - Date.parse(a.created_at);
    });
  }

  /* ---------- stage help ---------- */
  var openStageInfo = null;
  function stageMeaning(stage) { return Object.prototype.hasOwnProperty.call(STAGE_HELP, stage) ? STAGE_HELP[stage] : ""; }
  function closeStageHelp() {
    if (!openStageInfo) return;
    $(openStageInfo.getAttribute("aria-controls")).hidden = true;
    openStageInfo.setAttribute("aria-expanded", "false");
    openStageInfo = null;
  }
  function toggleStageHelp(button) {
    var wasOpen = button === openStageInfo, box = $(button.getAttribute("aria-controls"));
    closeStageHelp();
    if (wasOpen) return;
    clear(box);
    S.stages.forEach(function (stage) {
      var meaning = stageMeaning(stage), line;
      if (!meaning) return;
      line = el("div");
      line.appendChild(el("b", null, stage + ": "));
      line.appendChild(document.createTextNode(meaning));
      box.appendChild(line);
    });
    openStageInfo = button;
    button.setAttribute("aria-expanded", "true");
    box.hidden = false;
  }

  /* ---------- table ---------- */
  function pill(text, color) { var p = el("span", "chan-pill", text); if (color) { p.style.color = color; p.style.borderColor = color; } p.style.marginLeft = ".35rem"; return p; }
  function noteButton(t) {
    return el("button", "quick-note", "✎", { type: "button", "data-gv-note": t.id, "aria-label": "Add a note to " + (t.ref || t.title) });
  }
  function tapNote(e) {
    var b = e.target.closest && e.target.closest("[data-gv-note]"), t;
    if (!b) return false;
    t = byId(b.getAttribute("data-gv-note"));
    if (t) N.openNoteBar({ kind: "tender", id: t.id, name: t.ref || t.title });
    return true;
  }
  function nextActionEl(t, card) {
    var box = card ? el("div", "board-next live-sub") : el("td", "c-next" + (isOpen(t) ? "" : " gv-closed"));
    var text = t.next_action || "";
    if (card) box.style.overflowWrap = "anywhere";
    if (t.next_action_at) box.appendChild(el(card ? "span" : "div", "when", dayMonth(t.next_action_at)));
    if (text) {
      if (card && t.next_action_at) box.appendChild(document.createTextNode(" · "));
      box.appendChild(el(card ? "span" : "div", "txt", text.length > 70 ? text.slice(0, 70) + "…" : text, { title: text }));
    }
    if (!t.next_action_at && !text) {
      if (!card) box.appendChild(el("span", "dim gv-desk-only", "—"));
      if (isOpen(t)) box.appendChild(el("span", card ? "dim" : "dim gv-phone-only", "No next action"));
    }
    if (nextActionOverdue(t)) box.appendChild(el("span", "chan-pill gv-overdue", "Overdue"));
    return box;
  }
  var rowSaves = 0, tablePending = false;
  function flushTable() { if (tablePending) renderTable(); }
  function rowConflict(sel, oldStage) {
    // Drop any deferred paint. Only a fresh load can recover this picker, even after a failed reload.
    tablePending = false; S.lastJson = "";
    sel.value = oldStage; sel.disabled = true;
    N.toast("Someone else changed this tender. Showing their change.", true);
    return load(true);
  }
  function changeRowStage(sel, id, oldStage) {
    var stage = sel.value, rev = sel.getAttribute("data-rev"), t;
    if (sel.disabled || stage === oldStage) return;
    if (stage === "Lost") {
      sel.value = oldStage;
      t = byId(id);
      if (!t || rev !== String(t.updated_at || "")) return rowConflict(sel, oldStage);
      $("toast").classList.remove("show");
      openTender(t);
      $("gv_stage").value = "Lost"; showLostReason();
      $("gv_lost_reason").focus();
      flushTable();
      return;
    }
    rowSaves++; sel.disabled = true;
    N.rpc("gv_save", { session: N.state.session, id: id, patch: { stage: stage }, expect_updated_at: rev }).then(function () {
      rowSaves--;
      N.toast("Stage → " + stage);
      return load(true);
    }, function (e) {
      rowSaves--;
      if (e && e.error === "conflict") return rowConflict(sel, oldStage);
      sel.value = oldStage; sel.disabled = false;
      fail(e, "Couldn't save the tender");
      flushTable();
    });
  }
  function rowStage(t) {
    var cls = STAGE_CLS[t.stage] || "st-gray", title = stageMeaning(t.stage), sel;
    if (t.archived || !N.state.canEdit || (N.state.access || []).indexOf("govt") < 0) return el("span", "gv-pill " + cls, t.stage, { title: title });
    sel = el("select", "gv-row-stage " + cls, null, { title: title, "aria-label": "Stage for " + t.ref, "data-rev": String(t.updated_at || "") });
    fillSelect(sel, S.stages, t.stage);
    sel.addEventListener("change", function () { changeRowStage(sel, t.id, t.stage); });
    sel.addEventListener("blur", flushTable);
    return sel;
  }
  function renderTable() {
    var rows, tb, empty, active = document.activeElement;
    // A poll may update S.tenders while the native picker is open. Keep the painted revision until blur.
    if (rowSaves || (active && !active.disabled && active.classList && active.classList.contains("gv-row-stage"))) {
      tablePending = true; return;
    }
    tablePending = false;
    renderNav();
    if (SORT_KEYS.indexOf(S.sort.key) < 0) S.sort = { key: "deadline", dir: 1 };
    rows = sorted(filtered()); tb = $("gvBody"); empty = $("gvEmpty");
    clear(tb); clear(empty);
    document.querySelectorAll("#govtView th[data-gsort]").forEach(function (th) {
      var on = th.getAttribute("data-gsort") === S.sort.key, arrow = th.querySelector(".arrow");
      if (arrow) { arrow.textContent = ""; arrow.classList.toggle("on", on); arrow.classList.toggle("desc", on && S.sort.dir < 0); }
      th.setAttribute("aria-sort", on ? (S.sort.dir > 0 ? "ascending" : "descending") : "none");
    });
    $("gvCount").textContent = rows.length + (rows.length === 1 ? " tender" : " tenders") + (rows.length !== S.tenders.length ? " of " + S.tenders.length : "");
    if (!S.tenders.length) { empty.appendChild(stateBox("🏛️", "No tenders yet", "Add the first one with “+ Add tender”.")); paintBoard(null); return; }
    if (!rows.length) { empty.appendChild(stateBox("🔍", "No tenders match these filters", "Try clearing the search or filters.")); paintBoard(null); return; }
    rows.forEach(function (t) {
      var tr = el("tr", null, null, { "data-id": t.id, title: "Click for details" });
      var sub = subtitle(t), c1 = el("td", "c-lead"), nm = el("div", "lead-name", t.ref);
      var cStage, cOwn, cVal, cDue, desk, cd, meta, bid, ic, cIdle, idle, e, cCh, notes, cNote, n, txt, shown;
      if (t.is_test) nm.appendChild(pill("TEST", "var(--amber)"));
      if (t.archived) nm.appendChild(pill("ARCHIVED"));
      if (!t.archived) c1.appendChild(noteButton(t));
      c1.appendChild(nm);
      if (sub) c1.appendChild(el("div", "lead-company", sub, { title: sub }));
      tr.appendChild(c1);
      cStage = el("td", "c-stage"); cStage.appendChild(rowStage(t));
      if (nextActionOverdue(t)) cStage.appendChild(el("span", "chan-pill gv-overdue-phone", "Overdue"));
      tr.appendChild(cStage);
      cOwn = el("td", "c-owner");
      if (t.owner) cOwn.textContent = t.owner; else cOwn.appendChild(el("span", "unassigned", "Unassigned"));
      tr.appendChild(cOwn);
      tr.appendChild(nextActionEl(t, false));
      cDue = el("td", "c-due when");
      desk = el("span", "due-desk");
      desk.appendChild(document.createTextNode(fmtDate(t.submission_at)));
      cd = countdown(t);
      if (cd) desk.appendChild(el("span", cd.cls + " gv-countdown", cd.text, { "data-countdown": cd.cls.replace("idle ", "") }));
      cDue.appendChild(desk);
      meta = el("span", "due-phone");
      meta.appendChild(document.createTextNode(t.value_inr != null && t.value_inr !== "" ? inrShort(t.value_inr) : "No value"));
      if (cd) {
        bid = cd.text === "passed" ? "Bid date passed" : cd.text === "today" ? "Bid today" : "Bid in " + cd.text;
        meta.appendChild(document.createTextNode(" · "));
        meta.appendChild(el("span", cd.cls, bid));
      }
      cDue.appendChild(meta);
      tr.appendChild(cDue);
      cVal = el("td", "c-value when", inrShort(t.value_inr)); tr.appendChild(cVal);
      tr.appendChild(el("td", "c-arrived when", dayMonth(t.arrived_at || istDayOf(t.created_at))));
      ic = idleClass(t);
      cIdle = el("td", "c-idle");
      if (ic === "idle-none") cIdle.appendChild(el("span", "idle idle-none", "—", { title: "Closed or archived" }));
      else {
        idle = el("span", "idle " + ic, null, { title: "Last activity " + ago(t.last_activity_at || t.created_at) });
        idle.appendChild(el("span", "gv-phone-only", "Idle "));
        idle.appendChild(document.createTextNode(Math.max(0, Math.floor(idleDays(t))) + "d"));
        cIdle.appendChild(idle);
      }
      tr.appendChild(cIdle);
      e = t.events[0]; cCh = el("td", "c-change");
      if (e) { cCh.appendChild(el("b", null, evText(e))); cCh.appendChild(document.createTextNode((e.actor ? " · " + N.shownName(e.actor) : "") + " · " + shortAgo(Date.parse(e.at)))); }
      else cCh.textContent = "—";
      tr.appendChild(cCh);
      notes = visibleNotes(t);
      cNote = el("td", "c-note" + (notes.length ? "" : " is-empty"));
      if (!notes.length) { cNote.appendChild(el("span", "dim", "—")); tr.className = "no-note"; }
      else {
        n = notes[0]; txt = el("div", "txt", null, { title: n.text || "" });
        txt.appendChild(el("b", null, N.shownName(n.author) + ":"));
        shown = n.text || "";
        txt.appendChild(document.createTextNode(" " + (shown.length > 110 ? shown.slice(0, 110) + "…" : shown)));
        cNote.appendChild(txt);
        if (notes.length > 1) cNote.appendChild(el("span", "note-earlier", "+" + (notes.length - 1) + " earlier"));
      }
      tr.appendChild(cNote);
      tb.appendChild(tr);
    });
    if (modeIsBoard() && !boardCount(rows)) empty.appendChild(stateBox("🔍", "No open tenders match these filters", "Try clearing the search or filters."));
    paintBoard(rows);
  }

  /* ---------- board (same rows and sort as the list; DOM only) ---------- */
  function modeIsBoard() { return S.mode === "board"; }
  function applyMode() {
    var on = modeIsBoard();
    $("govtView").classList.toggle("mode-board", on);
    [].forEach.call($("gvModeSwitch").querySelectorAll("[data-mode]"), function (b) {
      b.setAttribute("aria-pressed", b.getAttribute("data-mode") === (on ? "board" : "list") ? "true" : "false");
    });
  }
  function visibleStages() {
    var open, closed, key;
    if (S.stage && S.stage !== "all") return [S.stage];
    open = S.stages.filter(function (s) { return S.closed.indexOf(s) < 0; });
    closed = S.stages.filter(function (s) { return S.closed.indexOf(s) >= 0; });
    key = viewKey(S.view);
    if (key === "closed") return closed;
    if (key === "all") return open.concat(closed);
    return open;
  }
  function boardCount(rows) {
    var stages = visibleStages(), known = {}, i, n = 0;
    for (i = 0; i < stages.length; i++) known[stages[i]] = 1;
    for (i = 0; i < rows.length; i++) if (known[rows[i].stage]) n++;
    return n;
  }
  function chosenStage(stages) {
    var i;
    for (i = 0; i < stages.length; i++) if (stages[i] === S.boardStage) return S.boardStage;
    return stages.length ? stages[0] : "";
  }
  function stageHasRows(rows, stage) {
    var i;
    for (i = 0; i < rows.length; i++) if (rows[i].stage === stage) return true;
    return false;
  }
  // Phone shows one stage. A filter change, or a changed or forced reload, leaves an empty chosen stage for
  // the first column that has rows. A chip tap stays while that stage has rows. An unchanged poll does not reload.
  // A move here stays pending until a board paint or a resize can measure the strip. A tap does not.
  function settleChosenStage() {
    var stages = visibleStages(), rows = filtered(), i, chosen = "", next = "";
    for (i = 0; i < stages.length; i++) if (stages[i] === S.boardStage) chosen = S.boardStage;
    if (chosen && stageHasRows(rows, chosen)) return;
    for (i = 0; i < stages.length; i++) if (stageHasRows(rows, stages[i])) { next = stages[i]; break; }
    if (!next || next === S.boardStage) return;
    S.boardStage = next;
    boardChipsNeedReveal = true;
    try { localStorage.setItem("nld_gv_board_stage", S.boardStage); } catch (err) {}
  }
  function syncOpenCard() {
    var id = $("tenderScrim").classList.contains("show") ? ($("gv_id").value || "") : "";
    [].forEach.call($("gvBoard").querySelectorAll(".board-card"), function (card) {
      if (id && card.getAttribute("data-id") === id) card.classList.add("is-open");
      else card.classList.remove("is-open");
    });
  }
  function focusGvCard(card) {
    var chip;
    if (card && card.getClientRects().length) { card.focus(); return; }
    chip = $("gvBoardChips").querySelector('.board-chip[aria-pressed="true"]');
    if (chip && chip.getClientRects().length) chip.focus();
  }
  function boardValueTotal(rows) {
    var sum = 0, any = false;
    rows.forEach(function (t) {
      if (t.value_inr == null || t.value_inr === "") return;
      any = true; sum += Number(t.value_inr) || 0;
    });
    return any ? inrShort(sum) : "";
  }
  function cardEl(t, openId) {
    var b = el("button", "board-card" + (openId && openId === t.id ? " is-open" : ""), null, { type: "button", "data-id": t.id });
    var name = el("div", "board-name", t.ref || "");
    if (t.is_test) { name.appendChild(document.createTextNode(" ")); name.appendChild(el("span", "chan-pill", "TEST")); }
    if (t.archived) { name.appendChild(document.createTextNode(" ")); name.appendChild(el("span", "chan-pill", "ARCHIVED")); }
    b.appendChild(name);
    b.appendChild(el("div", "board-co", t.title || ""));
    b.appendChild(el("div", "board-co", t.department || "—"));
    var meta = el("div", "board-meta"), who = el("span", "board-who"), right = el("span", "board-qtr"), cd = countdown(t);
    if (t.owner) who.textContent = t.owner; else who.appendChild(el("span", "board-un", "Unassigned"));
    meta.appendChild(who);
    if (t.stage === "Won, PO pending" && t.po_q) right.appendChild(document.createTextNode(N.qLabel(t.po_q)));
    else if (t.value_inr != null && t.value_inr !== "") {
      right.appendChild(document.createTextNode(inrShort(t.value_inr)));
      right.appendChild(document.createTextNode(" · "));
      if (cd) right.appendChild(el("span", cd.cls, cd.text));
      else right.appendChild(document.createTextNode(fmtDate(t.submission_at)));
    } else if (cd) right.appendChild(el("span", cd.cls, cd.text));
    else right.appendChild(document.createTextNode(fmtDate(t.submission_at)));
    meta.appendChild(right);
    b.appendChild(meta);
    if (isOpen(t)) b.appendChild(nextActionEl(t, true));
    if (t.archived) return b;
    var wrapper = el("div", "note-card");
    wrapper.appendChild(b); wrapper.appendChild(noteButton(t));
    return wrapper;
  }
  function paintBoard(rows) {
    var board = $("gvBoard"), chips = $("gvBoardChips"), cols = $("gvBoardCols");
    var keepScroll = board.scrollLeft, keepChips = chips.scrollLeft, focusId = "", focusStage = "";
    var wasVisible = revealGovtPhoneChip(chips, ".board-chip", true);
    var ae = document.activeElement, i, card = null, host, stageChip = null;
    if (ae && ae.closest && board.contains(ae)) {
      host = ae.closest(".board-card");
      if (host) focusId = host.getAttribute("data-id") || "";
      else { host = ae.closest(".board-chip"); if (host) focusStage = host.getAttribute("data-stage") || ""; }
    }
    clear(chips); clear(cols);
    if (rows && modeIsBoard() && boardCount(rows)) {
      var stages = visibleStages(), stage = chosenStage(stages), stagesKey = stages.join("|"), by = {}, openId = $("tenderScrim").classList.contains("show") ? ($("gv_id").value || "") : "";
      // A shorter or longer strip makes the saved offset point at the wrong chip. Ask for a fresh reveal.
      if (stagesKey !== boardChipStages) { keepChips = 0; boardChipsNeedReveal = true; }
      boardChipStages = stagesKey;
      stages.forEach(function (st) { by[st] = []; });
      rows.forEach(function (t) { if (by[t.stage]) by[t.stage].push(t); });
      stages.forEach(function (st, idx) {
        var pressed = st === stage, hid = "gvcol" + idx, total = boardValueTotal(by[st]);
        var chip = el("button", "board-chip", null, { type: "button", "data-stage": st, "aria-pressed": pressed ? "true" : "false" });
        chip.appendChild(document.createTextNode(st + " "));
        chip.appendChild(el("span", "board-chip-n", String(by[st].length)));
        if (total) {
          chip.appendChild(document.createTextNode(" "));
          chip.appendChild(el("span", "board-total", total + (st === "PO received" ? " total" : "")));
        }
        chips.appendChild(chip);
        var sec = el("section", "board-col" + (pressed ? " is-on" : ""), null, { "aria-labelledby": hid });
        var h = el("h3", STAGE_CLS[st] || "st-gray", null, { id: hid });
        h.appendChild(el("span", "board-dot"));
        h.appendChild(el("span", "board-label", st));
        h.appendChild(el("span", "board-count", String(by[st].length)));
        if (total) h.appendChild(el("span", "board-total", total + (st === "PO received" ? " all time" : "")));
        sec.appendChild(h);
        if (!by[st].length) sec.appendChild(el("div", "board-none", "No tenders"));
        else by[st].forEach(function (t) { sec.appendChild(cardEl(t, openId)); });
        cols.appendChild(sec);
      });
      board.classList.add("has-rows");
    } else {
      board.classList.remove("has-rows");
      // The chips are gone, so the next strip must reveal its chosen stage.
      boardChipStages = "";
    }
    if (focusId) {
      var cards = cols.querySelectorAll(".board-card");
      for (i = 0; i < cards.length; i++) if (cards[i].getAttribute("data-id") === focusId) card = cards[i];
      focusGvCard(card);
    } else if (focusStage) {
      var found = chips.querySelectorAll(".board-chip");
      for (i = 0; i < found.length; i++) if (found[i].getAttribute("data-stage") === focusStage) stageChip = found[i];
      if (stageChip && stageChip.getClientRects().length) stageChip.focus();
    }
    board.scrollLeft = keepScroll;
    chips.scrollLeft = keepChips;
    // Changing totals can push a visible chip out of view. Respect a strip scrolled away by hand.
    if ((boardChipsNeedReveal || wasVisible) && chips.querySelector(".board-chip") && revealGovtPhoneChip(chips, ".board-chip")) boardChipsNeedReveal = false;
  }
  // Narrowing the window shows the strip without painting again. One timer retries only the pending reveal.
  var boardChipRevealTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(boardChipRevealTimer);
    boardChipRevealTimer = setTimeout(function () {
      boardChipRevealTimer = null;
      if (!S.shown || !modeIsBoard() || !boardChipsNeedReveal) return;
      if (revealGovtPhoneChip($("gvBoardChips"), ".board-chip")) boardChipsNeedReveal = false;
    }, 150);
  });
  function renderTruncNote() {
    var note = $("gvTruncNote");
    $("gvKpiCaption").textContent = "Whole team · not filtered" + (S.truncated ? " · newest 1,000 tenders only" : "");
    note.textContent = S.truncated ? "This board has the newest 1,000 tenders. Search, counts and the export use only these." : "";
    note.style.display = S.truncated ? "" : "none";
  }
  function renderAll() { buildFilters(); settleChosenStage(); renderKpis(); renderTable(); if (S.openId) refreshSide(); }

  /* ---------- data ---------- */
  function load(force) {
    if (!S.shown) return Promise.resolve();
    // Coalesce forced reloads and discard a reply from before Clear or a visibility change.
    if (S.loading) { if (force) S.gen++; return S.loading; }
    var gen = S.gen;
    S.loading = N.rpc("gv_list", { session: N.state.session, show_tests: S.showTests, show_archived: S.showArchived }).then(function (d) {
      if (!S.shown || gen !== S.gen) return;   // hidden (lock, switch, access removed) while this was in flight: drop it
      S.truncated = !!d.truncated;
      var j = JSON.stringify([d.tenders, d.owners]), changed = j !== S.lastJson;
      S.lastJson = j; S.owners = d.owners || []; S.stages = d.stages || []; S.closed = d.closed || []; S.portals = d.portals || []; S.tenders = d.tenders || [];
      renderTruncNote();
      if (force || changed) renderAll();   // unchanged poll: leave a tapped stage where the user put it
    }).catch(function (e) { if (gen === S.gen) fail(e, "Couldn't load the tenders"); }).then(function () {
      S.loading = null;
      if (S.shown && gen !== S.gen) return load(true);
    });
    return S.loading;
  }

  /* ---------- detail / add modal ---------- */
  function byId(id) { return S.tenders.filter(function (t) { return t.id === id; })[0]; }
  function fillSelect(sel, list, cur, blank) {
    clear(sel);
    if (blank) sel.appendChild(el("option", null, blank, { value: "" }));
    list.forEach(function (v) { sel.appendChild(el("option", null, v, { value: v })); });
    if (cur && list.indexOf(cur) < 0) sel.appendChild(el("option", null, cur, { value: cur }));
    sel.value = cur || "";
  }
  function splitDate(s) { return s ? [s.slice(0, 10), s.slice(11, 16)] : ["", ""]; }
  function joinDate(d, t) { d = (d || "").trim(); t = (t || "").trim(); return d ? (t ? d + " " + t : d) : ""; }
  function renderDocs(url) {
    var box = $("gvDocsLink"); clear(box);
    if (url && /^https?:\/\//i.test(url)) box.appendChild(el("a", null, url, { href: url, target: "_blank", rel: "noopener noreferrer" }));
    else if (url) box.textContent = url;
  }
  function docLinkUrl(value) {
    var raw = String(value || "").trim(), authority, u;
    try { authority = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/([^/?#]*)/.exec(raw); u = new URL(raw); } catch (e) { return ""; }
    if (!authority || authority[1].indexOf(":") >= 0 || u.protocol !== "https:" || u.hostname !== "example.sharepoint.com" || u.username || u.password || u.port || u.href.length > 1000) return "";
    return u.href;
  }
  function docLinkError(value) {
    return /^http:\/\/example\.sharepoint\.com(?:[\/?#]|$)/i.test(String(value || "").trim()) ? "Use the https:// link from SharePoint." : "Paste a link from Nirad's SharePoint (https://example.sharepoint.com/…).";
  }
  function sharePointFolder(name) {
    var raw = String(name || ""), lower = raw.toLowerCase(), root = "https://example.sharepoint.com/sites/Sales/Customers/";
    var bad = !raw || /["*:<>?\/\\|]/.test(raw) || /^[~.]/.test(raw) || /[. ]$/.test(raw) || /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i.test(raw) || lower === "desktop.ini" || lower === ".lock" || lower.indexOf("_vti_") >= 0 || lower === "forms";
    return { href: bad ? root : root + encodeURIComponent(raw), label: bad ? "Open the Customers library" : "Open folder in SharePoint" };
  }
  function renderTenderFolder(name) {
    var box = $("gvDocumentFolder"), folder = sharePointFolder(name), link; clear(box);
    link = el("a", null, folder.label); link.href = folder.href; link.target = "_blank"; link.rel = "noopener noreferrer"; box.appendChild(link);
  }
  function tenderDocumentMeta(d) {
    var text = "added by " + N.shownName(d.added_by || "") + " · " + when(d.added_at);
    if (d.email_id && d.email_at) text += " · from the email of " + when(d.email_at);
    return text;
  }
  function renderTenderDocuments(t) {
    var box = $("gvDocumentLinks"), form = $("gvDocumentForm"), add = $("gvDocumentAdd"); clear(box); clear(form); form.className = "";
    $("gvDocumentBox").style.display = t ? "" : "none";
    if (!t) return;
    renderTenderFolder(t.department);
    (t.documents || []).forEach(function (d) {
      var row = el("div", "customer-contact document-link-row"), main = el("span", "customer-contact-main"), link = el("a", null, d.title), actions;
      link.href = d.url; link.target = "_blank"; link.rel = "noopener noreferrer"; main.appendChild(link); main.appendChild(el("span", "live-sub", tenderDocumentMeta(d))); row.appendChild(main);
      if (!t.archived) { actions = el("span", "live-actions"); actions.appendChild(el("button", "btn btn-ghost btn-sm partner-remove", "×", { type: "button", "aria-label": "Remove " + d.title, "data-gv-document-remove": d.id })); row.appendChild(actions); }
      box.appendChild(row);
    });
    if (!(t.documents || []).length) box.appendChild(el("div", "hint document-empty", "No documents"));
    add.style.display = t.archived ? "none" : "";
  }
  function openTenderDocumentForm() {
    var t = byId(S.openId), form = $("gvDocumentForm"), title, url, hint, actions; if (!t || t.archived) return; clear(form); form.className = "live-inline-form";
    form.appendChild(el("div", "ro-banner live-form-error", null, { id: "gvDocumentError", role: "alert" }));
    title = el("input", null, null, { id: "gvDocumentTitle", maxlength: "120" }); url = el("input", null, null, { id: "gvDocumentUrl", type: "url", maxlength: "1000", placeholder: "https://example.sharepoint.com/…" });
    var titleField = el("div", "field"), urlField = el("div", "field"); titleField.appendChild(el("label", null, "Title", { "for": "gvDocumentTitle" })); titleField.appendChild(title); urlField.appendChild(el("label", null, "SharePoint link", { "for": "gvDocumentUrl" })); urlField.appendChild(url); form.appendChild(titleField); form.appendChild(urlField);
    hint = el("div", "hint", "In SharePoint: Share → Copy link → \"People with existing access\", then paste it here."); form.appendChild(hint);
    actions = el("div", "actions"); actions.appendChild(el("button", "btn btn-primary", "Save", { type: "button", "data-gv-document-save": t.id })); actions.appendChild(el("button", "btn btn-ghost", "Cancel", { type: "button", "data-gv-document-cancel": "1" })); form.appendChild(actions);
    if (form.scrollIntoView) form.scrollIntoView({ block: "center" });
  }
  function closeTenderDocumentForm() { var form = $("gvDocumentForm"); clear(form); form.className = ""; }
  function tenderDocumentError(text) { var line = $("gvDocumentError"); if (line) { line.textContent = text; line.style.display = "block"; } }
  function saveTenderDocument() {
    var t = byId(S.openId), title = $("gvDocumentTitle"), url = $("gvDocumentUrl"), href; if (!t || !title || !url) return;
    if (!title.value.trim()) { tenderDocumentError("Enter a title."); return; }
    href = docLinkUrl(url.value); if (!href) { tenderDocumentError(docLinkError(url.value)); return; }
    N.rpc("gv_doc_link", { session: N.state.session, tender_id: t.id, title: title.value.trim(), url: href }).then(function (d) {
      var existing; t.documents = d.documents || [];
      if (d.duplicate) { existing = t.documents.filter(function (x) { return x.url === href; })[0] || (d.document && d.document.title ? d.document : null); tenderDocumentError(existing && existing.title ? 'Already added as "' + existing.title + '".' : "This link is already added."); return; }
      renderTenderDocuments(t); N.toast("Document link added"); S.lastJson = ""; return load(true);
    }).catch(function (e) { tenderDocumentError((e && e.error) || "Couldn't add the document link."); });
  }
  function removeTenderDocument(id) {
    var t = byId(S.openId), link = (t && t.documents || []).filter(function (d) { return d.id === id; })[0]; if (!t || t.archived || !link) return;
    if (!confirm('Remove the link "' + link.title + '"?')) return;
    N.rpc("gv_doc_link", { session: N.state.session, id: id, remove: true }).then(function (d) {
      t.documents = d.documents || []; renderTenderDocuments(t); N.toast("Document link removed"); S.lastJson = ""; return load(true);
    }).catch(function (e) { fail(e, "Couldn't remove the document link"); });
  }
  function tenderDocumentKeydown(e) {
    if (e.key === "Enter" && (e.target.id === "gvDocumentTitle" || e.target.id === "gvDocumentUrl")) { e.preventDefault(); saveTenderDocument(); }
  }
  function pendingTenderDocumentSave() {
    var title = $("gvDocumentTitle"), url = $("gvDocumentUrl"), form = $("gvDocumentForm");
    if (!(title && title.value.trim()) && !(url && url.value.trim())) return false;
    tenderDocumentError("Save or cancel the document link first."); if (form && form.scrollIntoView) form.scrollIntoView({ block: "nearest" }); return true;
  }
  function renderTenderPartners(t) {
    var box = $("gvPartnerLinks"), legacy = $("gvPartnerLegacy"), pick = $("gv_partner_pick"), name = $("gv_partner_new");
    clear(box); clear(pick); pick.appendChild(el("option", null, "Choose a partner to add…", { value: "" }));
    if (legacy) legacy.textContent = t && t.earlier_partner_text ? "Earlier partner text: " + t.earlier_partner_text : t && !(t.partners || []).length && t.si_partner ? "Partner (not linked yet): " + t.si_partner : "";
    if (!t) {
      pick.appendChild(el("option", null, "New partner…", { value: "__new" })); pick.value = ""; name.value = ""; name.style.display = "none";
      return;
    }
    (t.partners || []).forEach(function (p) {
      var row = el("div", "customer-contact partner-link-row", null, { "data-gv-partner-row": p.id }), canOpen = (N.state.access || []).indexOf("sales") >= 0,
        open = canOpen ? el("button", "btn btn-ghost btn-sm", p.name, { type: "button", "data-gv-partner-open": p.id }) : el("span", null, p.name),
        main = el("span", "customer-contact-main"), actions = el("span", "live-actions"), sel = el("select", "partner-status-select", null, { "data-gv-partner-status": p.id });
      ["active", "won", "lost", "withdrew"].forEach(function (s) { sel.appendChild(el("option", null, PARTNER_STATUS_LABELS[s], { value: s })); }); sel.value = p.status;
      sel.disabled = !!t.archived; actions.appendChild(sel);
      if (!t.archived) actions.appendChild(el("button", "btn btn-ghost btn-sm partner-remove", "×", { type: "button", "data-gv-partner-remove": p.id }));
      main.appendChild(open); row.appendChild(main); row.appendChild(actions); box.appendChild(row);
    });
    if (!t.archived) box.appendChild(el("button", "btn btn-primary btn-sm", "Add partner", { type: "button", "data-gv-partner-add": t.id }));
    N.rpc("gv_partners", { session: N.state.session, tender_id: t.id }).then(function (d) {
      (d.partners || []).forEach(function (p) { if (!(t.partners || []).some(function (x) { return x.id === p.id; })) pick.appendChild(el("option", null, p.name, { value: p.id })); });
      pick.appendChild(el("option", null, "New partner…", { value: "__new" }));
    }).catch(function (e) { fail(e, "Couldn't load partners"); });
    name.value = ""; name.style.display = "none";
  }
  function writeTenderPartner(t, partnerId, status, remove, restore) {
    var saved = (t.partners || []).filter(function (p) { return p.id === partnerId; })[0];
    N.rpc("gv_partner", { session: N.state.session, tender_id: t.id, partner_id: partnerId, status: status || "active", remove: !!remove,
      restore_partner: !!restore, version: S.openBase }).then(function (d) {
      S.openBase = d.version; t.updated_at = d.updated_at; t.partners = d.partners || []; renderTenderPartners(t); N.toast("Partners updated"); return load(true);
    }).catch(function (e) {
      var rows = $("gvPartnerLinks").querySelectorAll("[data-gv-partner-row]"), row = null, select, line, i,
        message = e && e.error === "one_partner_won" ? "Only one partner can be Won on a tender. Change the other one first." : "Couldn't update partners. Try again.";
      for (i = 0; i < rows.length; i++) if (rows[i].getAttribute("data-gv-partner-row") === partnerId) row = rows[i];
      select = row && row.querySelector("[data-gv-partner-status]"); if (select && saved) select.value = saved.status;
      if (row) { line = el("span", "known-field-error", message, { role: "alert" }); row.querySelector(".customer-contact-main").appendChild(line); }
      else fail(e, message);
      S.lastJson = "";
    });
  }
  function renderTenderPartnerChoices(t, e) {
    var box = $("gvPartnerLinks"), choices = el("div", "actions"), note;
    if (e.error === "pick_partner") {
      note = el("div", "hint", "Choose the existing company:"); box.appendChild(note);
      (e.partners || []).forEach(function (p) { choices.appendChild(el("button", "btn btn-ghost btn-sm", p.name, { type: "button", "data-gv-partner-existing": p.id,
        "data-gv-partner-restore": / \(archived\)$/.test(p.name) ? "1" : "0" })); });
    } else {
      note = el("div", "hint", "Looks like: " + (e.partners || []).map(function (p) { return p.name; }).join(", ")); box.appendChild(note);
      choices.appendChild(el("button", "btn btn-ghost btn-sm", "This is a different company", { type: "button", "data-gv-partner-different": t.id }));
    }
    box.appendChild(choices);
  }
  function renderNewTenderPartnerChoices(e) {
    var box = $("gvPartnerLinks"), note = el("div", "hint"), choices = el("div", "actions"); clear(box);
    if (e.error === "pick_partner") {
      note.textContent = "Choose the existing company:";
      (e.partners || []).forEach(function (p) { choices.appendChild(el("button", "btn btn-ghost btn-sm", p.name, { type: "button", "data-gv-create-partner-existing": p.id,
        "data-gv-partner-restore": / \(archived\)$/.test(p.name) ? "1" : "0" })); });
    } else {
      note.textContent = "Looks like: " + (e.partners || []).map(function (p) { return p.name; }).join(", ");
      choices.appendChild(el("button", "btn btn-ghost btn-sm", "This is a different company", { type: "button", "data-gv-create-partner-different": "1" }));
    }
    box.appendChild(note); box.appendChild(choices);
  }
  function addTenderPartner(different) {
    var t = byId(S.openId), pick = $("gv_partner_pick"), name = $("gv_partner_new"), requestedName; if (!pick) return;
    if (!pick.value) {
      if (N.showFieldError) N.showFieldError("gv_partner_pick", "Choose a partner first."); else N.toast("Enter a company name", true); return;
    }
    if (pick.value !== "__new") { if (!t) return; writeTenderPartner(t, pick.value, "active", false, false); return; }
    if (!name.value.trim()) {
      if (N.showFieldError) N.showFieldError("gv_partner_new", "Enter the partner's company name."); else N.toast("Enter a company name", true); return;
    }
    if (!t) return;
    requestedName = name.value.trim();
    N.rpc("gv_partner_new", { session: N.state.session, tender_id: t.id, name: requestedName, different_company: !!different }).then(function (d) {
      writeTenderPartner(t, d.id, "active", false, false);
    }).catch(function (e) {
      if (e && (e.error === "pick_partner" || e.error === "looks_like")) { renderTenderPartners(t); $("gv_partner_pick").value = "__new"; $("gv_partner_new").value = requestedName; $("gv_partner_new").style.display = ""; renderTenderPartnerChoices(t, e); return; }
      fail(e, "Couldn't create the partner");
    });
  }
  function lostReasonHint() {
    var left = 200 - $("gv_lost_reason").value.length;
    $("gvLostReasonHint").textContent = left <= 0 ? "Only the first 200 characters fit." : "Up to 200 characters" + (left <= 50 ? " · " + left + " left" : "");
  }
  function showLostReason() {
    var lost = $("gv_stage").value === "Lost", required = lost && S.openStage !== "Lost";
    $("gvLostReason").hidden = !lost;
    $("gvLostReasonLabel").textContent = "Why was it lost?" + (required ? " (required)" : lost && !S.openReason ? " (not recorded yet)" : "");
    $("gv_lost_reason").required = required;
    lostReasonHint();
    if (!lost && N.clearFieldError) N.clearFieldError("gv_lost_reason");
  }
  function openTender(t) {
    N.closeHappened();
    var partnerHint;
    if (N.clearFieldErrors) N.clearFieldErrors($("tenderScrim"));
    S.openId = t ? t.id : "";
    S.formGen = (S.formGen || 0) + 1;
    S.openBase = t ? (t.updated_at || "") : null;   // the version this form was filled from (lost-update guard)
    $("gvModalTitle").textContent = t ? "Tender details" : "Add tender";
    $("gvModalSubtitle").textContent = t ? t.ref + " · " + t.title : "";
    $("gvModalSubtitle").hidden = !t;
    partnerHint = $("gvPartnerHint");
    if (partnerHint) partnerHint.textContent = t ? "Partner changes save at once." : "The partner you choose is saved with the tender.";
    $("gv_id").value = t ? t.id : "";
    $("gv_ref").value = t ? t.ref : ""; $("gv_title").value = t ? t.title : ""; $("gv_dept").value = t ? t.department : "";
    $("gv_si").value = t ? t.si_partner : ""; renderTenderPartners(t); renderTenderDocuments(t);
    $("gv_value").value = t && t.value_inr != null ? t.value_inr : ""; $("gv_emd").value = t && t.emd_inr != null ? t.emd_inr : "";
    $("gv_qty").value = t && t.qty != null ? t.qty : ""; $("gv_our_value").value = t && t.our_value_inr != null ? t.our_value_inr : "";
    $("gv_product").value = t ? t.product : ""; N.closeOptions($("gv_po_q"), t ? (t.po_q || "") : "");
    $("gv_win_pct").value = t && t.win_pct != null ? t.win_pct : ""; $("gv_competitors").value = t ? t.competitors : "";
    $("gv_next_action").value = t ? t.next_action : ""; $("gv_next_action_at").value = t ? (t.next_action_at || "") : "";
    $("gv_arrived_at").max = istToday(); $("gv_arrived_at").value = t ? (t.arrived_at || "") : "";
    $("gv_bid_entity").value = t ? (t.bid_entity || "Nirad") : "Nirad"; $("gv_use_case").value = t ? (t.use_case || "") : "";
    [["pre", "prebid_at"], ["sub", "submission_at"], ["open", "opening_at"]].forEach(function (p) { var v = splitDate(t ? t[p[1]] : ""); $("gv_" + p[0] + "_d").value = v[0]; $("gv_" + p[0] + "_t").value = v[1]; });
    fillSelect($("gv_portal"), S.portals, t ? t.portal : "GeM");
    S.openStage = t ? t.stage : "Identified";
    S.openReason = t ? (t.lost_reason || "") : "";
    fillSelect($("gv_stage"), S.stages, S.openStage);
    $("gv_lost_reason").value = S.openReason;
    showLostReason();
    fillSelect($("gv_owner"), S.owners, t ? t.owner : N.state.me && S.owners.indexOf(N.state.me) >= 0 ? N.state.me : "", "Unassigned");
    $("gv_docs").value = t ? t.docs_url : ""; renderDocs(t ? t.docs_url : "");
    $("gv_email_domains").value = t ? (t.email_domains || "") : "";
    var locked = !!(t && t.archived);
    ["gv_ref", "gv_title", "gv_dept", "gv_partner_pick", "gv_partner_new", "gv_value", "gv_emd", "gv_qty", "gv_our_value", "gv_po_q", "gv_product", "gv_win_pct", "gv_competitors", "gv_next_action", "gv_next_action_at", "gv_arrived_at", "gv_bid_entity", "gv_use_case", "gv_pre_d", "gv_pre_t", "gv_sub_d", "gv_sub_t", "gv_open_d", "gv_open_t", "gv_portal", "gv_stage", "gv_lost_reason", "gv_owner", "gv_docs", "gv_email_domains"]
      .forEach(function (id) { $(id).disabled = locked; });
    $("gvSave").disabled = locked;
    $("gvNoteError").textContent = "";
    $("gvComposer").style.display = $("gvSide").style.display = t ? "" : "none";
    $("gvArchive").style.display = t ? "" : "none";
    $("gvArchive").textContent = locked ? "Restore" : "Archive";
    $("gvNoteText").value = "";
    $("gvNoteText").readOnly = false; $("gvAddNote").disabled = false;   // a tender opened while a save is in flight must be editable (#19 F3)
    if (t) refreshSide();
    N.openScrim("tenderScrim");
    $("tenderScrim").querySelector(".modal-body").scrollTop = 0;
    if (t && N.finePointer()) $("gvNoteText").focus();
    syncOpenCard();
    if (!t) setTimeout(function () { $("gv_ref").focus(); }, 50);
  }
  function refreshSide() {
    var t = byId(S.openId); if (!t) return;
    var th = $("gvNotes"); clear(th);
    if (!t.notes.length) th.appendChild(el("div", "hint", "No notes yet."));
    t.notes.forEach(function (n) {
      var box = el("div", "note"), meta = el("div", "meta");
      meta.appendChild(el("b", null, N.shownName(n.author)));
      meta.appendChild(document.createTextNode(" · " + when(n.created_at)));
      if (N.state.role === "admin" && !n.redacted) {
        meta.appendChild(document.createTextNode(" · "));
        meta.appendChild(el("button", "btn btn-ghost btn-sm gv-redact", "Redact", { type: "button", "data-gvredact": n.id }));
      }
      var body = el("div", "body", n.text);
      if (n.redacted) { body.style.color = "var(--dim)"; body.style.fontStyle = "italic"; }
      box.appendChild(meta); box.appendChild(body); th.appendChild(box);
    });
    var tl = $("gvTimeline"); clear(tl);
    if (!t.events.length) tl.appendChild(el("div", "hint", "No activity recorded yet."));
    t.events.forEach(function (e) {
      var ev = el("div", "ev");
      ev.appendChild(el("div", "what", evFull(e)));
      ev.appendChild(el("div", "meta", when(e.at) + (e.actor ? " · " + N.shownName(e.actor) : "")));
      tl.appendChild(ev);
    });
  }
  function noteBusyOrLong() {
    return $("gvNoteText").readOnly || N.noteTooLong($("gvNoteText"), $("gvNoteError"));
  }
  function save(partnerId, restorePartner, differentPartner) {
    if (noteBusyOrLong()) return;
    if (pendingTenderDocumentSave()) return;
    var id = $("gv_id").value, reason = $("gv_lost_reason").value;
    var patch = { ref: $("gv_ref").value, title: $("gv_title").value, department: $("gv_dept").value, portal: $("gv_portal").value,
      si_partner: $("gv_si").value, value_inr: $("gv_value").value, emd_inr: $("gv_emd").value,
      qty: $("gv_qty").value, our_value_inr: $("gv_our_value").value, po_q: $("gv_po_q").value, product: $("gv_product").value,
      win_pct: $("gv_win_pct").value, competitors: $("gv_competitors").value, next_action: $("gv_next_action").value,
      next_action_at: $("gv_next_action_at").value, arrived_at: $("gv_arrived_at").value, bid_entity: $("gv_bid_entity").value, use_case: $("gv_use_case").value,
      prebid_at: joinDate($("gv_pre_d").value, $("gv_pre_t").value), submission_at: joinDate($("gv_sub_d").value, $("gv_sub_t").value),
      opening_at: joinDate($("gv_open_d").value, $("gv_open_t").value), stage: $("gv_stage").value, owner: $("gv_owner").value, docs_url: $("gv_docs").value,
      email_domains: $("gv_email_domains").value };
    if (!id && partnerId) { patch.partner_id = partnerId; if (restorePartner) patch.restore_partner = true; }
    else if (!id && $("gv_partner_pick").value === "__new" && $("gv_partner_new").value.trim()) patch.partner_new = { name: $("gv_partner_new").value.trim(), different_company: !!differentPartner };
    var refMissing = !patch.ref.trim(), titleMissing = !patch.title.trim();
    var partnerMissing = !id && $("gv_partner_pick").value === "__new" && !$("gv_partner_new").value.trim();
    if (refMissing || titleMissing || partnerMissing) {
      if (!N.showFieldError) { N.toast(refMissing || titleMissing ? "Reference and title are required" : "Enter a company name", true); return; }
      // Later call wins focus, so mark last-in-form first: partner name, title, reference.
      if (partnerMissing) N.showFieldError("gv_partner_new", "Enter the partner's company name.");
      if (titleMissing) N.showFieldError("gv_title", "Enter the title.");
      if (refMissing) N.showFieldError("gv_ref", "Enter the tender reference.");
      return;
    }
    if (patch.stage === "Lost" && (S.openStage !== "Lost" || (!$("gvLostReason").hidden && reason !== S.openReason))) {
      if (!reason.replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, "")) { fail({ error: "bad_value", field: "lost_reason" }); return; }
      patch.lost_reason = reason;
    }
    // A new tender has no notes box. Only an existing tender with the side panel open posts whatever is typed.
    var gen = S.formGen, note = (id && $("gvSide").style.display !== "none") ? $("gvNoteText").value.trim() : "";
    $("gvSave").disabled = true; $("gvAddNote").disabled = true; $("gvNoteText").readOnly = true;
    N.rpc("gv_save", { session: N.state.session, id: id || "", patch: patch, expect_updated_at: id ? S.openBase : undefined }).then(function (d) {
      var sameForm = gen === S.formGen && $("tenderScrim").classList.contains("show") && $("gv_id").value === id;
      if (sameForm) {
        // Keep the submitted values as the baseline if posting the note fails.
        if (d.changed === true && typeof d.updated_at === "string") S.openBase = d.updated_at;
        S.openStage = patch.stage;
        S.openReason = patch.stage === "Lost" ? reason : "";
        if (patch.stage !== "Lost" && $("gv_lost_reason").value === reason) $("gv_lost_reason").value = "";
        showLostReason();
      }
      if (!note) {
        if (sameForm) { N.closeScrims(); S.openId = ""; }
        N.toast(id ? (d.changed === false ? "Nothing changed" : "Tender saved") : "Tender added" + (d.is_test ? " (TEST: hidden unless Show test tenders is on)" : ""));
        return load(true);
      }
      return N.rpc("gv_note_add", { session: N.state.session, id: id, text: note }).then(function () {
        if (gen === S.formGen && $("tenderScrim").classList.contains("show") && $("gv_id").value === id && $("gvNoteText").value.trim() === note) { $("gvNoteText").value = ""; N.closeScrims(); S.openId = ""; }
        N.toast(d.changed === false ? "Note added" : "Tender saved · note added");
        return load(true);
      }, function (e) {
        var code = e && e.error;
        if (code === "no_access" || code === "no" || code === "locked" || code === "unset") { fail(e, "Couldn't add the note"); return; }
        N.toast("Tender saved, but the note wasn't added. Try Add note.", true);
        return load(true);
      });
    }).catch(function (e) { if (!id && e && (e.error === "pick_partner" || e.error === "looks_like")) renderNewTenderPartnerChoices(e); else fail(e, "Couldn't save the tender"); }).then(function () {
      if (gen !== S.formGen) return;
      var t = byId($("gv_id").value);
      $("gvSave").disabled = !!(t && t.archived); $("gvAddNote").disabled = false; $("gvNoteText").readOnly = false;
    });
  }
  function addNote() {
    if (noteBusyOrLong()) return;
    var gen = S.formGen, id = $("gv_id").value, text = $("gvNoteText").value.trim();
    if (!id) return;
    if (!text) { N.toast("Write the note first", true); return; }
    $("gvSave").disabled = true; $("gvAddNote").disabled = true; $("gvNoteText").readOnly = true;
    N.rpc("gv_note_add", { session: N.state.session, id: id, text: text }).then(function () {
      if (gen === S.formGen && $("tenderScrim").classList.contains("show") && $("gv_id").value === id && $("gvNoteText").value.trim() === text) $("gvNoteText").value = "";
      N.toast("Note added"); return load(true);
    }).catch(function (e) { fail(e, "Couldn't add the note"); }).then(function () {
      if (gen !== S.formGen) return;
      var t = byId($("gv_id").value);
      $("gvSave").disabled = !!(t && t.archived); $("gvAddNote").disabled = false; $("gvNoteText").readOnly = false;
    });
  }
  function archiveToggle() {
    var t = byId($("gv_id").value); if (!t) return;
    var restore = t.archived;
    if (!confirm(restore ? "Restore this tender to the board?" : "Archive this tender? It leaves the board but is kept, and can be restored.")) return;
    N.rpc(restore ? "gv_restore" : "gv_archive", { session: N.state.session, id: t.id }).then(function () {
      N.toast(restore ? "Tender restored" : "Tender archived"); N.closeScrims(); S.openId = ""; return load(true);
    }).catch(function (e) { fail(e, "Couldn't do that"); });
  }
  function redact(noteId) {
    if (!confirm("Redact this note? Its text is removed for good and the timeline records \"note redacted by " + (N.state.me || "you") + "\".")) return;
    N.rpc("gv_note_redact", { session: N.state.session, note_id: noteId }).then(function () { N.toast("Note redacted"); return load(true); })
      .catch(function (e) { fail(e, "Couldn't redact the note"); });
  }

  /* ---------- CSV export (data from gv_list, which already required Govt access) ---------- */
  function q(v) { v = v == null ? "" : String(v); if (/^\s*[=+\-@\t\r]/.test(v) && !/^\+?[\d\s()\-]+$/.test(v)) v = "'" + v; return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
  var exportSettledAt = 0;
  function exportCsv() {
    if (N.exportDownload("gvExport")) return;
    var rows = sorted(filtered()).filter(function (t) { return !t.is_test; });
    if (!rows.length) { N.toast("Nothing to export", true); return; }
    if (Date.now() - exportSettledAt < 1500) return;
    var b = $("gvExport"), session = N.state.session, run = N.exportDownload.start("gvExport", session); b.disabled = true;
    N.rpc("ld_export_log", { session: session, board: "govt", rows: rows.length }).then(function () {
      if (!N.exportDownload.valid(run)) return;
      var head = ["Reference", "Title", "Department", "Portal", "SI partners", "Value (INR)", "EMD (INR)", "Quantity", "Nirad's revenue (INR)", "Expected PO quarter", "Product offered",
        "Win probability (%)", "Weighted revenue (INR)", "Competitors", "Next action", "Next action date", "Bidding entity", "Use case", "Pre-bid", "Submission deadline", "Bid opening", "Stage", "Lost reason", "Owner", "Documents link", "Arrived", "Created", "Last activity", "Notes"];
      var lines = [head.join(",")];
      rows.forEach(function (t) {
        lines.push([t.ref, t.title, t.department, t.portal, tenderPartnerText(t, true), t.value_inr, t.emd_inr, t.qty, t.our_value_inr, t.po_q ? N.qLabel(t.po_q) : "", t.product,
          t.win_pct, t.our_value_inr == null || t.win_pct == null ? "" : Number(t.our_value_inr) * Number(t.win_pct) / 100,
          t.competitors, t.next_action, t.next_action_at, t.bid_entity, t.use_case, t.prebid_at, t.submission_at, t.opening_at, t.stage, t.stage === "Lost" ? t.lost_reason : "", t.owner, t.docs_url,
          t.arrived_at || istDayOf(t.created_at),
          (t.created_at || "").slice(0, 10), (t.last_activity_at || "").slice(0, 10),
          t.notes.slice().reverse().map(function (n) { return n.created_at.slice(0, 10) + " " + n.author + ": " + String(n.text || "").replace(/\s*\n\s*/g, " "); }).join(" | ")].map(q).join(","));
      });
      N.exportDownload("gvExport", "﻿" + lines.join("\n"), "nirad-govt-tenders-" + new Date().toISOString().slice(0, 10) + ".csv", rows.length, "tender");
    }).catch(function (e) { if (N.exportDownload.valid(run)) fail(e, "Couldn't record the export, so nothing was downloaded"); })
      .then(function () { if (N.exportDownload.valid(run)) { b.disabled = false; exportSettledAt = Date.now(); } });
  }

  /* ---------- wiring ---------- */
  document.addEventListener("click", function (e) {
    var target = e.target, button = target.closest && target.closest(".gv-stage-info");
    if (button) toggleStageHelp(button);
    else if (openStageInfo && !$(openStageInfo.getAttribute("aria-controls")).contains(target)) closeStageHelp();
  }, true);
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape" || !openStageInfo) return;
    e.preventDefault(); e.stopImmediatePropagation();   // before the shared panel Escape
    closeStageHelp();
  }, true);
  $("gvAdd").addEventListener("click", function () { openTender(null); });
  $("gvAddSide").addEventListener("click", function () { openTender(null); });
  function toggleOwner(key) {
    S.owner = S.owner === key ? "all" : key;
    $("gvOwner").value = S.owner;
    settleChosenStage();
    renderTable();
  }
  $("gvMine").addEventListener("click", function () { toggleOwner(N.state.me); });
  function onGovtNav(e) {
    var view = e.target.closest && e.target.closest("[data-gv-view]"), owner;
    if (view) { S.view = viewKey(view.getAttribute("data-gv-view")); settleChosenStage(); renderTable(); return; }
    owner = e.target.closest && e.target.closest("[data-gv-owner]");
    if (owner) toggleOwner(owner.getAttribute("data-gv-owner") || "all");
  }
  $("gvViews").addEventListener("click", onGovtNav);
  $("gvOwners").addEventListener("click", onGovtNav);
  $("gvPhoneViews").addEventListener("click", onGovtNav);
  function clearGovtFilters() {
    var reload = S.showTests || S.showArchived;
    clearTimeout(qt);
    qt = null;
    S.view = "all"; S.stage = "all"; S.q = ""; resetOwnerPartner();
    $("gvQ").value = ""; $("gvStage").value = "all";
    S.showTests = false; S.showArchived = false;
    $("gvTests").checked = false; $("gvArch").checked = false;
    S.tenders = S.tenders.filter(function (t) { return !t.is_test && !t.archived; });
    renderAll();
    if (reload) { S.lastJson = ""; load(true); }
  }
  $("gvClear").addEventListener("click", clearGovtFilters);
  $("gvExport").addEventListener("click", exportCsv);
  $("gvSave").addEventListener("click", function () { save(); });
  $("gv_stage").addEventListener("change", showLostReason);
  $("gv_lost_reason").addEventListener("input", lostReasonHint);
  $("gvAddNote").addEventListener("click", addNote);
  $("gvNoteText").addEventListener("keydown", function (e) { N.noteEnter(e, addNote); });
  $("gvNoteText").addEventListener("input", function () { N.noteTooLong(this, $("gvNoteError")); });
  $("gvArchive").addEventListener("click", archiveToggle);
  $("gv_partner_pick").addEventListener("change", function () { $("gv_partner_new").style.display = this.value === "__new" ? "" : "none"; });
  function clearTenderField(e) { if (e.target && e.target.id && N.clearFieldError) N.clearFieldError(e.target.id); }
  $("tenderScrim").addEventListener("input", clearTenderField);
  $("tenderScrim").addEventListener("change", clearTenderField);
  $("gvPartnerLinks").addEventListener("click", function (e) {
    var add = e.target.closest && e.target.closest("[data-gv-partner-add]"), remove = e.target.closest && e.target.closest("[data-gv-partner-remove]"), open = e.target.closest && e.target.closest("[data-gv-partner-open]"), existing = e.target.closest && e.target.closest("[data-gv-partner-existing]"), different = e.target.closest && e.target.closest("[data-gv-partner-different]"), createExisting = e.target.closest && e.target.closest("[data-gv-create-partner-existing]"), createDifferent = e.target.closest && e.target.closest("[data-gv-create-partner-different]"), t = byId(S.openId);
    if (add) { addTenderPartner(); return; }
    if (remove && t) { writeTenderPartner(t, remove.getAttribute("data-gv-partner-remove"), "active", true, false); return; }
    if (existing && t) { writeTenderPartner(t, existing.getAttribute("data-gv-partner-existing"), "active", false, existing.getAttribute("data-gv-partner-restore") === "1"); return; }
    if (different && t) { addTenderPartner(true); return; }
    if (createExisting) { save(createExisting.getAttribute("data-gv-create-partner-existing"), createExisting.getAttribute("data-gv-partner-restore") === "1", false); return; }
    if (createDifferent) { save("", false, true); return; }
    if (open && N.openCustomer) N.openCustomer(open.getAttribute("data-gv-partner-open"));
  });
  $("gvPartnerLinks").addEventListener("change", function (e) {
    var status = e.target.closest && e.target.closest("[data-gv-partner-status]"), t = byId(S.openId);
    if (status && t) writeTenderPartner(t, status.getAttribute("data-gv-partner-status"), status.value, false, false);
  });
  $("gvDocumentAdd").addEventListener("click", openTenderDocumentForm);
  $("gvDocumentLinks").addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-gv-document-remove]"); if (b) removeTenderDocument(b.getAttribute("data-gv-document-remove")); });
  $("gvDocumentForm").addEventListener("click", function (e) {
    var saveLink = e.target.closest && e.target.closest("[data-gv-document-save]"), cancel = e.target.closest && e.target.closest("[data-gv-document-cancel]");
    if (saveLink) saveTenderDocument(); else if (cancel) closeTenderDocumentForm();
  });
  $("gvDocumentForm").addEventListener("keydown", tenderDocumentKeydown);
  $("gv_dept").addEventListener("input", function () { if (S.openId) renderTenderFolder(this.value); });
  $("gv_docs").addEventListener("input", function () { renderDocs(this.value.trim()); });
  $("gvNotes").addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-gvredact]"); if (b) redact(b.getAttribute("data-gvredact")); });
  $("gvBody").addEventListener("click", function (e) { if (tapNote(e) || (e.target.closest && e.target.closest(".gv-row-stage"))) return; var tr = e.target.closest && e.target.closest("tr[data-id]"); if (tr) { var t = byId(tr.getAttribute("data-id")); if (t) openTender(t); } });
  $("gvModeSwitch").addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-mode]"); if (!b) return;
    S.mode = b.getAttribute("data-mode") === "board" ? "board" : "list";
    try { localStorage.setItem("nld_gv_mode", S.mode); } catch (err) {}
    applyMode();
    renderTable();
  });
  $("gvBoard").addEventListener("click", function (e) {
    if (tapNote(e)) return;
    var chip = e.target.closest && e.target.closest(".board-chip");
    if (chip) {
      S.boardStage = chip.getAttribute("data-stage") || "";
      try { localStorage.setItem("nld_gv_board_stage", S.boardStage); } catch (err) {}
      renderTable();
      return;
    }
    var card = e.target.closest && e.target.closest(".board-card"); if (!card) return;
    var t = byId(card.getAttribute("data-id")); if (t) openTender(t);
  });
  $("gvStage").addEventListener("change", function () { S.stage = this.value; settleChosenStage(); renderTable(); });
  $("gvOwner").addEventListener("change", function () { S.owner = this.value; settleChosenStage(); renderTable(); });
  $("gvPartner").addEventListener("change", function () { S.partner = this.value; settleChosenStage(); renderTable(); });
  $("gvTests").addEventListener("change", function () { S.showTests = this.checked; S.lastJson = ""; load(true); });
  $("gvArch").addEventListener("change", function () { S.showArchived = this.checked; S.lastJson = ""; load(true); });
  var qt; $("gvQ").addEventListener("input", function () { var v = this.value; clearTimeout(qt); qt = setTimeout(function () { S.q = v; settleChosenStage(); renderTable(); }, 160); });
  document.querySelector("#govtView thead").addEventListener("click", function (e) {
    var th = e.target.closest("th[data-gsort]"); if (!th) return;
    var k = th.getAttribute("data-gsort"); if (SORT_KEYS.indexOf(k) < 0) return;
    if (S.sort.key === k) S.sort.dir = -S.sort.dir; else S.sort = { key: k, dir: (k === "ref" || k === "stage" || k === "owner" || k === "deadline" || k === "next") ? 1 : -1 };
    renderTable();
  });

  function noteUnsaved() {
    return $("tenderScrim").classList.contains("show") && $("gvSide").style.display !== "none" && $("gv_id").value && !$("gvNoteText").readOnly && !!$("gvNoteText").value.trim();
  }
  window.GOVT = {
    show: function () {
      if (filterEditor !== N.state.me) {
        resetOwnerPartner(); filterEditor = N.state.me;
        if (S.shown) { settleChosenStage(); renderTable(); }
      }
      if (S.shown) return;   // the board re-applies access on every poll; showing twice must not reload
      S.shown = true; $("govtView").style.display = "";
      load(true);
      if (!S.timer) {
        S.timer = setInterval(function () { if (S.shown && !document.hidden) load(); }, 60000);
        if (!S.visibilityBound) {
          document.addEventListener("visibilitychange", function () { if (S.shown && !document.hidden) load(); });
          S.visibilityBound = true;
        }
      }
    },
    // Hiding (lock, switch view) also drops the data from memory and the page.
    hide: function () {
      var wasShown = S.shown;
      if (filterEditor !== N.state.me || (N.state.canEdit && N.state.access.indexOf("govt") < 0)) resetOwnerPartner();
      closeStageHelp();
      if (wasShown) N.closeHappened();
      S.shown = false; S.gen++; $("govtView").style.display = "none";
      if (S.timer) { clearInterval(S.timer); S.timer = null; }
      S.tenders = []; S.owners = []; S.lastJson = ""; S.openId = ""; S.truncated = false;
      S.openStage = ""; S.openReason = ""; $("gvLostReason").hidden = true;
      $("gvModalSubtitle").textContent = "";
      tablePending = false;
      syncMineButton();
      if (wasShown && $("tenderScrim").classList.contains("show")) N.closeScrims();
      ["gv_id", "gv_ref", "gv_title", "gv_dept", "gv_si", "gv_value", "gv_emd", "gv_qty", "gv_our_value", "gv_product", "gv_win_pct", "gv_competitors", "gv_next_action", "gv_next_action_at", "gv_arrived_at", "gv_bid_entity", "gv_use_case", "gv_pre_d", "gv_pre_t", "gv_sub_d", "gv_sub_t", "gv_open_d", "gv_open_t", "gv_docs", "gv_email_domains", "gv_lost_reason", "gvNoteText"]
        .forEach(function (id) { $(id).value = ""; });
      ["gvBody", "gvKpis", "gvEmpty", "gvNotes", "gvTimeline", "gvDocsLink", "gvDocumentFolder", "gvDocumentLinks", "gvDocumentForm", "gvOwner", "gvPartner", "gvStage", "gv_owner", "gv_stage", "gv_portal", "gv_po_q", "gvBoardChips", "gvBoardCols", "gvViews", "gvOwners", "gvPhoneViews"].forEach(function (id) { clear($(id)); });
      phoneNavView = "";
      boardChipStages = "";
      [].forEach.call(document.querySelectorAll(".govt-only"), function (b) { b.style.display = "none"; });
      $("gvDocumentBox").style.display = "none";
      ["gv_ref", "gv_title", "gv_dept", "gv_si", "gv_value", "gv_emd", "gv_qty", "gv_our_value", "gv_po_q", "gv_product", "gv_win_pct", "gv_competitors", "gv_next_action", "gv_next_action_at", "gv_arrived_at", "gv_bid_entity", "gv_use_case", "gv_pre_d", "gv_pre_t", "gv_sub_d", "gv_sub_t", "gv_open_d", "gv_open_t", "gv_portal", "gv_stage", "gv_lost_reason", "gv_owner", "gv_docs", "gv_email_domains"]
        .forEach(function (id) { $(id).disabled = true; });
      $("gvBoard").classList.remove("has-rows");
      $("gvCount").textContent = "";
      renderTruncNote();
    },
    fail: fail,
    refresh: function () { return load(true); },
    noteUnsaved: noteUnsaved,
    afterClose: function (id) {
      closeStageHelp();
      syncOpenCard();
      if (!modeIsBoard() || !id) return;
      var cards = $("gvBoard").querySelectorAll(".board-card"), i, card = null;
      for (i = 0; i < cards.length; i++) if (cards[i].getAttribute("data-id") === id) card = cards[i];
      focusGvCard(card);
    }
  };
  (function () {
    var m = "", stg = "";
    try { m = localStorage.getItem("nld_gv_mode") || ""; stg = localStorage.getItem("nld_gv_board_stage") || ""; } catch (e) {}
    S.mode = m === "board" ? "board" : "list";
    S.boardStage = stg;
    applyMode();
  })();
  if (N.view && N.view() === "govt") window.GOVT.show();
})();
