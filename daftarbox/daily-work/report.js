/* Daily IT Report page. Rules and file readers are in report-core.js, dates in core.js, online saving in sync.js. */
"use strict";
(() => {
const $ = id => document.getElementById(id), main = $("main"), tip = $("tip");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[c]);
const {ITEMS, list, num} = DR, add = DW.addDays, today = DW.today, nice = DW.nice;
const short = d => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", {day:"numeric", month:"short", timeZone:"UTC"});
const WORD = {ok:"OK", bad:"Issue", na:"Not applicable"};
const get = k => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } };
const all = () => { const s = get(DR.KEY); s.days = s.days || {}; return s; };
let toastTimer;
function toast(t) { const e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => e.hidden = true, 5000); }

/* ---------- Saving. Read again before every change, so another tab's entries are kept ---------- */
function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast("This browser's storage is full, so the last change was not saved."); return false; } }
function edit(date, fn) { const s = all(), d = s.days[date] = s.days[date] || {}; fn(d); return store(DR.KEY, s); }
const SUBMITTERS = ["Vinay Kumar", "Ravi Gosain"]; // names offered in "Submitted by"; the signed-in account is saved beside the name
const sigOf = d => SyncCore.hash({rooms:d.rooms || {}, net:d.net || {}, av:d.av || {}, ac:d.ac || {}, note:d.note || "", ...(Object.keys(d.fix || {}).length ? {fix:d.fix} : {}), ...(Object.keys(d.wifi || {}).length ? {wifi:d.wifi} : {}), ...(Object.keys(d.vpn || {}).length ? {vpn:d.vpn} : {}), ...(Object.keys(d.cctv || {}).length ? {cctv:d.cctv} : {}), ...(Object.keys(d.iss || {}).length ? {iss:d.iss} : {}), ...(Object.keys(d.iu || {}).length ? {iu:d.iu} : {})}); // reports submitted before "fix", "wifi" and daily issues existed keep their signature
const changed = d => !!d.sub && d.sub.sig !== sigOf(d);

// The WiFi, VPN and CCTV checks look and work the same. Only their words differ, and a line can have its own (w.on, w.off, w.rem).
const CHECK = {wifi:{title:"WiFi check", head:["WiFi", "Internet", "Remarks"], on:"Working", off:"Not working", rem:"Remarks"}, vpn:{title:"VPN check", head:["VPN", "Status", "Remarks"], on:"Working", off:"Not working", rem:"Any issue or remarks"}, cctv:{title:"CCTV check", head:["CCTV", "Status", "Remarks"], on:"Working", off:"Not working", rem:"Remarks"}};

/* ---------- "Seen": the reporting person has looked at a report that came by itself. It keeps its own name and time and does not change the submitted report ---------- */
const SEEN = {av:"Antivirus", cv:"Commvault", ac:"Acronis"}, SEEN_FROM = "2026-12-31";
let seenBy = ""; // the name chosen on this page, offered again in the next tab
const seenText = v => v.by + ", " + new Date(v.at).toLocaleString("en-IN", {day:"numeric", month:"short", hour:"numeric", minute:"2-digit"});
function seenBox(id, x) {
  const v = (x.day.seen || {})[id], src = {av:["trendmicro_detail", "trendmicro"], cv:["commvault_detail"], ac:["acronis_detail"]}[id];
  const newer = v && feed.filter(r => src.includes(r.source) && r.date === x.date && r.collected_at && Date.parse(r.collected_at) > Date.parse(v.at)).pop();
  const who = seenBy || (manager() || !SUBMITTERS.includes(myName()) ? "" : myName());
  const ask = t => `<label class="fld">Your name${pick(`data-seenby="${id}"`, SUBMITTERS, who, "Choose a name")}</label><button type="button" class="btn" data-seen="${id}">${t}</button>`;
  return `<section class="box seen ${v ? "on" : ""}"><div class="box-b">${v ? `<p><span class="pill ok">Seen</span> <b>${esc(seenText(v))}</b>${newer ? `<span class="muted"> New data came at ${newer.time.slice(0, 5)}, after this.</span>` : ""}</p>${newer ? ask("Seen again") : ""}<button type="button" class="btn ghost small" data-unseen="${id}">Undo</button>` : `<p>Look at the ${SEEN[id]} report below, then press Seen.</p>${ask("Seen")}`}</div></section>`;
}

/* ---------- Review: the head looks at the whole submitted report and marks it. One login is shared, so the button names the person ---------- */
const HEAD = "Ravi Gosain", isHead = () => myName() === HEAD;
const headText = d => seenText(d.head);
const reviewWord = d => ({"":"Not submitted yet", wait:"Not reviewed", again:"Submitted again", seen:"Reviewed"})[DR.headState(d)];
const reviewTab = d => ["review", NAMES.review, {"":"todo", seen:"ok"}[DR.headState(d)] || "warn", reviewWord(d)];
function reviewPane(x) {
  const d = x.day, st = DR.headState(d), att = st ? attention(x) : [], press = t => isHead() ? `<button type="button" class="btn" id="headSeen">${t}</button>` : `<span class="muted small">Sign in to mark it.</span>`;
  const box = !st ? `<p>This report is not submitted yet. It can be reviewed after ${esc(SUBMITTERS[0])} submits it.</p>`
    : st === "wait" ? `<p>Look at the whole report below, then press the button.</p>${press("Reviewed and seen by " + HEAD)}`
    : `<p><span class="pill ${st === "seen" ? "ok" : "warn"}">Reviewed and seen</span> <b>${esc(headText(d))}</b>${st === "again" ? `<span class="muted"> The report was submitted again after this.</span>` : ""}</p>${st === "again" ? press("Reviewed again by " + HEAD) : ""}${isHead() ? `<button type="button" class="btn ghost small" id="headUndo">Undo</button>` : ""}`;
  return `<div class="noprint"><section class="box seen ${st === "seen" ? "on" : ""}" id="headBox"><div class="box-b">${box}</div></section>
    ${d.sub ? `<p class="meta"><span>Submitted by <b>${esc(stamp(d))}</b></span>${x.missing.length ? `<span>Not filled: ${esc(x.missing.join(", "))}</span>` : ""}</p>${glance(x)}<section class="box rep"><div class="box-h"><h2>Needs attention</h2><span class="sub">${plural(att.length, "point")}</span></div><div class="box-b">${att.length ? table(["Area", "What", "Details"], att) : `<p class="muted">No issues are recorded in this report.</p>`}</div></section>${d.note ? `<section class="box rep"><div class="box-h"><h2>Remarks</h2></div><div class="box-b"><p>${esc(d.note)}</p></div></section>` : ""}` : ""}</div>`;
}
// Submitted reports of the last 30 days that still have to be reviewed.
function toSeeHtml(s) {
  const rows = Object.keys(s.days).filter(d => d >= SEEN_FROM && d >= add(today(), -30) && d <= today() && ["wait", "again"].includes(DR.headState(s.days[d]))).sort().reverse();
  return !rows.length ? "" : `<section class="box todo"><div class="box-h"><h2>Reports to review</h2><span class="sub">${rows.length} waiting for ${HEAD}</span></div><div class="box-b">${rows.map(d => `<a class="job" href="#/view/${d}" data-review>${pillHtml(pill("warn", reviewWord(s.days[d])))}<span><b>${nice(d)}</b><small>Submitted by ${esc(stamp(s.days[d]))}</small></span></a>`).join("")}</div></section>`;
}

/* ---------- Activity: was each day's report submitted, and was it reviewed ---------- */
function activityPane(s, days) {
  const a = DR.activity(s.days, days, today()), rows = a.rows, [maker] = SUBMITTERS, first = n => n.split(" ")[0], at = (v, d) => DR.date(new Date(v)) === d ? new Date(v).toLocaleTimeString("en-IN", {hour:"numeric", minute:"2-digit"}) : when(v), due = a.subs + a.missed;
  const SUB = {done:["sub", "Submitted"], miss:["miss", "Not submitted"], today:["part", "Still to be submitted today"], off:["", "Sunday, no report"]}, REV = {seen:["sub", "Reviewed"], again:["part", "Submitted again, not reviewed"], wait:["part", "Not reviewed yet"], "":["", "No report to review"]};
  const strip = (name, sub, k, W) => { const used = Object.keys(W).filter(v => rows.some(r => r[k] === v)); return `<section class="box chart wide"><div class="box-b"><h3>${esc(name)}</h3><p>${sub}</p>${rows.length ? `<div class="key">${[...new Map(used.map(v => [W[v][1], W[v][0]]))].map(([t, c]) => `<span><i style="background:var(--${{sub:"ok", part:"warn", miss:"danger"}[c] || "line"})"></i>${t}</span>`).join("")}</div><div class="cal" style="--n:${{7:7, 30:15, 90:18}[days.length]}">${rows.map(r => `<a class="${W[r[k]][0]}" href="#/view/${r.date}" ${k === "rev" ? "data-review" : ""} aria-label="${nice(r.date)}, ${W[r[k]][1]}" data-tip="${esc(nice(r.date) + "\n" + W[r[k]][1])}"><b>${+r.date.slice(8)}</b>${short(r.date).split(" ")[1]}</a>`).join("")}</div>` : `<div class="nodata">No report has been submitted in this period.</div>`}</div></section>`; };
  // How long each person has been active or inactive without a break. Today counts only once the work is done.
  // The run is counted from the first report, so a short period does not cut it.
  const long = Array.from({length:400}, (_, i) => add(today(), i - 399)), by = new Map(DR.activity(s.days, long, today()).rows.map(r => [r.date, r])), state = f => l => l.map(d => by.has(d) ? f(by.get(d)) : null);
  const run = (name, did, f) => { const q = DR.streak(state(f)(long)), here = DR.streak(state(f)(days)), says = q.on === null ? "no record yet" : (q.on ? "active" : "inactive") + " for " + plural(q.n, "day");
    return chart({title:name + ": " + says, sub:q.on === null ? did : `Days in a row. In this period active on ${plural(here.active, "day")}, inactive on ${here.inactive}. ${did}`, days, whole:1, series:[{name:"Active days in a row", color:"var(--c1)", vals:q.up.slice(-days.length)}, {name:"Inactive days in a row", color:"var(--c2)", vals:q.down.slice(-days.length)}], none:"Nothing recorded in this period."}); };
  const runs = run(maker, "Active means the day's report was submitted.", r => r.sub === "done" ? true : r.sub === "miss" ? false : null) + run(HEAD, "Active means the day's report was reviewed.", r => r.rev === "seen" ? true : r.rev && r.date < today() ? false : null);
  const list_ = [...rows].reverse().map(r => { const d = r.day; return [{v:nice(r.date), b:1, n:1}, r.sub === "done" ? pill("ok", "Submitted", d.sub.by + ", " + at(d.sub.at, r.date)) : r.sub === "miss" ? pill("bad", "Not submitted") : r.sub === "today" ? pill("warn", "Still to be submitted") : {v:"Sunday", m:1},
    r.rev === "seen" ? pill("ok", "Reviewed", d.head.by + ", " + at(d.head.at, r.date)) : r.rev ? pill("warn", REV[r.rev][1]) : "-", r.took === null ? "-" : DR.dur(r.took)]; });
  return pane("dash", "act", `<section class="rtype"><div class="rtype-h"><h2>${NAMES.act}</h2><span class="muted small">Last ${days.length} days${rows.length ? ", from " + nice(rows[0].date) : ""}</span></div>
    <div class="stats">${stat(due ? a.subs + " of " + due : "-", first(maker) + ", reports submitted", "Sundays without a report are not counted")}${stat(a.missed, first(maker) + ", days not submitted")}${stat(a.subs ? a.reviewed + " of " + a.subs : "-", first(HEAD) + ", reports reviewed", "Of the submitted reports")}${stat(a.waiting, first(HEAD) + ", reports to review")}${stat(a.wait === null ? "-" : DR.dur(a.wait), "From submitted to reviewed", "On average")}</div>
    <div class="charts">${runs}${strip(maker, "Fills and submits the daily report", "sub", SUB)}${strip(HEAD, "Reviews the submitted report", "rev", REV)}
    <section class="box chart wide"><div class="box-b"><h3>Day by day</h3>${rows.length ? table(["Date", "Report by " + first(maker), "Review by " + first(HEAD), "Submitted to reviewed"], list_) : `<p class="muted">Nothing recorded in this period.</p>`}</div></section></div></section>`);
}

/* ---------- What the IT portal's collector stored ---------- */
let feed = [], feedAt = 0, feedState = "off"; // off, loading, ok, bad
const details = new Map();
const SRC = {trendmicro:"Trend Micro", commvault:"Commvault", acronis:"Acronis"};
const local = r => { const t = new Date(r.collected_at); return {...r, date:DR.date(t), time:t.toTimeString().slice(0, 8), metrics:r.metrics || {}}; };
async function loadFeed() {
  if (!DWSync.online() || feedState === "loading" || (feedState !== "off" && Date.now() - feedAt < (feedState === "ok" ? 6e5 : 6e4))) return;
  feedState = "loading";
  try {
    const ago = n => new Date(Date.now() - n * 864e5).toISOString(), to = ago(-1);
    const parts = await Promise.all([DWSync.readings([...Object.keys(SRC), "trendmicro_detail"], ago(400), to), DWSync.readings(["commvault_detail", "acronis_detail", "sonicwall", "fortigate", "ruckus"], ago(100), to)]);
    feed = parts.flatMap(p => p || []).map(local); feedState = "ok";
  } catch (e) { console.error(e); feedState = "bad"; }
  feedAt = Date.now(); later();
}
// Job by job readings for the three days of one report.
async function loadDetail(date) {
  if (!DWSync.online()) return;
  const old = details.get(date); if (old && (old.busy || Date.now() - old.at < 6e5)) return;
  details.set(date, {rows:old ? old.rows : [], at:Date.now(), busy:true});
  try {
    const rows = await DWSync.readings(["commvault_detail", "acronis_detail", "trendmicro_detail"], new Date(add(date, -3) + "T00:00:00").toISOString(), new Date(add(date, 1) + "T23:59:59").toISOString(), true);
    details.set(date, {rows:(rows || []).map(local), at:Date.now()});
  } catch (e) { console.error(e); details.set(date, {rows:old ? old.rows : [], at:Date.now(), failed:true}); }
  later();
}
// The Refresh button: saves and fetches entries, then reads the newest stored readings. It cannot start a reading in the backup or antivirus consoles.
let refreshing = false;
async function refresh() {
  if (refreshing) return;
  if (!DWSync.online()) return toast("Sign in first, then refresh.");
  const b = $("refresh"), date = where()[1]; refreshing = true; b.textContent = "Refreshing…"; b.setAttribute("aria-busy", "true");
  try {
    const synced = DWSync.refresh ? await DWSync.refresh() : true;
    while (feedState === "loading" || (details.get(date) || {}).busy) await new Promise(r => setTimeout(r, 150));
    feedState = "off"; details.forEach(d => d.at = 0);
    await Promise.all([loadFeed(), loadDetail(date)]);
    while ((details.get(date) || {}).busy) await new Promise(r => setTimeout(r, 150));
    if (!synced || feedState === "bad" || (details.get(date) || {}).failed) return toast("Could not refresh everything. Check the internet and try again.");
    const last = src => { const r = feed.filter(q => q.source === src + "_detail").pop(); return SRC[src] + " " + (r ? (r.date === today() ? "today" : short(r.date)) + " " + r.time.slice(0, 5) : "none"); };
    toast("Refreshed. Last user-wise readings: " + ["commvault", "acronis", "trendmicro"].map(last).join(", ") + ".");
  } finally { refreshing = false; b.textContent = "Refresh"; b.removeAttribute("aria-busy"); }
}
$("refresh").onclick = refresh;
const reading = (src, date) => feed.filter(r => r.source === src && r.date === date).pop();
const lastReading = (src, date) => feed.filter(r => r.source === src && r.date <= date).pop();
const detailOf = (src, date) => ((details.get(date) || {}).rows || []).filter(r => r.source === src && r.date <= date);
const knownUsers = (src, date) => { const r = detailOf(src, date).filter(q => q.metrics.users).pop(); return r ? r.metrics.users : {}; };
// Threats of one day as Trend Micro reported them. The next day's reading also covers that evening, so the newest one counts.
function autoAv(date) {
  const has = r => r.source === "trendmicro_detail" && (r.metrics.by_date || {})[date], r = feed.filter(has).pop(); if (!r) return null;
  const n = r.metrics.by_date[date], full = ((details.get(date) || {}).rows || []).filter(has).pop();
  return {found:n.found, handled:n.handled, at:r, threats:n.threats || {}, users:full ? list(full.items).filter(i => i.date === date) : n.list || Object.entries(n.users || {}).map(([u, c]) => ({u, n:c}))};
}
// The newest licence figures up to a date: entered by hand, or read by the IT portal.
function lastLicence(s, date) {
  const d = Object.keys(s.days).filter(k => k <= date && num((((s.days[k] || {}).av || {}).lic || {}).total) !== null).sort().pop(), r = feed.filter(q => q.source.startsWith("trendmicro") && q.date <= date && num(q.metrics.seats_purchased) !== null).pop();
  if (d && (!r || d >= r.date)) return {...s.days[d].av.lic, date:d};
  return r ? {total:r.metrics.seats_purchased, used:r.metrics.seats_in_use, expiry:num(r.metrics.licence_days_left) === null ? "" : add(r.date, r.metrics.licence_days_left), date:r.date} : null;
}

