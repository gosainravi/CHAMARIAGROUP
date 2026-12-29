/* Daily IT work: data rules only, no page code. Also loaded by core.test.js in Node.
   A job is stored once and has one log entry for each day someone worked on it:
   {id, created, staff, branch, cat, by, work, pri, log: {"2026-12-29": {s, a, b, r}}}   s status, a start, b end, r remarks */
"use strict";
const DW = (() => {
  const STATUSES = ["Completed", "In progress", "Pending", "On hold"];
  const PRIORITIES = ["Normal", "High", "Low"];
  const DONE = "Completed";
  const CATEGORIES = ["Hardware", "Software", "Network", "Printer", "CCTV", "Backup", "Email", "User support", "Other"];

  /* ---------- Dates (YYYY-MM-DD text, so they sort and compare directly) ---------- */
  const pad = n => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const utc = s => Date.parse(s + "T00:00:00Z");
  const addDays = (s, n) => new Date(utc(s) + n * 864e5).toISOString().slice(0, 10);
  const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 864e5);
  const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && !isNaN(utc(s)) && addDays(s, 0) === s;
  const monday = s => addDays(s, -((new Date(utc(s)).getUTCDay() + 6) % 7));
  const nice = s => new Date(utc(s)).toLocaleDateString("en-IN", {weekday:"short", day:"2-digit", month:"short", year:"numeric", timeZone:"UTC"});

  /* Minutes between two HH:MM times. An end before the start means the work ran past midnight. */
  const minutes = (a, b) => {
    if (!a || !b) return 0;
    const m = t => { const [h, x] = t.split(":").map(Number); return h * 60 + x; };
    return (m(b) - m(a) + 1440) % 1440;
  };
  const hm = n => Math.floor(n / 60) + "h " + pad(n % 60) + "m";

  /* ---------- Job rules ---------- */
  const logDays = job => Object.keys(job.log).sort();
  // The latest update on or before a date, or null if the job had not started by then.
  const asOf = (job, date) => { const d = logDays(job).filter(x => x <= date).pop(); return d ? job.log[d] : null; };
  const openOn = (job, date) => { const l = asOf(job, date); return !!l && l.s !== DONE; };
  const workedOn = (jobs, date) => jobs.filter(j => j.log[date]);
  // Left open on an earlier day and not touched yet on this one.
  const carried = (jobs, date) => jobs.filter(j => !j.log[date] && openOn(j, date));
  const age = (job, date) => daysBetween(job.created, date);

  function daySummary(jobs, date) {
    const now = workedOn(jobs, date), open = jobs.filter(j => openOn(j, date));
    return {
      jobs: now.length, done: now.filter(j => j.log[date].s === DONE).length, open: open.length,
      high: open.filter(j => j.pri === "High").length, carried: carried(jobs, date).length,
      mins: now.reduce((n, j) => n + minutes(j.log[date].a, j.log[date].b), 0)
    };
  }
  const missing = (jobs, staff, date) => staff.filter(p => !p.off && !jobs.some(j => j.staff === p.id && j.log[date]));

  /* ---------- Report ---------- */
  // Jobs worked on in the period, plus jobs still open from before it. Status is the one at the end of the period.
  function report(jobs, f) {
    const list = jobs.filter(j => (!f.staff || j.staff === f.staff) && (!f.branch || j.branch === f.branch) && (!f.cat || j.cat === f.cat))
      .map(j => {
        const days = logDays(j).filter(d => d >= f.from && d <= f.to), last = asOf(j, f.to);
        return {job:j, days, status:last && last.s, remark:last && last.r, age:age(j, f.to), mins:days.reduce((n, d) => n + minutes(j.log[d].a, j.log[d].b), 0)};
      })
      .filter(x => x.status && (x.days.length || x.status !== DONE))
      .filter(x => !f.status || x.status === f.status);
    const total = rows => ({jobs:rows.length, done:rows.filter(x => x.status === DONE).length, open:rows.filter(x => x.status !== DONE).length,
      high:rows.filter(x => x.status !== DONE && x.job.pri === "High").length, mins:rows.reduce((n, x) => n + x.mins, 0)});
    const by = key => { const m = new Map(); list.forEach(x => m.set(x.job[key], [...(m.get(x.job[key]) || []), x]));
      return [...m].map(([id, rows]) => ({id, ...total(rows)})).sort((a, b) => b.jobs - a.jobs); };
    const rank = {High:0, Normal:1, Low:2};
    return {
      total: total(list), staff: by("staff"), cats: by("cat"), branches: by("branch"),
      open: list.filter(x => x.status !== DONE).sort((a, b) => rank[a.job.pri] - rank[b.job.pri] || b.age - a.age),
      lines: list.flatMap(x => x.days.map(date => ({date, job:x.job, log:x.job.log[date]}))).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : (a.log.a || "99").localeCompare(b.log.a || "99"))
    };
  }

  /* ---------- System Check Dashboard backup ---------- */
  const CK = "itCheckDashboard";
  // Names used when the backup has no check list of its own (it was never edited there).
  const CK_NAMES = ["Management – System Check", "CG Board Room – System / IT Equipment Check", "Server Room Telephone & Red Light Indicator Check", "Data Backup – CG", "Evolvepack Data Backup Check", "Trend Micro Antivirus – Status & Protection Check"];
  function readChecks(data) {
    const get = (k, d) => typeof data[CK + k] === "string" ? JSON.parse(data[CK + k]) || d : d;
    if (typeof data[CK] !== "string" && typeof data[CK + "Lists"] !== "string") throw new Error("Not a System Check Dashboard backup");
    const db = get("", {}), tasks = get("Tasks", CK_NAMES.map((name, n) => ({id:"t" + n, name})));
    const lists = get("Lists", []), users = get("Users", []), branches = get("Branches", []);
    const statuses = get("Statuses", [{id:"ok", label:"OK"}, {id:"issue", label:"Issue"}, {id:"pending", label:"Pending"}]);
    const name = (all, id, key) => (all.find(x => x.id === id) || {[key]:""})[key];
    const checks = {};
    Object.keys(db).filter(isDate).forEach(date => {
      let items = db[date].items || {};
      if (Array.isArray(items)) items = Object.fromEntries(items.map((i, n) => ["t" + n, i]));
      const active = i => i && ((i.s && i.s !== "pending") || i.r);
      const rows = [];
      new Set(tasks.map(t => t.l || "main")).forEach(l => {
        const mine = tasks.filter(t => (t.l || "main") === l), list = lists.find(x => x.id === l) || {};
        if (!mine.some(t => active(items[t.id]))) return; // that list was not used on this day
        mine.forEach(t => { const i = items[t.id] || {};
          rows.push({check:t.name, by:name(users, list.owner, "name"), branch:name(branches, list.branch, "label"), sid:i.s || "pending", status:name(statuses, i.s, "label") || "Pending", r:i.r || ""}); });
      });
      if (rows.length) checks[date] = rows;
    });
    return {checks, staff:users.filter(u => u.role === "Checker").map(u => u.name), branches:branches.map(b => b.label),
      receivers:users.filter(u => u.role === "Report receiver" && u.email).map(u => ({name:u.name, email:u.email}))};
  }

  /* Rejects anything that is not a complete backup of this page, so a wrong file can never replace good data. */
  function validState(s) {
    const named = a => Array.isArray(a) && a.every(x => x && typeof x.id === "string" && typeof x.name === "string");
    return !!s && s.app === "daily-work" && named(s.staff) && named(s.branches) && named(s.cats) && Array.isArray(s.receivers) &&
      s.receivers.every(r => r && typeof r.email === "string") && Array.isArray(s.jobs) &&
      s.jobs.every(j => j && typeof j.id === "string" && typeof j.work === "string" && isDate(j.created) && j.log && Object.keys(j.log).length &&
        Object.entries(j.log).every(([d, l]) => isDate(d) && l && STATUSES.includes(l.s))) &&
      !!s.checks && typeof s.checks === "object" && Object.values(s.checks).every(Array.isArray);
  }

  return {STATUSES, PRIORITIES, CATEGORIES, DONE, today, addDays, daysBetween, isDate, monday, nice, minutes, hm, logDays, asOf, openOn, workedOn, carried, age, daySummary, missing, report, readChecks, validState};
})();
if (typeof module !== "undefined") module.exports = DW;
