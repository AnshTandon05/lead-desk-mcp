/* Lead Desk portfolio demo: client-side mock of the /api/* calls.
 * Demo · fake data · not the live Lead Desk.
 * Loaded in <head> before the app script. It replaces window.fetch for "/api/<fn>" and answers from an
 * in-memory store seeded from demo/fixtures/*.json (fake data only), saved in localStorage.
 * Nothing is ever sent to a server. Any passcode is accepted and discarded.
 * Written fresh for the demo; see docs/MOCK-API-PLAN.md for the full handler plan.
 */
(function () {
  "use strict";
  var storeKey = "ld_demo_store_v1", roleKeyName = "ld_demo_role_v1";
  var fixtureDay = "2026-12-22";             // the day the fixtures were recorded; dates are shifted to today
  var BASE = (document.currentScript && document.currentScript.src || "").replace(/mock-api\.js.*$/, "");
  var realFetch = window.fetch.bind(window);

  var ROLES = {
    admin:    { name: "Tara",   role: "admin",  access: ["sales", "govt"], perms: ["reports"] },
    sales:    { name: "Farhan", role: "editor", access: ["sales"],         perms: [] },
    govt:     { name: "Zubin",  role: "editor", access: ["govt"],          perms: [] },
    reports:  { name: "Leela",  role: "editor", access: ["sales"],         perms: ["reports"] },
    readonly: null
  };
  function roleKey() { try { return localStorage.getItem(roleKeyName) || "admin"; } catch (e) { return "admin"; } }
  function me() { return ROLES[roleKey()] || null; }

  // ---------- store ----------
  var FILES = ["ld_list", "ld_list_locked", "gv_list", "ld_unlock", "ld_editors", "ld_reports", "ad_stats",
               "ad_mail", "ad_erase_list", "ad_opp_status", "ld_partner_review"];
  var store = null;
  function shiftDates(obj, days) {
    if (!days) return obj;
    var re = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+Z)?$/;
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (typeof v === "string" && re.test(v)) {
          var m = re.exec(v), t = Date.parse(m[1] + (m[2] || "T00:00:00.000Z")) + days * 864e5;
          var iso = new Date(t).toISOString();
          o[k] = m[2] ? iso : iso.slice(0, 10);
        } else if (v && typeof v === "object") walk(v);
      });
    })(obj);
    return obj;
  }
  var ready = (function () {
    try { var saved = JSON.parse(localStorage.getItem(storeKey) || "null"); if (saved && saved.v === 1) { store = saved; return Promise.resolve(); } } catch (e) {}
    return Promise.all(FILES.map(function (f) {
      return realFetch(BASE + "fixtures/" + f + ".json", { cache: "no-store" }).then(function (r) { return r.json(); });
    })).then(function (arr) {
      var fx = {}; FILES.forEach(function (f, i) { fx[f] = arr[i]; });
      var days = Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(fixtureDay)) / 864e5);
      shiftDates(fx, days);
      var L = fx.ld_list;
      store = { v: 1, fx: fx, leads: L.leads, opps: L.opportunities, customers: L.customers, contacts: L.contacts,
                tenders: fx.gv_list.tenders, seq: 1 };
      delete L.leads; delete L.inbox; delete L.opportunities; delete L.opps; delete L.customers; delete L.contacts;
      delete fx.gv_list.tenders;
      save();
    });
  })();
  function save() { try { localStorage.setItem(storeKey, JSON.stringify(store)); } catch (e) {} }
  function now() { return new Date(Date.now() + (store.seq++)).toISOString(); }
  function uid(p) { return p + "-" + Math.random().toString(16).slice(2, 10) + "-demo"; }
  function byId(list, id) { for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i]; return null; }
  function ev(rec, type, detail) { (rec.events = rec.events || []).unshift({ at: now(), actor: me() ? me().name : "", type: type, detail: detail || "", is_test: !!rec.is_test }); }
  function touch(rec) { rec.updated_at = now(); rec.version = rec.updated_at; rec.updated_by = me() ? me().name : ""; rec.last_activity_at = rec.updated_at; }
  function keep(args) {
    return function (r) {
      if (r.is_test && !args.show_tests) return false;
      if (r.archived && !args.show_archived) return false;
      return true;
    };
  }

  // ---------- handlers ----------
  var H = {};
  H.ld_unlock = function () { if (!me()) setRole("admin"); return { ok: true, session: "demo-session", me: me() }; };
  H.ld_lock = function () { return { ok: true }; };
  H.ld_list = function (a) {
    if (!a.session || !me()) return store.fx.ld_list_locked;
    var out = JSON.parse(JSON.stringify(store.fx.ld_list));
    out.me = Object.assign({}, out.me || {}, me());
    if (me().access.indexOf("sales") < 0) return { ok: true, can_edit: true, me: out.me, no_sales: true, leads: [], owners: [] };
    var k = keep(a);
    var leads = store.leads.filter(function (l) { return k(l) && (l.status !== "Disqualified" || a.show_disqualified); });
    var dq = store.leads.filter(function (l) { return l.status === "Disqualified" && !l.archived && !l.is_test; }), byOwner = {};
    dq.forEach(function (l) { byOwner[l.owner || ""] = (byOwner[l.owner || ""] || 0) + 1; });
    out.leads = leads; out.inbox = leads;
    out.opportunities = store.opps.filter(k); out.opps = out.opportunities;
    out.customers = store.customers.filter(k); out.contacts = store.contacts.filter(function (c) { return !c.is_test || a.show_tests; });
    out.disqualified_count = dq.length; out.disqualified_by_owner = byOwner; out.total = leads.length;
    return out;
  };
  H.gv_list = function (a) {
    if (!me() || me().access.indexOf("govt") < 0) return { ok: false, error: "no_access" };
    var out = JSON.parse(JSON.stringify(store.fx.gv_list));
    out.me = Object.assign({}, out.me || {}, me());
    out.tenders = store.tenders.filter(keep(a));
    return out;
  };
  H.ld_save = function (a) {
    var p = a.patch || {}, rec;
    if (a.opportunity_id) {
      rec = byId(store.opps, a.opportunity_id); if (!rec) return { ok: false, error: "not_found" };
      if (a.expect_updated_at && a.expect_updated_at !== rec.updated_at) return { ok: false, error: "conflict", updated_by: rec.updated_by, updated_at: rec.updated_at };
      if (p.status && p.status !== rec.status) { ev(rec, "status", rec.status + " → " + p.status); rec.status_changed_at = now(); }
      if (p.owner !== undefined && p.owner !== rec.owner) { ev(rec, "owner", (rec.owner || "Unassigned") + " → " + (p.owner || "Unassigned")); rec.owner_changed_at = now(); }
      Object.assign(rec, p); touch(rec); save();
      return { ok: true, id: rec.id, target: "opportunity", updated_at: rec.updated_at };
    }
    if (!a.id) {                                   // + Add lead
      rec = { id: uid("lead"), name: p.name || "", company: p.company || "", phone: p.phone || "", email: p.email || "",
              channel: p.channel || "Website", campaign: p.campaign || "", ads: "", status: p.status || "New", owner: p.owner || "Farhan",
              close_q: p.close_q || "", next_action: p.next_action || "", next_action_at: p.next_action_at || null,
              requirement: p.requirement || "", archived: false, is_test: false, erase_pending: false, notes: [], events: [],
              created_at: now(), no_resp_count: 0, no_resp_at: null, plan_state: "", disq_reason: "" };
      ev(rec, "arrived", rec.channel); touch(rec); store.leads.unshift(rec); save();
      return { ok: true, id: rec.id, is_test: false, updated_at: rec.updated_at };
    }
    rec = byId(store.leads, a.id); if (!rec) return { ok: false, error: "not_found" };
    if (a.expect_updated_at && a.expect_updated_at !== rec.updated_at) return { ok: false, error: "conflict", updated_by: rec.updated_by, updated_at: rec.updated_at };
    if (p.status && p.status !== rec.status) { ev(rec, "status", rec.status + " → " + p.status); rec.status_changed_at = now(); }
    if (p.owner !== undefined && p.owner !== rec.owner) { ev(rec, "owner", (rec.owner || "Unassigned") + " → " + (p.owner || "Unassigned")); rec.owner_changed_at = now(); }
    if (p.status === "Disqualified" && a.reason) { rec.disq_reason = a.reason; addNote(rec, "Disqualified: " + a.reason); }
    Object.assign(rec, p); touch(rec); save();
    return { ok: true, id: rec.id, is_test: !!rec.is_test, updated_at: rec.updated_at };
  };
  function addNote(rec, text) {
    (rec.notes = rec.notes || []).unshift({ id: uid("note"), author: me().name, created_at: now(), text: text, is_test: !!rec.is_test });
    ev(rec, "note added", ""); rec.last_activity_at = now();
  }
  H.ld_note_add = function (a) {
    if (!String(a.text || "").trim()) return { ok: false, error: "empty" };
    var rec = a.opportunity_id ? byId(store.opps, a.opportunity_id) : byId(store.leads, a.id);
    if (!rec) return { ok: false, error: "not_found" };
    addNote(rec, String(a.text).slice(0, 4000)); if (!a.opportunity_id) rec.no_resp_count = 0; save();
    return { ok: true, target: a.opportunity_id ? "opportunity" : "lead" };
  };
  H.ld_no_response = function (a) {
    var rec = byId(store.leads, a.id); if (!rec) return { ok: false, error: "not_found" };
    rec.no_resp_count = (rec.no_resp_count || 0) + 1; rec.no_resp_at = now(); rec.no_resp_token = uid("nr");
    ev(rec, "no response", "try " + rec.no_resp_count); save();
    return { ok: true, count: rec.no_resp_count, token: rec.no_resp_token, at: rec.no_resp_at };
  };
  function archive(flag) {
    return function (a) {
      var rec = byId(store.leads, a.id), target = "lead";
      if (!rec) { rec = byId(store.opps, a.id); target = "opportunity"; }
      if (!rec) return { ok: false, error: "not_found" };
      rec.archived = flag; ev(rec, flag ? "archived" : "restored", ""); touch(rec); save();
      return target === "lead" ? { ok: true, archived: flag } : { ok: true, archived: flag, target: target };
    };
  }
  H.ld_delete = archive(true); H.ld_restore = archive(false);
  H.ld_qualify = function (a) {
    var lead = byId(store.leads, a.id); if (!lead) return { ok: false, error: "not_found" };
    var cust = a.customer_id ? byId(store.customers, a.customer_id) : null, t = now();
    if (!cust) {
      cust = { id: uid("cus"), name: a.company || a.name, display_name: a.company || a.name, kind: a.company ? "company" : "person",
               account_owner: a.owner || lead.owner, is_partner: 0, is_test: !!lead.is_test, archived: false, erased_at: null,
               primary_contact_id: "", source_lead_id: lead.id, created_at: t, created_by: me().name, updated_at: t, updated_by: me().name };
      store.customers.push(cust);
    }
    var contact = { id: uid("ct"), customer_id: cust.id, name: a.name || lead.name, role: a.role || "", phone: a.phone || "", email: a.email || "", is_test: !!lead.is_test, updated_at: t };
    store.contacts.push(contact); cust.primary_contact_id = cust.primary_contact_id || contact.id;
    var opp = { id: lead.id, lead_id: lead.id, customer_id: cust.id, customer_name: cust.name, customer_kind: cust.kind, customer_erased: false,
                contact_id: contact.id, contact_name: contact.name, contact_phone: contact.phone, contact_email: contact.email, primary_contact_id: contact.id,
                account_owner: cust.account_owner, title: a.title || lead.requirement || "New opportunity", status: a.status || "Qualified",
                owner: a.owner || lead.owner, product: a.product || "", quantity: a.quantity || null, close_q: a.close_q || "",
                requirement: a.requirement || lead.requirement || "", value_inr: a.value_inr || null, win_pct: a.win_pct || null,
                renewal: !!a.renewal, term_ends: a.term_ends || null, lost_reason: a.lost_reason || "", next_action: "", next_action_at: null,
                channel: lead.channel, campaign: lead.campaign, ads: lead.ads, archived: false, is_test: !!lead.is_test, partners: [], partner: null,
                documents: [], notes: (lead.notes || []).slice(), events: (lead.events || []).slice(), end_customer_disclosed: true, ai: null,
                created_at: t, created_by: me().name, status_changed_at: t, owner_changed_at: t, last_note_at: null, last_email_at: null, last_try_at: null };
    ev(opp, "qualified", ""); touch(opp); store.opps.unshift(opp);
    store.leads = store.leads.filter(function (l) { return l.id !== lead.id; }); save();
    return { ok: true, lead_id: lead.id, opportunity_id: opp.id, customer_id: cust.id, contact_id: contact.id, created_customer: !a.customer_id };
  };
  H.gv_save = function (a) {
    var p = a.patch || a.tender || a, rec = p.id || a.id ? byId(store.tenders, p.id || a.id) : null;
    if (!rec) { rec = Object.assign({ id: uid("tdr"), notes: [], events: [], documents: [], partners: [], archived: false, is_test: false, created_at: now() }, p); store.tenders.unshift(rec); ev(rec, "added", ""); }
    else { if (p.stage && p.stage !== rec.stage) { if (p.stage === "Lost" && !String(p.lost_reason || rec.lost_reason || "").trim()) return { ok: false, error: "bad_value", field: "lost_reason" }; ev(rec, "stage", rec.stage + " → " + p.stage); rec.stage_changed_at = now(); } Object.assign(rec, p); }
    touch(rec); save(); return { ok: true, id: rec.id, updated_at: rec.updated_at };
  };
  H.gv_note_add = function (a) {
    var rec = byId(store.tenders, a.id || a.tender_id); if (!rec) return { ok: false, error: "not_found" };
    addNote(rec, String(a.text || "")); save(); return { ok: true };
  };
  H.ld_editors = function () { return me() && me().role === "admin" ? store.fx.ld_editors : { ok: false, error: "forbidden" }; };
  H.ld_editor_admin = H.ld_editor_email = function () { setTimeout(function () { demoToast("Team changes aren't saved in the demo"); }, 40); return { ok: false, error: "demo_off" }; };
  H.ld_reports = function () { return store.fx.ld_reports; };
  H.ad_stats = function () { return store.fx.ad_stats; };
  H.ad_mail = function () { return store.fx.ad_mail; };
  H.ad_erase_list = function () { return store.fx.ad_erase_list; };
  H.ad_opp_status = function () { return store.fx.ad_opp_status; };
  H.ld_partner_review = function () { return store.fx.ld_partner_review; };
  H.ld_contact_match = function () { return { ok: true, match: null }; };
  H.ld_export_log = function () { return { ok: true }; };
  // Everything else answers ok so the UI can carry on; see docs/MOCK-API-PLAN.md section 3 for the full behaviour.

  window.fetch = function (u, o) {
    var url = typeof u === "string" ? u : (u && u.url) || "", m = /\/api\/([a-z_0-9]+)(?:\?|$)/.exec(url);
    if (!m) return realFetch(u, o);
    var fn = m[1], args = {};
    try { args = o && o.body ? JSON.parse(o.body) : {}; } catch (e) {}
    return ready.then(function () {
      return new Promise(function (res) { setTimeout(res, 150 + Math.random() * 250); });
    }).then(function () {
      var h = H[fn], body;
      if (fn !== "ld_unlock" && fn !== "ld_list" && fn !== "gv_list" && !me()) body = { ok: false, error: "no" };
      else body = h ? h(args) : { ok: true };
      return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
    });
  };

  // ---------- demo chrome: banner, Enter demo, role switcher, reset ----------
  function setRole(r) { try { localStorage.setItem(roleKeyName, r); } catch (e) {} }
  function demoToast(text) { var t = document.getElementById("toast"); if (t) { t.textContent = text; t.classList.add("show"); setTimeout(function () { t.classList.remove("show"); }, 2600); } }
  function enterDemo() {
    if (!me()) setRole("admin");
    var btn = document.getElementById("btnLock");
    if (btn && /unlock/i.test(btn.textContent)) btn.click();
    setTimeout(function () {
      var box = document.getElementById("lock_pass"), go = document.getElementById("doUnlock");
      if (box) box.value = "demo";                 // placeholder only: never a real passcode, never sent anywhere
      if (go) go.click();
    }, 60);
  }
  window.LeadDeskDemo = { enter: enterDemo, reset: function () { localStorage.removeItem(storeKey); location.reload(); } };
  var css = "#demoBanner{position:fixed;top:0;left:0;right:0;z-index:2147483000;height:32px;display:flex;align-items:center;gap:.75rem;" +
    "padding:0 .9rem;background:#ffd23f;color:#1b1b1b;font:600 13px/1 'Plus Jakarta Sans',system-ui,sans-serif;box-shadow:0 1px 0 rgba(0,0,0,.25)}" +
    "#demoBanner b{white-space:nowrap}#demoBanner .sp{flex:1}#demoBanner button,#demoBanner select{font:600 12px 'Plus Jakarta Sans',system-ui,sans-serif;" +
    "border:1px solid #1b1b1b;background:#fff;color:#1b1b1b;border-radius:6px;padding:3px 8px;cursor:pointer}" +
    "html body{padding-top:32px!important}.sidebar,.topbar,.scrim{top:32px!important}" +
    "#demoBanner a{white-space:nowrap}@media (max-width:640px){#demoBanner .long{display:none}#demoBanner a[href=\"mcp.html\"]{font-size:0}#demoBanner a[href=\"mcp.html\"]::after{content:'Claude';font-size:12px}#demoReset{font-size:0!important}#demoReset::after{content:'Reset';font-size:12px}}"+
    "#btnPass,#btnLock,#lockScrim,button[data-ed$=\"reset\"],button[data-ed$=\"reactivate\"]{display:none!important}";
  document.addEventListener("DOMContentLoaded", function () {
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    var bar = document.createElement("div"); bar.id = "demoBanner"; bar.setAttribute("role", "note");
    bar.innerHTML = '<b>Demo · fake data<span class="long"> · not the live Lead Desk</span></b><span class="sp"></span>' +
      '<a href="mcp.html" style="color:#1b1b1b;font-weight:700">How the Claude connector works</a>' +
      '<a href="https://github.com/AnshTandon05/lead-desk-mcp" style="color:#1b1b1b;font-weight:700" class="long">Code</a>' +
      '<button type="button" id="demoEnter">Enter demo</button>' +
      '<select id="demoRole" aria-label="Demo role"><option value="admin">Admin (Tara)</option><option value="sales">Sales (Farhan)</option>' +
      '<option value="govt">Govt (Zubin)</option><option value="reports">Reports (Leela)</option><option value="readonly">Read-only</option></select>' +
      '<button type="button" id="demoReset">Reset demo data</button>';
    document.body.insertBefore(bar, document.body.firstChild);
    var sel = document.getElementById("demoRole"); sel.value = roleKey();
    sel.onchange = function () { setRole(sel.value); location.reload(); };
    document.getElementById("demoReset").onclick = window.LeadDeskDemo.reset;
    document.getElementById("demoEnter").onclick = enterDemo;
    // The lock dialog: no real passcode is collected. Relabel it and offer one-click entry.
    var hint = document.querySelector("#lockScrim .hint");
    if (hint) hint.textContent = "Demo: no passcode needed. Anything you type is ignored and sent nowhere.";
    var foot = document.querySelector("#lockScrim .modal-foot");
    if (foot) { var b = document.createElement("button"); b.className = "btn btn-primary"; b.type = "button"; b.textContent = "Enter demo"; b.onclick = enterDemo; foot.appendChild(b); }
    var unlockBtn = document.getElementById("doUnlock"); if (unlockBtn) unlockBtn.textContent = "Enter demo";
    document.getElementById("demoEnter").style.display = "none";
    // Visitors land straight in the demo: there is no sign-in step on the public page.
    var tries = 0; (function auto() { var b = document.getElementById("btnLock"); if (b && /unlock/i.test(b.textContent)) { enterDemo(); } else if (tries++ < 40) setTimeout(auto, 100); })();
  });
})();