/* ---------- One day, with uploads and portal readings put together ---------- */
function look(date) {
  const s = all(), cfg = DR.cfgAt(DR.cfgOf(s), date), day = s.days[date] || {}, reports = get(DR.JOBS);
  const cvList = [...Object.keys(reports).map(d => ({d, t:reports[d].time, jobs:reports[d].jobs})), ...detailOf("commvault_detail", date).map(r => ({d:r.date, t:r.time, jobs:r.items}))];
  const cv = DR.commvault(cvList, date), cvTable = DR.byUser(cv.entries, date, add, cv.last, knownUsers("commvault_detail", date)), cvDay = cv.last.slice(0, 10);
  const acDetail = detailOf("acronis_detail", date).pop(), acUsers = DR.byUser(DR.acronisUsers(s.days, date, acDetail && acDetail.items), date, add, "", knownUsers("acronis_detail", date)), acPlans = DR.acronisPlans(s.days, date, add);
  // The console reading of this day, or of the three days before it.
  const acFrom = feed.filter(r => r.source === "acronis_detail" && r.metrics.contents && r.date <= date && r.date >= add(date, -3)).pop(), acStored = acFrom ? {...DR.acronisStored(acFrom.metrics.contents, acFrom.date), on:acFrom.date, at:acFrom.time.slice(0, 5)} : null;
  if (acStored) acUsers.rows = acStored.users;
  const acRead = reading("acronis", date), avAuto = autoAv(date), av = DR.threats(day, avAuto), avRead = reading("trendmicro", date);
  const lic = {...((day.av || {}).lic || {})}, m = avRead ? avRead.metrics : {};
  if (num(lic.total) === null && num(m.seats_purchased) !== null) lic.total = m.seats_purchased;
  if (num(lic.used) === null && num(m.seats_in_use) !== null) lic.used = m.seats_in_use;
  if (!lic.expiry && num(m.licence_days_left) !== null) lic.expiry = add(date, m.licence_days_left);
  if (num(lic.total) === null && num(lic.used) === null) { const old = lastLicence(s, date); if (old) { lic.total = old.total; lic.used = old.used; lic.expiry = lic.expiry || old.expiry; lic.from = old.date; } }
  const hasCv = cvDay === date || !!reading("commvault", date), hasAc = !!acRead || !!acDetail && acDetail.date === date;
  const missing = DR.missing(cfg, day, hasCv, hasAc).filter(x => !(x === "antivirus threats" && (avRead || avAuto)));
  const x = {s, cfg, day, date, sum:DR.summary(cfg, day), av, avRead, avAuto, lic, cv:cvTable, cvDay, cvRead:reading("commvault", date), acUsers, acStored, acPlans, acRead, acStore:(day.ac || {}).store, missing};
  if (date >= SEEN_FROM) { const q = states(x), none = {av:"antivirus threats", cv:"Commvault report", ac:"Acronis report"}, left = Object.keys(SEEN).filter(k => q[k].text !== "No data" && !missing.includes(none[k]) && !(day.seen || {})[k]); if (left.length) missing.push("Seen on " + left.map(k => SEEN[k]).join(", ")); }
  return x;
}

/* ---------- Sections: used for the screen, print, Excel and email. A cell is text or {v, p: pill, s: small text} ---------- */
const day3 = d => short(d) + " " + d.slice(0, 4);
const pill = (p, v, s) => ({p, v, s});
const dayCell = c => { const k = DR.cell(c); return !k ? "-" : k === "ok" ? pill("ok", DR.size(c.size)) : k === "part" ? pill("warn", DR.size(c.size), (c.bad + c.wait) + " not completed") : k === "bad" ? pill("bad", "Failed") : pill("warn", "Waiting"); };
// Backups that have not started yet today. Only for today's report, and only when today's list has arrived.
const notYet = at => ({v:"Not run yet", m:1, n:1, s:at ? "Usually " + at : ""});
function todayOf(x, id) {
  if (x.date !== today()) return null;
  const n = {ok:0, bad:0, todo:0};
  if (id === "cv") {
    if (x.cvDay !== x.date) return null;
    x.cv.rows.forEach(u => { const c = u.days[x.date]; n[!c ? "todo" : c.ok ? "ok" : "bad"]++; });
    const r = detailOf("commvault_detail", x.date).filter(q => q.date === x.date).pop(); n.at = r ? r.time.slice(0, 5) : "";
  } else {
    if (!x.acStored || x.acStored.on !== x.date) return null;
    x.acStored.rows.forEach(r => n[r.failed && r.errorOn === x.date ? "bad" : r.lastOk === x.date ? "ok" : "todo"]++); n.at = x.acStored.at;
  }
  n.text = "Today" + (n.at ? " until " + n.at : "") + ": " + [n.ok + " done", n.bad ? n.bad + " not completed" : "", n.todo ? n.todo + " not run yet" : ""].filter(Boolean).join(", ") + ".";
  return n;
}
const plural = (n, one, many) => n + " " + (n === 1 ? one : many || one + "s");
const gapCell = u => u.gap === null ? (u.known ? pill("bad", "No backup") : "-") : pill(u.gap <= DR.LATE ? "ok" : u.gap <= 3 ? "warn" : "bad", plural(u.gap, "day"));
const lateOf = t => t.rows.filter(u => u.gap === null ? u.known : u.gap > DR.LATE);
const lateText = t => { const n = lateOf(t).length; return !t.rows.length ? "" : n ? n + " of " + t.rows.length + " have had no backup for 2 days or more." : "All " + t.rows.length + " were backed up in the last day."; };
const fixOf = (day, id, u) => (day.fix || {})[id + "|" + u] || {};
// What usually has to be done for a failed backup. Only a hint in the empty box; it is never saved by itself.
const hint = why => /unable to reach|not reachable|offline|not available|computer is not/i.test(why) ? "e.g. Switch on the computer, check internet and Commvault service" : /does not exist|cannot find/i.test(why) ? "e.g. Correct the folder path in the backup content" : "e.g. Check and run the backup again";
const fixCells = (day, id, u, ph, form) => [["a", "Action required", ph], ["r", "Remarks", ""]].map(([k, label, p]) => ({v:fixOf(day, id, u)[k] || "", act:1, ...(form ? {fix:id + "|" + u, k, label:label + ", " + u, ph:p} : {})}));
function userRows(t, date, id, day, form, live) {
  return t.rows.map(u => [{v:u.u, b:1}, u.what || "-", ...t.days.map(d => live && d === date && !u.days[d] ? notYet(u.usual) : dayCell(u.days[d])), DR.size(u.size), u.lastOk ? {v:day3(u.lastOk), n:1} : u.known ? "None found" : "Not in these reports", gapCell(u),
    {v:u.open ? (u.open.date < date ? "Not completed since " + short(u.open.date) + ". " : "") + (u.open.reason || "") : "", why:1},
    ...fixCells(day, id, u.u, u.open || (u.gap ?? 0) > DR.LATE ? hint((u.open || {}).reason || "") : "", form)]);
}
// Threats of the last seven days, newest first. What was written for a threat is kept with its date and shown in later reports too.
const AVDAYS = 7;
function threatRows(s, date, form) {
  const rows = [];
  for (let i = 0; i < AVDAYS; i++) {
    const d = add(date, -i), t = DR.threats(s.days[d] || {}, autoAv(d)), day = {v:day3(d), n:1};
    if (!t.users.length) { rows.push([day, {v:t.found === null ? "No data" : t.found ? "User names not given" : "No threats", m:1}, "-", t.found ? String(t.found) : "-", "-", "-", "-"]); continue; }
    t.users.forEach(u => {
      const key = d + "|" + (u.u || "") + (u.threat ? "|" + u.threat : ""), had = Object.keys(s.days).filter(k => k >= d && k <= date && ((s.days[k] || {}).fix || {})["av|" + key]).sort().pop();
      rows.push([day, {v:u.u, b:1}, u.threat || "-", String(num(u.n) ?? 1), u.action || "-", ...fixCells(had ? s.days[had] : {}, "av", key, /pass|unable|fail|not clean/i.test(u.action || "") ? "e.g. Remove the app or file, then scan again" : "", form)]);
    });
  }
  return rows;
}
// Acronis by user: last backup date, what was backed up, size of data, and the error if there was one.
const acHint = r => /malware/i.test(r.error) ? "e.g. Scan OneDrive and delete the infected file" : r.error || r.gap === null || r.gap > DR.LATE ? "e.g. Check the user in Acronis and run the backup again" : "";
function acronisSection(x, info, form) {
  const now_ = todayOf(x, "ac"), {rows, on} = x.acStored, wrong = rows.filter(r => r.error).length, late = rows.filter(r => r.gap === null || r.gap > DR.LATE).length, date = d => d === x.date ? "" : short(d) + ": ";
  const said = [plural(rows.length, "backup") + " of " + plural(x.acStored.users.length, "user") + ".", late ? plural(late, "backup") + " not done for 2 days or more." : "All were backed up in the last day.", wrong ? plural(wrong, "backup") + " with an error." : "No errors in the last run."].join(" ");
  return {id:"ac", title:"Backup: Acronis, by user", info:[info, now_ && now_.text, said].filter(Boolean).join(" "), warn:on !== x.date ? "No Acronis list has arrived for this day. This table uses the one of " + nice(on) + "." : "",
    head:["User", "Backup of", ...(now_ ? ["Today"] : []), "Last backup date", "Size of data", "Total size of user", "Days without backup", "Error", "Action required", "Remarks"],
    rows:rows.map(r => [{v:r.u, b:1}, r.what, ...(now_ ? [r.failed && r.errorOn === x.date ? pill("bad", "Failed") : r.lastOk === x.date ? pill("ok", "Done", r.time) : notYet(r.time)] : []), r.lastOk ? {v:day3(r.lastOk), s:r.time + (r.added ? ", " + (r.added === "Nothing new" ? "nothing new" : r.added.split(", ")[0] + " added") : ""), n:1} : "None found", {v:DR.size(r.size), n:1}, {v:DR.size(r.total), b:1, n:1}, gapCell(r),
      {...(r.error ? pill(r.failed ? "bad" : "warn", r.failed ? "Failed" : "Part backed up", date(r.errorOn) + r.error) : pill("ok", "No error", r.before ? "Earlier, " + short(r.beforeOn) + ": " + r.before : "")), why:1},
      ...fixCells(x.day, "ac", r.u + "|" + r.what, acHint(r), form)])};
}
function sections(x, form) {
  const {cfg, day, date} = x, out = [], rooms = DR.used(cfg.rooms, day.rooms), lines = DR.used(cfg.lines, day.net);
  out.push({id:"rooms", title:"Daily checking by location", head:["Item", ...rooms.map(r => r.name)], rows:ITEMS.map(i => [{v:i.name, b:1}, ...rooms.map(room => {
    const r = (day.rooms || {})[room.id], st = DR.itemState(r, i), c = (r && r.c) || {};
    const note = i.checks.map(([k, label]) => { const t = DR.remark(r, i, k); return t ? label + ": " + t.trim().replace(/\.$/, "") : c[i.id + "." + k] === "bad" ? label : ""; }).filter(Boolean).join(". "), todo = i.checks.filter(([k]) => !c[i.id + "." + k]).map(k => k[1]);
    return st === "bad" ? pill("bad", "Issue", note) : st === "ok" ? pill("ok", "OK", note) : st === "na" ? pill("", "NA", note) : st === "part" ? pill("warn", "Part checked", ["Left: " + todo.join(", "), note].filter(Boolean).join(". ")) : {v:"Not checked", s:note, m:1};
  })])});
  out.push({id:"net", title:"Office internet lines", head:["Line", "Phone number", "Status", "Complaint", "Remarks"], rows:lines.map(l => {
    const n = (day.net || {})[l.id] || {}, st = DR.lineState(n);
    return [{v:l.name, b:1}, {v:l.no || "-", n:1}, st === "ok" ? pill("ok", "Working") : st === "bad" ? pill("bad", "Not working") : {v:"Not checked", m:1}, st !== "bad" ? "-" : n.c === "yes" ? pill("ok", "Made") : n.c === "no" ? pill("bad", "Not made") : {v:"Not answered", m:1}, n.r || ""];
  })});
  Object.keys(CHECK).forEach(k => { if (list(cfg[k]).length) out.push({id:k, title:CHECK[k].title, head:CHECK[k].head, rows:cfg[k].map(w => { const n = (day[k] || {})[w.id] || {}, st = DR.lineState(n); return [{v:w.name, b:1, s:w.about || ""}, st === "ok" ? pill("ok", w.on || CHECK[k].on) : st === "bad" ? pill("bad", w.off || CHECK[k].off) : {v:"Not checked", m:1}, n.r || ""]; })}); });
  const di = DR.dailyIssues(all().days, date);
  if (di.length || date >= "2026-12-30") out.push({id:"iss", title:"Daily issues", empty:"No issues recorded for this day.", head:["Issue", "User or place", "What was done", "Status"], rows:di.map(e => [{v:e.what || "-", b:1, s:e.type + (e.since < date ? ", since " + nice(e.since) : "")}, e.who || "-", e.now && e.now.r ? {v:e.now.r, s:"Update this day"} : e.last && e.last.r ? {v:e.last.r, s:nice(e.last.date)} : e.old && e.act ? {v:e.act, s:nice(e.date)} : e.act || "-", issPill(e)])});
  const m = x.avRead ? x.avRead.metrics : x.avAuto && x.avAuto.at.date === date ? x.avAuto.at.metrics : null, sum = [];
  if (x.av.found !== null) sum.push(["Threats found", String(x.av.found)], ["Threats handled", x.av.handled === null ? "-" : String(x.av.handled)]);
  if (m && num(m.threats_unresolved) !== null) sum.push(["Threats not resolved", num(m.threats_unresolved) ? pill("bad", String(m.threats_unresolved)) : pill("ok", "0")]);
  if (m && num(m.endpoints) !== null) sum.push(["Computers online", (m.online ?? "-") + " of " + (m.endpoints ?? "-")], ["Computers with old updates", String(m.outdated ?? "-")]);
  if (num(x.lic.total) !== null || num(x.lic.used) !== null) { const asOf = x.lic.from && x.lic.from !== date ? "As of " + nice(x.lic.from) : "", over = num(x.lic.used) !== null && num(x.lic.total) !== null && +x.lic.used > +x.lic.total; sum.push(["Licences used", over ? pill("bad", x.lic.used + " of " + x.lic.total, [(x.lic.used - x.lic.total) + " more than purchased", asOf].filter(Boolean).join(". ")) : {v:(x.lic.used ?? "-") + " of " + (x.lic.total ?? "-"), s:asOf}]); }
  if (x.lic.expiry) sum.push(["Licence valid until", nice(x.lic.expiry)]);
  const avLast = feed.filter(r => r.source.startsWith("trendmicro") && r.date <= date).pop();
  out.push({id:"av", title:"Antivirus: Trend Micro", head:["Detail", "Value"], rows:sum, empty:"No antivirus figures for this day.", info:x.avAuto ? "Recorded automatically from Trend Micro, " + nice(x.avAuto.at.date) + " at " + x.avAuto.at.time.slice(0, 5) + "." + (x.av.auto ? "" : " Figures entered by hand are shown instead.") : "", warn:!m && !x.avAuto && avLast && x.av.found === null ? "The IT portal last received Trend Micro data on " + nice(avLast.date) + "." : ""});
  const tr = threatRows(x.s, date, form); if (tr.some(q => q[1].v !== "No data")) out.push({id:"avu", sub:1, title:"Threats by user, last 7 days", head:["Date", "User or computer", "Threat", "Count", "Action taken", "Action required", "Remarks"], rows:tr});
  if ((day.av || {}).note) out.push({id:"avn", sub:1, title:"Antivirus remarks", text:day.av.note});
  const c = x.cvRead && x.cvRead.metrics, heads = t => ["User or computer", "Content", ...t.days.map(short), "Total size", "Last backup date", "Days without backup", "Reason", "Action required", "Remarks"];
  out.push({id:"cv", title:"Backup: Commvault, last three days", head:heads(x.cv), rows:x.cvDay ? userRows(x.cv, date, "cv", day, form, !!todayOf(x, "cv")) : [], empty:"No user-wise Commvault report for this day. Upload the Job Summary Report PDF.",
    info:(n => n ? n.text + " " : "")(todayOf(x, "cv")) + (c ? "Last 24 hours: " + c.jobs_24h + " jobs, " + c.succeeded + " completed, " + c.failed + " failed. " + lateText(x.cv) : lateText(x.cv)), warn:x.cvDay && x.cvDay !== date ? "No user-wise report has arrived for this day. This table uses the one of " + nice(x.cvDay) + "." : ""});
  const a = x.acRead && x.acRead.metrics, st = x.acStore, acInfo = a ? [num(a.storage_tb) !== null ? a.storage_tb + " TB in cloud storage" : "", num(a.mailbox_gb) !== null ? "mailboxes " + DR.size(a.mailbox_gb) : "", num(a.onedrive_gb) !== null ? "OneDrive " + DR.size(a.onedrive_gb) : "", num(a.m365_seats) !== null ? a.m365_seats + " Microsoft 365 users protected" : "", (a.active_alerts || 0) + " active alerts"].filter(Boolean).join(", ") + "." : st ? st.size + " in cloud storage, " + st.n + " backups." : "";
  const plan = !x.acUsers.rows.length;
  if (x.acStored) out.push(acronisSection(x, acInfo, form));
  else if (plan && x.acPlans.rows.length) out.push({id:"ac", title:"Backup: Acronis, last three days", info:acInfo, head:["Backup plan", ...x.acPlans.days.map(short), "Last completed"],
    rows:x.acPlans.rows.map(p => [{v:p.u, b:1}, ...x.acPlans.days.map(d => { const q = p.days[d]; return !q ? "-" : q.bad ? pill(q.ok ? "warn" : "bad", q.ok + " completed", q.bad + " not completed") : pill("ok", q.ok + " completed"); }), p.last ? {v:nice(p.last.slice(0, 10)) + ", " + p.last.slice(11), n:1} : "-"])});
  else out.push({id:"ac", title:"Backup: Acronis, last three days", info:[acInfo, lateText(x.acUsers)].filter(Boolean).join(" "), head:heads(x.acUsers), rows:plan ? [] : userRows(x.acUsers, date, "ac", day, form), empty:acInfo ? "The user-wise list has not arrived for these days. It comes from the collector on the server, or from an Acronis user list uploaded here." : "No Acronis report for this day."});
  if (!form) out.forEach(s => { if (!SEEN[s.id]) return; const v = (day.seen || {})[s.id], t = v ? "Seen by " + seenText(v) + "." : date >= SEEN_FROM ? "Not marked as seen yet." : ""; s.info = [t, s.info].filter(Boolean).join(" "); });
  if (day.note) out.push({id:"note", title:"Remarks", text:day.note});
  return out;
}
const cellHtml = c => { if (typeof c !== "object") return `<td>${esc(c)}</td>`; if (c.fix) return `<td class="act"><textarea rows="2" maxlength="300" data-fix="${esc(c.fix)}" data-fk="${c.k}" aria-label="${esc(c.label)}" placeholder="${esc(c.ph)}">${esc(c.v)}</textarea></td>`; if (c.act) return `<td class="act">${esc(c.v) || "-"}</td>`; const v = c.p !== undefined ? `<span class="pill ${c.p}">${esc(c.v)}</span>` : c.b ? `<b>${esc(c.v)}</b>` : c.m ? `<span class="muted">${esc(c.v)}</span>` : esc(c.v); return `<td class="${c.why ? "why" : c.n ? "nw" : ""}">${v}${c.s ? `<span class="s">${esc(c.s)}</span>` : ""}</td>`; };
const table = (head, rows) => `<div class="scroll"><table class="t ${head.includes("Days without backup") ? "users" : ""}"><thead><tr>${head.map(h => `<th scope="col">${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(cellHtml).join("")}</tr>`).join("")}</tbody></table></div>`;
const bodyHtml = s => (s.info ? `<p class="small">${esc(s.info)}</p>` : "") + (s.warn ? `<p class="warn">${esc(s.warn)}</p>` : "") + (s.text ? `<p>${esc(s.text)}</p>` : s.rows.length ? table(s.head, s.rows) : `<p class="muted">${esc(s.empty)}</p>`);

