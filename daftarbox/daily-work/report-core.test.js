"use strict";
const test = require("node:test"), {deepStrictEqual:eq, ok, throws} = require("node:assert");
const R = require("./report-core.js"), W = require("./core.js"), S = require("./sync-core.js");
const cfg = R.CFG, page = s => [s.map((x, i) => typeof x === "string" ? {x:30, y:900 - i * 10, s:x} : x)];
const c0 = r => R.commvault(r, "2026-12-28").last;
const allOk = () => Object.fromEntries(R.CHECKS.map(k => [k, "ok"]));

test("a day is counted: checks, lines and issues", () => {
  const day = {rooms:{r1:{c:{...allOk(), "cam.work":"bad", "mic.plate":"na"}, r:{cam:"No picture"}}}, net:{w1:{s:"ok", down:"940"}, w2:{s:"bad", c:"yes"}, w3:{s:"bad"}}};
  const s = R.summary(cfg, day);
  eq([s.ok, s.bad, s.na, s.todo, s.total], [13, 1, 1, 60, 75]); eq([s.up, s.down], [1, 2]);
  eq(s.issues.map(i => i.what), ["Conference camera: Working", "WAN 2: Not working. Complaint made", "WAN 3: Not working. Complaint not answered"]); eq(s.issues[0].note, "No picture");
  ok(R.missing(cfg, day, true, true).includes("complaint answer for WAN 3")); ok(!R.missing(cfg, day, true, true).some(x => /WAN [12]/.test(x)));
  eq([R.complaint({s:"ok", c:"no"}), R.complaint({s:"bad", c:"no"}), R.complaint(null)], ["", "Complaint not made", ""]);
});
test("an opened day with nothing in it is not a report, and gaps are named", () => {
  eq(R.hasData({rooms:{r1:{c:{}, r:{}}}, net:{}}), false); eq(R.hasData({av:{t:{found:"0"}}}), true);
  eq(R.missing(cfg, {}, false), ["75 room checks", "3 internet lines", "3 WiFi checks", "2 VPN checks", "3 CCTV checks", "antivirus threats", "Commvault report", "Acronis report"]);
});
test("no threats and not checked are different", () => { eq(R.threats({}).found, null); eq(R.threats({av:{t:{found:"0"}}}).found, 0); eq(R.threats({av:{users:[{u:"a", n:2}, {u:"b", n:""}]}}).found, 3); });
test("three-day backup: the newest report decides a job, and old open jobs stay visible", () => {
  const j = (id, client, date, status, app) => ({id, client, date, status, app, what:"Windows files", reason:"r"});
  const reps = {"2026-12-28":{jobs:[j("1", "a", "2026-12-28", "Active", "0"), j("9", "gone", "2026-12-10", "Delayed", "0")]}, "2026-12-29":{jobs:[j("1", "a", "2026-12-28", "Completed", "2 GB"), j("2", "a", "2026-12-29", "Failed", "0"), j("3", "b", "2026-12-15", "Delayed", "0"), j("4", "c", "2026-12-29", "Completed", "512 MB")]}};
  const c = R.commvault(reps, "2026-12-29"), t = R.byUser(c.entries, "2026-12-29", W.addDays, c.last);
  eq(t.days, ["2026-12-27", "2026-12-28", "2026-12-29"]); eq(t.rows.map(r => r.u), ["b", "a", "c"]); // no backup found comes first
  const a = t.rows[1]; eq([R.cell(a.days["2026-12-28"]), R.cell(a.days["2026-12-29"]), a.lastOk, a.size], ["ok", "bad", "2026-12-28", 2]); eq(t.rows[0].open.date, "2026-12-15");
  eq(R.byUser(R.commvault(reps, "2026-12-28").entries, "2026-12-28", W.addDays, c0(reps)).rows.find(r => r.u === "a").days["2026-12-28"].wait, 1);
});
test("Acronis activities cross midnight and repeat uploads are counted once", () => {
  const p = page(["Daily activities", "Wednesday, December 30, 2026 11:46 AM", "Customer: X LTD", "Time range: 12/29/2026 - 12/30/2026", "Result Activity name", "OK Backup plan 'Mail to Cloud (4)'", "11:47 PM", "11:48 PM", "a minute", "OK", "Catalog indexing 'zz'", "11:50 PM", "11:50 PM", "Error Backup plan 'Mail to Cloud (4)'", "1:05 AM", "1:06 AM"]);
  const r = R.readPdf(p, W.addDays); eq([r.kind, r.date, r.act.customer, r.act.plans, r.act.other], ["act", "2026-12-30", "X LTD", ["Mail to Cloud (4)"], 1]); eq(r.act.runs, [[0, "2026-12-29T23:47", 1], [0, "2026-12-30T01:05", 0]]);
  const days = {"2026-12-30":{ac:{act:r.act}}, "2026-12-29":{ac:{act:{...r.act, runs:[r.act.runs[0]]}}}}; const t = R.acronisPlans(days, "2026-12-30", W.addDays);
  eq(t.rows[0].days["2026-12-29"].ok, 1); eq(t.rows[0].days["2026-12-30"].bad, 1);
});
test("lists from Excel: threats and backups", () => {
  eq(R.readList([["Trend report"], ["Endpoint", "Virus/Malware", "Result"], ["PC1", "EICAR", "Cleaned"], ["PC1", "EICAR", "Cleaned"], ["Total", "", ""]]), {kind:"av", users:[{u:"PC1", threat:"EICAR", action:"Cleaned", n:2}]});
  eq(R.readList([["Name", "Type", "Status", "Last backup", "Total size"], ["Asha", "Mailbox", "OK", new Date(2026, 11, 30, 9), "2.5 GB"], ["Ravi", "OneDrive", "Error", "29/12/2026 10:00", ""]], "2026-12-30").users, [{u:"Asha", what:"Mailbox", size:"2.5 GB", date:"2026-12-30", s:"ok"}, {u:"Ravi", what:"OneDrive", size:"", date:"2026-12-29", s:"bad"}]);
  eq(R.readList([["a", "b"], [1, 2]]), null);
});
test("licence figures and dates", () => {
  eq(R.readLicence("License information Total seats: 150 In use: 132 Expiration date: 31 Mar 2027"), {total:150, used:132, expiry:"2027-03-31"}); eq(R.readLicence("nothing"), null);
  eq(["12/30/2026", "30/12/2026", "March 5, 2027", "x"].map(d => R.date(d)), ["2026-12-30", "2026-12-30", "2027-03-05", ""]); eq(R.date("03/04/2026", "2026-03-20"), "2026-03-04");
});
test("a scan or an unknown file gives a clear message", () => { throws(() => R.readPdf([[]], W.addDays), /scan/); throws(() => R.readPdf(page(["hello world"]), W.addDays), /by hand/); });
test("the report survives being cut into shared items, and two people can fill different rooms", () => {
  const base = {cfg:R.CFG, days:{"2026-12-30":{rooms:{r1:{c:{"cpu.power":"ok"}, r:{}}}, av:{t:{found:"0"}, users:[{u:"a", n:1}]}, ac:{act:{plans:["p"], runs:[[0, "x", 1]]}}, note:"n", sub:{by:"A", at:"t"}}}};
  eq(S.apply(R.KEY, null, [...S.flatten(R.KEY, base)]), base);
  const a = JSON.parse(JSON.stringify(base)), b = JSON.parse(JSON.stringify(base)); a.days["2026-12-30"].rooms.r2 = {c:{"cpu.power":"bad"}}; b.days["2026-12-30"].rooms.r3 = {c:{"cpu.power":"ok"}};
  ok(Object.keys(S.mergeWrite(R.KEY, base, a, b).days["2026-12-30"].rooms).length === 3);
});

