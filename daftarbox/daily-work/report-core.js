/* Daily IT Report: rules and file readers only, no page code. Also loaded by report-core.test.js.
   Saved as {cfg:{rooms, lines}, days:{"2026-12-30":{rooms:{id:{c:{"cpu.power":"ok"}, r:{"cpu.power":"remark"}}},
   net:{id:{s, c:complaint "yes" or "no", r}}, wifi:{id:{s, r}}, vpn:{id:{s, r}}, cctv:{id:{s, r}}, seen:{"av", "cv" or "ac":{by, acct, at}}, av:{t:{found, handled}, lic:{total, used, expiry}, users:[], note}, ac:{act, store, users:[]}, fix:{"cv|user", "ac|user" or "av|date|user|threat":{a:action required, r:remarks}}, note, sub:{by, acct, at, sig}, head:{by, acct, at} when the head has reviewed the whole report,
   talk:{id:{k:"comment", "work", "reply", "done" or "open", re:id it answers, by, acct, at, text, to, due}},
   iss:{id:{t:type, who, what, act:what was done, s:"open" or "done", since}}, iu:{id of an earlier day's issue:{s, r:update}}}}}
   Commvault reports are kept where the System Check Dashboard keeps them, so either page can upload them. */
"use strict";
const DR = (() => {
  const KEY = "dailyItReport", JOBS = "itCheckDashboardJobReports";
  // Locations and lines are set in Setup and kept with the shared data, not in this public file.
  const CFG = {rooms:["Board Room", "Meeting Room 1", "Meeting Room 2", "Chairman's Room", "Director's Room"].map((name, i) => ({id:"r" + (i + 1), name})),
    lines:["WAN 1", "WAN 2", "WAN 3"].map((name, i) => ({id:"w" + (i + 1), name, no:""})),
    wifi:[["cg", "CG WiFi"], ["guest", "Guest WiFi"], ["director", "Director WiFi"]].map(([id, name]) => ({id, name, since:"2026-12-30"})),
    vpn:[["ssl", "SSL VPN", "ERP Server access on SSL VPN"], ["ipsec", "IPSEC VPN", "FortiGate to SonicWall (Chairman's Home)"]].map(([id, name, about]) => ({id, name, about, since:"2026-12-31"})),
    // on and off: the words for this line when they are not "Working" and "Not working".
    cctv:[{id:"cam", name:"CCTV cameras", about:"All cameras show a picture", on:"All working", off:"Camera down", rem:"Remarks: which camera is down, and its location"}, {id:"nvr", name:"NVR", about:"Recorder is on and working"}, {id:"rec", name:"Recording", about:"New recording is being saved"}].map(w => ({...w, since:"2026-12-31"}))};
  const ITEMS = [
    {id:"cpu", name:"Computer CPU", checks:[["power", "Power"], ["win", "Windows update"], ["soft", "Software update"]]},
    {id:"kbm", name:"Keyboard and mouse", checks:[["battery", "Battery power"], ["keys", "Keys working"]]},
    {id:"cam", name:"Conference camera", checks:[["power", "Power"], ["work", "Working"]]},
    {id:"tv", name:"TV and TV internet", checks:[["run", "Worked for 30 minutes"], ["net", "Internet working"]]},
    {id:"mic", name:"Microphones and charging plates", checks:[["mic", "Microphones"], ["bat", "Battery status"], ["plate", "Charging plates"]]},
    {id:"mon", name:"Monitors", checks:[["power", "Power"], ["work", "Working"]]},
    {id:"cubby", name:"Cable Cubby", checks:[["work", "Working"]]}];
  const CHECKS = ITEMS.flatMap(i => i.checks.map(([c]) => i.id + "." + c));
  const LATE = 1; // a backup is overdue after this many days
  const list = v => Array.isArray(v) ? v : [];
  const num = v => v === "" || v === null || v === undefined || isNaN(+v) ? null : +v;
  const pad = n => String(n).padStart(2, "0");

  /* ---------- One day ---------- */
  // Kept in the order they were added, whatever order the shared copy arrives in.
  const order = a => [...a].sort((x, y) => (parseInt(x.id.slice(1), 10) || 0) - (parseInt(y.id.slice(1), 10) || 0));
  const cfgOf = s => { const c = (s && s.cfg) || {}; return {rooms:list(c.rooms).length ? order(c.rooms) : CFG.rooms, lines:list(c.lines).length ? order(c.lines) : CFG.lines, wifi:CFG.wifi, vpn:CFG.vpn, cctv:CFG.cctv}; };
  const used = (items, saved) => items.filter(x => !x.off || (saved && saved[x.id]));
  // Places added in Setup later than a day are not asked for in that day's report.
  const cfgAt = (cfg, date) => { const f = a => a.filter(x => !x.since || x.since <= date); return {rooms:f(cfg.rooms), lines:f(cfg.lines), wifi:f(list(cfg.wifi)), vpn:f(list(cfg.vpn)), cctv:f(list(cfg.cctv))}; };
  function roomState(r) {
    const c = (r && r.c) || {}, n = {ok:0, bad:0, na:0, todo:0};
    CHECKS.forEach(k => n[c[k] in n && c[k] !== "todo" ? c[k] : "todo"]++);
    return n;
  }
  // One remark for each check. Older entries had one for the whole item, shown at its first check.
  const remark = (r, item, c) => { const n = (r && r.r) || {}; return n[item.id + "." + c] || (c === item.checks[0][0] && n[item.id]) || ""; };
  function itemState(r, item) {
    const v = item.checks.map(([c]) => (r && r.c && r.c[item.id + "." + c]) || "");
    return v.includes("bad") ? "bad" : v.includes("") ? (v.every(x => !x) ? "" : "part") : v.every(x => x === "na") ? "na" : "ok";
  }
  const lineState = n => !n || !n.s ? "" : n.s === "bad" ? "bad" : "ok";
  // Asked only for a line that is not working.
  const complaint = n => lineState(n) !== "bad" ? "" : n.c === "yes" ? "Complaint made" : n.c === "no" ? "Complaint not made" : "Complaint not answered";
  function issues(cfg, day) {
    const out = [];
    used(cfg.rooms, day.rooms).forEach(room => { const r = (day.rooms || {})[room.id]; ITEMS.forEach(i => i.checks.forEach(([c, label]) => { if (r && r.c && r.c[i.id + "." + c] === "bad") out.push({place:room.name, room:room.id, what:i.name + ": " + label, note:remark(r, i, c) || (r.r && r.r[i.id]) || ""}); })); });
    used(cfg.lines, day.net).forEach(l => { const n = (day.net || {})[l.id], c = complaint(n); if (c) out.push({place:"Internet", what:l.name + ": Not working. " + c, note:n.r || ""}); });
    list(cfg.wifi).forEach(w => { const n = (day.wifi || {})[w.id]; if (lineState(n) === "bad") out.push({place:"WiFi", what:w.name + ": Internet not working", note:n.r || ""}); });
    list(cfg.vpn).forEach(w => { const n = (day.vpn || {})[w.id]; if (lineState(n) === "bad") out.push({place:"VPN", what:w.name + ", " + w.about + ": Not working", note:n.r || ""}); });
    list(cfg.cctv).forEach(w => { const n = (day.cctv || {})[w.id]; if (lineState(n) === "bad") out.push({place:"CCTV", what:w.name + ": " + (w.off || "Not working"), note:n.r || ""}); });
    return out;
  }
  // auto: the day's figures read from Trend Micro. Anything entered by hand or uploaded comes first.
  function threats(day, auto) {
    const av = day.av || {}, users = list(av.users), t = av.t || {};
    const sum = users.reduce((n, u) => n + (num(u.n) === null ? 1 : num(u.n)), 0), found = num(t.found);
    const mine = found !== null || users.length > 0;
    if (!mine && auto) return {found:num(auto.found), handled:num(t.handled) === null ? num(auto.handled) : num(t.handled), users:list(auto.users), auto:true};
    return {found:found === null ? (users.length ? sum : null) : found, handled:num(t.handled), users};
  }
  function summary(cfg, day, jobs) {
    const n = {ok:0, bad:0, na:0, todo:0}, rooms = used(cfg.rooms, day.rooms), lines = used(cfg.lines, day.net);
    rooms.forEach(r => { const s = roomState((day.rooms || {})[r.id]); Object.keys(n).forEach(k => n[k] += s[k]); });
    const ls = lines.map(l => lineState((day.net || {})[l.id])), t = threats(day), ws = list(cfg.wifi).map(w => lineState((day.wifi || {})[w.id])), vs = list(cfg.vpn).map(w => lineState((day.vpn || {})[w.id])), cs = list(cfg.cctv).map(w => lineState((day.cctv || {})[w.id]));
    return {...n, cctv:cs.length, cctvUp:cs.filter(s => s === "ok").length, cctvDown:cs.filter(s => s === "bad").length, cctvTodo:cs.filter(s => !s).length, vpn:vs.length, vpnUp:vs.filter(s => s === "ok").length, vpnDown:vs.filter(s => s === "bad").length, vpnTodo:vs.filter(s => !s).length, wifi:ws.length, wifiUp:ws.filter(s => s === "ok").length, wifiDown:ws.filter(s => s === "bad").length, wifiTodo:ws.filter(s => !s).length, total:rooms.length * CHECKS.length, up:ls.filter(s => s === "ok").length, down:ls.filter(s => s === "bad").length, linesTodo:ls.filter(s => !s).length, lines:lines.length,
      threats:t.found, issues:issues(cfg, day), jobs:jobs || null};
  }
  // Anything a person or a file has put in, so an opened but empty day is not listed as a report.
  const hasData = d => !!d && !!(Object.keys(d.fix || {}).length || Object.values(d.rooms || {}).some(r => Object.values(r.c || {}).some(Boolean)) || Object.values(d.net || {}).some(n => n.s || n.down) || Object.values(d.wifi || {}).some(n => n.s || n.r) || Object.values(d.vpn || {}).some(n => n.s || n.r) || Object.values(d.cctv || {}).some(n => n.s || n.r) || Object.keys(d.seen || {}).length || Object.values(d.iss || {}).some(written) || Object.values(d.iu || {}).some(u => u.s || u.r) || (d.av && (num((d.av.t || {}).found) !== null || list(d.av.users).length || num((d.av.lic || {}).total) !== null)) || (d.ac && (d.ac.act || d.ac.store || list(d.ac.users).length)) || d.note || d.sub);
  // Daily issues in one day's report: the day's own, and earlier ones that were still pending when the day began.
  const TYPES = [["trouble", "Troubleshooting"], ["complaint", "Complaint"], ["other", "Other"]];
  const written = e => !!e && !!(e.who || e.what || e.act);
  function dailyIssues(days, date) {
    const upto = Object.keys(days || {}).filter(d => d <= date).sort(), out = [];
    upto.forEach(d => Object.entries((days[d] || {}).iss || {}).forEach(([id, e]) => {
      if (!written(e)) return;
      const ups = upto.filter(k => k > d && ((days[k] || {}).iu || {})[id]).map(k => ({...days[k].iu[id], date:k})).filter(u => u.s || u.r);
      if (d < date && (e.s === "done" || ups.some(u => u.date < date && u.s === "done"))) return;
      const last = ups[ups.length - 1] || null, since = e.since && e.since < d ? e.since : d;
      out.push({...e, id, date:d, since, old:d < date, last, now:last && last.date === date ? last : null, done:d === date ? e.s === "done" : !!last && last.date === date && last.s === "done",
        age:Math.round((Date.parse(date) - Date.parse(since)) / 864e5), type:(TYPES.find(t => t[0] === e.t) || TYPES[0])[1]});
    }));
    return out.sort((a, b) => a.since < b.since ? -1 : a.since > b.since ? 1 : 0);
  }
  // Comments and work on a report. Each entry is saved on its own and never changed, so two people writing together lose nothing.
  // The newest "done" or "open" entry decides whether the work is finished.
  function talk(day, now) {
    const all = Object.entries((day && day.talk) || {}).filter(([, e]) => e && e.at).map(([id, e]) => ({...e, id})).sort((a, b) => a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
    return all.filter(e => e.k === "comment" || e.k === "work").map(e => {
      const replies = all.filter(r => r.re === e.id), last = replies.filter(r => r.k === "done" || r.k === "open").pop(), done = e.k === "work" && !!last && last.k === "done";
      return {...e, replies, done, late:e.k === "work" && !done && !!e.due && e.due < now};
    });
  }
  // Unfinished work from every day's report, the one to finish first on top.
  const openWork = (days, now) => Object.keys(days || {}).sort().flatMap(date => talk(days[date], now).filter(e => e.k === "work" && !e.done).map(e => ({...e, date}))).sort((a, b) => (a.due || "9") < (b.due || "9") ? -1 : (a.due || "9") > (b.due || "9") ? 1 : 0);
  function missing(cfg, day, hasJobs, hasAcronis) {
    const s = summary(cfg, day), out = [];
    if (s.todo) out.push(s.todo + " room " + (s.todo === 1 ? "check" : "checks"));
    if (s.linesTodo) out.push(s.linesTodo + " internet " + (s.linesTodo === 1 ? "line" : "lines"));
    used(cfg.lines, day.net).forEach(l => { const n = (day.net || {})[l.id]; if (lineState(n) === "bad" && !n.c) out.push("complaint answer for " + l.name); });
    if (s.wifiTodo) out.push(s.wifiTodo + " WiFi " + (s.wifiTodo === 1 ? "check" : "checks"));
    if (s.vpnTodo) out.push(s.vpnTodo + " VPN " + (s.vpnTodo === 1 ? "check" : "checks"));
    if (s.cctvTodo) out.push(s.cctvTodo + " CCTV " + (s.cctvTodo === 1 ? "check" : "checks"));
    list(cfg.cctv).forEach(w => { const n = (day.cctv || {})[w.id]; if (w.id === "cam" && lineState(n) === "bad" && !(n.r || "").trim()) out.push("location of the CCTV camera that is down"); });
    if (s.threats === null) out.push("antivirus threats");
    if (!hasJobs) out.push("Commvault report");
    if (!hasAcronis && !(day.ac && (day.ac.act || list(day.ac.users).length))) out.push("Acronis report");
    return out;
  }

  /* ---------- Submitted by the IT person, reviewed by the head ---------- */
  // Whether the head has reviewed a submitted report: "" not submitted, "wait", "seen", or "again" when it was submitted once more after that.
  const headState = d => !d || !d.sub ? "" : !d.head ? "wait" : Date.parse(d.sub.at) > Date.parse(d.head.at) ? "again" : "seen";
  const dur = s => { const m = Math.round(s / 60); return !s ? "0 min" : m < 1 ? "Under 1 min" : m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + m % 60 + " min" : ""); };
  /* One row for each day from the first submitted report on. sub: "done", "miss" not submitted, "today" still to be submitted, "off" a Sunday without a report.
     rev: "seen", "again", "wait", or "" when there was nothing to review. */
  function activity(days, dates, now) {
    const from = Object.keys(days || {}).filter(d => (days[d] || {}).sub).sort()[0] || "9", waits = [];
    const rows = dates.filter(d => d >= from && d <= now).map(date => {
      const d = days[date] || {}, rev = headState(d), took = rev === "seen" ? (Date.parse(d.head.at) - Date.parse(d.sub.at)) / 1000 : null; if (took !== null) waits.push(took);
      return {date, day:d, sub:d.sub ? "done" : date === now ? "today" : new Date(date + "T00:00:00Z").getUTCDay() === 0 ? "off" : "miss", rev, took};
    }), n = (k, ...v) => rows.filter(r => v.includes(r[k])).length;
    return {rows, subs:n("sub", "done"), missed:n("sub", "miss"), reviewed:n("rev", "seen"), waiting:n("rev", "wait", "again"), wait:waits.length ? waits.reduce((a, b) => a + b, 0) / waits.length : null};
  }

  /* Days in a row a person was active or inactive. states: true, false, or null for a day that does not count (a Sunday, or today while it is still open).
     up and down hold the length of the run on each day; now is the run at the end. */
  function streak(states) {
    let on = null, n = 0; const up = [], down = [];
    states.forEach(v => { if (v === null) { up.push(null); down.push(null); return; } n = v === on ? n + 1 : 1; on = v; up.push(v ? n : 0); down.push(v ? 0 : n); });
    return {up, down, on, n, active:states.filter(v => v === true).length, inactive:states.filter(v => v === false).length};
  }

  /* ---------- Sizes ---------- */
  const UNIT = {B:1 / 1073741824, KB:1 / 1048576, MB:1 / 1024, GB:1, TB:1024};
  const gb = s => { const m = String(s ?? "").replace(/,/g, "").match(/([\d.]+)\s*(TB|GB|MB|KB|B)\b/i); return m ? +m[1] * UNIT[m[2].toUpperCase()] : 0; };
  const size = n => !n ? "0" : n >= 1024 ? (n / 1024).toFixed(2) + " TB" : n >= 1 ? n.toFixed(2) + " GB" : n * 1024 >= 1 ? (n * 1024).toFixed(1) + " MB" : (n * 1048576).toFixed(1) + " KB";

  /* ---------- User-wise backup for three days ----------
     entries: {id, u, what, date, s: "ok"|"bad"|"wait", size, reason}. The newest entry for an id wins. */
  const good = s => /^(Completed|Committed)/.test(s);
  function commvault(reports, upTo) {
    // reports: uploaded PDFs by date, or a list of {d, t, jobs} that also has the portal's own readings.
    const all = Array.isArray(reports) ? reports : Object.keys(reports || {}).map(d => ({d, t:reports[d].time || "", jobs:reports[d].jobs}));
    const byId = new Map(), use = all.filter(r => r.d <= upTo).map(r => ({...r, key:r.d + " " + String(r.t || "").padStart(8, "0")})).sort((a, b) => a.key < b.key ? -1 : 1);
    use.forEach(r => list(r.jobs).forEach(j => { const d = r.key; if (!j.admin) byId.set(j.id, {id:j.id, u:j.client, what:j.what || "", date:j.date, time:j.time || "", s:good(j.status) ? "ok" : /Delayed|Active|Running|Pending|Unknown/.test(j.status) ? "wait" : "bad", status:j.status, size:gb(j.app), reason:j.reason || "", seen:d}); }));
    return {entries:[...byId.values()], last:use.length ? use[use.length - 1].key : ""};
  }
  const brief = r => /^Another backup job/i.test(r) ? "An earlier backup job is still running." : String(r || "").replace(/\s*(<br\/?>)?\s*Source: .*$/i, "").split(/\.\s+(?=[A-Z])/)[0].replace(/[\s,.]*$/, "") + (r ? "." : "");
  // known: {name: {last, what}}, each user's last completed backup as read from the backup system itself.
  function byUser(entries, upTo, addDays, last, known) {
    const days = [addDays(upTo, -2), addDays(upTo, -1), upTo], users = new Map();
    entries.filter(e => e.date && e.date <= upTo).forEach(e => {
      const recent = days.includes(e.date), open = e.s !== "ok" && (!last || e.seen === last);
      let u = users.get(e.u); if (!u) users.set(e.u, u = {u:e.u, what:"", days:{}, size:0, lastOk:"", open:null, show:false, okBy:{}, opens:[]});
      if (e.date < upTo && e.time && e.date + e.time > (u.ran || "")) { u.ran = e.date + e.time; u.usual = e.time.slice(0, 5); } // when this backup normally starts
      if (e.what && !u.what.split(", ").includes(e.what)) u.what = [u.what, e.what].filter(Boolean).join(", ");
      if (e.s === "ok") { if (e.date > u.lastOk) u.lastOk = e.date; if (e.date > (u.okBy[e.what] || "")) u.okBy[e.what] = e.date; }
      if (recent) {
        u.show = true; const c = u.days[e.date] = u.days[e.date] || {ok:0, bad:0, wait:0, size:0};
        c[e.s]++; if (e.s === "ok") { c.size += e.size; u.size += e.size; }
      }
      if (open) u.opens.push(e);
    });
    const names = new Map([...users.keys()].map(k => [k.toLowerCase(), k]));
    Object.entries(known || {}).forEach(([name, k]) => {
      let u = users.get(names.get(name.toLowerCase())); if (!u) users.set(name, u = {u:name, what:"", days:{}, size:0, lastOk:"", open:null, show:false, okBy:{}, opens:[]});
      u.show = true; u.known = true; if (!u.what) u.what = k.what || ""; if (k.last && k.last <= upTo && k.last > u.lastOk) u.lastOk = k.last;
    });
    users.forEach(u => u.gap = u.lastOk ? Math.round((Date.parse(upTo) - Date.parse(u.lastOk)) / 864e5) : null);
    // A failed job needs attention only while no later backup of the same content has completed.
    users.forEach(u => u.opens.filter(e => e.date > (u.okBy[e.what] || "")).forEach(e => { u.show = true; if (!u.open || e.date < u.open.date) u.open = {date:e.date, reason:brief(e.reason), s:e.s}; }));
    const far = u => u.gap === null ? 1e6 : u.gap > LATE ? u.gap : 0; // longest without a backup first
    const bad = u => { const c = u.days[upTo]; return (u.open ? 2 : 0) + (c && !c.ok ? 1 : 0); };
    return {days, rows:[...users.values()].filter(u => u.show).sort((a, b) => far(b) - far(a) || bad(b) - bad(a) || a.u.localeCompare(b.u))};
  }
  const cell = c => !c ? "" : c.ok && !c.bad && !c.wait ? "ok" : c.ok ? "part" : c.bad ? "bad" : "wait";

  // Acronis runs from several uploads. The same run in two uploads is counted once.
  function acronisRuns(days, from, upTo) {
    const m = new Map();
    Object.keys(days).filter(d => d <= upTo).sort().forEach(d => { const a = days[d].ac && days[d].ac.act; if (a) list(a.runs).forEach(([p, at, ok]) => { const plan = a.plans[p]; if (plan && at.slice(0, 10) >= from && at.slice(0, 10) <= upTo) m.set(plan + at, {plan, date:at.slice(0, 10), time:at.slice(11), ok:!!ok}); }); });
    return [...m.values()];
  }
  function acronisPlans(days, upTo, addDays) {
    const three = [addDays(upTo, -2), addDays(upTo, -1), upTo], plans = new Map();
    acronisRuns(days, three[0], upTo).forEach(r => { let p = plans.get(r.plan); if (!p) plans.set(r.plan, p = {u:r.plan, days:{}, last:""}); const c = p.days[r.date] = p.days[r.date] || {ok:0, bad:0, wait:0, size:0}; c[r.ok ? "ok" : "bad"]++; if (r.ok && r.date + " " + r.time > p.last) p.last = r.date + " " + r.time; });
    return {days:three, rows:[...plans.values()].sort((a, b) => a.u.localeCompare(b.u))};
  }
  const acronisUsers = (days, upTo, runs) => { const m = new Map(list(runs).filter(x => x.date <= upTo).map(x => [[x.u, x.what, x.date, x.time].join("|"), {id:x.u, u:x.u, what:x.what || "", date:x.date, s:x.s, size:gb(x.size), reason:"", seen:""}])); Object.keys(days).filter(d => d <= upTo).sort().forEach(d => list(days[d].ac && days[d].ac.users).forEach(x => { if (x.u) m.set(x.u + "|" + x.what + "|" + (x.date || d), {id:x.u, u:x.u, what:x.what || "", date:x.date || d, s:x.s || "ok", size:gb(x.size), reason:"", seen:d}); })); return [...m.values()]; };

  // Acronis as read from its console: one row for each user and content (mailbox, OneDrive). Days are counted up to the day of the reading.
  function acronisStored(contents, on) {
    const DAY = 864e5, gap = d => d ? Math.max(0, Math.round((Date.parse(on) - Date.parse(d)) / DAY)) : null;
    const rows = list(contents).map(c => { const last = String(c.last || ""), failed = !!c.status && !/^(ok|warning)$/.test(c.status); return {u:c.u, what:c.what, lastOk:last.slice(0, 10), time:last.slice(11), size:(num(c.bytes) || 0) / 1073741824, added:c.added || "", gap:gap(last.slice(0, 10)), known:true, failed, error:c.error || (failed ? "The backup failed" : ""), errorOn:String(c.run || "").slice(0, 10), before:String(c.before || "").slice(11), beforeOn:String(c.before || "").slice(0, 10)}; });
    const total = new Map(); rows.forEach(r => total.set(r.u, (total.get(r.u) || 0) + r.size)); rows.forEach(r => r.total = total.get(r.u));
    const far = r => r.gap === null ? 1e6 : r.gap > LATE ? r.gap : 0;
    rows.sort((a, b) => far(b) - far(a) || b.failed - a.failed || !!b.error - !!a.error || a.u.localeCompare(b.u) || a.what.localeCompare(b.what));
    // One line per user for the dashboard: the content that has waited longest counts.
    const users = new Map();
    rows.forEach(r => { const u = users.get(r.u); if (!u || (u.gap !== null && (r.gap === null || r.gap > u.gap))) users.set(r.u, {u:r.u, what:r.what, gap:r.gap, lastOk:r.lastOk, known:true, days:{}, open:r.error ? {date:r.errorOn, reason:r.error} : null}); });
    return {rows, users:[...users.values()]};
  }

  /* ---------- Reading dates in files ---------- */
  const MON = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
  function date(v, today) {
    if (v instanceof Date) return isNaN(v) ? "" : v.getFullYear() + "-" + pad(v.getMonth() + 1) + "-" + pad(v.getDate());
    const s = String(v ?? "").toLowerCase(); let m, y, mo, d;
    if (m = s.match(/(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/)) [, y, mo, d] = m;
    else if (m = s.match(/(\d{1,2})(?:st|nd|rd|th)?[\s-]+([a-z]{3})[a-z]*[\s,-]+(\d{4})/)) { [, d, mo, y] = m; mo = MON.indexOf(mo) + 1; }
    else if (m = s.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/)) { [, mo, d, y] = m; mo = MON.indexOf(mo) + 1; }
    else if (m = s.match(/(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})/)) {
      y = m[3].length === 2 ? "20" + m[3] : m[3];
      const make = (a, b) => y + "-" + pad(a) + "-" + pad(b), md = make(m[1], m[2]), dm = make(m[2], m[1]);
      if (+m[1] > 12) return +m[2] <= 12 ? dm : ""; if (+m[2] > 12) return md;
      // 03/04 can be read two ways: take the one that is not in the future, and the later of the two.
      const past = [md, dm].filter(x => !today || x <= today).sort(); return past.length ? past[past.length - 1] : dm;
    } else return "";
    return +mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31 ? y + "-" + pad(+mo) + "-" + pad(+d) : "";
  }

  /* ---------- Reading PDFs. pages: [[{x, y, s}]] in the order the file draws them ---------- */
  const textOf = pages => pages.map(p => p.map(i => i.s).join(" ")).join(" ").replace(/\s+/g, " ");
  function linesOf(pages) {
    return pages.flatMap(p => { const rows = new Map(); p.forEach(i => { const y = Math.round(i.y); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(i); });
      return [...rows.keys()].sort((a, b) => b - a).map(y => { const items = rows.get(y).sort((a, b) => a.x - b.x); return {items, text:items.map(i => i.s).join(" ")}; }); })
      .filter(l => !/^file:\/\/|^https?:\/\/|^\d{1,2}\/\d{1,2}\/\d{2},/.test(l.text));
  }
  const JSTAT = {C:"Completed", CWE:"Completed with errors", CWW:"Completed with warnings", F:"Failed", D:"Delayed", K:"Killed", A:"Active", STK:"Stuck", NR:"No Run", SK:"Skipped", CMTD:"Committed"};
  const AGENT = s => /^win(dows)? (fs|file)/i.test(s) ? "Windows files" : /linux|unix/i.test(s) ? "Linux files" : s;
  function readCommvault(pages) {
    const lines = linesOf(pages), all = lines.map(l => l.text).join("\n");
    const gen = all.match(/Report generated on (\d{1,2})\/(\d{1,2})\/(\d{4}) ([\d:]+)/); if (!gen) throw new Error("This Commvault report has no date.");
    const iso = (m, d, y) => y + "-" + pad(+m) + "-" + pad(+d), isId = l => l.items.find(i => i.x < 160 && /^\d{5,8}\*?$/.test(i.s));
    const stop = /^(Associated Events|Failure Reason|SubClient Description|Client Description|Job Options)/, dm = lines.findIndex(l => /^Data Management Job Summary/.test(l.text));
    const starts = lines.map((l, n) => isId(l) ? n : -1).filter(n => n >= 0);
    const jobs = starts.map((at, k) => {
      const end = k + 1 < starts.length ? starts[k + 1] : lines.length, admin = dm < 0 || at < dm, head = []; let n = at ? at - 1 : at;
      for (; n < end && !(n > at && stop.test(lines[n].text)); n++) head.push(...lines[n].items);
      const body = lines.slice(n, end).map(l => l.text), col = (a, b) => head.filter(i => i.x >= a && i.x < b).map(i => i.s), text = head.map(i => i.s).join(" ");
      const code = (text.match(/\((C|CWE|CWW|F|D|K|A|STK|NR|SK|CMTD)\)/) || [])[1] || "?", d = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/), sizes = col(395, 484).join(" ").match(/[\d.]+ (?:[KMGT]B|B)\b/g) || [];
      let reason = ""; const r = body.findIndex(t => /^Failure Reason/.test(t));
      if (r >= 0) { const part = []; for (let j = r + 1; j < body.length && !stop.test(body[j]); j++) part.push(body[j]); reason = part.join(" "); }
      if (!reason) { const ev = body.filter(t => /^\d+ \[/.test(t) && (code !== "C" || /error|fail/i.test(t))); if (ev.length) reason = ev[ev.length - 1].replace(/^\d+ \[[^\]]*\] \[[^\]]*\]:\s*/, ""); }
      const agent = AGENT(col(133, 154).join(" ").trim()), sub = col(215, 312).join(" ").replace(/defaultBackupSet/g, "").replace(/\s+/g, " ").trim();
      return {id:isId(lines[at]).s.replace("*", ""), admin, client:admin ? "CommServe" : col(70, 133).join("").replace(/\(.*$/, "").replace(/\*/g, ""),
        type:admin ? col(165, 250).filter(s => s !== "*").join(" ") : (text.match(/\b(INCR|FULL|DIFF|SYN|SELFULL|OFFFULL)\b/) || [, "-"])[1], date:d ? iso(d[1], d[2], d[3]) : "", status:JSTAT[code] || "Unknown",
        app:admin ? "" : sizes[0] || "0", media:admin ? "" : sizes[1] || "0", reason:reason.slice(0, 300), what:admin ? "" : agent + (sub && sub !== "default" ? " (" + sub + ")" : "")};
    });
    if (!jobs.length) throw new Error("No jobs were found in this report.");
    return {date:iso(gen[1], gen[2], gen[3]), time:gen[4], jobs};
  }
  const clock24 = s => { const m = s.match(/(\d{1,2}):(\d\d) ([AP])M/); return pad(+m[1] % 12 + (m[3] === "P" ? 12 : 0)) + ":" + m[2]; };
  function acronisHead(t) { const m = t.match(/(?:Sun|Mon|Tues|Wednes|Thurs|Fri|Satur)day, ([A-Z][a-z]+ \d{1,2}, \d{4}) (\d{1,2}:\d\d [AP]M)/); if (!m) throw new Error("This Acronis report has no date."); return {date:date(m[1]), time:clock24(m[2]), customer:(t.match(/Customer: (.+?) (?:Time range|Protection status|Activities|Active)/) || [, ""])[1]}; }
  function readActivities(pages, addDays) {
    const t = textOf(pages), h = acronisHead(t), range = t.match(/Time range: (\d{1,2}\/\d{1,2}\/\d{4}) - (\d{1,2}\/\d{1,2}\/\d{4})/);
    const md = s => { const [m, d, y] = s.split("/"); return y + "-" + pad(m) + "-" + pad(d); };
    const from = range ? md(range[1]) : addDays(h.date, -1), plans = [], runs = [], time = "\\d{1,2}:\\d\\d [AP]M";
    let other = 0, day = from, prev = "";
    // The list is in time order and shows only times, so a time that goes back means the next day.
    const re = new RegExp("\\b(OK|Succeeded|Warning|Error|Failed|Cancell?ed|Skipped)\\s+((?:(?!\\b" + time + ").)+?)\\s+(" + time + ")\\s+(" + time + ")", "g");
    for (const m of t.matchAll(re)) {
      const at = clock24(m[3]); if (prev && at < prev && day < h.date) day = addDays(day, 1); prev = at;
      const p = m[2].match(/^Backup plan '(.+)'$/); if (!p) { other++; continue; }
      let i = plans.indexOf(p[1]); if (i < 0) i = plans.push(p[1]) - 1;
      runs.push([i, day + "T" + at, /^(OK|Succeeded|Warning)$/.test(m[1]) ? 1 : 0]);
    }
    if (!runs.length && !other) throw new Error("No activities were found in this Acronis report.");
    return {date:h.date, act:{customer:h.customer, at:h.time, plans, runs, other}};
  }
  function readAcronisDash(pages) {
    const t = textOf(pages), h = acronisHead(t), s = t.match(/Cloud Storage\s+(?:-|[\d.]+ [KMGT]?B)\s+([\d.]+ [KMGT]?B)\s+(\d+)/i);
    if (!s) throw new Error("No storage details were found in this Acronis dashboard.");
    return {date:h.date, store:{customer:h.customer, size:s[1], n:+s[2]}};
  }

  /* ---------- Lists: Excel, CSV, or a table in a PDF ---------- */
  const HEAD = {
    n:/^(?:no\.? of |number of |total )?(?:detections?|threats?|count|occurrences?)(?: count| found)?$|\bcount\b/i, threat:/threat|virus|malware|spyware|security risk|detection name|risk name/i,
    action:/action|result|handled|outcome/i, size:/size|used storage|total storage|protected data|occupied/i, last:/last (?:successful )?backup|backup (?:date|time)|last run|finish|end time/i, what:/content|what to back|type|plan|source|workload type/i,
    s:/status|state|protection/i, u:/user|account|mailbox|owner|logon|endpoint|computer|device|machine|host|workload|agent name|^name$/i, date:/date|time|generated|detected on/i};
  const headKind = s => { s = String(s ?? "").trim(); return s && s.length < 45 ? Object.keys(HEAD).find(k => HEAD[k].test(s)) || "" : ""; };
  // Turns PDF lines into rows, using the header words as column starts.
  function pdfTable(pages) {
    const lines = linesOf(pages), at = lines.findIndex(l => { const k = l.items.map(i => headKind(i.s)); return k.includes("u") && new Set(k.filter(Boolean)).size >= 2; });
    if (at < 0) return [];
    const heads = lines[at].items, row = l => { const r = heads.map(() => ""); l.items.forEach(i => { let c = 0; heads.forEach((h, n) => { if (h.x <= i.x + 6) c = n; }); r[c] = (r[c] + " " + i.s).trim(); }); return r; };
    return [heads.map(h => h.s), ...lines.slice(at + 1).filter(l => l.items.length > 1).map(row)];
  }
  function readList(rows, today) {
    const at = rows.findIndex(r => { const k = list(r).map(headKind); return k.includes("u") && new Set(k.filter(Boolean)).size >= 2; });
    if (at < 0) return null;
    const kinds = rows[at].map(headKind), col = k => kinds.indexOf(k), get = (r, k) => col(k) < 0 ? "" : r[col(k)] ?? "", str = v => v instanceof Date ? date(v) : String(v).trim();
    const body = rows.slice(at + 1).filter(r => str(get(r, "u")) && !/^total\b/i.test(str(get(r, "u"))));
    if (col("threat") >= 0 || (col("n") >= 0 && col("last") < 0)) {
      const m = new Map();
      body.forEach(r => { const u = str(get(r, "u")), threat = str(get(r, "threat")), action = str(get(r, "action")) || str(get(r, "s")), n = num(String(get(r, "n")).replace(/,/g, "")), k = [u, threat, action].join("|"), old = m.get(k); if (n === 0) return; if (old) old.n += n === null ? 1 : n; else m.set(k, {u, threat, action, n:n === null ? 1 : n}); });
      return {kind:"av", users:[...m.values()]};
    }
    if (col("last") >= 0 || col("size") >= 0) return {kind:"ac", users:body.map(r => { const st = str(get(r, "s")); return {u:str(get(r, "u")), what:str(get(r, "what")), size:str(get(r, "size")), date:date(get(r, "last"), today), s:/fail|error|critical|not protected|missed/i.test(st) ? "bad" : /warn|running|pending|queued/i.test(st) ? "wait" : "ok"}; })};
    return null;
  }
  function readLicence(t, today) {
    if (!/licen[sc]e/i.test(t)) return null;
    const n = re => { const m = t.match(re); return m ? +m[1].replace(/,/g, "") : null; }, e = t.match(/expir\w*(?: date| on)?\W{0,6}((?:\d{1,4}[\/. -]\w{1,9}[\/., -]+\d{1,4})|(?:[A-Z][a-z]+ \d{1,2}, \d{4}))/i);
    const out = {total:n(/(?:purchased|total|seats?|licen[sc]ed (?:seats|endpoints|count))(?: licen[sc]es?| seats?| count)?\W{0,6}([\d,]+)/i), used:n(/(?:in use|used|activated|assigned|consumed)(?: licen[sc]es?| seats?| count)?\W{0,6}([\d,]+)/i), expiry:e ? date(e[1]) : ""};
    return out.total === null && out.used === null && !out.expiry ? null : out;
  }
  // Decides what a PDF is. Returns {kind, date, ...}, or throws with a message for the person.
  function readPdf(pages, addDays, today) {
    const t = textOf(pages);
    if (!t.trim()) throw new Error("This PDF is a scan with no text, so it cannot be read. Export the report from the console instead.");
    if (/Job Summary Report/.test(t) && /CommCell/.test(t)) return {kind:"cv", ...readCommvault(pages)};
    if (/Daily activities/.test(t) && /Activity name/.test(t)) return {kind:"act", ...readActivities(pages, addDays)};
    if (/CyberFit|Online storage at Acronis/.test(t)) return {kind:"store", ...readAcronisDash(pages)};
    const l = readList(pdfTable(pages), today), lic = readLicence(t, today);
    if ((l && l.users.length) || lic) return {kind:l && l.users.length ? l.kind : "lic", date:"", users:l ? l.users : [], lic};
    throw new Error("This report's layout is not known yet. Enter its figures by hand below.");
  }
  return {KEY, JOBS, CFG, ITEMS, CHECKS, LATE, list, num, cfgOf, cfgAt, used, remark, roomState, itemState, lineState, complaint, issues, threats, summary, hasData, TYPES, dailyIssues, talk, openWork, missing, headState, dur, activity, streak, gb, size, commvault, byUser, cell, acronisRuns, acronisPlans, acronisUsers, acronisStored, date, readPdf, readList, readLicence};
})();
if (typeof module !== "undefined") module.exports = DR;
