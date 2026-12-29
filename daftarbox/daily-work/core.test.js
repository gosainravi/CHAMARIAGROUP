// Run: node --test daily-work/core.test.js
const test = require("node:test"), eq = require("node:assert").deepStrictEqual, D = require("./core.js");
const job = (id, created, log, x = {}) => ({id, created, staff:"a", branch:"b", cat:"c", by:"", work:id, pri:"Normal", log, ...x});
const L = (s, a = "", b = "") => ({s, a, b, r:""});
const jobs = [
  job("router", "2026-12-28", {"2026-12-28":L("Pending","10:00","11:00"), "2026-12-30":L("Completed","09:00","09:30")}, {pri:"High"}),
  job("printer", "2026-12-29", {"2026-12-29":L("Completed","12:00","12:45")}, {staff:"z"})
];
const ids = a => a.map(j => j.id);
test("dates cross month, year and Sunday correctly", () => {
  eq(D.addDays("2026-12-31", 1), "2027-01-01"); eq(D.monday("2027-01-03"), "2026-12-28"); eq(D.monday("2026-12-28"), "2026-12-28");
  eq(D.isDate("2026-02-30"), false);
});
test("time, including past midnight", () => { eq(D.minutes("23:30","00:15"), 45); eq(D.minutes("10:00",""), 0); eq(D.hm(65), "1h 05m"); });
test("open job carries forward until closed; history is kept", () => {
  eq(ids(D.carried(jobs, "2026-12-28")), []); eq(ids(D.carried(jobs, "2026-12-29")), ["router"]);
  eq(ids(D.carried(jobs, "2026-12-30")), []); eq(ids(D.carried(jobs, "2026-12-31")), []); eq(ids(D.carried(jobs, "2026-12-27")), []);
  eq(D.daySummary(jobs, "2026-12-29"), {jobs:1, done:1, open:1, high:1, carried:1, mins:45});
});
test("staff with no entry, ignoring people removed from the list", () =>
  eq(ids(D.missing(jobs, [{id:"a"}, {id:"z"}, {id:"x", off:true}], "2026-12-29")), ["a"]));
test("report counts each job once and keeps older open jobs", () => {
  const all = D.report(jobs, {from:"2026-12-28", to:"2026-12-30"});
  eq(all.total, {jobs:2, done:2, open:0, high:0, mins:135}); eq(all.lines.length, 3);
  const mid = D.report(jobs, {from:"2026-12-29", to:"2026-12-29"});
  eq(mid.total, {jobs:2, done:1, open:1, high:1, mins:45}); eq(mid.open[0].age, 1);
  eq(D.report(jobs, {from:"2026-12-31", to:"2026-12-31"}).total.jobs, 0);
  eq(D.report(jobs, {from:"2026-12-29", to:"2026-12-29", staff:"z"}).total.jobs, 1);
  eq(D.report(jobs, {from:"2026-12-29", to:"2026-12-29", status:"Pending"}).total.jobs, 1);
});
test("reads a System Check Dashboard backup, both record formats", () => {
  const k = "itCheckDashboard", S = JSON.stringify;
  const r = D.readChecks({[k]:S({"2026-12-29":{items:{x1:{s:"issue", r:"UPS beep"}}}, "2026-12-28":{items:[{s:"ok"}]}, "2026-12-27":{items:{}}}),
    [k+"Tasks"]:S([{id:"x1", name:"Server"}, {id:"t0", name:"Backup"}]), [k+"Lists"]:S([{id:"main", label:"Daily", owner:"u", branch:"b"}]),
    [k+"Users"]:S([{id:"u", name:"P", role:"Checker"}, {id:"v", name:"Q", email:"q@example.com", role:"Report receiver"}]), [k+"Branches"]:S([{id:"b", label:"HO"}])});
  eq(Object.keys(r.checks).sort(), ["2026-12-28", "2026-12-29"]);
  eq(r.checks["2026-12-29"], [{check:"Server", by:"P", branch:"HO", sid:"issue", status:"Issue", r:"UPS beep"}, {check:"Backup", by:"P", branch:"HO", sid:"pending", status:"Pending", r:""}]);
  eq([r.staff, r.branches, r.receivers], [["P"], ["HO"], [{name:"Q", email:"q@example.com"}]]);
  require("node:assert").throws(() => D.readChecks({hello:1}));
});
test("backup validation", () => {
  const s = {app:"daily-work", staff:[], branches:[], cats:[], receivers:[], jobs, checks:{}};
  eq(D.validState(s), true); eq(D.validState({...s, app:"x"}), false); eq(D.validState({...s, jobs:[{id:"1"}]}), false); eq(D.validState(null), false);
});