test("a failed backup is open only until a later one completes", () => {
  const e = (id, date, s, reason) => ({id, u:"pc", what:"Windows files", date, s, size:1, reason, seen:"x"}), add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const fixed = R.byUser([e("1", "2026-12-27", "bad", "x"), e("2", "2026-12-29", "ok", "")], "2026-12-30", add, "x").rows[0];
  eq(fixed.open, null); eq(fixed.lastOk, "2026-12-29");
  const stuck = R.byUser([e("1", "2026-12-28", "ok", ""), e("2", "2026-12-29", "bad", "Another backup job [5] is running for client")], "2026-12-30", add, "x").rows[0];
  eq(stuck.open, {date:"2026-12-29", reason:"An earlier backup job is still running.", s:"bad"});
});

test("a place added later is not asked for on earlier days", () => {
  const c = {rooms:[{id:"r1", name:"A"}, {id:"r2", name:"B", since:"2026-12-30"}], lines:[]};
  eq([R.cfgAt(c, "2026-12-29").rooms.length, R.cfgAt(c, "2026-12-30").rooms.length], [1, 2]);
});

test("each check has its own remark, and an older item remark is kept", () => {
  const i = R.ITEMS[0], r = {c:{"cpu.power":"bad", "cpu.win":"bad"}, r:{cpu:"old", "cpu.win":"new"}};
  eq([R.remark(r, i, "power"), R.remark(r, i, "win"), R.remark(r, i, "soft")], ["old", "new", ""]);
  eq(R.issues({rooms:[{id:"r1", name:"A"}], lines:[]}, {rooms:{r1:r}}).map(x => x.note), ["old", "new"]);
});