/* ---------- Tabs: one section at a time. Every section stays on the page, so printing still shows the whole report ---------- */
const NAMES = {home:"Summary", rooms:"Computers and systems", net:"Internet", wifi:"WiFi", vpn:"VPN", cctv:"CCTV", iss:"Daily issues", av:"Antivirus", cv:"Commvault backup", ac:"Acronis backup", act:"Activity", send:"Remarks and submit", review:"Review"};
const tabs = {dash:"home", fill:"rooms", view:"home"};
// items: [id, name, tone, short status]
function tabBar(view, items) {
  if (!items.some(i => i[0] === tabs[view])) tabs[view] = items[0][0];
  return `<div class="tabs noprint" id="tabs" role="tablist" aria-label="Report sections">${items.map(([id, name, tone, text]) => `<button type="button" role="tab" id="t-${id}" data-tab="${id}" class="${tone || ""}" aria-selected="${tabs[view] === id}" tabindex="${tabs[view] === id ? 0 : -1}"><span>${esc(name)}</span>${text ? `<small>${esc(text)}</small>` : ""}</button>`).join("")}</div>`;
}
const pane = (view, ids, html) => `<div class="pane" data-pane="${ids}" ${ids.includes(" ") ? "" : `role="tabpanel" aria-labelledby="t-${ids}"`} ${ids.split(" ").includes(tabs[view]) ? "" : "hidden"}>${html}</div>`;
function steps() {
  const box = $("steps"), all_ = [...document.querySelectorAll("#tabs [role=tab]")], i = all_.findIndex(b => b.getAttribute("aria-selected") === "true"); if (!box) return;
  box.innerHTML = [[i - 1, "Back: ", "ghost"], [i + 1, "Next: ", ""]].map(([k, t, c]) => all_[k] ? `<button type="button" class="btn ${c}" data-jump="${all_[k].dataset.tab}">${t}${esc(NAMES[all_[k].dataset.tab])}</button>` : "<span></span>").join("");
}
function showTab(id, focus) {
  const bar = $("tabs"), b = $("t-" + id); if (!bar || !b) return;
  tabs[where()[0]] = id; tip.hidden = true;
  bar.querySelectorAll("[role=tab]").forEach(t => { t.setAttribute("aria-selected", t === b); t.tabIndex = t === b ? 0 : -1; });
  main.querySelectorAll(".pane").forEach(p => p.hidden = !p.dataset.pane.split(" ").includes(id));
  steps(); if (focus) b.focus({preventScroll:true});
  const head = document.querySelector(".top").offsetHeight + 8, y = bar.getBoundingClientRect().top;
  if (y < head || y > innerHeight - 160) scrollBy(0, y - head);
}
main.addEventListener("keydown", e => {
  if (!e.target.matches("[role=tab]") || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  const l = [...e.target.parentNode.children], i = l.indexOf(e.target); e.preventDefault();
  showTab(l[e.key === "Home" ? 0 : e.key === "End" ? l.length - 1 : (i + (e.key === "ArrowLeft" ? l.length - 1 : 1)) % l.length].dataset.tab, true);
});

/* ---------- Pictures of one day: the coloured bars, tab colours and charts all use these counts ---------- */
function states(x) {
  const {sum, date} = x, di = DR.dailyIssues(x.s.days, date), pend_ = di.filter(e => !e.done).length, late = n => n ? plural(n, "backup") + " late" : "All backed up", out = {};
  const put = (id, seg_, tone, text) => out[id] = {seg:seg_.filter(q => q[1]), tone, text};
  put("rooms", [["ok", sum.ok, "OK"], ["bad", sum.bad, "Issue"], ["na", sum.na, "Not applicable"], ["todo", sum.todo, "Not checked"]], sum.bad ? "bad" : sum.todo ? "todo" : "ok", sum.todo === sum.total ? "Not checked" : [sum.bad ? plural(sum.bad, "issue") : "", sum.todo ? sum.todo + " left" : ""].filter(Boolean).join(", ") || "All OK");
  const line = (id, up, down, todo, n) => put(id, [["ok", up, "Working"], ["bad", down, "Not working"], ["todo", todo, "Not checked"]], down ? "bad" : todo ? "todo" : "ok", todo === n ? "Not checked" : up + " of " + n + " working");
  line("net", sum.up, sum.down, sum.linesTodo, sum.lines); if (sum.wifi) line("wifi", sum.wifiUp, sum.wifiDown, sum.wifiTodo, sum.wifi);
  if (sum.vpn) put("vpn", [["ok", sum.vpnUp, "Working"], ["bad", sum.vpnDown, "Not working"], ["todo", sum.vpnTodo, "Not checked"]], sum.vpnDown ? "bad" : sum.vpnTodo ? "todo" : "ok", sum.vpnDown ? sum.vpnDown + " not working" : sum.vpnTodo === sum.vpn ? "Not checked" : sum.vpnTodo ? sum.vpnTodo + " left" : "All working");
  if (sum.cctv) put("cctv", [["ok", sum.cctvUp, "Working"], ["bad", sum.cctvDown, "Not working"], ["todo", sum.cctvTodo, "Not checked"]], sum.cctvDown ? "bad" : sum.cctvTodo ? "todo" : "ok", sum.cctvDown ? sum.cctvDown + " not working" : sum.cctvTodo === sum.cctv ? "Not checked" : sum.cctvTodo ? sum.cctvTodo + " left" : "All working");
  put("iss", [["ok", di.length - pend_, "Solved"], ["warn", pend_, "Pending"]], pend_ ? "warn" : di.length ? "ok" : "", pend_ ? pend_ + " pending" : di.length ? "All solved" : "None");
  const open_ = x.av.found === null ? num(x.avRead && x.avRead.metrics.threats_unresolved) : Math.max(0, x.av.found - (x.av.handled || 0));
  put("av", [["ok", x.av.found === null ? 0 : x.av.found - open_, "Handled"], ["bad", open_ || 0, "Not handled"]], open_ === null ? "todo" : open_ ? "bad" : "ok", open_ === null ? "No data" : open_ ? plural(open_, "threat") + " open" : x.av.found ? "All handled" : "No threats");
  const cvL = lateOf(x.cv).length, cvN = x.cv.rows.length; put("cv", [["ok", cvN - cvL, "Backed up"], ["bad", cvL, "No backup for 2 days or more"]], !cvN ? "todo" : cvL ? "bad" : "ok", cvN ? late(cvL) : "No data");
  const ac = x.acStored ? x.acStored.rows : x.acUsers.rows, acL = lateOf({rows:ac}).length, acE = ac.filter(q => q.error && !lateOf({rows:[q]}).length).length;
  put("ac", [["ok", ac.length - acL - acE, "Backed up"], ["warn", acE, "Backed up with an error"], ["bad", acL, "No backup for 2 days or more"]], !ac.length ? "todo" : acL ? "bad" : acE ? "warn" : "ok", !ac.length ? "No data" : acL ? late(acL) : acE ? plural(acE, "error") : "All backed up");
  return out;
}
const segbar = q => `<span class="sb">${q.map(([c, n, t]) => `<i class="${c}" style="flex:${n}" data-tip="${esc(t + ": " + n)}"></i>`).join("")}</span>`;
const legend = q => `<span class="lg">${q.map(([c, n, t]) => `<span><i class="${c}"></i><b>${n}</b> ${esc(t)}</span>`).join("")}</span>`;
const glance = x => `<section class="box noprint"><div class="box-h"><h2>All sections</h2></div><div class="box-b">${Object.entries(states(x)).map(([id, q]) => `<button type="button" class="gl" data-jump="${id}"><b>${NAMES[id]}</b>${segbar(q.seg.length ? q.seg : [[q.tone === "ok" ? "ok" : "todo", 1, q.text]])}<small>${esc(q.text)}</small></button>`).join("")}</div></section>`;
const tabItems = x => Object.entries(states(x)).map(([id, q]) => [id, NAMES[id], q.tone, q.text + ((x.day.seen || {})[id] ? ", seen" : "")]);
// What the IT portal read by itself from the firewalls and the WiFi controller. It stands beside the check done in person and does not fill it.
const AUTO = {net:[["fortigate", "FortiGate firewall, office"]], wifi:[["ruckus", "WiFi controller"]], vpn:[["fortigate", "FortiGate firewall, office"], ["sonicwall", "SonicWall firewall, Chairman's Home"]]};
function autoBox(id, x) {
  if (!AUTO[id] || !DWSync.online() || feedState !== "ok") return "";
  const rows = AUTO[id].map(([src, name]) => { const r = reading(src, x.date), old = r ? null : lastReading(src, x.date), st = r ? {ok:"ok", warning:"warn", critical:"bad"}[r.status] || "warn" : "", up = r ? num(r.metrics.uptime_days) : null;
    return [{v:name, b:1}, r ? pill(st, {ok:"Working", warn:"Check", bad:"Problem"}[st]) : pill("warn", "No reading"), r ? {v:r.summary || "-", s:up === null ? "" : "Running for " + plural(up, "day")} : old ? "Last reading " + nice(old.date) : "No reading in the last 100 days", r ? r.time.slice(0, 5) : "-"]; });
  return `<section class="box noprint"><div class="box-h"><h2>Read automatically</h2><span class="sub">Beside the check done in person</span></div><div class="box-b"><div class="scroll"><table class="t"><thead><tr><th>System</th><th>Status</th><th>Reading</th><th>Read at</th></tr></thead><tbody>${rows.map(l => `<tr>${l.map(c => cellHtml(c)).join("")}</tr>`).join("")}</tbody></table></div></div></section>`;
}
function picture(id, x, form) {
  const {s, cfg, day, date} = x, q = states(x)[id], c1 = "var(--c1)", c2 = "var(--c2)"; if (!q) return "";
  const last = n => Array.from({length:n}, (_, i) => add(date, i - n + 1)), row_ = (name, b) => `<div class="vr"><span>${esc(name)}</span>${b}</div>`;
  let more = "", charts = "";
  if (id === "rooms" && !form) more = DR.used(cfg.rooms, day.rooms).map(r => { const n = DR.roomState((day.rooms || {})[r.id]); return row_(r.name, segbar([["ok", n.ok, "OK"], ["bad", n.bad, "Issue"], ["na", n.na, "Not applicable"], ["todo", n.todo, "Not checked"]].filter(v => v[1]))); }).join("");
  if (id === "net" || CHECK[id]) more = `<p class="small muted vh">Last 14 days, today's report at the right</p>`.replace("today's report", nice(date)) + (id === "net" ? DR.used(cfg.lines, day.net) : cfg[id]).map(l => row_(l.name, `<span class="days">${last(14).map(d => { const st = DR.lineState(((s.days[d] || {})[id] || {})[l.id]); return `<i class="${st || "todo"}" data-tip="${esc(nice(d) + "\n" + ({ok:l.on || (CHECK[id] || CHECK.wifi).on, bad:l.off || (CHECK[id] || CHECK.wifi).off}[st] || "Not checked"))}"></i>`; }).join("")}</span>`)).join("");
  // The last seven days as bars, in the same style on every tab. The PDF has its own strips for these.
  if (form !== "paper" && (id === "rooms" || id === "net" || CHECK[id])) {
    const days = last(7), sums = days.map(d => DR.summary(DR.cfgAt(DR.cfgOf(s), d), s.days[d] || {})), [good, bad, a, b] = {rooms:["OK", "Issue", "ok", "bad"], net:["Working", "Not working", "up", "down"]}[id] || ["Working", "Not working", id + "Up", id + "Down"], v = k => sums.map(n => n[a] + n[b] ? n[k] : null);
    charts = chart({title:NAMES[id] + " each day", sub:"Last 7 days", days, whole:1, wide:1, series:[{name:good, color:c1, vals:v(a)}, {name:bad, color:c2, vals:v(b)}], none:"Nothing recorded in these days."});
  }
  if (id === "iss") { const p = DR.dailyIssues(s.days, date).filter(e => !e.done && e.age); if (p.length) charts = bars({title:"Days pending", sub:"Matters that are not solved yet", wide:1, rows:p.map(e => ({name:e.what || e.act || e.who, n:e.age, text:plural(e.age, "day")})).sort((a, b) => b.n - a.n)}); }
  if (id === "av") {
    const days = last(AVDAYS), t = days.map(d => DR.threats(s.days[d] || {}, autoAv(d))), m = x.avRead ? x.avRead.metrics : x.avAuto && x.avAuto.at.date === date ? x.avAuto.at.metrics : {}, all_ = num(m.endpoints), on = num(m.online), old = num(m.outdated), have = num(x.lic.total), used = num(x.lic.used), bar = (n, v) => row_(n, segbar(v.filter(k => k[1]))) + `<div class="vr"><span></span>${legend(v.filter(k => k[1]))}</div>`;
    const rows = (all_ && on !== null ? bar("Computers", [["ok", on, "Online"], ["todo", Math.max(0, all_ - on), "Offline"]]) : "") + (all_ && old !== null ? bar("Updates", [["ok", Math.max(0, all_ - old), "Up to date"], ["warn", old, "Old updates"]]) : "") + (have && used !== null ? bar("Licences", used > have ? [["ok", have, "Purchased and used"], ["bad", used - have, "More than purchased"]] : [["ok", used, "Used"], ["todo", have - used, "Free"]]) : "");
    charts = chart({title:"Threats each day", sub:"Last 7 days", days, whole:1, wide:!rows, series:[{name:"Handled", color:c1, vals:t.map(a => a.found === null ? null : Math.min(a.handled || 0, a.found))}, {name:"Not handled", color:c2, vals:t.map(a => a.found === null ? null : Math.max(0, a.found - (a.handled || 0)))}], none:"No threat figures for these days."})
      + (rows ? `<section class="box chart"><div class="box-b"><h3>Computers and licences</h3><p>As last reported by Trend Micro</p>${rows}</div></section>` : "");
  }
  const td = id === "cv" || id === "ac" ? todayOf(x, id) : null, tq = td ? [["ok", td.ok, "Done"], ["bad", td.bad, "Not completed"], ["todo", td.todo, "Not run yet"]].filter(v => v[1]) : [];
  if (td) more = row_("Today" + (td.at ? " until " + td.at : ""), segbar(tq)) + `<div class="vr"><span></span>${legend(tq)}</div>`;
  if (id === "cv" && x.cv.rows.length) charts = gapBars(x.cv, "Every user was backed up in the last day.", {wide:0, top:8}) + bars({title:"Largest backups by user", sub:"Data in completed backups of the last three days", top:8, rows:x.cv.rows.filter(u => u.size).sort((a, b) => b.size - a.size).map(u => ({name:u.u, n:u.size, text:DR.size(u.size)})), none:"No completed backup with a size."});
  if (id === "ac" && x.acStored) charts = bars({title:"Storage by user", sub:"OneDrive and mailbox together", wide:1, rows:[...new Map(x.acStored.rows.map(u => [u.u, u.total])).entries()].filter(u => u[1]).sort((a, b) => b[1] - a[1]).map(([name, n]) => ({name, n, text:DR.size(n)})), none:"No sizes in this reading."});
  if (form === "paper") return (more ? `<div class="pv">${more}</div>` : "") + (charts ? `<div class="charts">${charts}</div>` : "");
  const top_ = q.seg.length ? segbar(q.seg) + legend(q.seg) : "";
  return `<div class="noprint">${top_ || more ? `<section class="box viz"><div class="box-b">${top_}${more}</div></section>` : ""}${charts ? `<div class="charts">${charts}</div>` : ""}</div>` + autoBox(id, x);
}

/* ---------- The printed report (PDF). It has its own layout: a summary page with rings, then one part after the other ---------- */
const ring = (q, mid) => { let at = 0; const all_ = q.reduce((n, v) => n + v[1], 0) || 1, gap = q.length > 1 ? 1.2 : 0;
  return `<svg class="ring" viewBox="0 0 42 42" aria-hidden="true">${q.map(([c, n]) => { const w = n / all_ * 100, o = `<circle class="${c}" cx="21" cy="21" r="15.915" pathLength="100" stroke-dasharray="${Math.max(.8, w - gap)} 100" stroke-dashoffset="${-at}"/>`; at += w; return o; }).join("")}<text x="21" y="${21 + 3.1}" text-anchor="middle"${mid.length > 4 ? ` style="font-size:7px"` : ""}>${esc(mid)}</text></svg>`; };
// Columns with nothing in them are left out, so the others get the room.
const isBlank = c => { const v = typeof c === "object" ? (c.v || "") + (c.s || "") : c; return !v || v === "-"; };
function slim(head, rows, drop = []) { const keep = head.map((h, i) => !drop.includes(h) && (i === 0 || rows.some(r => !isBlank(r[i])))); return [head.filter((h, i) => keep[i]), rows.map(r => r.filter((c, i) => keep[i]))]; }
const ptable = (head, rows, drop, cls = "") => { const [h, r] = slim(head, rows, drop); return `<table class="pt ${cls}"><thead><tr>${h.map(t => `<th>${esc(t)}</th>`).join("")}</tr></thead><tbody>${r.map(l => `<tr>${l.map(c => cellHtml(typeof c === "string" && /^[\d.,]+ [KMGT]?B$/.test(c) ? {v:c, n:1} : c)).join("")}</tr>`).join("")}</tbody></table>`; };
function attention(x) {
  const {s, date} = x, q = states(x), out = x.sum.issues.map(i => [{v:i.place, b:1}, i.what, i.note]), names = (l, f) => l.slice(0, 12).map(f).join(", ") + (l.length > 12 ? " and " + (l.length - 12) + " more" : "");
  DR.dailyIssues(s.days, date).filter(e => !e.done).forEach(e => out.push([{v:"Daily issue", b:1}, e.what || e.act, [e.who, e.age ? pend(e) : "Pending"].filter(Boolean).join(". ")]));
  if (q.av.tone === "bad") out.push([{v:"Antivirus", b:1}, q.av.text, names([...new Set(x.av.users.map(u => u.u).filter(Boolean))], u => u)]);
  if (num(x.lic.used) !== null && num(x.lic.total) !== null && +x.lic.used > +x.lic.total) out.push([{v:"Antivirus", b:1}, "More licences used than purchased", x.lic.used + " used, " + x.lic.total + " purchased"]);
  const late = (label, l) => { if (l.length) out.push([{v:label, b:1}, plural(l.length, "backup") + " not done for 2 days or more", names(l, u => u.u + (u.what && label === "Acronis" ? " " + u.what : "") + (u.gap === null ? " (none found)" : " (" + plural(u.gap, "day") + ")"))]); };
  late("Commvault", lateOf(x.cv)); late("Acronis", lateOf({rows:x.acStored ? x.acStored.rows : x.acUsers.rows}));
  if (x.acStored) { const l = x.acStored.rows.filter(r => r.error); if (l.length) out.push([{v:"Acronis", b:1}, plural(l.length, "backup") + " with an error", names(l, r => r.u + " " + r.what + ": " + r.error)]); }
  return out;
}
function paper(x, secs) {
  const {s, cfg, day, date, sum} = x, q = states(x), sec = id => secs.find(p => p.id === id), last = Array.from({length:14}, (_, i) => add(date, i - 13));
  const mid = {rooms:() => sum.ok + sum.bad ? sum.ok + "/" + (sum.total - sum.na) : "-", net:() => sum.up + "/" + sum.lines, wifi:() => sum.wifiUp + "/" + sum.wifi, vpn:() => sum.vpnUp + "/" + sum.vpn, cctv:() => sum.cctvUp + "/" + sum.cctv};
  const card = ([id, v]) => { const all_ = v.seg.reduce((n, k) => n + k[1], 0), good = (v.seg.find(k => k[0] === "ok") || [0, 0])[1], none = v.tone === "todo" && !v.seg.some(k => k[0] !== "todo");
    return `<div class="pc ${v.tone}">${ring(v.seg.length ? v.seg : [[v.tone === "todo" ? "todo" : "ok", 1]], none ? "-" : mid[id] ? mid[id]() : all_ ? good + "/" + all_ : "0")}<div><b>${NAMES[id]}</b><span>${esc(v.text)}</span></div></div>`; };
  const part = (title, body, o = {}) => `<section class="pp ${o.page ? "np" : ""}"><h2>${esc(title)}${o.side ? `<span>${esc(o.side)}</span>` : ""}</h2>${body}</section>`;
  const note = p => (p.info ? `<p class="pi">${esc(p.info)}</p>` : "") + (p.warn ? `<p class="warn">${esc(p.warn)}</p>` : ""), body = p => p.text ? `<p>${esc(p.text)}</p>` : p.rows.length ? ptable(p.head, p.rows) : `<p class="muted">${esc(p.empty || "Nothing recorded.")}</p>`;
  const att = attention(x), rooms = sec("rooms"), mark = {OK:["ok", "✓"], Issue:["bad", "✕"], NA:["na", "NA"]};
  // Room checks: one mark for each room and item, with the remarks written out below.
  const said = rooms.rows.flatMap(r => r.slice(1).map((c, i) => c.s ? [{v:rooms.head[i + 1], b:1}, r[0].v, c.p !== undefined ? pill(c.p, c.v) : c.v, c.s] : null).filter(Boolean));
  const matrix = `<table class="pt pm"><thead><tr>${rooms.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rooms.rows.map(r => `<tr><td><b>${esc(r[0].v)}</b></td>${r.slice(1).map(c => { const m = mark[c.v] || (c.p === "warn" ? ["warn", "…"] : ["todo", "–"]); return `<td><i class="mk ${m[0]}">${m[1]}</i></td>`; }).join("")}</tr>`).join("")}</tbody></table><p class="mkey"><i class="mk ok">✓</i>OK <i class="mk bad">✕</i>Issue <i class="mk warn">…</i>Part checked <i class="mk na">NA</i>Not applicable <i class="mk todo">–</i>Not checked</p>`;
  // Internet, WiFi, VPN and CCTV in one table, with the last 14 days of each.
  const strip = (k, id) => `<span class="days">${last.map(d => `<i class="${DR.lineState(((s.days[d] || {})[k] || {})[id]) || "todo"}"></i>`).join("")}</span>`;
  const links = [["net", "Internet", DR.used(cfg.lines, day.net)], ["wifi", "WiFi", list(cfg.wifi)], ["vpn", "VPN", list(cfg.vpn)], ["cctv", "CCTV", list(cfg.cctv)]].flatMap(([k, type, l]) => l.map((w, i) => { const n = (day[k] || {})[w.id] || {}, st = DR.lineState(n);
    return `<tr${i ? "" : ` class="first"`}><td>${i ? "" : `<b>${type}</b>`}</td><td><b>${esc(w.name)}</b>${w.about || w.no ? `<span class="s">${esc(w.about || w.no)}</span>` : ""}</td><td>${st ? pillHtml(pill(st, st === "ok" ? w.on || "Working" : w.off || "Not working")) : `<span class="muted">Not checked</span>`}</td><td>${strip(k, w.id)}</td><td>${esc([st === "bad" && k === "net" ? n.c === "yes" ? "Complaint made." : n.c === "no" ? "Complaint not made." : "" : "", n.r].filter(Boolean).join(" ")) || "-"}</td></tr>`; })).join("");
  const av = sec("av"), avu = sec("avu"), avn = sec("avn"), cv = sec("cv"), ac = sec("ac"), iss = sec("iss"), nt = sec("note"), pic = id => picture(id, x, "paper");
  // Commvault: users who need attention first, with the reason. The others need only the figures.
  const need = x.cvDay ? x.cv.rows.map(u => !!u.open && u.open.s !== "wait" || u.gap === null || u.gap > DR.LATE) : [], pickRows = b => cv.rows.filter((r, i) => need[i] === b), short_ = rows => rows.map(r => r.map(c => c.v === "Not run yet" ? {...c, s:""} : c));
  const cvBody = !cv.rows.length ? body(cv) : [["Need attention", pickRows(true)], ["Backed up", pickRows(false)]].filter(g => g[1].length).map(([t, r]) => `<h3>${t}<span>${r.length} of ${cv.rows.length}</span></h3>${ptable(cv.head, t === "Backed up" ? short_(r) : r, t === "Backed up" ? [] : ["Content", "Total size"])}`).join("");
  const talk = talkRows(day, (e, what, more) => [{v:what, b:1}, e.by, {v:when(e.at), n:1}, e.text, more]);
  return `<div id="paper" class="printonly"><style>@page report{@bottom-left{content:"Chamaria Group, IT Department"}@bottom-center{content:"Daily IT Report, ${nice(date)}"}@bottom-right{content:"Page " counter(page) " of " counter(pages)}}</style>
    <header class="pcover"><img src="cg-logo.png" width="216" height="139" alt="Chamaria Group"><div><h1>Daily IT Report</h1><p>${nice(date)}</p></div><div class="pst">${pillHtml(status(day))}${day.sub ? `<span>Submitted by</span><b>${esc(day.sub.by)}</b><span>${esc(stamp(day).slice(day.sub.by.length + 2))}</span>` : ""}${day.head ? `<span>Reviewed by</span><b>${esc(day.head.by)}</b><span>${esc(headText(day).slice(day.head.by.length + 2))}</span>` : ""}</div></header>
    ${part("Summary", `<div class="pcs">${Object.entries(q).map(card).join("")}</div>${x.missing.length ? `<p class="pi">Not filled: ${esc(x.missing.join(", "))}.</p>` : ""}`)}
    ${part("Needs attention", att.length ? ptable(["Area", "What", "Details"], att, [], "pa") : `<p class="pi">No issues are recorded in this report.</p>`, {side:att.length ? plural(att.length, "point") : ""})}
    ${iss ? part("Daily issues", body(iss), {side:q.iss.text}) : ""}
    ${nt ? part("Remarks", `<p class="pn">${esc(nt.text)}</p>`) : ""}
    ${talk.length ? part("Comments and work", ptable(["Type", "By", "Time", "Text", "Details"], talk)) : ""}
    ${part("Computers and systems", matrix + (said.length ? `<h3>Remarks on the checks</h3>${ptable(["Room", "Item", "Status", "Remarks"], said)}` : ""), {side:q.rooms.text})}
    ${part(list(cfg.cctv).length ? "Internet, WiFi, VPN and CCTV" : list(cfg.vpn).length ? "Internet, WiFi and VPN" : list(cfg.wifi).length ? "Internet and WiFi" : "Internet", `<table class="pt pl"><thead><tr><th></th><th>Connection</th><th>Status</th><th>Last 14 days</th><th>Remarks</th></tr></thead><tbody>${links}</tbody></table>`)}
    ${part("Antivirus: Trend Micro", note(av) + (av.rows.length ? `<div class="pf">${av.rows.map(([k, v]) => `<div class="${v.p || ""}"><b>${esc(v.v ?? v)}</b><span>${esc(k)}</span>${v.s ? `<small>${esc(v.s)}</small>` : ""}</div>`).join("")}</div>` : body(av)) + pic("av") + (avu ? `<h3>${esc(avu.title)}</h3>${body(avu)}` : "") + (avn ? `<h3>${esc(avn.title)}</h3>${body(avn)}` : ""), {page:1, side:q.av.text})}
    ${part("Commvault backup, last three days", note(cv) + pic("cv") + cvBody, {page:cv.rows.length, side:q.cv.text})}
    ${part("Acronis backup", note(ac) + pic("ac") + (x.acStored ? ptable(ac.head, short_(ac.rows), ["Total size of user"], "pac") : body(ac)), {page:ac.rows.length, side:q.ac.text})}</div>`;
}

/* ---------- Report for a date ---------- */
const status = d => !d.sub ? pill("warn", "Not submitted") : changed(d) ? pill("warn", "Changed after submission") : pill("ok", "Submitted");
const stamp = d => d.sub ? d.sub.by + ", " + new Date(d.sub.at).toLocaleString("en-IN", {day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit"}) : "";
const pillHtml = c => `<span class="pill ${c.p}">${esc(c.v)}</span>`;
const stat = (v, label, small) => `<div class="stat"><b>${esc(v)}</b><span>${esc(label)}</span>${small ? `<small>${esc(small)}</small>` : ""}</div>`;
function drawView(date) {
  loadDetail(date);
  const x = look(date), {sum, day} = x, secs = sections(x);
  const parts = []; secs.forEach(s => s.sub && parts.length ? parts[parts.length - 1].push(s) : parts.push([s]));
  main.innerHTML = `<div class="ph"><div><h1>Daily IT report</h1><p>${nice(date)}</p></div><div class="acts noprint">
      <button class="btn ghost small" data-go="${add(date, -1)}">Previous day</button><input type="date" id="vDate" aria-label="Report date" value="${date}" max="${today()}">${date < today() ? `<button class="btn ghost small" data-go="${add(date, 1)}">Next day</button>` : ""}
      <a class="btn ghost small" href="#/fill/${date}">Edit</a><button class="btn small" id="print">Print or save PDF</button><button class="btn ghost small" id="excel">Excel</button><button class="btn ghost small" id="mail">Email</button></div></div>
    <p class="meta"><span>${pillHtml(status(day))}</span>${day.sub ? `<span>Submitted by <b>${esc(stamp(day))}</b></span>` : ""}${x.missing.length ? `<span>Not filled: ${esc(x.missing.join(", "))}</span>` : ""}</p>
    ${tabBar("view", [["home", NAMES.home], ...tabItems(x).filter(t => parts.some(p => p[0].id === t[0])), reviewTab(day)])}
    ${pane("view", "review", reviewPane(x))}
    ${pane("view", "home", glance(x) + (sum.issues.length ? `<section class="box rep"><div class="box-h"><h2>Issues to act on</h2></div><div class="box-b">${table(["Place", "Issue", "Remarks"], sum.issues.map(i => [{v:i.place, b:1}, i.what, i.note]))}</div></section>` : "") + talkHtml(date, day))}
    ${parts.map(p => pane("view", p[0].id === "note" ? "home" : p[0].id, picture(p[0].id, x) + `<section class="box rep"><div class="box-h"><h2>${esc(p[0].title)}</h2></div><div class="box-b">${bodyHtml(p[0])}${p.slice(1).map(s => `<h3>${esc(s.title)}</h3>${bodyHtml(s)}`).join("")}</div></section>`)).join("")}
    ${paper(x, secs)}`;
  $("vDate").onchange = e => { if (DW.isDate(e.target.value) && e.target.value <= today()) location.hash = "#/view/" + e.target.value; };
  $("print").onclick = () => { const t = document.title; document.title = "Daily IT report " + date; print(); document.title = t; };
  $("excel").onclick = () => excel(date); $("mail").onclick = () => mail(date);
}
/* ---------- Comments and work on a submitted report ---------- */
const drafts = {}; // unsent text, kept while new data redraws the page
const manager = () => !!(DWSync.manager && DWSync.manager());
// The signed-in person's name: from the account, or from the names above when the email matches one.
const myName = () => nameOf(DWSync.user());
const nameOf = u => { u = u || ""; const k = s => s.toLowerCase().replace(/[^a-z]/g, ""); return u.includes("@") ? SUBMITTERS.find(n => k(n) === k(u.split("@")[0])) || u : u; };
const when = at => new Date(at).toLocaleString("en-IN", {day:"numeric", month:"short", hour:"numeric", minute:"2-digit"});
const dueText = e => e.due ? (e.late ? "Was due " : "Finish by ") + nice(e.due) : "";
const talkPill = e => e.k === "comment" ? pill("", "Comment") : e.done ? pill("ok", "Work done") : e.late ? pill("bad", "Work overdue") : pill("warn", "Work to do");
const pick = (attr, names, on, empty) => `<select ${attr}>${[...(empty ? [""] : []), ...names].map(n => `<option value="${esc(n)}"${n === on ? " selected" : ""}>${esc(n || empty)}</option>`).join("")}</select>`;
function talkHtml(date, day) {
  const rows = DR.talk(day, today()), boss = manager(), n = drafts[date] || {}, work = n.k !== "comment";
  if (!day.sub && !rows.length) return "";
  const thread = e => { const d = drafts[date + "|" + e.id] || {}, need = e.k === "work" && !e.done;
    const form = `<div class="answer noprint"><label class="fld">${need ? "What was done, or a reply" : "Reply"}<textarea rows="2" maxlength="1000" data-dr="${date}|${esc(e.id)}" data-f="text">${esc(d.text)}</textarea></label><div class="acts"><label class="fld">Your name${pick(`data-dr="${date}|${esc(e.id)}" data-f="by"`, SUBMITTERS, d.by || (boss ? "" : myName()), "Choose a name")}</label><button type="button" class="btn ghost small" data-say="reply" data-re="${esc(e.id)}">Send reply</button>${need ? `<button type="button" class="btn small" data-say="done" data-re="${esc(e.id)}">Mark as done</button>` : ""}${e.done && boss ? `<button type="button" class="btn ghost small" data-say="open" data-re="${esc(e.id)}">Not done, open again</button>` : ""}</div></div>`;
    return `<article class="thr"><div class="thr-h">${pillHtml(talkPill(e))}<b>${esc(e.by)}</b><span class="muted small">${when(e.at)}</span>${boss ? `<button type="button" class="link noprint" data-drop="${esc(e.id)}">Remove</button>` : ""}</div><p class="said">${esc(e.text)}</p>${e.k === "work" ? `<p class="small muted">For ${esc([e.to, dueText(e)].filter(Boolean).join(". "))}</p>` : ""}
      ${e.replies.map(r => `<div class="rply"><b>${esc(r.by)}</b> <span class="muted small">${r.k === "done" ? "marked this done, " : r.k === "open" ? "opened this again, " : ""}${when(r.at)}</span>${r.text ? `<p class="said">${esc(r.text)}</p>` : ""}</div>`).join("")}
      ${need ? form : `<details class="noprint" ${d.text ? "open" : ""}><summary>Reply</summary>${form}</details>`}</article>`; };
  const add_ = !boss || !day.sub ? "" : `<div class="write noprint"><span class="seg" role="group" aria-label="What to add">${[["work", "Give work"], ["comment", "Comment only"]].map(([k, t]) => `<button type="button" data-kind="${k}" data-r aria-pressed="${work === (k === "work")}">${t}</button>`).join("")}</span>
    <label class="fld">${work ? "Work to be done" : "Comment"}<textarea rows="3" maxlength="1000" data-dr="${date}" data-f="text">${esc(n.text)}</textarea></label>
    <div class="acts">${work ? `<label class="fld">For${pick(`data-dr="${date}" data-f="to"`, SUBMITTERS, n.to || SUBMITTERS[0])}</label><label class="fld">Finish by (optional)<input type="date" min="${today()}" data-dr="${date}" data-f="due" value="${esc(n.due)}"></label>` : ""}<button type="button" class="btn small" data-say="new">${work ? "Give work" : "Add comment"}</button></div></div>`;
  return `<section class="box rep ${rows.length ? "" : "noprint"}" id="talk"><div class="box-h"><h2>Comments and work</h2></div><div class="box-b">${rows.map(thread).join("") || (boss ? "" : `<p class="muted">No comments on this report.</p>`)}${add_}</div></section>`;
}
const workHtml = s => { const rows = DR.openWork(s.days, today()); return !rows.length ? "" : `<section class="box todo"><div class="box-h"><h2>Work to do</h2><span class="sub">${rows.length} open</span></div><div class="box-b">${rows.map(e => `<a class="job" href="#/view/${e.date}" data-talk>${pillHtml(talkPill(e))}<span><b>${esc(e.text)}</b><small>${esc(["From " + e.by, "For " + e.to, "Report of " + nice(e.date), dueText(e)].filter(Boolean).join(". "))}</small></span></a>`).join("")}</div></section>`; };
function say(date, kind, re) {
  const key = date + (re ? "|" + re : ""), d = drafts[key] || {}, text = (d.text || "").trim(), focus = f => document.querySelector(`[data-dr="${CSS.escape(key)}"][data-f="${f}"]`);
  const k = re ? kind : d.k === "comment" ? "comment" : "work", by = re ? (focus("by") || {}).value : myName();
  if (!re && !manager()) return toast("Sign in with an owner or admin account to add a comment.");
  if (!text && k !== "open") { toast(k === "work" ? "Write the work to be done." : k === "done" ? "Write what was done." : "Write the " + k + " first."); focus("text").focus(); return; }
  if (!by) { toast("Choose your name."); focus("by").focus(); return; }
  const e = {k, by, acct:DWSync.user() || "", at:new Date().toISOString(), text};
  if (re) e.re = re;
  if (k === "work") { e.to = focus("to").value; if (d.due) e.due = d.due; }
  if (!edit(date, day => { day.talk = day.talk || {}; day.talk["t" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)] = e; })) return;
  delete drafts[key]; redraw(); toast({work:"Work given to " + e.to + ".", comment:"Comment added.", reply:"Reply sent.", done:"Marked as done.", open:"Opened again."}[k]);
}
main.addEventListener("input", e => { const D = e.target.dataset; if (D.dr) (drafts[D.dr] = drafts[D.dr] || {})[D.f] = e.target.value; });
main.addEventListener("click", e => {
  const b = e.target.closest("button,a[data-talk],a[data-review]"), [view, date] = where(); if (!b) return;
  if (b.matches("[data-review]")) { tabs.view = "review"; return; }
  if (b.matches("a")) { toTalk = true; tabs.view = "home"; return; }
  if (b.id === "headSeen") { if (edit(date, d => { d.head = {by:HEAD, acct:DWSync.user() || "", at:new Date().toISOString()}; })) { redraw("#headUndo"); toast("Report for " + nice(date) + " marked as reviewed."); } }
  else if (b.id === "headUndo") { edit(date, d => { delete d.head; }); redraw("#headSeen"); }
  else if (view !== "view") return;
  else if (b.dataset.say) say(date, b.dataset.say, b.dataset.re);
  else if (b.dataset.kind) { (drafts[date] = drafts[date] || {}).k = b.dataset.kind; redraw(`[data-kind="${b.dataset.kind}"]`); }
  else if (b.dataset.drop && confirm("Remove this and its replies?")) { const id = b.dataset.drop; edit(date, d => { Object.keys(d.talk || {}).forEach(k => { if (k === id || d.talk[k].re === id) delete d.talk[k]; }); if (!Object.keys(d.talk || {}).length) delete d.talk; }); redraw(); }
});
let toTalk = false; // a link from "Work to do" opens the report at its comments
const talkRows = (day, f) => DR.talk(day, today()).flatMap(e => [f(e, talkPill(e).v, [e.to && "For " + e.to, dueText(e)].filter(Boolean).join(". ")), ...e.replies.map(r => f(r, {reply:"Reply", done:"Done", open:"Opened again"}[r.k], ""))]);
const script = (src, has) => has() ? Promise.resolve() : new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error("The file reader could not load. Check the internet and try again.")); }; document.head.append(s); });
const loadXlsx = () => script("https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js", () => window.XLSX);
const plain = c => typeof c === "object" ? [c.v, c.s].filter(Boolean).join(". ") : c;
async function excel(date) {
  try {
    await loadXlsx();
    const x = look(date), X = window.XLSX, wb = X.utils.book_new(), put = (name, rows) => { const ws = X.utils.aoa_to_sheet(rows); ws["!cols"] = rows.reduce((w, r) => (r.forEach((v, i) => w[i] = Math.min(60, Math.max(w[i] || 10, String(v ?? "").length + 2))), w), []).map(wch => ({wch})); X.utils.book_append_sheet(wb, ws, name); };
    put("Summary", [["Daily IT report", nice(date)], ["Status", status(x.day).v], ["Submitted by", stamp(x.day)], ["Reviewed by", x.day.head ? headText(x.day) : "Not reviewed yet"], ["Room checks OK", x.sum.ok], ["Room checks with an issue", x.sum.bad], ["Room checks not done", x.sum.todo], ["Internet lines working", x.sum.up + " of " + x.sum.lines], ...(x.sum.wifi ? [["WiFi working", x.sum.wifiUp + " of " + x.sum.wifi]] : []), ...(x.sum.vpn ? [["VPN working", x.sum.vpnUp + " of " + x.sum.vpn]] : []), ...(x.sum.cctv ? [["CCTV checks working", x.sum.cctvUp + " of " + x.sum.cctv]] : []), [], ["Place", "Issue", "Remarks"], ...x.sum.issues.map(i => [i.place, i.what, i.note])]);
    const names = {rooms:"Rooms", net:"Internet", wifi:"WiFi", vpn:"VPN", cctv:"CCTV", iss:"Daily issues", av:"Antivirus", avu:"Threats by user", cv:"Commvault", ac:"Acronis"};
    sections(x).filter(s => names[s.id]).forEach(s => put(names[s.id], [...[s.info, s.warn].filter(Boolean).map(t => [t]), s.head, ...s.rows.map(r => r.map(plain))]));
    const said_ = talkRows(x.day, (e, what, more) => [what, e.by, when(e.at), e.text, more]); if (said_.length) put("Comments", [["Type", "By", "Time", "Text", "Details"], ...said_]);
    X.writeFile(wb, "Daily IT report " + date + ".xlsx");
  } catch (e) { toast(e.message); }
}
function mail(date) {
  const x = look(date), {sum} = x, to = list(get("daftarbox-dailywork").receivers).map(r => r.email).join(","), lim = (a, f) => [...a.slice(0, 25).map(f), ...(a.length > 25 ? ["- and " + (a.length - 25) + " more"] : [])];
  const open = x.cv.rows.filter(u => u.open), av = sections(x).find(s => s.id === "av").rows, ac = sections(x).find(s => s.id === "ac");
  const body = ["Hello,", "", "Daily IT report, " + nice(date), "Status: " + status(x.day).v + (x.day.sub ? ", " + stamp(x.day) : ""), ...(x.day.head ? ["Reviewed by: " + headText(x.day)] : []), "",
    `Room checks: ${sum.ok} OK, ${sum.bad} with an issue, ${sum.todo} not checked`, `Internet lines: ${sum.up} of ${sum.lines} working`, ...(sum.wifi ? [`WiFi: ${sum.wifiUp} of ${sum.wifi} working`] : []), ...(sum.vpn ? [`VPN: ${sum.vpnUp} of ${sum.vpn} working`] : []), ...(sum.cctv ? [`CCTV: ${sum.cctvUp} of ${sum.cctv} checks working`] : []), ...(date >= SEEN_FROM || x.day.seen ? Object.keys(SEEN).map(k => SEEN[k] + " report: " + ((x.day.seen || {})[k] ? "seen by " + seenText(x.day.seen[k]) : "not marked as seen")) : []), "", "Issues:", ...(sum.issues.length ? lim(sum.issues, i => `- ${i.place}: ${i.what}${i.note ? " (" + i.note + ")" : ""}`) : ["- None"]),
    ...(di => di.length ? ["", "Daily issues:", ...lim(di, e => `- ${e.what || e.act}${e.who ? ", " + e.who : ""}: ${e.done ? "solved" : "pending"}${e.since < date ? ", since " + nice(e.since) : ""}${e.last && e.last.r ? ". " + e.last.r : e.act && e.what ? ". " + e.act : ""}`)] : [])(DR.dailyIssues(all().days, date)),
    "", "Antivirus, Trend Micro:", ...(av.length ? av.map(r => "- " + r[0] + ": " + plain(r[1])) : ["- No figures"]), "", "Backup, Commvault:", ...(x.cvDay ? [`- ${x.cv.rows.length} users and computers, ${open.length} need attention`, ...lim(open, u => `- ${u.u}: last backup ${u.lastOk ? nice(u.lastOk) + ", " + plural(u.gap, "day") + " without backup" : "not found"}${fixOf(x.day, "cv", u.u).a ? ". Action: " + fixOf(x.day, "cv", u.u).a : ""}`)] : ["- No report"]),
    "", "Backup, Acronis:", "- " + (ac.info || (ac.rows.length ? ac.rows.length + " listed" : "No report")), ...lim(x.acStored ? x.acStored.rows.filter(r => r.error || r.gap === null || r.gap > DR.LATE) : [], r => `- ${r.u}, ${r.what}: last backup ${r.lastOk ? nice(r.lastOk) : "not found"}${r.error ? ". Error: " + r.error : ""}${fixOf(x.day, "ac", r.u + "|" + r.what).a ? ". Action: " + fixOf(x.day, "ac", r.u + "|" + r.what).a : ""}`), ...(DR.talk(x.day, today()).length ? ["", "Comments and work:", ...talkRows(x.day, (e, what, more) => `- ${what}, ${e.by}: ${e.text}${more ? " (" + more + ")" : ""}`)] : []), "", "Regards,", "IT Department"].join("\n");
  open_("https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(to) + "&su=" + encodeURIComponent("Daily IT report, " + nice(date)) + "&body=" + encodeURIComponent(body.slice(0, 5000)));
}
const open_ = u => window.open(u, "_blank", "noopener");

/* ---------- Daily report form ---------- */
const pend = e => plural(e.age, "day") + " pending", issPill = e => e.done ? pill("ok", "Solved") : pill("warn", "Pending", e.age ? "For " + plural(e.age, "day") : "");
function issuesForm(date, day) {
  const mine = Object.entries(day.iss || {}).sort((a, b) => (a[1].at || "") < (b[1].at || "") ? -1 : 1), old = DR.dailyIssues(all().days, date).filter(e => e.old), PS = [["open", "Pending"], ["done", "Solved"]];
  return `<section class="box" id="f-iss"><div class="box-h"><h2>Daily issues</h2><span class="sub">Troubleshooting, complaints and old pending matters</span></div><div class="box-b">
    ${old.length ? `<h3 class="ih">Pending from earlier days</h3>${old.map(e => `<div class="iss"><div class="iss-t"><div><b>${esc(e.what || e.act)}</b><small>${esc([e.type, e.who, "Since " + nice(e.since), pend(e)].filter(Boolean).join(". "))}</small>${e.last && !e.now && e.last.r ? `<small>Last update, ${nice(e.last.date)}: ${esc(e.last.r)}</small>` : e.act && e.what ? `<small>Done so far: ${esc(e.act)}</small>` : ""}</div>${seg(`data-isu="${esc(e.id)}" aria-label="Status today"`, (e.now || {}).s, PS)}</div>
      <label class="fld">Update for this day<textarea rows="2" maxlength="1000" data-iur="${esc(e.id)}">${esc((e.now || {}).r)}</textarea></label></div>`).join("")}` : ""}
    ${old.length && mine.length ? `<h3 class="ih">New in this report</h3>` : ""}
    ${mine.map(([id, e]) => { const f = k => `data-iss="${esc(id)}|${k}"`; return `<div class="iss"><div class="iss-g"><label class="fld">Type<select ${f("t")}>${DR.TYPES.map(([k, t]) => `<option value="${k}"${k === e.t ? " selected" : ""}>${t}</option>`).join("")}</select></label><label class="fld">User, computer or place<input type="text" maxlength="120" ${f("who")} value="${esc(e.who)}"></label><label class="fld">Pending since, if older<input type="date" max="${date}" ${f("since")} value="${esc(e.since)}"></label></div>
      <div class="iss-g two"><label class="fld">Issue<textarea rows="2" maxlength="1000" ${f("what")}>${esc(e.what)}</textarea></label><label class="fld">What was done<textarea rows="2" maxlength="1000" ${f("act")}>${esc(e.act)}</textarea></label></div>
      <div class="acts">${seg(`data-isn="${esc(id)}" aria-label="Status"`, e.s, PS)}<button type="button" class="btn ghost small" data-issdel="${esc(id)}">Remove</button></div></div>`; }).join("")}
    ${old.length || mine.length ? "" : `<p class="muted">Nothing added for this day.</p>`}<button type="button" class="btn ghost small" id="addIss">Add an issue</button></div></section>`;
}
function pendingHtml(s) {
  const rows = DR.dailyIssues(s.days, today()).filter(e => !e.done);
  return !rows.length ? "" : `<section class="box"><div class="box-h"><h2>Pending issues</h2><span class="sub">${rows.length} pending</span></div><div class="box-b">${table(["Issue", "User or place", "Pending since", "Last update"], rows.map(e => [{v:e.what || e.act, b:1, s:e.type}, e.who || "-", {v:nice(e.since), n:1, s:e.age ? plural(e.age, "day") : "Today"}, e.last && e.last.r ? {v:e.last.r, s:nice(e.last.date)} : e.act && e.what ? {v:e.act, s:nice(e.date)} : {v:"No update yet", m:1}]))}</div></section>`;
}
let room = "", said = [];
const seg = (attr, value, opts) => `<span class="seg" role="group" ${attr}>${opts.map(([v, t]) => `<button type="button" data-v="${v}" aria-pressed="${value === v}">${t}</button>`).join("")}</span>`;
function drawFill(date) {
  loadDetail(date);
  const x = look(date), {cfg, day} = x, rooms = DR.used(cfg.rooms, day.rooms), lines = DR.used(cfg.lines, day.net), av = day.av || {}, t = av.t || {}, lic = av.lic || {}, secs = sections(x, true);
  if (!rooms.some(r => r.id === room)) room = rooms.length ? rooms[0].id : "";
  const r = (day.rooms || {})[room] || {}, c = r.c || {}, users = [...list(av.users), {}];
  const f = (k, label, v, ph, type = "number") => `<label class="fld">${label}<input type="${type}" ${type === "number" ? 'min="0" inputmode="numeric"' : ""} data-av="${k}" value="${esc(v ?? "")}" placeholder="${esc(ph ?? "")}"></label>`;
  main.innerHTML = `<div class="ph"><div><h1>Daily report</h1><p>${nice(date)}. Entries save as you make them.</p></div><div class="acts"><button class="btn ghost small" data-go="${add(date, -1)}">Previous day</button><input type="date" id="fDate" aria-label="Report date" value="${date}" max="${today()}">${date < today() ? `<button class="btn ghost small" data-go="${add(date, 1)}">Next day</button>` : ""}<a class="btn ghost small" href="#/view/${date}">View report</a></div></div>
  <div id="fStatus">${fillStatus(x)}</div>
  ${workHtml(all())}
  <div id="fTabs">${fillTabs(x)}</div>
  ${pane("fill", "rooms", picture("rooms", x, 1) + `<section class="box"><div class="box-h"><h2>Daily checking by location</h2><button type="button" class="btn ghost small" id="restOk">Mark the rest of this room OK</button></div><div class="box-b">
    <div class="rooms" role="group" aria-label="Location">${rooms.map(q => { const n = DR.roomState((day.rooms || {})[q.id]); return `<button type="button" data-room="${esc(q.id)}" aria-pressed="${q.id === room}">${esc(q.name)}<small>${n.bad ? n.bad + (n.bad === 1 ? " issue" : " issues") + (n.todo ? ", " + n.todo + " left" : "") : n.todo ? n.todo + " left" : "Done"}</small>${segbar([["ok", n.ok, "OK"], ["bad", n.bad, "Issue"], ["na", n.na, "Not applicable"], ["todo", n.todo, "Not checked"]].filter(v => v[1]))}</button>`; }).join("")}</div>
    ${ITEMS.map(i => `<div class="item"><b>${i.name}</b><div class="cks">${i.checks.map(([k, label]) => `<div class="ck"><span id="l-${i.id}-${k}">${label}</span>${seg(`data-ck="${i.id}.${k}" aria-labelledby="l-${i.id}-${k}"`, c[i.id + "." + k], [["ok", "OK"], ["bad", "Issue"], ["na", "NA"]])}<textarea rows="2" data-rk="${i.id}.${k}" aria-label="${i.name}, ${label} remarks" placeholder="Remarks" maxlength="500">${esc(DR.remark(r, i, k))}</textarea></div>`).join("")}</div></div>`).join("")}</div></section>`)}
  ${pane("fill", "net", picture("net", x, 1) + `<section class="box"><div class="box-h"><h2>Office internet lines</h2></div><div class="box-b">
    ${lines.map(l => { const n = (day.net || {})[l.id] || {}; return `<div class="line"><div><b>${esc(l.name)}</b><div class="tel">${l.no ? "Phone " + esc(l.no) : '<a href="#/setup">Add the phone number in Setup</a>'}</div></div>${seg(`data-nets="${esc(l.id)}" aria-label="${esc(l.name)} status"`, n.s, [["ok", "Working"], ["bad", "Not working"]])}${n.s === "bad" ? `<div class="cmp"><span id="cm-${esc(l.id)}">Complaint made?</span>${seg(`data-netc="${esc(l.id)}" aria-labelledby="cm-${esc(l.id)}"`, n.c, [["yes", "Yes"], ["no", "No"]])}</div>` : ""}<label class="rem">Remarks<textarea rows="2" maxlength="500" data-net="${esc(l.id)}|r">${esc(n.r)}</textarea></label></div>`; }).join("")}</div></section>`)}
  ${Object.keys(CHECK).map(k => list(cfg[k]).length ? pane("fill", k, picture(k, x, 1) + `<section class="box"><div class="box-h"><h2>${CHECK[k].title}</h2></div><div class="box-b">
    ${cfg[k].map(w => { const n = (day[k] || {})[w.id] || {}; return `<div class="line"><div><b>${esc(w.name)}</b><div class="muted small">${esc(w.about || CHECK[k].head[1])}</div></div>${seg(`data-wf="${k}.${w.id}" aria-label="${esc(w.name)} ${CHECK[k].head[1].toLowerCase()}"`, n.s, [["ok", w.on || CHECK[k].on], ["bad", w.off || CHECK[k].off]])}<label class="rem">${w.rem || CHECK[k].rem}<textarea rows="2" maxlength="500" data-wr="${k}.${w.id}">${esc(n.r)}</textarea></label></div>`; }).join("")}</div></section>`) : "").join("")}
  ${pane("fill", "iss", picture("iss", x, 1) + issuesForm(date, day))}
  ${pane("fill", "av cv ac", `<label class="drop" id="drop"><input type="file" id="files" accept=".pdf,.xlsx,.xls,.csv" multiple><span class="btn small">Upload reports</span><span class="muted small">Trend Micro, Commvault and Acronis reports in PDF, Excel or CSV. Several files can be added together, or dropped here.</span><ul role="status">${said.map(s => `<li>${esc(s)}</li>`).join("")}</ul></label>`)}
  ${pane("fill", "av", seenBox("av", x) + picture("av", x, 1) + `<section class="box"><div class="box-h"><h2>Antivirus: Trend Micro</h2>${x.avRead ? `<span class="sub">IT portal data at ${esc(x.avRead.time.slice(0, 5))}</span>` : ""}</div><div class="box-b">${bodyHtml(secs.find(s => s.id === "av"))}
    ${(s => s ? `<h3>${esc(s.title)}</h3>${bodyHtml(s)}` : "")(secs.find(s => s.id === "avu"))}
    <details class="more" ${x.avAuto ? "" : "open"}><summary>Enter or correct figures</summary><div class="flds">${f("t.found", "Threats found", t.found)}${f("t.handled", "Threats handled", t.handled)}${f("lic.total", "Licences purchased", lic.total, x.lic.total)}${f("lic.used", "Licences used", lic.used, x.lic.used)}${f("lic.expiry", "Licence valid until", lic.expiry, "", "date")}</div>
    <h3>Threats by user, entered by hand</h3><div id="avUsers">${users.map(userRow).join("")}</div><button type="button" class="btn ghost small" id="addUser">Add a row</button></details>
    <label class="fld" style="margin-top:14px">Antivirus remarks<input type="text" data-av="note" maxlength="500" value="${esc(av.note)}"></label></div></section>`)}
  ${["cv", "ac"].map(id => { const s = secs.find(q => q.id === id); return pane("fill", id, seenBox(id, x) + picture(id, x, 1) + `<section class="box"><div class="box-h"><h2>${esc(s.title)}</h2></div><div class="box-b">${bodyHtml(s)}</div></section>`); }).join("")}
  ${pane("fill", "send", glance(x) + `<section class="box"><div class="box-h"><h2>Remarks and submission</h2></div><div class="box-b"><label class="fld">Remarks for the day<textarea id="note" rows="3" maxlength="2000">${esc(day.note)}</textarea></label>
    <div class="acts" style="margin-top:14px;align-items:flex-end"><label class="fld">Submitted by<select id="by">${["", ...SUBMITTERS].map(n => `<option value="${esc(n)}"${n === ((day.sub || {}).by || localStorage.getItem("dailyItBy")) ? " selected" : ""}>${esc(n || "Choose a name")}</option>`).join("")}</select></label><button type="button" class="btn" id="submit">${day.sub ? "Submit again" : "Submit report"}</button></div></div></section>`)}
  ${pane("fill", "review", reviewPane(x))}
  <div class="steps" id="steps"></div>`;
  steps();
}
const fillTabs = x => tabBar("fill", [...tabItems(x), ["send", NAMES.send, x.day.sub && !changed(x.day) ? "ok" : "todo", status(x.day).v], reviewTab(x.day)]);
const fillStatus = x => `<p class="meta"><span>${pillHtml(status(x.day))}</span>${x.day.sub ? `<span>Submitted by <b>${esc(stamp(x.day))}</b></span>` : ""}${x.missing.length ? `<span>Still to fill: ${esc(x.missing.join(", "))}</span>` : "<span>Everything is filled.</span>"}</p>`;
const userRow = u => `<div class="urow"><input type="text" data-u="u" aria-label="User or computer" placeholder="User or computer" value="${esc(u.u)}"><input type="text" data-u="threat" aria-label="Threat" placeholder="Threat" value="${esc(u.threat)}"><input type="number" min="0" data-u="n" aria-label="Count" placeholder="Count" value="${esc(u.n)}"><input type="text" data-u="action" aria-label="Action taken" placeholder="Action taken" value="${esc(u.action)}"><button type="button" class="btn ghost small" data-del>Remove</button></div>`;
const setIn = (o, path, v) => { const p = path.split("."), k = p.pop(); p.forEach(n => o = o[n] = o[n] || {}); if (v === "" || v === undefined) delete o[k]; else o[k] = v; };
function saveUsers(date) {
  const rows = [...document.querySelectorAll("#avUsers .urow")].map(r => Object.fromEntries([...r.querySelectorAll("[data-u]")].map(i => [i.dataset.u, i.dataset.u === "n" ? (i.value === "" ? null : +i.value) : i.value.trim()]))).filter(u => u.u || u.threat);
  edit(date, d => { d.av = d.av || {}; d.av.users = rows; });
}
const roomRec = d => { d.rooms = d.rooms || {}; const r = d.rooms[room] = d.rooms[room] || {}; r.c = r.c || {}; r.r = r.r || {}; return r; };
main.addEventListener("input", e => {
  const [view, date] = where(), el = e.target; if (view !== "fill") return;
  const v = el.type === "number" ? (el.value === "" ? "" : +el.value) : el.value, D = el.dataset;
  if (D.rk) edit(date, d => { const r = roomRec(d); if (v) r.r[D.rk] = v; else delete r.r[D.rk]; const [id, c] = D.rk.split("."); if (ITEMS.find(i => i.id === id).checks[0][0] === c) delete r.r[id]; });
  else if (D.net) { const [id, k] = D.net.split("|"); edit(date, d => { d.net = d.net || {}; setIn(d.net, id + "." + k, v); }); }
  else if (D.iss) { const [id, k] = D.iss.split("|"); edit(date, d => { if (d.iss && d.iss[id]) setIn(d.iss[id], k, v); }); }
  else if (D.iur) edit(date, d => { d.iu = d.iu || {}; setIn(d.iu, D.iur + ".r", v); });
  else if (D.wr) edit(date, d => setIn(d, D.wr + ".r", v));
  else if (D.av) edit(date, d => { d.av = d.av || {}; setIn(d.av, D.av, v); });
  else if (D.fix) edit(date, d => { d.fix = d.fix || {}; const both = D.fix.startsWith("av|"), f = d.fix[D.fix] = d.fix[D.fix] || {}; if (both) el.closest("tr").querySelectorAll("[data-fix]").forEach(o => f[o.dataset.fk] = o.value); else if (v.trim()) f[D.fk] = v; else delete f[D.fk]; if (!Object.keys(f).length) delete d.fix[D.fix]; });
  else if (D.u) saveUsers(date);
  else if (el.id === "note") edit(date, d => { d.note = v; });
  else return;
  const x = look(date); $("fStatus").innerHTML = fillStatus(x); $("fTabs").innerHTML = fillTabs(x);
});
main.addEventListener("click", e => {
  const b = e.target.closest("button"); if (!b) return;
  const [view, date] = where();
  if (b.dataset.go) { location.hash = "#/" + view + "/" + b.dataset.go; return; }
  if (b.dataset.jump) { showTab(b.dataset.jump, true); return; }
  if (b.dataset.tab) { showTab(b.dataset.tab); return; }
  if (view === "dash" && b.dataset.r) { range = +b.dataset.r; draw(); return; }
  if (view !== "fill") return;
  const s = b.closest(".seg");
  if (s) {
    const v = b.getAttribute("aria-pressed") === "true" ? "" : b.dataset.v, D = s.dataset; // a second click clears the choice
    if (D.ck) edit(date, d => { const r = roomRec(d); if (v) r.c[D.ck] = v; else delete r.c[D.ck]; });
    else if (D.isn) edit(date, d => { if (d.iss && d.iss[D.isn]) setIn(d.iss[D.isn], "s", v); });
    else if (D.isu) edit(date, d => { d.iu = d.iu || {}; setIn(d.iu, D.isu + ".s", v); });
    else if (D.wf) edit(date, d => setIn(d, D.wf + ".s", v));
    else if (D.netc) edit(date, d => { d.net = d.net || {}; setIn(d.net, D.netc + ".c", v); });
    else edit(date, d => { d.net = d.net || {}; setIn(d.net, D.nets + ".s", v); if (v !== "bad") setIn(d.net, D.nets + ".c", ""); });
    redraw(D.ck ? `[data-ck="${D.ck}"] [data-v="${b.dataset.v}"]` : D.isn ? `[data-isn="${D.isn}"] [data-v="${b.dataset.v}"]` : D.isu ? `[data-isu="${D.isu}"] [data-v="${b.dataset.v}"]` : D.wf ? `[data-wf="${D.wf}"] [data-v="${b.dataset.v}"]` : D.netc ? `[data-netc="${CSS.escape(D.netc)}"] [data-v="${b.dataset.v}"]` : `[data-nets="${CSS.escape(D.nets)}"] [data-v="${b.dataset.v}"]`);
  } else if (b.dataset.room) { room = b.dataset.room; redraw(`[data-room="${CSS.escape(room)}"]`); }
  else if (b.id === "restOk") { edit(date, d => { const r = roomRec(d); DR.CHECKS.forEach(k => r.c[k] = r.c[k] || "ok"); }); redraw("#restOk"); }
  else if (b.id === "addUser") { $("avUsers").insertAdjacentHTML("beforeend", userRow({})); $("avUsers").lastElementChild.querySelector("input").focus(); }
  else if ("del" in b.dataset) { b.closest(".urow").remove(); saveUsers(date); redraw("#addUser"); }
  else if (b.id === "addIss") { const id = "i" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); edit(date, d => { d.iss = d.iss || {}; d.iss[id] = {t:"trouble", at:new Date().toISOString()}; }); redraw(`[data-iss="${id}|who"]`); }
  else if (b.dataset.issdel) { const id = b.dataset.issdel, e = (look(date).day.iss || {})[id] || {}; if ((e.who || e.what || e.act) && !confirm("Remove this issue?")) return; edit(date, d => { delete (d.iss || {})[id]; if (!Object.keys(d.iss || {}).length) delete d.iss; }); redraw("#addIss"); }
  else if (b.dataset.seen) { const id = b.dataset.seen, s = document.querySelector(`[data-seenby="${id}"]`); if (!s.value) { toast("Choose your name."); s.focus(); return; } seenBy = s.value; if (edit(date, d => { d.seen = d.seen || {}; d.seen[id] = {by:seenBy, acct:DWSync.user() || "", at:new Date().toISOString()}; })) { redraw(`[data-unseen="${id}"]`); toast(SEEN[id] + " report marked as seen."); } }
  else if (b.dataset.unseen) { const id = b.dataset.unseen; edit(date, d => { delete (d.seen || {})[id]; if (!Object.keys(d.seen || {}).length) delete d.seen; }); redraw(`[data-seen="${id}"]`); }
  else if (b.id === "submit") submit(date);
});
function redraw(focus) { const y = scrollY; draw(); scrollTo(0, y); const f = focus && document.querySelector(focus); if (f) f.focus({preventScroll:true}); }
function submit(date) {
  const by = $("by").value.trim(); if (!by) { toast("Choose the name of the person submitting."); $("by").focus(); return; }
  const x = look(date); if (x.missing.length && !confirm("Still to fill: " + x.missing.join(", ") + ".\n\nSubmit the report anyway?")) return;
  localStorage.setItem("dailyItBy", by);
  if (edit(date, d => { d.sub = {by, acct:DWSync.user() || "", at:new Date().toISOString(), sig:sigOf(d)}; })) { tabs.view = "home"; location.hash = "#/view/" + date; toast("Report for " + nice(date) + " submitted."); }
}

