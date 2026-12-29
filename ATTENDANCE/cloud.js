/* Chamaria Group – Geo attendance: shared server on Firebase (project chamariagroup-hrms, free Spark plan).
   - Every phone signs in to Firebase anonymously; that anonymous ID is the phone's identity.
   - Employees still sign in with mobile + on-screen OTP (testing). SMS OTP comes later.
   - Phone binding is enforced by the server: bindings/{empId} = {uid} can be created once; only Admin deletes it.
   - Admin panel needs the admin password: it creates adminSessions/{uid}, which the rules accept only with the right password hash.
   - Mobile numbers never go to the server in plain text (only SHA-256 hash + last 4 digits).
   All data lives under Firestore att/main/…, separate from HRMS. Rules: firestore.rules.
   Turn on with ?cloud=1 (remembered on this phone); ?cloud=0 goes back to the browser-only demo. ?emu=1 uses local emulators. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, getDoc, getDocs, limit, onSnapshot, query, where, connectFirestoreEmulator, serverTimestamp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

if (typeof CLOUD !== "undefined" && CLOUD) start();

function start() {
  const Q = new URLSearchParams(location.search);
  const fb = initializeApp({
    apiKey: "AIzaSyC0kX55vgd_-rF3MYnr3IsfsPUlft2d2fQ", authDomain: "chamariagroup-hrms.firebaseapp.com", projectId: "chamariagroup-hrms",
    storageBucket: "chamariagroup-hrms.firebasestorage.app", messagingSenderId: "413213870536", appId: "1:413213870536:web:f05b25369befe2b23998fd"
  }, "attendance");
  const auth = getAuth(fb), fs = getFirestore(fb);
  if (Q.has("emu")) { connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true }); connectFirestoreEmulator(fs, "127.0.0.1", 8080); }
  // each customer company has its own data root att/{co}; "main" = Chamaria Group (customer #1)
  let CO = (() => { try { const x = JSON.parse(sessionStorage.getItem(KEY + "-s") || localStorage.getItem(KEY + "-s") || "null"); if (x?.owner) return "main"; } catch (e) {} return localStorage.getItem("cg-att-co") || "main"; })();
  let R = ["att", CO];
  const TOP = ["employees", "offices", "notes", "devices", "syncLogs", "audit", "shifts", "accessPoints", "doorSchedules", "cards", "accessGroups"];
  const KEYED = { holidays: "date", leaveTypes: "code" };
  const PER_EMP = { events: "attEvents", samples: "attSamples", leaves: "attLeaves", regs: "attRegs", outduty: "attOutDuty" };
  const LOCAL_OF = Object.fromEntries(Object.entries(PER_EMP).map(([a, b]) => [b, a]));
  const PUBLIC = ["employees", "offices", "holidays", "leaveTypes", "shifts", "accessPoints", "doorSchedules", "accessGroups", "bindings"];
  const DEMO_DB = LocalServer.db;            // app defaults + built-in users/sites (used to seed an empty server)
  const S = { uid: null, ready: false, admin: false, empId: null, adminAuth: null, bindings: {}, contacts: {}, subs: [], empSubs: [], adminSubs: [], sent: new Map(), pending: Promise.resolve(),
    evReady: false, histReady: false, evFor: null, evSince: 0, evTok: 0, evJobs: new Map(), held: new Set(), shownQ: new Set() };   // own attendance loaded? / answers for punches being sent / punches still waiting on this phone
  window.CLOUD_STATE = S;

  /* ---------- helpers ---------- */
  const stable = o => JSON.stringify(o, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(x => [x, v[x]])) : v);
  const clean = o => JSON.parse(JSON.stringify(o));
  const D = () => LocalServer.db;
  const keyOf = (coll, it) => String(KEYED[coll] ? it[KEYED[coll]] : (it.id || (it._k ||= uid())));
  const ref = path => path.startsWith("@dir/") ? doc(fs, "attDir", path.slice(5)) : doc(fs, ...R, ...path.split("/"));
  const dirKey = id => { id = String(id).trim().toLowerCase(); const d = id.replace(/\D/g, ""); if (/^[+\d\s-]+$/.test(id) && d.length >= 10) id = d.slice(-10); return sha256("dir:" + id); };
  window.deviceId = () => S.uid || "pending";   // this phone = its anonymous Firebase ID
  // data retention: delete server records older than cutoff (ms), at most "max" per run; Admin only
  window.cloudPurge = async function (cutoff, auditCutoff, max = 450) {
    if (!S.admin || !S.ready) return 0;
    let n = 0;
    for (const [c, cut] of [["attEvents", cutoff], ["attSamples", cutoff], ["attRegs", cutoff], ["attLeaves", cutoff], ["attOutDuty", cutoff], ["notes", cutoff], ["audit", auditCutoff]]) {
      if (n >= max) break;
      const snap = await getDocs(query(C(c), where("ts", "<", cut), limit(max - n))).catch(e => { console.warn("purge", c, e.message); return null; });
      if (!snap) continue;
      await Promise.all(snap.docs.map(d => deleteDoc(d.ref).then(() => { n++; S.sent.delete(d.ref.path.split("/").slice(2).join("/")); }).catch(() => {})));
    }
    return n;
  };

  function serverEmployee(e) {
    const o = clean(e);
    if (o.mobile) { o.mobileHash = sha256("cg-att:" + o.mobile); o.mobileLast4 = o.mobile.slice(-4); }
    delete o.mobile;
    return o;
  }
  function docsOf(db) {
    const out = new Map();
    for (const [k, v] of Object.entries(db)) {
      if (PER_EMP[k]) v.forEach(it => it.empId && out.set(`${PER_EMP[k]}/${keyOf(k, it)}`, it));
      else if (k === "employees") v.forEach(e => out.set(`employees/${e.id}`, serverEmployee(e)));
      else if (k === "offices") v.forEach(o => out.set(`offices/${o.id}`, { ...o, cosLat: Math.cos(o.lat * Math.PI / 180), ...(o.shape === "rect" ? rectDims(o) : {}), ...(o.shape === "quad" ? (V => ({ qx: V.map(p => p[0]), qy: V.map(p => p[1]) }))(quadXY(o)) : {}) }));
      else if (Array.isArray(v)) v.forEach(it => out.set(`${k}/${keyOf(k, it)}`, it));
      else if (v && typeof v === "object") { const c = clean(v); if (k === "settings") delete c.adminLogin; out.set(`config/${k}`, c); }
    }
    // full mobile numbers live in admin-only contacts/{empId}; the public employee record has only hash + last 4
    db.employees.forEach(e => { if (/^\d{10}$/.test(e.mobile || "")) out.set(`contacts/${e.id}`, { empId: e.id, mobile: e.mobile }); });
    if (CO !== "main") db.employees.forEach(e => { if (/^\d{10}$/.test(e.mobile || "")) out.set(`@dir/${dirKey(e.mobile)}`, { co: CO }); });
    db.employees.forEach(e => {
      // multi-phone user whose link already exists on the server: only ADD this phone to the list (the server allows exactly that)
      const sb = S.bindings[e.id];
      if (S.dropBind.has(e.id) && !e.device) return;
      if (!e.device && sb) { out.set(`bindings/${e.id}`, clean(sb)); return; }
      if (e.device && sb && sb.multi && multiPhone(e)) {
        const uids = [...new Set([...(sb.uids || [sb.uid]), e.device, ...(e.devices || [])])];
        out.set(`bindings/${e.id}`, { ...clean(sb), uids: uids.length <= 6 ? uids : (sb.uids || [sb.uid]) }); return;
      }
      if (e.device) out.set(`bindings/${e.id}`, multiPhone(e) ? { uid: e.device, multi: true, uids: [...new Set([e.device, ...(e.devices || [])])], at: e.deviceAt || Date.now() } : { uid: e.device, at: e.deviceAt || Date.now() });
    });
    return out;
  }
  // 18 Dec 2026: a phone also sends its own OD / short leave and regularisation requests (before this they stayed on the phone)
  const mayWrite = (path, obj) => {
    if (path === "config/company") return !!API.session?.owner;
    if (path.startsWith("@dir/")) return S.admin;
    if (S.admin) return true;
    const me = S.empId;
    return !!me && (path === `employees/${me}` || path === `bindings/${me}` || path === `contacts/${me}` || (/^att(Events|Samples|Leaves|Regs|OutDuty)\//.test(path) && obj?.empId === me) || /^(notes|audit)\//.test(path));
  };
  const OWN_KEYS = ["device", "devices", "deviceInfo", "deviceAt", "face", "facePhoto", "faceAt", "photo", "lastSeen", "mobileHash", "mobileLast4"];
  S.dropBind = new Set();   // phone links Admin reset on purpose (the only links ever deleted)
  async function flush() {
    if (!S.ready) return S.pending;
    const now = docsOf(D()), jobs = [];
    // the phone binding must exist on the server before anything that depends on it
    for (const [path, obj] of now) if (path.startsWith("bindings/") && S.sent.get(path) !== stable(obj) && mayWrite(path, obj)) {
      await setDoc(ref(path), clean(obj)).then(() => S.sent.set(path, stable(obj))).catch(e => console.warn("binding", path, e.message));
    }
    for (const [path, obj] of now) {
      // a punch made while the phone has no network is flagged at once, so its first send already carries "offline"
      if (path.startsWith("attEvents/") && navigator.onLine === false && !obj.offline && (obj.kind === "IN" || obj.kind === "OUT") && Date.now() - obj.ts < 120000) obj.offline = true;
      const j = stable(obj);
      if (S.sent.get(path) === j || !mayWrite(path, obj) || (path.startsWith("attEvents/") && S.held.has(obj.id))) continue;
      S.sent.set(path, j);
      if (!S.admin && path === `employees/${S.empId}`) {
        // a phone may change only these fields of its own record; sending the whole record gets refused
        const mine = {}; for (const k of OWN_KEYS) if (obj[k] !== undefined) mine[k] = obj[k];
        jobs.push(setDoc(ref(path), clean(mine), { merge: true }).catch(e => { S.sent.delete(path); console.warn("own record", e.message); }));
        continue;
      }
      // a punch made without internet carries the server's arrival time (recvAt), so Admin sees when it really arrived
      const body = clean(obj); if (path.startsWith("attEvents/") && obj.offline && !obj.recvAt) body.recvAt = serverTimestamp();
      const job = setDoc(ref(path), body).catch(e => { S.sent.delete(path); throw Object.assign(e, { path }); });
      if (path.startsWith("attEvents/") && (obj.kind === "IN" || obj.kind === "OUT")) {
        const w = { done: false }; w.p = job.then(() => { w.done = true; unqueue(obj.id); return "ok"; }, e => { w.done = true; return e; }); S.evJobs.set(path, w);
      }
      jobs.push(job);
    }
    for (const path of [...S.sent.keys()]) if (!now.has(path)) {
      S.sent.delete(path);
      if (!S.admin || /^(attEvents|attSamples|audit|@dir)\//.test(path) || path === "config/company") continue;
      if (path.startsWith("bindings/") && !S.dropBind.has(path.slice(9))) continue;   // never drop a phone link by accident   // punches and audit are never deleted
      jobs.push(deleteDoc(ref(path)).catch(e => { throw Object.assign(e, { path }); }));
    }
    const p = Promise.allSettled(jobs).then(rs => { const bads = rs.filter(r => r.status === "rejected"); if (bads.length) { const bad = bads.find(r => String(r.reason?.path).startsWith("attEvents/")) || bads[0]; console.warn("server refused", bad.reason.path, bad.reason.message); bad.reason.paths = bads.map(r => r.reason?.path); throw bad.reason; } });
    S.pending = p.catch(() => {});
    return p;
  }
  LocalServer.save = () => { flush().catch(() => {}); };

  /* ---------- live data ---------- */
  let redrawT = 0;
  const redrawSoon = () => { clearTimeout(redrawT); redrawT = setTimeout(() => { const a = document.activeElement; if (document.querySelector(".modal, .cam") || (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) return redrawSoon(); if (S.ready) route(); }, 900); };
  function apply(snap) {
    const db = D();
    snap.docChanges().forEach(c => {
      const parts = c.doc.ref.path.split("/").slice(2);       // drop att/main
      const path = parts.join("/"), id = c.doc.id;
      let coll = parts[0];
      if (coll === "config") {
        if (id === "adminAuth") { S.adminAuth = c.type === "removed" ? null : c.doc.data(); return; }
        if (id === "ownerAuth") { S.ownerAuth = c.type === "removed" ? null : c.doc.data(); return; }
        if (id === "bootstrap" || c.type === "removed") return;
        const d = c.doc.data(); if (id === "settings" && db.settings?.adminLogin) d.adminLogin = db.settings.adminLogin;
        db[id] = d; S.sent.set(path, stable(c.type === "removed" ? null : (() => { const x = clean(d); delete x.adminLogin; return x; })())); return;
      }
      if (coll === "contacts") {
        if (c.type === "removed") { delete S.contacts[id]; S.sent.delete(path); return; }
        const d = c.doc.data(); S.contacts[id] = d.mobile; S.sent.set(path, stable(d));
        const e = db.employees.find(x => x.id === id); if (e) e.mobile = d.mobile;
        return;
      }
      if (coll === "bindings") { if (c.type === "removed") delete S.bindings[id]; else S.bindings[id] = c.doc.data(); S.sent.set(path, stable(c.doc.data())); if (c.type === "removed") S.sent.delete(path); return; }
      if (LOCAL_OF[coll]) coll = LOCAL_OF[coll];
      const arr = db[coll] ||= [];
      const i = arr.findIndex(x => keyOf(coll, x) === id);
      if (c.type === "removed") { if (i >= 0) arr.splice(i, 1); S.sent.delete(path); return; }
      const d = c.doc.data();
      // before the "records start" date (records-start.js): left out of memory AND of the sync list, so never deleted
      if (window.recordHidden?.(coll, d)) { if (i >= 0) arr.splice(i, 1); S.sent.delete(path); return; }
      if (!KEYED[coll] && !d.id) d._k = id;
      S.sent.set(path, stable(d));
      if (coll === "employees") { const old = i >= 0 ? arr[i] : null; if (old?.mobile && !d.mobile) d.mobile = old.mobile; if (!d.mobile && S.contacts[id]) d.mobile = S.contacts[id]; }
      if (i >= 0) arr[i] = d; else arr.push(d);
    });
    for (const k of ["events", "samples", "audit", "notes"]) db[k]?.sort((a, b) => a.ts - b.ts);
    if (db.leaveTypes && typeof syncLeaveTypes === "function") syncLeaveTypes();   // keeps Earned leave last
    // start date set or moved while open: drop newly hidden punches / regularisations the same way (memory + sync list)
    if (window.recordHidden && db.settings?.recordsFrom) for (const [k, col] of [["events", "attEvents"], ["regs", "attRegs"]]) {
      const a = db[k]; if (!Array.isArray(a)) continue; let j = 0;
      for (const x of a) { if (window.recordHidden(k, x)) S.sent.delete(`${col}/${keyOf(k, x)}`); else a[j++] = x; }
      a.length = j;
    }
    redrawSoon();
  }
  const listen = (q, bag = S.subs) => new Promise(res => { let first = true; bag.push(onSnapshot(q, s => { apply(s); if (first) { first = false; res(); } }, e => {
    console.warn("listen", e.message); if (first) { first = false; res(); }
    // own records refused (phone link not on the server yet): try again a few times
    if (bag === S.empSubs && S.empId && (S.empRetry = (S.empRetry || 0) + 1) <= 5) setTimeout(() => { if (S.empId) empSubs(S.empId); }, 2500 * S.empRetry);
  })); });
  const C = name => collection(fs, ...R, name);
  // attendance records: knows when the server (not only the phone's memory) has answered
  const listenEvents = (q, bag) => new Promise(res => { let first = true; const go = () => { if (first) { first = false; res(); } }; bag.push(onSnapshot(q, { includeMetadataChanges: true }, s => {
    confirmFrom(s); if (s.docChanges().length) { apply(s); showQueued(); }
    if (!s.metadata.fromCache) { if (!S.histReady) { S.histReady = true; redrawSoon(); } evLoaded(); }
    go();
  }, e => {
    console.warn("listen", e.message); go();
    if (bag === S.empSubs && S.empId && (S.empRetry = (S.empRetry || 0) + 1) <= 5) setTimeout(() => { if (S.empId) empSubs(S.empId); }, 2500 * S.empRetry);
  })); });
  function evLoaded() { if (S.evReady) return; S.evReady = true; S.held.clear(); showQueued(); redrawSoon(); setTimeout(sendQueued, 300); }
  // today and yesterday first (small), the full history (photos, 1 MB and more) comes after it
  async function loadRecent(id) {
    const tok = ++S.evTok; if (S.evFor !== id) S.histReady = false; S.evFor = id; S.evReady = false; S.evSince = Date.now(); showQueued();
    for (let i = 0; tok === S.evTok && !S.evReady; i++) {
      try {
        const s = await getDocs(query(C("attEvents"), where("empId", "==", id), where("day", "in", [dayKey(Date.now() - 864e5), dayKey(Date.now())])));
        if (tok !== S.evTok || S.evReady) return;
        if (!s.metadata.fromCache) { confirmFrom(s); apply(s); return evLoaded(); }
      } catch (e) { console.warn("today", e.message); }
      await wait(Math.min(2000 * (i + 1), 10000));
    }
  }
  const evReset = () => { S.evTok++; S.evFor = null; S.evReady = S.histReady = false; S.evSince = 0; S.held.clear(); S.shownQ.clear(); };

  async function loadPublic() {
    const db = {};
    for (const [k, v] of Object.entries(DEMO_DB)) db[k] = Array.isArray(v) ? [] : clean(v);
    LocalServer.db = db; S.sent.clear(); evReset();
    await Promise.all([...PUBLIC.map(c => listen(C(c))), listen(C("config"))]);
    // nothing on the server yet for a setting: use the app default locally (Admin's first sign-in writes them)
    for (const [k, v] of Object.entries(DEMO_DB)) if (!Array.isArray(v) && !S.sent.has(`config/${k}`)) db[k] = clean(v);
    for (const k of ["holidays", "leaveTypes", "shifts", "doorSchedules"]) if (!db[k].length) db[k] = clean(DEMO_DB[k] || []);
    if (!S.admin) for (const [p, o] of docsOf(db)) if (!S.sent.has(p) && !/^(employees|bindings|attEvents|attSamples|attLeaves|notes|audit)\//.test(p)) S.sent.set(p, stable(o));
  }
  function empSubs(id) {
    S.empSubs.forEach(u => u()); S.empSubs = [];
    if (S.evFor !== id) loadRecent(id);
    // reporting manager: the team's leaves (each leave carries mgr = the manager's id) – own bag, so a refusal doesn't retry the user's own records
    (S.mgrSubs || []).forEach(u => u()); S.mgrSubs = [];
    if (D().employees.some(e => e.manager === id)) listen(query(C("attLeaves"), where("mgr", "==", id)), S.mgrSubs);
    return Promise.all(Object.values(PER_EMP).map(n => (n === "attEvents" ? listenEvents : listen)(query(C(n), where("empId", "==", id)), S.empSubs)));
  }
  function adminSubs() {
    S.adminSubs.forEach(u => u()); S.adminSubs = [];
    const since = Date.now() - 3 * 864e5;
    if (S.empId && S.evFor !== S.empId) loadRecent(S.empId);
    return Promise.all([
      listenEvents(C("attEvents"), S.adminSubs), listen(query(C("attSamples"), where("ts", ">=", since)), S.adminSubs), listen(C("attLeaves"), S.adminSubs), listen(C("attRegs"), S.adminSubs), listen(C("attOutDuty"), S.adminSubs),
      ...["notes", "devices", "syncLogs", "audit", "cards", "contacts", "lateRules", "userGroups"].map(c => listen(C(c), S.adminSubs))
    ]);
  }

  /* ---------- first Admin sign-in: put the built-in sites, users and settings on the server ---------- */
  /* ---------- old records kept in this browser (before the shared server) go up once ---------- */
  function importOld(onlyEmp) {
    const db = D(), have = new Set(db.events.map(e => e.id));
    const known = new Set(db.employees.map(e => e.id));
    const old = (DEMO_DB.events || []).filter(e => e.id && !have.has(e.id) && known.has(e.empId) && (!onlyEmp || e.empId === onlyEmp)
      && ["IN", "OUT", "EXIT", "ENTRY", "GAP_START", "GAP_END"].includes(e.kind) && e.ts < Date.now());
    old.forEach(e => db.events.push({ ...clean(e), imported: true, importedAt: Date.now() }));
    if (old.length) { db.events.sort((a, b) => a.ts - b.ts); LocalServer.audit(onlyEmp || S.empId, "import", `${old.length} old records from this phone`); }
    return old.length;
  }
  const importSoon = id => CO === "main" && setTimeout(() => { if (importOld(id)) flush().catch(e => console.warn("import", e.message)); }, 2500);

  function seedServer() {
    const db = D();
    // owner account: created once from the built-in temporary hash (the owner changes the password on first sign-in)
    if (CO === "main" && !S.ownerAuth && typeof OWNER_SEED !== "undefined") setDoc(ref("config/ownerAuth"), OWNER_SEED).then(() => { S.ownerAuth = { ...OWNER_SEED }; }).catch(e => console.warn("owner seed", e.message));
    for (const k of CO === "main" ? ["offices", "shifts", "accessPoints", "doorSchedules", "holidays", "leaveTypes"] : ["shifts", "doorSchedules", "holidays", "leaveTypes"])
      (DEMO_DB[k] || []).forEach(it => { if (!db[k].some(x => keyOf(k, x) === keyOf(k, it))) db[k].push(clean(it)); });
    (typeof SEED_USERS !== "undefined" && CO === "main" ? SEED_USERS : []).forEach(s => { if (!db.employees.some(e => e.id === s.id)) db.employees.push({ ...clean(s), mobile: "", createdAt: Date.now(), shift: s.office === "EVP" ? "EVPG" : s.shift }); });
    db.employees.forEach(e => { if (!e.mobile) delete e.mobile; });
    // Dec 2026: every shift and site runs 10:00 AM – 7:00 PM (once)
    if (!db.settings.shift1000) {
      db.shifts.forEach(x => { x.start = "10:00"; x.end = "19:00"; });
      db.offices.forEach(o => { o.start = "10:00"; o.end = "19:00"; });
      db.settings.shift1000 = true;
    }
    if (window.seedLateRules) seedLateRules(db);
    for (const [k, v] of Object.entries(DEMO_DB)) if (!Array.isArray(v) && !S.sent.has(`config/${k}`)) db[k] = clean(v);
  }

  /* ---------- sign-in ---------- */
  const _otp = API.verifyOtp;
  API.verifyOtp = function (m, c) {
    const mob = String(m).replace(/\D/g, "").slice(-10), e = D().employees.find(x => x.mobile === mob);
    const b = e && S.bindings[e.id];
    if (e && b && b.uid !== S.uid && multiPhone(e) && !(b.uids || []).includes(S.uid)) { e.devices = [...new Set([...(e.devices || []), S.uid])].slice(-5); }   // multi-phone user: add this phone
    if (e && b && b.uid !== S.uid && !multiPhone(e)) {
      LocalServer.audit(e.id, "login-blocked", "other phone"); LocalServer.notify("SPOOF", e.id, `${e.name}: sign-in attempt from a different phone was blocked`);
      S.empId = e.id; flush().catch(() => {}); S.empId = null;
      throw new Error("This account is linked to another phone. Only the registered phone can sign in. Ask Admin to reset your phone if you changed it.");
    }
    if (e) S.empId = e.id;
    const r = _otp.call(API, m, c);
    S.empId = r.id;
    // the phone link (binding) must reach the server first, otherwise reading own records is refused
    flush().catch(() => {}).then(() => empSubs(r.id)).then(() => importSoon(r.id));
    return r;
  };
  API.adminSet = () => !!S.adminAuth;
  API.setAdminLogin = async function (user, pw) {
    if (S.adminAuth && !S.admin) throw new Error("Admins only.");
    user = String(user).trim().toLowerCase(); if (!user) throw new Error("Enter a user name.");
    if (String(pw).length < 6) throw new Error("Password must be at least 6 characters.");
    const salt = uid() + uid(), h = await API._hash(salt, pw);
    await setDoc(ref("config/adminAuth"), { user, salt, check: sha256(h), at: Date.now() });
    S.adminAuth = { user, salt, check: sha256(h) };
  };
  API.adminLogin = async function (user, pw) {
    const a = S.adminAuth; if (!a) throw new Error("Admin login is not set up yet.");
    this._aTries = (this._aTries || 0) + 1; if (this._aTries > 5) throw new Error("Too many attempts. Reload the page and try again.");
    const h = await API._hash(a.salt, pw);
    if (String(user).trim().toLowerCase() !== a.user || sha256(h) !== a.check) throw new Error("Wrong user name or password.");
    await setDoc(ref(`adminSessions/${S.uid}`), { h, at: Date.now() });
    this._aTries = 0; S.admin = true;
    await adminSubs(); seedServer(); importSoon(null);
    const cur = this.session && D().employees.find(e => e.id === this.session.id && isAdminRole(e.role) && !(e.deletedAt && e.status !== "Active"));
    const emp = cur || D().employees.find(e => e.id === "123-CG" && !(e.deletedAt && e.status !== "Active")) || D().employees.find(e => e.role === "admin" && e.status === "Active");
    if (!emp) throw new Error("No active admin employee found.");
    this.session = { id: emp.id, at: Date.now(), admin: true }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
    S.empId = emp.id;
    LocalServer.audit(emp.id, "login", "admin password"); await flush().catch(() => {});
    return emp;
  };
  /* owner (super admin): e-mail + password; only a PBKDF2 hash is stored in config/ownerAuth */
  API.ownerSet = () => !!S.ownerAuth;
  API.setOwnerLogin = async function (email, pw) {
    if (!S.admin) throw new Error("Sign in as Admin first.");
    if (S.ownerAuth && !API.isOwner()) throw new Error("Only the owner can change the owner login.");
    email = String(email).trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid e-mail.");
    if (String(pw).length < 8) throw new Error("Password must be at least 8 characters.");
    if (sha256("owner:" + email) !== OWNER_SEED.eh) throw new Error("Only the registered owner e-mail can be the owner.");
    const salt = uid() + uid(), h = await ownerHash(salt, pw), o = { email, salt, iter: OWNER_ITER, check: sha256(h), at: Date.now() };
    await setDoc(ref("config/ownerAuth"), o); S.ownerAuth = o;
    if (API.isOwner()) await setDoc(ref(`adminSessions/${S.uid}`), { h, owner: true, at: Date.now() });
  };
  API.ownerLogin = async function (email, pw) {
    const a = S.ownerAuth || (typeof OWNER_SEED !== "undefined" ? OWNER_SEED : null); if (!a) throw new Error("The owner account is not created yet. Sign in once as Admin, open the Owner menu and tap Create owner account.");
    this._oTries = (this._oTries || 0) + 1; if (this._oTries > 5) throw new Error("Too many attempts. Reload the page and try again.");
    const h = await ownerHash(a.salt, pw, a.iter);
    if (!ownerEmailOk(a, email) || sha256(h) !== a.check) throw new Error("Wrong e-mail or password.");
    if (!S.ownerAuth) { await setDoc(ref("config/ownerAuth"), OWNER_SEED); S.ownerAuth = { ...OWNER_SEED }; }
    await setDoc(ref(`adminSessions/${S.uid}`), { h, owner: true, at: Date.now() });
    this._oTries = 0; S.admin = true;
    await adminSubs(); seedServer();
    const emp = { id: "__owner" };   // the owner is Geo Attendance (the provider), not an employee of any customer
    this.session = { id: emp.id, at: Date.now(), admin: true, owner: true }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
    S.empId = emp.id; LocalServer.audit(emp.id, "login", "owner"); await flush().catch(() => {});
    return emp;
  };
  /* ---------- customer companies ---------- */
  API.company = () => CO;
  API.resolveCo = async id => { const d = await getDoc(doc(fs, "attDir", dirKey(id))).catch(() => null); return d?.exists() ? d.data().co : "main"; };
  API.switchCo = async function (co) {
    if (!co || co === CO) return;
    [S.subs, S.adminSubs, S.empSubs].forEach(b => b.forEach(u => u())); S.subs = []; S.adminSubs = []; S.empSubs = [];
    S.sent.clear(); S.bindings = {}; S.contacts = {}; S.adminAuth = null; S.empId = null;
    CO = co; R = ["att", co]; if (!API.session?.owner) localStorage.setItem("cg-att-co", co);
    await loadPublic();
    if (S.admin && API.session?.owner) await adminSubs();
  };
  const isOwnerS = () => !!(S.admin && API.session?.owner);
  API.listCompanies = async function () {
    if (!isOwnerS()) throw new Error("Owner only.");
    const snap = await getDocs(collection(fs, "attCompanies"));
    return snap.docs.map(d => ({ ...d.data(), code: d.id }));
  };
  const pubCompany = c => ({ name: c.name, status: c.status, plan: c.plan, maxEmp: +c.maxEmp || 0, freeUsers: c.freeUsers != null ? +c.freeUsers : +c.maxEmp || 0, paidUsers: +c.paidUsers || 0, validTill: c.validTill || "", retainMonths: +c.retainMonths || 6, liveMax: +c.liveMax || 2 });
  API.saveCompany = async function (c, adminPw) {
    if (!isOwnerS()) throw new Error("Owner only.");
    const co = c.code; if (!/^[a-z0-9]{2,12}$/.test(co)) throw new Error("Company code: 2–12 small letters or digits.");
    await setDoc(doc(fs, "attCompanies", co), { ...clean(c), updatedAt: Date.now() });
    await setDoc(doc(fs, "att", co, "config", "company"), pubCompany(c));
    if (co === CO) D().company = pubCompany(c);
    const mob = String(c.adminMobile || "").replace(/\D/g, "").slice(-10);
    if (adminPw) {
      if (mob.length !== 10) throw new Error("Admin mobile must be 10 digits.");
      if (String(adminPw).length < 6) throw new Error("Admin password: at least 6 characters.");
      const salt = uid() + uid(), h = await API._hash(salt, adminPw);
      await setDoc(doc(fs, "att", co, "config", "adminAuth"), { user: mob, salt, check: sha256(h), at: Date.now() });
      if (co !== "main") {
        const id = (c.adminId || co.toUpperCase() + "-ADM");
        await setDoc(doc(fs, "att", co, "employees", id), { id, name: c.adminName || "Admin", role: "admin", status: "Active", dept: "Admin", designation: "Admin",
          mobileHash: sha256("cg-att:" + mob), mobileLast4: mob.slice(-4), acc_mobile: "1", createdAt: Date.now() }, { merge: true });
        await setDoc(doc(fs, "att", co, "contacts", id), { empId: id, mobile: mob });
        await setDoc(doc(fs, "attDir", dirKey(mob)), { co });
      }
    }
  };
  // Admin resets a phone: only then is the phone link deleted on the server
  const _reset = API.resetDevice;
  API.resetDevice = function (id) { S.dropBind.add(id); return _reset.apply(this, arguments); };
  const _logout = API.logout.bind(API);
  API.logout = function () {
    if (S.admin && S.uid) deleteDoc(ref(`adminSessions/${S.uid}`)).catch(() => {});
    S.admin = false; S.empId = null; S.empSubs.forEach(u => u()); S.adminSubs.forEach(u => u()); S.empSubs = []; S.adminSubs = []; evReset();
    _logout();
  };
  // admin pages need the admin password on this phone (a mobile OTP alone doesn't open them)
  const _route = route;
  window.route = function () {
    if (!S.ready) { cleanup.forEach(f => f()); cleanup = []; return viewLogin(); }
    if (location.hash.startsWith("#/admin") && API.me() && isAdminRole(API.me().role) && !S.admin) {
      cleanup.forEach(f => f()); cleanup = [];
      app.innerHTML = `<div class="narrow"><div class="card"><h1>Admin password</h1><p class="muted">Enter the admin password once on this phone to open the admin panel.</p>
        <form id="ap1"><label>Admin user name</label><input id="au1" autocomplete="username" required><label>Password</label><input id="ap1p" type="password" autocomplete="current-password" required><div id="am1"></div>
        <button class="btn red block" style="margin-top:12px">Open admin panel</button></form><p><a href="#/">Back to my attendance</a></p></div></div>`;
      $("#ap1").onsubmit = async e => { e.preventDefault(); try { await API.adminLogin($("#au1").value, $("#ap1p").value); route(); } catch (err) { $("#am1").innerHTML = `<div class="err">${esc(err.message)}</div>`; } };
      return;
    }
    return _route();
  };
  removeEventListener("hashchange", _route); addEventListener("hashchange", () => window.route());

  // punches must reach the server before the screen says "done"
  const _punch = API.punch;
  /* D10 (10 Dec 2026), rewritten 29 Dec 2026: every punch is kept on this phone (localStorage) from the moment it is
     made until the SERVER confirms it – not only when there is no internet. It is sent again by itself (app open, or
     the next time it is opened) and is shown on the home screen meanwhile. A punch sent late is marked "offline" and the
     server stores its arrival time; the server accepts it up to 12 hours late.
     Before: it was kept only after 12 s without an answer, so closing the app in those seconds lost the punch; and the
     second retry took a punch off the list although the server had not confirmed it. */
  const QK = "cg-punchq";
  const qGet = () => { try { return JSON.parse(localStorage.getItem(QK) || "[]"); } catch (e) { return []; } };
  const qSet = q => {
    if (!q.length) return localStorage.removeItem(QK);
    try { localStorage.setItem(QK, JSON.stringify(q)); }
    catch (e) { try { localStorage.setItem(QK, JSON.stringify(q.map(x => ({ ...x, photo: null })))); } catch (_) { console.warn("punch list not saved", e.message); } }   // phone storage full: keep the punch without its photo
  };
  const queuePunch = ev => qSet([...qGet().filter(x => x.id !== ev.id), clean(ev)]);
  const evPath = id => `attEvents/${id}`, wait = ms => new Promise(r => setTimeout(r, ms));
  function unqueue(id) { const q = qGet(); if (!q.some(x => x.id === id)) return; qSet(q.filter(x => x.id !== id)); S.held.delete(id); if (S.shownQ.delete(id)) redrawSoon(); }
  window.punchPending = id => S.shownQ.has(id) && qGet().some(x => x.id === id);
  // waiting punches of this user are put back in memory, so the home screen shows them at once
  function showQueued() {
    const db = D(); let n = 0;
    for (const ev of qGet()) {
      if (ev.empId !== S.empId || db.events.some(x => x.id === ev.id)) continue;
      const x = clean(ev); if (Date.now() - x.ts > 120000) x.offline = true;
      if (!S.evReady) S.held.add(x.id);   // not sent before we know what the server already has
      S.shownQ.add(x.id); db.events.push(x); n++;
    }
    if (n) { db.events.sort((a, b) => a.ts - b.ts); redrawSoon(); }
  }
  // punches found on the server leave the waiting list
  function confirmFrom(snap) {
    if (snap.metadata.fromCache) return; const q = new Set(qGet().map(x => x.id)); if (!q.size) return;
    snap.docs.forEach(d => { if (q.has(d.id) && !d.metadata.hasPendingWrites) unqueue(d.id); });
  }
  const refusedErr = e => /permission-denied|invalid-argument|failed-precondition|not-found|out-of-range/.test(String(e?.code || ""));
  // the server's own answer for one punch: "ok", "slow" (no answer yet) or the error
  async function serverSays(id, ms) {
    const end = Date.now() + ms;
    while (Date.now() < end) { const j = S.evJobs.get(evPath(id)); if (j) return Promise.race([j.p, wait(Math.max(0, end - Date.now())).then(() => "slow")]); await wait(100); }
    return "slow";
  }
  let qBusy = false;
  async function sendQueued() {
    if (qBusy || !S.ready || !S.empId || !S.evReady || navigator.onLine === false) return;
    const mine = qGet().filter(e => e.empId === S.empId && Date.now() - e.ts > 15000); if (!mine.length) return;   // a punch made just now is handled by API.punch
    qBusy = true;
    try {
      showQueued();
      for (const ev of mine) {
        const path = evPath(ev.id), cur = D().events.find(x => x.id === ev.id), j = S.evJobs.get(path); if (!cur) continue;
        S.shownQ.add(ev.id);
        if (Date.now() - ev.ts > 240000 && !cur.offline) cur.offline = true;   // older than the server's 5 minutes: goes as a late punch
        if (j?.done) S.evJobs.delete(path);
      }
      flush().catch(() => {});
      for (const ev of mine) {
        const r = await serverSays(ev.id, 15000);
        if (r === "ok" || r === "slow" || !refusedErr(r)) continue;   // confirmed (already off the list), or tried again in a minute
        // refused: is it because the server already has it?
        let have = null; try { const d = await getDoc(ref(evPath(ev.id))); if (d.metadata.fromCache || d.metadata.hasPendingWrites) continue; have = d.exists() ? d.data() : null; } catch (e) { if (e.code !== "permission-denied") continue; }
        const k = D().events.findIndex(x => x.id === ev.id);
        if (have) { if (k >= 0) D().events[k] = have; S.sent.set(evPath(ev.id), stable(have)); unqueue(ev.id); continue; }
        if (!ev.offline && !D().events[k]?.offline) continue;   // refused only because it came late: the next round sends it as a late punch
        if (k >= 0) D().events.splice(k, 1);
        try { localStorage.setItem("cg-punchlost", JSON.stringify([...punchLost(), { empId: ev.empId, kind: ev.kind, ts: ev.ts }].slice(-6))); } catch (e) {}
        API.db.notes.push({ id: uid(), kind: "PUNCH_FAIL", empId: ev.empId, ts: Date.now(), read: false, text: `${API.me()?.name || ev.empId}: ${ev.kind === "IN" ? "check-in" : "check-out"} of ${tm(ev.ts)} reached the server late and was refused` });
        unqueue(ev.id); flush().catch(() => {});
      }
      redrawSoon();
    } finally { qBusy = false; }
  }
  const punchLost = () => { try { return JSON.parse(localStorage.getItem("cg-punchlost") || "[]"); } catch (e) { return []; } };
  window.punchLostToday = empId => punchLost().filter(x => x.empId === empId && dayKey(x.ts) === dayKey(Date.now()));
  addEventListener("online", () => setTimeout(sendQueued, 1500));
  setInterval(sendQueued, 60000);
  window.sendQueuedPunches = sendQueued;

  /* Attendance must be loaded from the server before the home screen may say "not checked in" (29 Dec 2026).
     Before: CHECK IN was shown while the records were still coming, so people who had checked in saw CHECK IN again. */
  window.attLoading = () => S.ready && !S.evReady && !qGet().some(e => e.empId === S.empId && e.day === dayKey(Date.now()));
  window.attLoadSlow = () => !!S.evSince && Date.now() - S.evSince > 20000;
  window.attHistoryLoading = () => S.ready && !S.histReady;
  window.attReload = () => { if (S.empId && !S.evReady) loadRecent(S.empId); };

  API.punch = async function (type, o) {
    if (type === "IN" && window.attLoading() && !window._punchForce) throw new Error("Your attendance is still loading. Wait a few seconds and try again.");
    const ev = await _punch.call(API, type, o);
    queuePunch(ev);   // on this phone until the server confirms
    const kept = () => { S.shownQ.add(ev.id); return Object.assign(ev, { queued: true }); };
    if (navigator.onLine === false) { flush().catch(() => {}); return kept(); }
    flush().catch(() => {});
    const e = await serverSays(ev.id, 12000);
    if (e === "ok") { unqueue(ev.id); return ev; }
    if (e === "slow" || !refusedErr(e)) return kept();   // no answer from the server: kept and sent again later
    unqueue(ev.id);
    D().events = D().events.filter(x => x.id !== ev.id);
    // record why a punch failed, so Admin can see it (Alerts) – phone clock, GPS, distance
    try {
      let skew = null; try { const r = await fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store" }); skew = Math.round((Date.now() - new Date(r.headers.get("date")).getTime()) / 1000); } catch (_) {}
      const me = API.me(), f = o?.fix || {};
      API.db.notes.push({ id: uid(), kind: "PUNCH_FAIL", empId: me?.id, ts: Date.now(), read: false,
        text: `${me?.name}: ${type === "IN" ? "check-in" : "check-out"} refused by server – GPS ±${Math.round(f.accuracy || 0)} m, ${ev.dist ?? "?"} m from site, fix ${Math.round((Date.now() - (f.ts || Date.now())) / 1000)} s old${skew != null ? `, phone clock ${skew > 0 ? "+" : ""}${skew} s` : ""} (${String(e.message).slice(0, 60)})` });
      flush().catch(() => {});
      if (skew != null && Math.abs(skew) > 100) throw new Error(`Your phone's clock is wrong by ${Math.round(Math.abs(skew) / 60)} min. Turn on Settings → Date & time → "Set automatically", then try again.`);
    } catch (x) { if (/clock/.test(x.message)) throw x; }
    throw new Error("The server refused this attendance (outside the site radius, poor GPS, or this phone is not the registered one).");
  };

  /* ---------- boot ---------- */
  onAuthStateChanged(auth, async u => {
    if (!u) { signInAnonymously(auth).catch(e => { app.innerHTML = `<div class="narrow"><div class="card"><h1>Server not reachable</h1><div class="err">${esc(e.message)}</div><p class="muted">Turn on Anonymous sign-in in the Firebase console, or open the page with ?cloud=0 for the offline demo.</p></div></div>`; }); return; }
    if (S.uid === u.uid && S.ready) return;
    S.uid = u.uid;
    await loadPublic();
    S.ready = true; window.cloudReady = true;
    const sess = API.session;
    if (sess?.owner && sess.id !== "__owner") { sess.id = "__owner"; sessionStorage.setItem(KEY + "-s", JSON.stringify(sess)); if (localStorage.getItem(KEY + "-s")) localStorage.setItem(KEY + "-s", JSON.stringify(sess)); }
    const me = sess && (D().employees.find(e => e.id === sess.id) || (sess.owner ? { id: "__owner" } : null));
    if (me) {
      S.empId = me.id;
      const adm = await getDoc(ref(`adminSessions/${u.uid}`)).catch(() => null);
      if (adm?.exists()) { S.admin = true; if (!adm.data().owner && API.session) API.session.owner = false; await adminSubs(); seedServer(); importSoon(null); flush().catch(() => {}); }
      else if (S.bindings[me.id]?.uid === u.uid || (S.bindings[me.id]?.uids || []).includes(u.uid)) { await empSubs(me.id); importSoon(me.id); }
      else { API.session = null; sessionStorage.removeItem(KEY + "-s"); S.empId = null; }
    }
    if (typeof syncTeamTab === "function") syncTeamTab();
    route();
  });
  route();
}