test("last backup date and days without backup, also for users outside the three days", () => {
  const e = (u, date, s) => ({id:u + date, u, what:"Windows files", date, s, size:1, reason:"x", seen:"x"});
  const t = R.byUser([e("asha", "2026-12-30", "ok"), e("ravi", "2026-12-29", "bad"), e("nina", "2026-12-29", "bad")], "2026-12-30", W.addDays, "x", {RAVI:{last:"2026-10-18"}, old:{last:"2026-12-25", what:"Mailbox"}, never:{last:""}, later:{last:"2027-01-02"}});
  const g = Object.fromEntries(t.rows.map(u => [u.u, u.gap])); eq(g, {nina:null, never:null, later:null, ravi:73, old:5, asha:0}); eq(t.rows.slice(-3).map(u => u.u), ["ravi", "old", "asha"]); eq(t.rows.find(u => u.u === "old").what, "Mailbox");
});

test("threats come from Trend Micro unless someone entered figures", () => {
  const auto = {found:3, handled:2, users:[{u:"PC1", n:3}]};
  eq(R.threats({}, auto), {found:3, handled:2, users:[{u:"PC1", n:3}], auto:true}); eq(R.threats({av:{t:{found:1}}}, auto), {found:1, handled:null, users:[]}); eq(R.threats({}).found, null);
});

test("Acronis list by user and content: date, size, error, longest wait first", () => {
  const c = (u, what, last, status, error, before) => ({u, what, last, bytes:1073741824, added:"3 files", run:last || "2026-12-30 09:00", status, error, before});
  const r = R.acronisStored([c("Asha", "Mailbox", "2026-12-30 10:05", "ok", "", ""), c("Asha", "OneDrive", "2026-12-26 10:05", "error", "", ""), c("Ravi", "OneDrive", "2026-12-29 17:43", "warning", "Malware found", "2026-12-17 Old problem"), c("Nina", "Mailbox", "", "error", "No access", "")], "2026-12-30");
  eq(r.rows.map(x => x.u + " " + x.what + " " + x.gap), ["Nina Mailbox null", "Asha OneDrive 4", "Ravi OneDrive 1", "Asha Mailbox 0"]);
  eq(r.rows.map(x => [x.failed, x.error]), [[true, "No access"], [true, "The backup failed"], [false, "Malware found"], [false, ""]]);
  eq([r.rows[2].size, r.rows[2].time, r.rows[2].beforeOn, r.rows[2].before], [1, "17:43", "2026-12-17", "Old problem"]);
  eq(r.rows.map(x => x.total), [1, 2, 1, 2]);
  eq(r.users.map(u => u.u + " " + u.gap), ["Nina null", "Asha 4", "Ravi 1"]);
});