/* ---------- Files ---------- */
const PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
async function pdfPages(file) {
  await script(PDFJS + "pdf.min.js", () => window.pdfjsLib);
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + "pdf.worker.min.js";
  const doc = await pdfjsLib.getDocument({data:await file.arrayBuffer(), isEvalSupported:false}).promise, pages = [];
  for (let n = 1; n <= doc.numPages; n++) pages.push((await (await doc.getPage(n)).getTextContent()).items.filter(i => i.str.trim()).map(i => ({x:i.transform[4], y:i.transform[5], s:i.str.trim()})));
  return pages;
}
async function readFile(file) {
  if (/\.pdf$/i.test(file.name)) return DR.readPdf(await pdfPages(file), add, today());
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error("Only PDF, Excel and CSV files can be read.");
  await loadXlsx();
  const wb = window.XLSX.read(await file.arrayBuffer(), {cellDates:true}), tables = wb.SheetNames.map(n => window.XLSX.utils.sheet_to_json(wb.Sheets[n], {header:1, defval:""}));
  const got = tables.map(t => DR.readList(t, today())).find(l => l && l.users.length), lic = DR.readLicence(tables.flat().map(r => r.join(" ")).join(" "), today());
  if (!got && !lic) throw new Error("No user list or licence figures were found in this file.");
  return {kind:got ? got.kind : "lic", date:"", users:got ? got.users : [], lic};
}
function keep(date, got) {
  const on = got.date || date, late = on !== date ? " Saved under " + nice(on) + ", the date printed in it." : "";
  if (on > today()) throw new Error("This report is dated " + nice(on) + ", which is in the future.");
  if (got.kind === "cv") {
    const all = get(DR.JOBS), old = all[on], at = t => String(t || "").padStart(8, "0");
    if (old && at(old.time) > at(got.time)) return "A later Commvault report for " + nice(on) + " is already saved, so this one was not used.";
    all[on] = {...old, date:on, time:got.time, jobs:got.jobs, uploaded:new Date().toISOString(), by:DWSync.user()};
    if (!store(DR.JOBS, all)) throw new Error("Not saved."); return "Commvault report read: " + got.jobs.length + " jobs." + late;
  }
  if (got.kind === "act" || got.kind === "store") { if (!edit(on, d => { d.ac = d.ac || {}; d.ac[got.kind] = got[got.kind]; })) throw new Error("Not saved."); return (got.kind === "act" ? "Acronis activities read: " + got.act.runs.length + " backup runs." : "Acronis dashboard read: " + got.store.size + " stored.") + late; }
  const have = all().days[date] || {}, part = got.kind === "ac" ? "ac" : "av";
  if (got.users.length && list((have[part] || {}).users).length && !confirm("Replace the user list already saved for " + nice(date) + "?")) return "Kept the user list that was already saved.";
  edit(date, d => { const p = d[part] = d[part] || {}; if (got.users.length) p.users = got.users; if (got.lic) { d.av = d.av || {}; const l = d.av.lic = d.av.lic || {}; Object.entries(got.lic).forEach(([k, v]) => { if (v !== null && v !== "") l[k] = v; }); } });
  return [got.users.length ? (part === "ac" ? "Acronis" : "Threat") + " list read: " + got.users.length + " rows." : "", got.lic ? "Licence figures read." : ""].filter(Boolean).join(" ") + " Please check the figures.";
}
async function files(fs) {
  const date = where()[1]; said = [];
  for (const f of fs) { try { said.push(f.name + ": reading…"); redraw(); const got = await readFile(f); said[said.length - 1] = f.name + ": " + keep(date, got); } catch (e) { console.error(e); said[said.length - 1] = f.name + ": " + e.message; } redraw(); }
}
main.addEventListener("change", e => { if (e.target.id === "files" && e.target.files.length) files([...e.target.files]); else if (e.target.id === "fDate" && DW.isDate(e.target.value) && e.target.value <= today()) location.hash = "#/fill/" + e.target.value; });
["dragover", "dragleave", "drop"].forEach(n => addEventListener(n, e => { if (where()[0] !== "fill" || !e.dataTransfer) return; e.preventDefault(); const d = $("drop"); if (d) d.classList.toggle("over", n === "dragover"); if (n === "drop" && e.dataTransfer.files.length) files([...e.dataTransfer.files]); }));

