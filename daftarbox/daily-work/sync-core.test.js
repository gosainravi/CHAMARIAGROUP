"use strict";
const test = require("node:test"), eq = require("node:assert").deepStrictEqual, ok = require("node:assert").ok;
const S = require("./sync-core.js");
const D = "itCheckDashboard", W = S.WORK, copy = v => JSON.parse(JSON.stringify(v));
// A pretend database and computers that sync with it. jsonb reorders names, so the pretend one does too.
const server = () => { const rows = new Map(); let n = 0; return {
  get: since => [...rows.values()].filter(r => r.at > since).sort((a, b) => a.seq - b.seq).map(copy),
  put: list => { n++; list.forEach(r => { const id = r.k + "\n" + r.item, old = rows.get(id); rows.set(id, {k:r.k, item:r.item, value:JSON.parse(S.canon(r.value)), deleted:r.deleted, at:n, seq:old ? old.seq : rows.size}); }); }, now: () => n, rows}; };
const pc = data => ({data:data || {}, base:null, cur:0});
function sync(p, s) {
  if (S.wasCleared(p.data, p.base)) { p.base = null; p.cur = 0; }
  const r = S.plan(p.data, p.base, s.get(p.cur)); Object.assign(p.data, copy(r.write)); p.base = r.base; p.cur = s.now();
  if (r.send.length) s.put(r.send); r.send.forEach(x => p.base.h[x.n] = x.lh); return r;
}
const day = (s, r = "") => ({s, r, t:""});
const real = () => ({[D]:{"2026-12-29":{by:"A", items:{t0:day("ok"), t1:day("issue", "UPS")}}}, [D + "Backups"]:[{id:"x1", date:"2026-12-29", set:"b5", status:"Partial"}], [D + "JobReports"]:{"2026-12-29":{date:"2026-12-29", jobs:[{id:"1"}]}}, [D + "Users"]:[{id:"u0", name:"Asha"}], [D + "BackupCfg"]:{sets:[{id:"b5", label:"EP"}], dests:[]}});
// The order inside a list may differ between computers; the pages sort what they show.
const items = v => [...v].map(([p, x]) => p + S.canon(x)).sort();
const same = (a, b) => S.KEYS.forEach(k => eq(items(S.flatten(k, a.data[k])), items(S.flatten(k, b.data[k])), k));

test("every kind of saved data survives being cut up and rebuilt", () => {
  const all = {...real(), [D + "Logo"]:"data:x", [D + "General"]:{title:"T", by:""}, [D + "Weekly"]:{"u0|2026-12-28":{a:"x"}}, [W]:{app:"daily-work", company:"C", staff:[{id:"s", name:"N"}], branches:[], cats:[], receivers:[{email:"a@x.in", name:""}], jobs:[{id:"j", work:"w", log:{}}], checks:{}}};
  Object.keys(all).forEach(k => eq(S.apply(k, null, [...S.flatten(k, all[k])]), all[k], k));
});
test("a second computer receives everything, and a repeat round sends nothing", () => {
  const s = server(), a = pc(real()), b = pc({[D + "Users"]:[{id:"u0", name:"IT Staff"}]});
  sync(a, s); sync(b, s); same(a, b); eq(sync(a, s).send.length, 0); eq(sync(b, s).send.length, 0);
});
test("a blank computer that signs in first does not replace real names later", () => {
  const s = server(), blank = pc({[D + "Users"]:[{id:"u0", name:"IT Staff"}]}), a = pc(real());
  sync(blank, s); eq(s.rows.size, 0); sync(a, s); sync(blank, s); eq(blank.data[D + "Users"][0].name, "Asha");
});
test("two people marking different checks on the same day both keep their work", () => {
  const s = server(), a = pc(real()), b = pc(); sync(a, s); sync(b, s);
  a.data[D]["2026-12-29"].items.t2 = day("ok"); b.data[D]["2026-12-29"].items.t3 = day("issue", "x"); b.data[D + "Backups"].push({id:"x2"});
  sync(a, s); sync(b, s); sync(a, s); same(a, b);
  eq(Object.keys(a.data[D]["2026-12-29"].items).sort(), ["t0", "t1", "t2", "t3"]); eq(a.data[D + "Backups"].length, 2);
});
test("deleting reaches the other computer and does not come back", () => {
  const s = server(), a = pc(real()), b = pc(); sync(a, s); sync(b, s);
  a.data[D + "Backups"] = []; delete a.data[D + "JobReports"]["2026-12-29"]; sync(a, s); sync(b, s); sync(a, s);
  eq([b.data[D + "Backups"], b.data[D + "JobReports"]], [[], {}]); same(a, b);
});
test("clearing browser data does not delete anything online", () => {
  const s = server(), a = pc(real()), before = copy(a.data); sync(a, s);
  a.data = {}; eq(sync(a, s).send.length, 0); eq(S.canon(a.data[D]), S.canon(before[D])); ok([...s.rows.values()].every(r => !r.deleted));
});
test("an old page view that saves late does not undo newer entries", () => {
  const seen = [{id:"1"}, {id:"2"}], now = [{id:"1"}, {id:"2"}, {id:"3"}];
  eq(S.mergeWrite(D + "Backups", seen, [{id:"2"}, {id:"4"}], now), [{id:"2"}, {id:"3"}, {id:"4"}]);
});
test("first sign-in keeps the shared value on a clash and reports it", () => {
  const s = server(), a = pc(real()), b = pc(real()); b.data[D]["2026-12-29"].items.t0 = day("issue", "mine"); b.data[D + "Backups"].push({id:"own"});
  sync(a, s); const r = sync(b, s); eq(b.data[D]["2026-12-29"].items.t0.s, "ok"); eq(r.conflicts.length, 1); sync(a, s); eq(a.data[D + "Backups"].length, 2); same(a, b);
});
test("same branch name on two computers becomes one branch", () => {
  const w = (b, j) => ({[W]:{app:"daily-work", company:"", staff:[], branches:[{id:b, name:"Head office"}], cats:[], receivers:[], jobs:[{id:j, branch:b, staff:"", cat:"", work:"w", log:{}}], checks:{}}});
  const s = server(), a = pc(w("b-a", "j1")), b = pc(w("b-b", "j2")); sync(a, s); sync(b, s); sync(a, s);
  eq(a.data[W].branches.length, 1); eq(a.data[W].jobs.map(j => j.branch), ["b-a", "b-a"]); same(a, b);
});
test("strange names cannot break the page", () => { const v = S.apply(D + "Weekly", {}, [[".__proto__", {bad:1}]]); eq({}.bad, undefined); ok(Object.keys(v).includes("__proto__")); });