test("VPN check: from its first day, with its own issue, and Seen counts as something recorded", () => {
  const c = R.cfgOf({}), day = {vpn:{ssl:{s:"ok"}, ipsec:{s:"bad", r:"Slow"}}}, s = R.summary(c, day);
  eq([s.vpn, s.vpnUp, s.vpnDown, s.vpnTodo], [2, 1, 1, 0]); eq(s.issues, [{place:"VPN", what:"IPSEC VPN, FortiGate to SonicWall (Chairman's Home): Not working", note:"Slow"}]);
  ok(R.missing(c, {}).includes("2 VPN checks")); ok(R.missing(c, {vpn:{ssl:{s:"ok"}}}).includes("1 VPN check")); ok(!R.missing(c, day).some(t => t.includes("VPN")));
  eq(R.cfgAt(c, "2026-12-30").vpn, []); eq(R.cfgAt(c, "2026-12-31").vpn.length, 2); ok(R.hasData(day)); ok(R.hasData({seen:{cv:{by:"A", at:"x"}}})); ok(!R.hasData({seen:{}}));
});
test("CCTV check: cameras, NVR and recording, and a camera that is down needs its location", () => {
  const c = R.cfgOf({}), day = {cctv:{cam:{s:"bad", r:"Gate 2"}, nvr:{s:"ok"}}}, s = R.summary(c, day);
  eq([s.cctv, s.cctvUp, s.cctvDown, s.cctvTodo], [3, 1, 1, 1]); eq(s.issues, [{place:"CCTV", what:"CCTV cameras: Camera down", note:"Gate 2"}]);
  const m = d => R.missing(c, {cctv:d}).filter(t => t.includes("CCTV")), loc = "location of the CCTV camera that is down";
  eq(m({}), ["3 CCTV checks"]); eq(m(day.cctv), ["1 CCTV check"]); eq(m({cam:{s:"bad", r:" "}, nvr:{s:"ok"}, rec:{s:"bad"}}), [loc]); eq(m({cam:{s:"ok"}, nvr:{s:"ok"}, rec:{s:"ok"}}), []);
  eq(R.cfgAt(c, "2026-12-30").cctv, []); eq(R.cfgAt(c, "2026-12-31").cctv.length, 3); ok(R.hasData(day)); ok(!R.hasData({cctv:{cam:{}}}));
});
test("WiFi check: working, not working, still to fill, and not asked for before it started", () => {
  const c = R.cfgOf({}), day = {wifi:{cg:{s:"ok"}, guest:{s:"bad", r:"No internet"}}}, s = R.summary(c, day);
  eq([s.wifi, s.wifiUp, s.wifiDown, s.wifiTodo], [3, 1, 1, 1]);
  eq(s.issues, [{place:"WiFi", what:"Guest WiFi: Internet not working", note:"No internet"}]);
  ok(R.missing(c, day).includes("1 WiFi check")); ok(R.hasData(day));
  eq(R.cfgAt(c, "2026-12-29").wifi, []); eq(R.cfgAt(c, "2026-12-30").wifi.length, 3);
});

test("Comments and work: replies, done and opened again, overdue, open work by due date", () => {
  const w = (at, x) => ({at:"2026-12-30T1" + at + ":00:00Z", by:"A", text:"x", ...x});
  const day = {talk:{b:w(1, {k:"work", to:"V", due:"2026-12-31"}), c:w(0, {k:"comment"}), r1:w(2, {k:"done", re:"b"}), r2:w(3, {k:"open", re:"b"})}};
  eq(R.talk(day, "2026-12-30").map(e => [e.id, e.done, e.late, e.replies.length]), [["c", false, false, 0], ["b", false, false, 2]]);
  ok(R.talk(day, "2027-01-01")[1].late);
  day.talk.r3 = w(4, {k:"done", re:"b"}); ok(R.talk(day, "2027-01-01")[1].done); ok(!R.talk(day, "2027-01-01")[1].late);
  eq(R.talk({}, "2026-12-30"), []);
  const days = {"2026-12-28":{talk:{p:w(1, {k:"work"})}}, "2026-12-29":{talk:{q:w(1, {k:"work", due:"2027-01-02"})}}, "2026-12-30":day};
  eq(R.openWork(days, "2026-12-30").map(e => e.id + e.date), ["q2026-12-29", "p2026-12-28"]);
});