/* ---------- Dashboard ---------- */
let range = 30;
const nf = n => (+n).toLocaleString("en-IN", {maximumFractionDigits:2});
function scale(max, whole) { if (!max) return [0, 1]; let step = 10 ** Math.floor(Math.log10(max)); const r = max / step; step *= r <= 1 ? .25 : r <= 2 ? .5 : r <= 5 ? 1 : 2; if (whole) step = Math.max(1, Math.round(step)); const out = []; for (let v = 0; v < max + step * .999; v += step) out.push(+v.toFixed(6)); return out; }
/* o: {title, sub, days, series:[{name, color, vals}], line, unit, ref, wide, whole} */
function chart(o) {
  const vals = o.days.map((d, i) => o.series.map(s => s.vals[i])), some = vals.some(v => v.some(x => x !== null));
  const head = `<h3>${esc(o.title)}</h3><p>${esc(o.sub)}</p>`, box = b => `<section class="box chart ${o.wide ? "wide" : ""}"><div class="box-b">${head}${b}</div></section>`;
  if (!some) return box(`<div class="nodata">${esc(o.none || "No figures in this period yet.")}</div>`);
  const W = innerWidth < 600 ? 360 : o.wide && innerWidth > 860 ? 1120 : 540, H = 190, L = 44, R = 10, T = 12, B = 24, n = o.days.length, top = Math.max(o.ref || 0, ...vals.map(v => o.line ? Math.max(0, ...v.filter(x => x !== null)) : v.reduce((a, x) => a + (x || 0), 0))), ticks = scale(top, o.whole), max = ticks[ticks.length - 1];
  const step = (W - L - R) / n, x = i => L + step * (i + .5), y = v => T + (H - T - B) * (1 - v / max), bw = Math.max(2, Math.min(24, step * .62)), unit = o.unit ? " " + o.unit : "";
  let g = ticks.map(t => `<line class="g" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text x="${L - 7}" y="${y(t) + 4}" text-anchor="end">${nf(t)}</text>`).join("");
  const every = Math.ceil(n / Math.round(W / 78)); g += o.days.map((d, i) => (n - 1 - i) % every ? "" : `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === n - 1 && n > 8 ? "end" : "middle"}">${short(d)}</text>`).join("");
  if (o.ref) g += `<line class="ref" x1="${L}" x2="${W - R}" y1="${y(o.ref)}" y2="${y(o.ref)}"/>`;
  if (o.line) o.series.forEach(s => { let p = "", up = false; s.vals.forEach((v, i) => { if (v === null) return; p += (up ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1); up = true; }); g += `<path d="${p}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round"/>` + (s.vals.filter(v => v !== null).length <= 31 ? s.vals.map((v, i) => v === null ? "" : `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`).join("") : ""); });
  else o.days.forEach((d, i) => { let at = 0; const parts = o.series.map(s => ({v:s.vals[i] || 0, c:s.color})).filter(q => q.v > 0); parts.forEach((q, k) => { const y1 = y(at) - (k ? 2 : 0), y0 = Math.min(y(at + q.v), y1 - 1), r = k === parts.length - 1 ? Math.min(4, bw / 2, y1 - y0) : 0, a = x(i) - bw / 2, b = a + bw; at += q.v; g += `<path fill="${q.c}" d="M${a} ${y1}V${y0 + r}Q${a} ${y0} ${a + r} ${y0}H${b - r}Q${b} ${y0} ${b} ${y0 + r}V${y1}Z"/>`; }); });
  g += o.days.map((d, i) => vals[i].every(v => v === null) ? "" : `<rect class="hit" x="${L + step * i}" y="${T}" width="${step}" height="${H - T - B}" data-tip="${esc(nice(d) + "\n" + o.series.map(s => s.name + ": " + (s.vals[i] === null ? "-" : nf(s.vals[i]) + unit)).join("\n"))}"/>`).join("");
  const key = o.series.length > 1 || o.ref ? `<div class="key">${o.series.map(s => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("")}${o.ref ? `<span class="muted">Dashed line: plan speed ${nf(o.ref)} Mbps</span>` : ""}</div>` : "";
  const rows = o.days.map((d, i) => [nice(d), ...vals[i].map(v => v === null ? "-" : nf(v) + unit)]).filter((r, i) => vals[i].some(v => v !== null)).reverse();
  return box(key + `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.title)}">${g}</svg><details><summary>Show numbers</summary>${table(["Date", ...o.series.map(s => s.name)], rows)}</details>`);
}
// Bars across: rows are {name, n, text, tip}, longest first.
function bars(o) {
  const rows = o.rows.slice(0, o.top || 12), most = Math.max(1, ...rows.map(r => r.n)), more = o.rows.length - rows.length;
  return `<section class="box chart ${o.wide ? "wide" : ""}"><div class="box-b"><h3>${esc(o.title)}</h3><p>${esc(o.sub)}</p>${rows.length ? rows.map(r => `<div class="hb" data-tip="${esc(r.tip || r.name + "\n" + (r.text || r.n))}"><span class="nm">${esc(r.name)}</span><span><i style="width:${r.n / most * 100}%"></i></span><b>${esc(r.text || nf(r.n))}</b></div>`).join("") + (more > 0 ? `<p>And ${more} more.</p>` : "") : `<div class="nodata">${esc(o.none)}</div>`}</div></section>`;
}
const count = (m, k, n = 1) => m.set(k, (m.get(k) || 0) + n);
const ranked = (m, unit) => [...m].filter(([, n]) => n).map(([name, n]) => ({name, n, text:unit ? plural(n, unit) : ""})).sort((x, y) => y.n - x.n || x.name.localeCompare(y.name));
const pct = (n, of) => of ? Math.round(n / of * 100) + "%" : "-";
const PARTS = ["rooms", "net", "av", "cv", "ac", "iss", "wifi", "vpn", "cctv", "act"];
const gapBars = (t, none, o) => bars({title:"Days without backup, by user", sub:"Days since each user's last completed backup", wide:1, none, top:15, ...o,
  rows:lateOf(t).map(u => ({name:u.u, n:u.gap === null ? 0 : u.gap, text:u.gap === null ? "No backup" : plural(u.gap, "day"), tip:u.u + "\nLast backup: " + (u.lastOk ? nice(u.lastOk) : "none found") + (u.open && u.open.reason ? "\n" + u.open.reason : "")}))});
// One figure on the board at the top. ok is true, false, or null when there is nothing to judge.
const cell = (to, label, v, small, ok) => `<button type="button" data-jump="${to}" class="${ok === null ? "" : ok ? "ok" : "bad"}"><span>${esc(label)}</span><b>${esc(v)}</b><small>${esc(small)}</small></button>`;
function drawDash() {
  const now = today(); loadDetail(now);
  const s = all(), cfg = DR.cfgOf(s), days = Array.from({length:range}, (_, i) => add(now, i - range + 1)), jobs = get(DR.JOBS), D = d => s.days[d] || {}, x = look(now);
  const filled = Object.keys(s.days).filter(d => d <= now && DR.hasData(s.days[d])).sort(), last = filled.filter(d => Object.keys(D(d).rooms || {}).length || Object.keys(D(d).net || {}).length || Object.keys(D(d).wifi || {}).length || Object.keys(D(d).vpn || {}).length || Object.keys(D(d).cctv || {}).length).pop();
  const sum = last ? DR.summary(DR.cfgAt(cfg, last), D(last)) : null, lastOf = src => lastReading(src, now), cv = lastOf("commvault"), ac = lastOf("acronis"), tm = lastOf("trendmicro"), tmD = lastOf("trendmicro_detail");
  const c1 = "var(--c1)", c2 = "var(--c2)", on = src => new Map(feed.filter(r => r.source === src).map(r => [r.date, r.metrics])), cvM = on("commvault"), acM = on("acronis"), tmM = on("trendmicro"), tdM = on("trendmicro_detail");
  const checked = d => { const n = DR.summary(DR.cfgAt(cfg, d), D(d)); return n.ok + n.bad + n.up + n.down ? n : null; }, sums = days.map(checked), tot = f => sums.reduce((n, q) => n + (q ? f(q) : 0), 0);
  const cvDay = d => { const m = cvM.get(d); if (m && num(m.jobs_24h) !== null) return [m.succeeded || 0, Math.max(0, m.jobs_24h - (m.succeeded || 0))]; const r = jobs[d]; if (!r) return [null, null]; const l = list(r.jobs).filter(j => !j.admin && j.date === d), ok = l.filter(j => /^Comp/.test(j.status)).length; return [ok, l.length - ok]; };
  const gbs = new Map(); Object.keys(jobs).sort().forEach(d => { const t = new Map(); list(jobs[d].jobs).forEach(j => { if (!j.admin && /^Comp/.test(j.status)) t.set(j.date, (t.get(j.date) || 0) + DR.gb(j.app)); }); t.forEach((v, k) => gbs.set(k, Math.max(gbs.get(k) || 0, v))); });
  feed.filter(r => r.source === "commvault_detail").forEach(r => Object.entries(r.metrics.gb_by_date || {}).forEach(([k, v]) => gbs.set(k, Math.max(gbs.get(k) || 0, v))));
  const stale = [[SRC.trendmicro, [tm, tmD].filter(Boolean).sort((a, b) => a.date < b.date ? -1 : 1).pop()], [SRC.commvault, cv], [SRC.acronis, ac]].filter(([, r]) => r && r.date < add(now, -2)), subs = days.filter(d => D(d).sub).length, t = D(now), ago = d => d === now ? "Today" : nice(d), at = d => d === now ? "today" : nice(d);

  // Room checks
  const byRoom = new Map(cfg.rooms.map(r => [r.name, days.reduce((n, d) => n + DR.roomState((D(d).rooms || {})[r.id]).bad, 0)])), byItem = new Map();
  days.forEach(d => Object.values(D(d).rooms || {}).forEach(r => ITEMS.forEach(i => i.checks.forEach(([c, label]) => { if ((r.c || {})[i.id + "." + c] === "bad") count(byItem, i.name + ": " + label); }))));
  // One chart for each room, in the same style as the one for all rooms.
  const roomCharts = cfg.rooms.map(r => ({r, st:days.map(d => DR.roomState((D(d).rooms || {})[r.id]))})).filter(q => !q.r.off || q.st.some(n => n.ok + n.bad)).map(({r, st}) => { const v = k => st.map(n => n.ok + n.bad ? n[k] : null); return chart({title:r.name, sub:"Equipment checks each day", days, whole:1, series:[{name:"OK", color:c1, vals:v("ok")}, {name:"Issue", color:c2, vals:v("bad")}], none:"No checks in this period yet."}); }).join("");
  const rOk = tot(q => q.ok), rBad = tot(q => q.bad), roomDays = sums.filter(q => q && q.ok + q.bad).length;
  // Internet lines
  const lines = cfg.lines.filter(l => !l.off).map(l => { const rec = days.map(d => (D(d).net || {})[l.id]), st = rec.map(DR.lineState), n = q => st.filter(v => v === q).length, c = q => rec.filter(v => DR.lineState(v) === "bad" && (v.c || "") === q).length; return {l, st, days:n("ok") + n("bad"), ok:n("ok"), bad:n("bad"), yes:c("yes"), no:c("no"), open:c("")}; }), sumL = k => lines.reduce((n, q) => n + q[k], 0);
  const lineDays = sumL("days"), lineBad = sumL("bad"), perDay = k => days.map((d, i) => lines.some(q => q.st[i]) ? lines.filter(q => q.st[i] === k).length : null);
  const wf = cfg.wifi.map(w => { const st = days.map(d => DR.lineState((D(d).wifi || {})[w.id])); return {w, st, up:st.filter(v => v === "ok").length, no:st.filter(v => v === "bad").length}; }), wfDay = k => days.map((d, i) => wf.some(q => q.st[i]) ? wf.filter(q => q.st[i] === k).length : null);
  const vp = cfg.vpn.map(w => { const st = days.map(d => DR.lineState((D(d).vpn || {})[w.id])); return {w, st, up:st.filter(v => v === "ok").length, no:st.filter(v => v === "bad").length}; }), vpDay = k => days.map((d, i) => vp.some(q => q.st[i]) ? vp.filter(q => q.st[i] === k).length : null);
  const cc = cfg.cctv.map(w => { const st = days.map(d => DR.lineState((D(d).cctv || {})[w.id])); return {w, st, up:st.filter(v => v === "ok").length, no:st.filter(v => v === "bad").length}; }), ccDay = k => days.map((d, i) => cc.some(q => q.st[i]) ? cc.filter(q => q.st[i] === k).length : null);
  // Antivirus. A day without counts of its own shows the threats the IT portal had open.
  const avs = days.map(d => DR.threats(D(d), autoAv(d))), open = days.map((d, i) => avs[i].found === null && tmM.has(d) ? num(tmM.get(d).threats_unresolved) : null), byUser = new Map(), byThreat = new Map();
  avs.forEach((a, i) => { const named = a.users.some(u => u.threat); a.users.forEach(u => { const n = num(u.n) ?? 1; count(byUser, u.u || "Not named", n); if (u.threat) count(byThreat, u.threat, n); }); if (a.auto && !named) Object.entries(autoAv(days[i]).threats).forEach(([k, n]) => count(byThreat, k, n)); });
  const avN = avs.reduce((n, a) => n + (a.found || 0), 0), avH = avs.reduce((n, a) => n + Math.min(a.handled || 0, a.found || 0), 0), avAny = avs.some(a => a.found !== null), pcs = d => tdM.get(d) && num(tdM.get(d).endpoints) !== null ? tdM.get(d) : tmM.get(d) || {}, pcNow = [tmD, tm].find(r => r && num(r.metrics.endpoints) !== null), lic = x.lic;
  // Backups
  const cvAll = days.map(cvDay), cvOk = cvAll.reduce((n, v) => n + (v[0] || 0), 0), cvNo = cvAll.reduce((n, v) => n + (v[1] || 0), 0), worst = q => q.rows.filter(u => u.gap !== null).sort((a, b) => b.gap - a.gap)[0], cvW = worst(x.cv), acW = worst(x.acUsers);
  const runs = DR.acronisRuns(s.days, days[0], now), acDays = new Map(); runs.forEach(r => { const v = acDays.get(r.date) || [0, 0]; v[r.ok ? 0 : 1]++; acDays.set(r.date, v); });
  feed.filter(r => r.source === "acronis_detail").forEach(r => Object.entries(r.metrics.runs_by_date || {}).forEach(([k, v]) => acDays.set(k, v)));
  const acS = ac ? ac.metrics : {}, two = (m, i) => days.map(d => m.has(d) ? m.get(d)[i] : null);
  // Daily issues
  const isDay = days.map(d => DR.dailyIssues(s.days, d)), isNew = isDay.flatMap(r => r.filter(e => !e.old)), isAdd = isDay.map(r => r.filter(e => !e.old).length), isEnd = isDay.map(r => r.filter(e => e.done).length), isOpen = isDay[isDay.length - 1].filter(e => !e.done), isSer = [["Solved", c1, true], ["Pending", c2, false]].map(([name, color, done]) => ({name, color, vals:isDay.map(r => r.length ? r.filter(e => e.done === done).length : null)}));
  // One small chart for every section, all in the same style, on the Overview tab.
  const duo = (title, sub, good, bad, a, b) => chart({title, sub, days, whole:1, series:[{name:good, color:c1, vals:a}, {name:bad, color:c2, vals:b}], none:"Nothing recorded in this period."}), links_ = (title, f) => duo(title, "Checked in person each day", "Working", "Not working", f("ok"), f("bad"));
  const every_ = duo(NAMES.rooms, "Equipment checks each day", "OK", "Issue", sums.map(n => n && n.ok + n.bad ? n.ok : null), sums.map(n => n && n.ok + n.bad ? n.bad : null)) + links_("Internet lines", perDay) + links_("WiFi", wfDay) + links_("VPN", vpDay) + links_("CCTV", ccDay)
    + chart({title:"Daily issues", sub:"Solved that day and still pending", days, whole:1, series:isSer, none:"No issues in this period."})
    + duo("Antivirus threats", "Threats found by Trend Micro each day", "Handled", "Not handled", avs.map(a => a.found === null ? null : Math.min(a.handled || 0, a.found)), avs.map((a, i) => a.found === null ? open[i] : Math.max(0, a.found - (a.handled || 0))))
    + duo("Commvault backup jobs", "Jobs in the 24 hours before each day's last reading", "Completed", "Not completed", cvAll.map(v => v[0]), cvAll.map(v => v[1])) + duo("Acronis backup runs", "Runs of backup plans each day", "Completed", "Not completed", two(acDays, 0), two(acDays, 1));
  const part = (i, note, stats, body) => pane("dash", PARTS[i], `<section class="rtype"><div class="rtype-h"><h2>${NAMES[PARTS[i]]}</h2><span class="muted small">${esc(note)}</span></div><div class="stats">${stats}</div><div class="charts">${body}</div></section>`);
  main.innerHTML = `<div class="ph"><div><h1>Daily IT report</h1><p>${nice(now)}</p></div><div class="acts"><span class="seg" role="group" aria-label="Period">${[7, 30, 90].map(n => `<button type="button" data-r="${n}" aria-pressed="${range === n}">${n} days</button>`).join("")}</span></div></div>
  ${stale.map(([n, r]) => `<p class="warn">The IT portal has not received ${esc(n)} data since ${nice(r.date)}. Later days need an uploaded report.</p>`).join("")}${feedState === "bad" ? `<p class="warn">The IT portal's backup and antivirus data could not be read. Entries and uploaded reports are still shown.</p>` : ""}
  ${tabBar("dash", [["home", "Overview"], ...Object.keys(NAMES).filter(k => PARTS.includes(k)).map(k => [k, NAMES[k]])])}
  ${pane("dash", "home", `<div class="board"><div class="today ${t.sub ? "done" : ""}"><span class="small">Today's report</span><b>${t.sub ? "Submitted" : "Pending"}</b><p>${t.sub ? esc(stamp(t)) : DR.hasData(t) ? "Started, not submitted yet" : "Not started yet"}</p>${t.sub ? `<p>${DR.headState(t) === "seen" ? "Reviewed by " + esc(headText(t)) : "Not reviewed by " + HEAD + " yet"}</p>` : ""}<a class="btn small" href="#/fill">${t.sub ? "Edit today's report" : "Fill today's report"}</a></div>
  <div class="cells">${cell("rooms", "Room checks with an issue", sum && sum.ok + sum.bad ? sum.bad : "-", !sum || !(sum.ok + sum.bad) ? "Not checked yet" : ago(last), sum && sum.ok + sum.bad ? !sum.bad : null)}${cell("net", "Internet lines working", sum && sum.lines - sum.linesTodo ? sum.up + " of " + sum.lines : "-", sum && sum.lines - sum.linesTodo ? ago(last) : "Not checked yet", sum && sum.lines - sum.linesTodo ? !sum.down : null)}${cell("wifi", "WiFi working", sum && sum.wifi - sum.wifiTodo ? sum.wifiUp + " of " + sum.wifi : "-", sum && sum.wifi - sum.wifiTodo ? ago(last) : "Not checked yet", sum && sum.wifi - sum.wifiTodo ? !sum.wifiDown : null)}${(on => cell("vpn", "VPN working", on ? sum.vpnUp + " of " + sum.vpn : "-", on ? ago(last) : "Not checked yet", on ? !sum.vpnDown : null))(sum && sum.vpn - sum.vpnTodo)}${(on => cell("cctv", "CCTV checks working", on ? sum.cctvUp + " of " + sum.cctv : "-", on ? ago(last) : "Not checked yet", on ? !sum.cctvDown : null))(sum && sum.cctv - sum.cctvTodo)}${cell("iss", "Pending issues", isOpen.length, isOpen.length ? "Oldest " + plural(isOpen[0].age, "day") : "None", !isOpen.length)}${avAny ? cell("av", "Threats found", avN, (avN > avH ? avN - avH + " not handled" : avN ? "All handled" : "None") + ". Last " + range + " days", avN <= avH) : cell("av", "Threats not resolved", tm ? tm.metrics.threats_unresolved ?? "-" : "-", tm ? ago(tm.date) : "No reading yet", tm && num(tm.metrics.threats_unresolved) !== null ? !+tm.metrics.threats_unresolved : null)}${cell("cv", "Commvault users without backup", x.cv.rows.length ? lateOf(x.cv).length : "-", x.cv.rows.length ? "For 2 days or more" : "No reading yet", x.cv.rows.length ? !lateOf(x.cv).length : null)}${x.acUsers.rows.length || !acS.storage_tb ? cell("ac", "Acronis users without backup", x.acUsers.rows.length ? lateOf(x.acUsers).length : "-", x.acUsers.rows.length ? "For 2 days or more" : "No reading yet", x.acUsers.rows.length ? !lateOf(x.acUsers).length : null) : cell("ac", "Acronis cloud storage", acS.storage_tb + " TB", ago(ac.date), null)}</div></div>
  ${toSeeHtml(s)}
  ${workHtml(s)}
  ${pendingHtml(s)}
  ${sum && sum.issues.length ? `<section class="box"><div class="box-h"><h2>Issues in the latest report</h2><span class="sub">${nice(last)}</span></div><div class="box-b">${table(["Place", "Issue", "Remarks"], sum.issues.map(i => [{v:i.place, b:1}, i.what, i.note]))}</div></section>` : ""}
  <div class="charts trio">${every_}</div>
  <section class="box"><div class="box-h"><h2>Submitted reports</h2><span class="sub">${subs} of ${range} days</span></div><div class="box-b"><div class="key"><span><i style="background:var(--ok)"></i>Submitted</span><span><i style="background:var(--warn)"></i>Started, not submitted</span><span><i style="background:var(--line)"></i>No report</span></div><div class="cal" style="--n:${{7:7, 30:15, 90:18}[range]}">${days.map(d => { const v = D(d), k = v.sub ? "sub" : DR.hasData(v) ? "part" : ""; return `<a class="${k}" href="#/view/${d}" aria-label="${nice(d)}, ${k === "sub" ? "submitted" : k ? "started, not submitted" : "no report"}"><b>${+d.slice(8)}</b>${short(d).split(" ")[1]}</a>`; }).join("")}</div></div></section>`)}
  ${part(0, "Checked in person each day", stat(roomDays + " of " + range, "Days checked") + stat(pct(rOk, rOk + rBad), "Checks that were OK") + stat(rBad, "Checks with an issue") + stat((ranked(byRoom)[0] || {name:"-"}).name, "Most issues"),
    chart({title:"All rooms each day", sub:"Checks marked OK and checks with an issue", days, whole:1, wide:1, series:[{name:"OK", color:c1, vals:sums.map(n => n && n.ok + n.bad ? n.ok : null)}, {name:"Issue", color:c2, vals:sums.map(n => n && n.ok + n.bad ? n.bad : null)}], none:"No room checks in this period yet."})
    + `<div class="charts trio rm">${roomCharts}</div>` + bars({title:"Issues by location", sub:"Checks with an issue in this period", rows:ranked(byRoom), none:"No room issues in this period."}) + bars({title:"Issues by equipment", sub:"Which checks failed most often", rows:ranked(byItem), none:"No room issues in this period."}))}
  ${part(1, "Checked in person each day", stat(pct(lineDays - lineBad, lineDays), "Line checks working") + stat(lineBad, "Line checks not working") + stat(sumL("yes"), "Complaints made") + stat(sumL("no") + sumL("open"), "Not working, no complaint recorded"),
    `<section class="box wide"><div class="box-b">${table(["Line", "Phone number", "Days checked", "Working", "Not working", "Complaint made", "Complaint not made"], lines.map(q => [{v:q.l.name, b:1}, {v:q.l.no || "-", n:1}, String(q.days), String(q.ok), q.bad ? pill("bad", String(q.bad)) : "0", String(q.yes), q.no ? pill("bad", String(q.no)) : "0"]))}</div></section>`
    + chart({title:"Internet lines each day", sub:"Lines working and not working", days, whole:1, wide:1, series:[{name:"Working", color:c1, vals:perDay("ok")}, {name:"Not working", color:c2, vals:perDay("bad")}], none:"No internet checks in this period yet."}))}
  ${part(6, "Checked in person each day", stat(wf.reduce((n, q) => n + q.up + q.no, 0), "WiFi checks") + stat(wf.reduce((n, q) => n + q.no, 0), "Checks not working"),
    `<section class="box wide"><div class="box-b">${table(["WiFi", "Days checked", "Working", "Not working"], wf.map(({w, up, no}) => { return [{v:w.name, b:1}, String(up + no), String(up), no ? pill("bad", String(no)) : "0"]; }))}</div></section>`
    + chart({title:"WiFi each day", sub:"WiFi networks working and not working", days, whole:1, wide:1, series:[{name:"Working", color:c1, vals:wfDay("ok")}, {name:"Not working", color:c2, vals:wfDay("bad")}], none:"No WiFi checks in this period yet."}))}
  ${part(7, "Checked in person each day", stat(vp.reduce((n, q) => n + q.up + q.no, 0), "VPN checks") + stat(vp.reduce((n, q) => n + q.no, 0), "Checks not working"),
    `<section class="box wide"><div class="box-b">${table(["VPN", "Days checked", "Working", "Not working"], vp.map(({w, up, no}) => [{v:w.name, b:1, s:w.about}, String(up + no), String(up), no ? pill("bad", String(no)) : "0"]))}</div></section>`
    + chart({title:"VPN each day", sub:"VPNs working and not working", days, whole:1, wide:1, series:[{name:"Working", color:c1, vals:vpDay("ok")}, {name:"Not working", color:c2, vals:vpDay("bad")}], none:"No VPN checks in this period yet."}))}
  ${part(8, "Checked in person each day", stat(cc.reduce((n, q) => n + q.up + q.no, 0), "CCTV checks") + stat(cc.reduce((n, q) => n + q.no, 0), "Checks not working"),
    `<section class="box wide"><div class="box-b">${table(["CCTV", "Days checked", "Working", "Not working"], cc.map(({w, up, no}) => [{v:w.name, b:1, s:w.about}, String(up + no), String(up), no ? pill("bad", String(no)) : "0"]))}</div></section>`
    + chart({title:"CCTV each day", sub:"Checks working and not working", days, whole:1, wide:1, series:[{name:"Working", color:c1, vals:ccDay("ok")}, {name:"Not working", color:c2, vals:ccDay("bad")}], none:"No CCTV checks in this period yet."}))}
  ${part(2, "Trend Micro" + (tmD || tm ? ", last reading " + at((tmD && (!tm || tmD.date >= tm.date) ? tmD : tm).date) : ""), stat(avAny ? avN : "-", "Threats found") + stat(avAny ? pct(avH, avN) : "-", "Threats handled") + stat(avAny ? byUser.size : "-", "Users with a threat") + stat(pcNow ? pcNow.metrics.online + " of " + pcNow.metrics.endpoints : "-", "Computers online", pcNow ? ago(pcNow.date) : "") + stat(num(lic.total) === null ? "-" : (lic.used ?? "-") + " of " + lic.total, "Licences used", [num(lic.used) !== null && +lic.used > +lic.total ? lic.used - lic.total + " more than purchased" : "", lic.from ? "As of " + nice(lic.from) : ""].filter(Boolean).join(". ")),
    chart({title:"Threats each day", sub:open.some(v => v !== null) ? "Handled and not handled. Older days show the threats the IT portal had open" : "Handled and not handled", days, whole:1, wide:1, series:[{name:"Handled", color:c1, vals:avs.map(a => a.found === null ? null : Math.min(a.handled || 0, a.found))}, {name:"Not handled", color:c2, vals:avs.map((a, i) => a.found === null ? open[i] : Math.max(0, a.found - (a.handled || 0)))}], none:"No Trend Micro data in this period."})
    + bars({title:"Threats by user", sub:"User or computer, in this period", rows:ranked(byUser), none:"No user-wise threats in this period."}) + bars({title:"Threats by name", sub:"The threats found most often", rows:ranked(byThreat), none:"No threat names in this period."})
    + chart({title:"Computers online", sub:"Computers with antivirus, at the last reading of each day", days, whole:1, line:1, wide:1, series:[{name:"Online", color:c1, vals:days.map(d => num(pcs(d).online))}, {name:"Old updates", color:c2, vals:days.map(d => num(pcs(d).outdated))}], none:"No Trend Micro data in this period."}))}
  ${part(3, cv ? "Last reading " + at(cv.date) : "", stat(pct(cvOk, cvOk + cvNo), "Jobs completed", "Last " + range + " days") + stat(cvNo, "Jobs not completed", "Last " + range + " days") + stat(x.cv.rows.length ? lateOf(x.cv).length + " of " + x.cv.rows.length : "-", "Users without backup", "For 2 days or more") + stat(cvW ? plural(cvW.gap, "day") : "-", "Longest without backup", cvW ? cvW.u + ", last on " + nice(cvW.lastOk) : ""),
    gapBars(x.cv, x.cv.rows.length ? "Every user was backed up in the last day." : "No user-wise report in the last three days.")
    + chart({title:"Backup jobs", sub:"Jobs in the 24 hours before each day's last reading", days, whole:1, wide:1, series:[{name:"Completed", color:c1, vals:cvAll.map(v => v[0])}, {name:"Not completed", color:c2, vals:cvAll.map(v => v[1])}]})
    + chart({title:"Backup size", sub:"GB in completed backups, by start date", days, unit:"GB", series:[{name:"Size", color:c1, vals:days.map(d => gbs.has(d) ? gbs.get(d) : null)}]}) + bars({title:"Largest backups by user", sub:"Data in completed backups of the last three days", rows:x.cv.rows.filter(u => u.size).sort((a, b) => b.size - a.size).map(u => ({name:u.u, n:u.size, text:DR.size(u.size)})), top:8, none:"No user-wise report in the last three days."}))}
  ${part(4, ac ? "Last reading " + at(ac.date) : "", stat(num(acS.storage_tb) === null ? "-" : acS.storage_tb + " TB", "Cloud storage") + stat(acS.m365_seats ?? "-", "Microsoft 365 users protected") + stat(acS.active_alerts ?? "-", "Active alerts") + stat(x.acUsers.rows.length ? lateOf(x.acUsers).length + " of " + x.acUsers.rows.length : "-", "Users without backup", x.acUsers.rows.length ? "For 2 days or more" : "List not received yet") + (acW ? stat(plural(acW.gap, "day"), "Longest without backup", acW.u) : ""),
    gapBars(x.acUsers, x.acUsers.rows.length ? "Every user was backed up in the last day." : "The user-wise Acronis list has not arrived yet.")
    + chart({title:"Backup runs", sub:"Runs of Acronis backup plans each day", days, whole:1, series:[{name:"Completed", color:c1, vals:two(acDays, 0)}, {name:"Not completed", color:c2, vals:two(acDays, 1)}], none:"No Acronis activity report in this period."})
    + chart({title:"Cloud storage", sub:"TB stored at the last reading of each day", days, unit:"TB", line:1, series:[{name:"Stored", color:c1, vals:days.map(d => acM.has(d) ? num(acM.get(d).storage_tb) : null)}]})
    + bars({title:"Storage by type", sub:"At the last reading", wide:1, rows:[["OneDrive", acS.onedrive_gb], ["Mailboxes", acS.mailbox_gb]].filter(q => num(q[1])).map(([name, n]) => ({name, n, text:DR.size(n)})), none:"No storage figures yet."}))}
  ${part(5, "Troubleshooting and complaints", stat(isNew.length, "Reported", "Last " + range + " days") + stat(isEnd.reduce((n, v) => n + v, 0), "Solved", "Last " + range + " days") + stat(isOpen.length, "Pending now") + stat(isOpen.length ? plural(isOpen[0].age, "day") : "-", "Longest pending", isOpen.length ? isOpen[0].what || isOpen[0].act : ""),
    chart({title:"Issues each day", sub:"Solved that day and still pending", days, whole:1, wide:1, series:isSer, none:"No issues in this period yet."})
    + bars({title:"Issues by type", sub:"Reported in this period", rows:ranked(isNew.reduce((m, e) => (count(m, e.type), m), new Map())), none:"No issues in this period."}) + bars({title:"Issues by user or place", sub:"Reported in this period", rows:ranked(isNew.reduce((m, e) => (count(m, e.who || "Not named"), m), new Map())), none:"No issues in this period."}))}
  ${activityPane(s, days)}`;
}
document.addEventListener("pointermove", e => { const h = e.target.closest && e.target.closest("[data-tip]"); tip.hidden = !h; if (!h) return; tip.textContent = h.dataset.tip; const w = tip.offsetWidth; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, e.clientX + 14)) + "px"; tip.style.top = Math.max(8, e.clientY - tip.offsetHeight - 12) + "px"; });

/* ---------- Past reports ---------- */
let past = {from:add(today(), -30), to:today()};
function drawPast() {
  const s = all(), cfg = DR.cfgOf(s), jobs = get(DR.JOBS), days = [...new Set([...Object.keys(s.days).filter(d => DR.hasData(s.days[d])), ...Object.keys(jobs), ...feed.map(r => r.date)])].filter(d => d >= past.from && d <= past.to).sort().reverse();
  main.innerHTML = `<div class="ph"><div><h1>Past reports</h1><p>${days.length} days with a report or backup data</p></div><div class="acts"><label>From <input type="date" id="pFrom" value="${past.from}" max="${today()}"></label><label>To <input type="date" id="pTo" value="${past.to}" max="${today()}"></label></div></div>
  <section class="box"><div class="box-b">${days.length ? `<div class="scroll"><table class="t"><thead><tr>${["Date", "Status", "Submitted by", "Room checks", "Internet lines", "WiFi", "VPN", "CCTV", "Threats", "Commvault jobs", "Backup and antivirus seen", "Review", "Report"].map(h => `<th scope="col">${h}</th>`).join("")}</tr></thead><tbody>${days.map(d => {
    const day = s.days[d] || {}, n = DR.summary(DR.cfgAt(cfg, d), day), any = DR.hasData(day), m = reading("commvault", d), t = reading("trendmicro", d), r = jobs[d];
    return `<tr>${[{v:nice(d), n:1, b:1}, any ? {...status(day), s:(n => n ? n + " work open" : "")(DR.talk(day, d).filter(e => e.k === "work" && !e.done).length)} : {v:"Portal data only", m:1}, stamp(day) || "-", n.ok + n.bad ? (n.bad ? pill("bad", n.bad + " with an issue", n.ok + " OK") : pill("ok", n.ok + " OK")) : "-", n.lines - n.linesTodo ? pill(n.down ? "bad" : "ok", n.up + " of " + n.lines) : "-", n.wifi - n.wifiTodo ? pill(n.wifiDown ? "bad" : "ok", n.wifiUp + " of " + n.wifi) : "-", n.vpn - n.vpnTodo ? pill(n.vpnDown ? "bad" : "ok", n.vpnUp + " of " + n.vpn) : "-", n.cctv - n.cctvTodo ? pill(n.cctvDown ? "bad" : "ok", n.cctvUp + " of " + n.cctv) : "-", String(DR.threats(day, autoAv(d)).found ?? (t ? t.metrics.threats_unresolved : "-")), m ? m.metrics.succeeded + " of " + m.metrics.jobs_24h : r ? "PDF, " + list(r.jobs).length + " jobs" : "-", (q => q.length ? pill(q.length === 3 ? "ok" : "warn", q.length + " of 3", [...new Set(q.map(v => v.by))].join(", ")) : "-")(Object.values(day.seen || {})), (h => h === "seen" ? pill("ok", "Reviewed", headText(day)) : h === "again" ? pill("warn", "Submitted again", headText(day)) : h && d >= SEEN_FROM ? pill("warn", "Not reviewed") : "-")(DR.headState(day))].map(cellHtml).join("")}<td><a href="#/view/${d}">Open</a></td></tr>`; }).join("")}</tbody></table></div>` : `<div class="nodata">No reports between these dates.</div>`}</div></section>`;
  ["pFrom", "pTo"].forEach((id, i) => $(id).onchange = e => { if (DW.isDate(e.target.value)) { past[i ? "to" : "from"] = e.target.value; draw(); } });
}

/* ---------- Setup ---------- */
function drawSetup() {
  const cfg = DR.cfgOf(all()), rowOf = (k, x) => `<div class="setrow" data-id="${esc(x.id)}" data-since="${esc(x.since)}" ${x.off ? 'data-off="1"' : ""}><input type="text" data-k="name" aria-label="Name" maxlength="60" value="${esc(x.name)}">${k === "lines" ? `<input type="text" data-k="no" aria-label="Phone number" placeholder="Phone number" maxlength="40" value="${esc(x.no)}">` : ""}<button type="button" class="btn ghost small" data-off>${x.off ? "Use again" : "Stop using"}</button></div>`;
  main.innerHTML = `<div class="ph"><div><h1>Setup</h1><p>Locations and internet lines in the daily report. Past reports keep the ones you stop using.</p></div></div>
  ${[["rooms", "Locations", "Add a location"], ["lines", "Internet lines", "Add a line"]].map(([k, h, a]) => `<section class="box"><div class="box-h"><h2>${h}</h2></div><div class="box-b"><div id="set-${k}">${cfg[k].map(x => rowOf(k, x)).join("")}</div><button type="button" class="btn ghost small" data-add="${k}">${a}</button></div></section>`).join("")}<button type="button" class="btn" id="saveSet">Save setup</button>`;
  main.querySelectorAll("[data-add]").forEach(b => b.onclick = () => { const k = b.dataset.add, box = $("set-" + k), ids = [...box.children].map(r => +r.dataset.id.slice(1) || 0); box.insertAdjacentHTML("beforeend", rowOf(k, {id:(k === "rooms" ? "r" : "w") + (Math.max(0, ...ids) + 1), name:"", no:"", since:today()})); box.lastElementChild.querySelector("input").focus(); });
  main.onclick = e => { const b = e.target.closest("button[data-off]"); if (!b || where()[0] !== "setup") return; const r = b.closest(".setrow"); if (r.dataset.off) { delete r.dataset.off; b.textContent = "Stop using"; } else { r.dataset.off = "1"; b.textContent = "Use again"; } };
  $("saveSet").onclick = () => {
    const read = k => [...$("set-" + k).children].map(r => { const o = {id:r.dataset.id}, was = cfg[k].find(x => x.id === o.id); if (was && was.mbps) o.mbps = was.mbps; if (r.dataset.since) o.since = r.dataset.since; r.querySelectorAll("[data-k]").forEach(i => o[i.dataset.k] = i.type === "number" ? (i.value ? +i.value : "") : i.value.trim()); if (r.dataset.off) o.off = true; return o; }).filter(o => o.name);
    const next = {rooms:read("rooms"), lines:read("lines")}; if (!next.rooms.some(x => !x.off) || !next.lines.some(x => !x.off)) return toast("Keep at least one location and one internet line.");
    const s = all(); s.cfg = next; if (store(DR.KEY, s)) { toast("Setup saved."); draw(); }
  };
}

/* ---------- Pages ---------- */
function where() { const [v, d] = location.hash.replace(/^#\/?/, "").split("/"); return [["dash", "fill", "past", "view", "setup"].includes(v) ? v : "dash", DW.isDate(d || "") && d <= today() ? d : today()]; }
let shown = "";
function draw() {
  const [v, d] = where(); loadFeed();
  if (shown !== v + d) { said = []; tip.hidden = true; }
  shown = v + d;
  document.querySelectorAll(".nav a").forEach(a => { const on = a.getAttribute("href") === "#/" + (v === "view" ? "past" : v); if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
  ({dash:drawDash, fill:drawFill, past:drawPast, view:drawView, setup:drawSetup})[v](d);
}
// New data must not wipe a field someone is typing in, so wait until they leave it.
let waiting = false;
const typing = () => { const a = document.activeElement; return where()[0] === "setup" || (a && main.contains(a) && a.matches("input:not([type=file]),textarea")); };
const later = () => { if (typing()) waiting = true; else { waiting = false; redraw(); } };
addEventListener("focusout", () => setTimeout(() => { if (waiting && !typing()) { waiting = false; redraw(); } }, 200));
addEventListener("storage", e => { if ([DR.KEY, DR.JOBS].includes(e.key) || e.key === null) later(); });
document.addEventListener("dwsync-ready", () => { feedState = "off"; details.clear(); later(); });
addEventListener("hashchange", () => { draw(); scrollTo(0, 0); if (toTalk && $("talk")) $("talk").scrollIntoView(); toTalk = false; });
draw();
})();