test("Daily issues: pending ones carry forward until solved, old start date, empty rows ignored", () => {
  const days = {"2026-12-28":{iss:{a:{t:"complaint", who:"Printer", what:"Not printing", s:"open", since:"2026-12-20"}, b:{t:"trouble", what:"Slow PC", s:"done"}, c:{t:"trouble", at:"x"}}}, "2026-12-29":{iu:{a:{r:"Vendor called"}}}, "2026-12-30":{iu:{a:{s:"done", r:"Fixed"}}}};
  const at = d => R.dailyIssues(days, d);
  eq(at("2026-12-28").map(e => [e.id, e.done, e.age, e.old]), [["a", false, 8, false], ["b", true, 0, false]]);
  eq(at("2026-12-29").map(e => [e.id, e.done, e.age, e.old, e.now.r]), [["a", false, 9, true, "Vendor called"]]);
  eq(at("2026-12-30").map(e => [e.id, e.done, e.type]), [["a", true, "Complaint"]]);
  eq(at("2026-12-31"), []);
  ok(!R.hasData({iss:{c:{t:"trouble"}}})); ok(R.hasData({iss:{c:{what:"x"}}})); ok(R.hasData({iu:{a:{r:"x"}}}));
});

test("Activity: time by person and day, seen after submission, and a report sent from another account", () => {
  const nameOf = u => ({"v@x":"Vinay", "r@x":"Ravi"})[u] || u, sub = (at, acct) => ({by:"Vinay", acct, at}), head = at => ({by:"Ravi", acct:"r@x", at});
  const days = {"2026-12-30":{sub:sub("2026-12-30T10:00:00Z", "r@x"), head:head("2026-12-30T10:30:00Z"), talk:{a:{k:"work", by:"Ravi", at:"x"}}}, "2026-12-31":{sub:sub("2026-12-31T12:00:00Z", "v@x"), head:head("2026-12-31T11:00:00Z")}, "2026-12-01":{sub:sub("2026-12-01T12:00:00Z", "v@x")}};
  eq([{}, {sub:days["2026-12-30"].sub}, days["2026-12-30"], days["2026-12-31"]].map(R.headState), ["", "wait", "seen", "again"]);
  const rows = [{day:"2026-12-30", who:"v@x", fill_s:600, read_s:60, last_at:"b"}, {day:"2026-12-31", who:"v@x", fill_s:300, read_s:0, last_at:"c"}, {day:"2026-12-31", who:"r@x", fill_s:0, read_s:120, last_at:"a"}, {day:"2026-12-31", who:"other", fill_s:0, read_s:5, last_at:"a"}, {day:"2026-11-01", who:"v@x", fill_s:999, read_s:0, last_at:"z"}];
  const a = R.activity(rows, days, ["2026-12-30", "2026-12-31"], ["Vinay", "Ravi"], nameOf);
  eq(a.people.map(p => [p.name, p.fill, p.read, p.on, p.subs, p.seen, p.said, p.last]), [["Vinay", 900, 60, 2, 2, 0, 0, "c"], ["Ravi", 0, 120, 1, 0, 2, 1, "a"], ["other", 0, 5, 1, 0, 0, 0, "a"]]);
  eq(a.other, [{date:"2026-12-30", by:"Vinay", acct:"Ravi"}]); eq(a.wait, 1800);
  eq([0, 20, 60, 3600, 3900].map(R.dur), ["0 min", "Under 1 min", "1 min", "1 h", "1 h 5 min"]);
  ok(!R.hasData({head:head("x")}));
});
