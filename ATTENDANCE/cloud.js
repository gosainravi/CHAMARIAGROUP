/* Chamaria Group – Geo attendance: Firebase backend (project chamariagroup-hrms, free Spark plan).
   Google sign-in. All data lives under Firestore att/main/<collection>/<doc>, so it never touches HRMS collections.
   The app keeps working on its in-memory cache (API.db): this file loads the cache from Firestore,
   keeps it live with listeners, and writes every change back when LocalServer.save() runs.
   Security comes from firestore.rules (geo-fence, own-data only, append-only punches), not from this file.
   Add ?demo=1 to the URL to use the old browser-only demo instead. */
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import { getFirestore, collection, doc, setDoc, deleteDoc, getDoc, onSnapshot, query, where, writeBatch } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

const DEMO = !new URLSearchParams(location.search).has("cloud");   // off for now: ?cloud=1 turns Firebase on
if (!DEMO) start();

function start() {
  const fb = initializeApp({
    apiKey: "AIzaSyC0kX55vgd_-rF3MYnr3IsfsPUlft2d2fQ", authDomain: "chamariagroup-hrms.firebaseapp.com", projectId: "chamariagroup-hrms",
    storageBucket: "chamariagroup-hrms.firebasestorage.app", messagingSenderId: "413213870536", appId: "1:413213870536:web:f05b25369befe2b23998fd"
  }, "attendance");
  const auth = getAuth(fb), fs = getFirestore(fb);
  const P = (...p) => ["att", "main", ...p];
  const RECORDS = ["employees", "offices", "events", "samples", "notes", "devices", "syncLogs", "audit", "leaves"]; // one doc per item
  const KEYED = { holidays: "date", leaveTypes: "code" };                                                      // one doc per item, other key
  const DEMO_DB = LocalServer.db;                // defaults built by core/console/features (settings, shifts, holidays…)
  const state = { user: null, emp: null, err: "", ready: false, subs: [], sent: new Map(), pending: Promise.resolve(), failed: null };

  /* ---------- cache <-> docs ---------- */
  const keyOf = (coll, it) => String(KEYED[coll] ? it[KEYED[coll]] : (it.id || (it._k ||= uid())));
  const clean = o => JSON.parse(JSON.stringify(o));     // drop undefined, keep it Firestore-safe
  function docsOf(db) {                                   // path -> plain object, for everything in the cache
    const out = new Map();
    for (const [k, v] of Object.entries(db)) {
      if (Array.isArray(v)) v.forEach(it => out.set(`${k}/${keyOf(k, it)}`, it));
      else if (v && typeof v === "object") out.set(`config/${k}`, v);
    }
    // login lookup: users/<gmail> -> {empId, role}; only active employees with a Gmail ID
    (db.employees || []).forEach(e => { const m = (e.email || "").trim().toLowerCase(); if (m && e.status === "Active") out.set(`users/${m}`, { empId: e.id, role: e.role || "employee" }); });
    return out;
  }
  function flush() {
    if (!state.ready) return state.pending;
    const now = docsOf(LocalServer.db), jobs = [];
    for (const [path, obj] of now) {
      const j = JSON.stringify(obj);
      if (state.sent.get(path) === j) continue;
      state.sent.set(path, j);
      jobs.push(setDoc(doc(fs, ...P(...path.split("/"))), clean(obj)).catch(e => { state.sent.delete(path); throw Object.assign(e, { path }); }));
    }
    for (const path of [...state.sent.keys()]) if (!now.has(path)) {
      state.sent.delete(path);
      if (/^(events|samples|audit)\//.test(path)) continue;  // records are append-only; trimming the cache never deletes them
      jobs.push(deleteDoc(doc(fs, ...P(...path.split("/")))).catch(e => { throw Object.assign(e, { path }); }));
    }
    const p = Promise.allSettled(jobs).then(rs => { const bad = rs.find(r => r.status === "rejected"); if (bad) { console.warn("Firestore write refused", bad.reason.path, bad.reason.message); throw bad.reason; } });
    state.pending = p.catch(() => {});
    return p;
  }
  LocalServer.save = () => { flush().catch(() => {}); };

  /* ---------- live listeners ---------- */
  let redrawT = 0;
  function redrawSoon() {
    clearTimeout(redrawT);
    redrawT = setTimeout(() => {
      const a = document.activeElement;
      if (document.querySelector(".modal, .cam") || (a && /INPUT|SELECT|TEXTAREA/.test(a.tagName))) return redrawSoon();
      if (state.ready) route();
    }, 1200);
  }
  function apply(coll, snap) {
    const db = LocalServer.db;
    if (coll === "config") {
      snap.docChanges().forEach(c => { const k = c.doc.id; if (c.type === "removed") return; db[k] = c.doc.data(); state.sent.set(`config/${k}`, JSON.stringify(db[k])); });
    } else {
      const arr = db[coll] ||= [];
      snap.docChanges().forEach(c => {
        const d = c.doc.data(), i = arr.findIndex(x => keyOf(coll, x) === c.doc.id);
        if (c.type === "removed") { if (i >= 0) arr.splice(i, 1); state.sent.delete(`${coll}/${c.doc.id}`); return; }
        if (!KEYED[coll] && !d.id) d._k = c.doc.id;
        if (i >= 0) arr[i] = d; else arr.push(d);
        state.sent.set(`${coll}/${c.doc.id}`, JSON.stringify(d));
      });
      if (coll === "events" || coll === "samples" || coll === "audit") arr.sort((a, b) => a.ts - b.ts);
    }
    if (coll === "employees" && state.emp) state.emp = db.employees.find(e => e.id === state.emp.id) || state.emp;
    redrawSoon();
  }
  function listen(coll, q) {
    return new Promise(res => {
      let first = true;
      state.subs.push(onSnapshot(q, s => { apply(coll, s); if (first) { first = false; res(); } }, e => { console.warn("listen", coll, e.message); if (first) { first = false; res(); } }));
    });
  }
  const C = name => collection(fs, ...P(name));

  async function loadFor(emp) {
    const admin = isAdminRole(emp.role), id = emp.id;
    // empty cache with the app's default config, then fill it from the server
    const db = {};
    for (const [k, v] of Object.entries(DEMO_DB)) db[k] = RECORDS.includes(k) ? [] : clean(v);
    db.offices = []; db.holidays = []; db.leaveTypes = db.leaveTypes || [];
    LocalServer.db = db; state.sent.clear();
    const waits = [listen("config", C("config")), listen("offices", C("offices")), listen("holidays", C("holidays")), listen("leaveTypes", C("leaveTypes"))];
    if (admin) for (const c of RECORDS.filter(c => c !== "offices")) waits.push(listen(c, C(c)));
    else {
      waits.push(listen("employees", query(C("employees"), where("email", "==", emp.email))));
      waits.push(listen("employees", query(C("employees"), where("manager", "==", id))));
      for (const c of ["events", "samples", "leaves"]) waits.push(listen(c, query(C(c), where("empId", "==", id))));
      if (emp.role === "manager") {
        // a manager also sees the team's punches and leaves
        const team = (await getTeam(id)).slice(0, 30);
        if (team.length) for (const c of ["events", "leaves"]) waits.push(listen(c, query(C(c), where("empId", "in", team))));
      }
    }
    await Promise.all(waits);
    if (!db.holidays.length) db.holidays = clean(DEMO_DB.holidays || []);   // first run: default holiday list
    if (!db.leaveTypes.length) db.leaveTypes = clean(DEMO_DB.leaveTypes || []);
    for (const k of ["settings", "roster", "remarks", "ot"]) if (!db[k] && DEMO_DB[k]) db[k] = clean(DEMO_DB[k]);
    if (!db.shifts) db.shifts = clean(DEMO_DB.shifts || []);
    // a non-admin only reads the config: mark it as already on the server so their phone never tries to write it
    if (!admin) for (const [p, o] of docsOf(db)) if (!/^(employees|events|samples|leaves|notes|audit)\//.test(p)) state.sent.set(p, JSON.stringify(o));
    state.ready = true;
    if (admin) flush().catch(() => {});      // admin's first sign-in writes the default settings/holidays
  }
  function getTeam(id) {
    return new Promise(res => { const u = onSnapshot(query(C("employees"), where("manager", "==", id)), s => { u(); res(s.docs.map(d => d.id)); }, () => res([])); });
  }

  /* ---------- sign-in ---------- */
  API.init = () => {};
  API.me = function () { const e = state.emp && state.ready && LocalServer.db.employees.find(x => x.id === state.emp.id); return e && (!e.device || e.device === deviceId()) && e.status === "Active" ? e : null; };
  API.logout = function () { state.subs.forEach(u => u()); state.subs = []; state.ready = false; state.emp = null; signOut(auth); };
  API.requestOtp = API.verifyOtp = () => { throw new Error("Sign in with your Google (Gmail) account."); };

  window.viewLogin = function () {
    const u = state.user;
    app.innerHTML = `<div class="narrow"><div class="card"><h1>Sign in</h1>
      <p class="muted">Only registered Chamaria Group employees can mark attendance. Use the Gmail ID that HR has saved on your employee record.</p>
      <div id="msg">${state.err ? `<div class="err">${esc(state.err)}</div>` : u && !state.ready ? `<div class="okm">Loading…</div>` : ""}</div>
      ${u ? `<p class="muted">Signed in as <b>${esc(u.email)}</b></p><button class="btn ghost block" id="out">Use a different Google account</button>` : `<button class="btn red block" id="g">Sign in with Google</button>`}
      <div id="boot"></div></div></div>`;
    $("#g")?.addEventListener("click", async () => {
      state.err = ""; const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: "select_account" });
      try { await signInWithPopup(auth, p); }
      catch (e) { if (/popup-blocked|operation-not-supported/.test(e.code)) return signInWithRedirect(auth, p); $("#msg").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    });
    $("#out")?.addEventListener("click", () => { state.err = ""; API.logout(); });
    if (state.offerBoot) bootOffer();
  };

  /* First ever sign-in, before any admin exists: that person can set the portal up and becomes Admin. */
  function bootOffer() {
    $("#boot").innerHTML = `<div class="note" style="margin-top:14px"><b>No admin is set up yet.</b> You can set up the attendance portal now. You become its Admin, then you add employees with their Gmail IDs.</div><button class="btn red block" id="bootGo">Set up the portal as Admin</button>`;
    $("#bootGo").onclick = async () => {
      const u = state.user, mail = u.email.toLowerCase();
      try {
        const b = writeBatch(fs);
        b.set(doc(fs, ...P("users", mail)), { empId: "CG001", role: "admin" });
        b.set(doc(fs, ...P("config", "bootstrap")), { by: mail, at: Date.now() });
        await b.commit();
        const ho = DEMO_DB.offices.find(o => o.id === "HO") || DEMO_DB.offices[0];
        await setDoc(doc(fs, ...P("offices", ho.id)), clean({ ...ho, cosLat: Math.cos(ho.lat * Math.PI / 180) }));
        await setDoc(doc(fs, ...P("employees", "CG001")), { id: "CG001", name: u.displayName || "Admin", mobile: "", email: mail, dept: "", designation: "Admin", manager: "", office: ho.id, status: "Active", role: "admin", bioId: "" });
        state.offerBoot = false; signedIn(u);
      } catch (e) { $("#boot").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    };
  }

  async function signedIn(u) {
    state.err = ""; const mail = u.email.toLowerCase();
    let link;
    try { link = await getDoc(doc(fs, ...P("users", mail))); }
    catch (e) { state.err = "Could not reach the attendance server: " + e.message; return route(); }
    if (!link.exists()) {
      const boot = await getDoc(doc(fs, ...P("config", "bootstrap"))).catch(() => null);
      state.offerBoot = boot && !boot.exists();
      state.err = state.offerBoot ? "" : `${u.email} is not registered. Ask HR/Admin to add this Gmail ID to your employee record.`;
      return route();
    }
    const empSnap = await getDoc(doc(fs, ...P("employees", link.data().empId))).catch(() => null);
    const emp = empSnap?.exists() ? empSnap.data() : null;
    if (!emp || emp.status !== "Active") { state.err = "Your account is deactivated. Contact Admin."; return route(); }
    if (emp.accessExpiry && dayKey(Date.now()) > emp.accessExpiry) { state.err = "Your access expired on " + fmtDay(emp.accessExpiry) + ". Contact Admin."; return route(); }
    state.emp = emp;
    await loadFor(emp);
    const me = LocalServer.db.employees.find(x => x.id === emp.id) || emp;
    // one phone per employee: link on first sign-in, refuse any other phone until Admin resets it
    const dev = deviceId();
    if (me.device && me.device !== dev) {
      LocalServer.audit(me.id, "login-blocked", "other phone"); LocalServer.notify("SPOOF", me.id, `${me.name}: sign-in attempt from a different phone was blocked`); await flush().catch(() => {});
      API.logout(); state.err = "This account is linked to another phone. Only the registered phone can sign in. Ask Admin to reset your phone if you changed it.";
      return route();
    }
    if (!me.device) { me.device = dev; me.deviceInfo = navigator.userAgent.slice(0, 160); me.deviceAt = Date.now(); LocalServer.audit(me.id, "device-bound", me.deviceInfo); }
    LocalServer.audit(me.id, "login", "Google"); await flush().catch(() => {});
    if (typeof syncTeamTab === "function") syncTeamTab();
    route();
  }
  onAuthStateChanged(auth, u => {
    state.user = u;
    if (u) { route(); signedIn(u); }
    else { state.subs.forEach(f => f()); state.subs = []; state.ready = false; state.emp = null; route(); }
  });

  /* ---------- writes that must reach the server before the screen says "done" ---------- */
  const _punch = API.punch.bind(API);
  API.punch = async function (type, o) {
    const ev = _punch(type, o);
    try { await flush(); }
    catch (e) {
      LocalServer.db.events = LocalServer.db.events.filter(x => x !== ev);
      throw new Error(/permission/i.test(e.message) ? "The server refused this punch (outside the office radius, or not allowed). Attendance not marked." : "Could not reach the server, attendance not marked: " + e.message);
    }
    return ev;
  };
  // offices carry cos(latitude) so the security rules can check the radius without trigonometry
  const _office = API.saveOffice.bind(API);
  API.saveOffice = function (o) { o.cosLat = Math.cos(o.lat * Math.PI / 180); return _office(o); };
  // Gmail IDs are matched in lower case
  const _emp = API.saveEmployee.bind(API);
  API.saveEmployee = function (e, isNew) { if (e.email) e.email = String(e.email).trim().toLowerCase(); return _emp(e, isNew); };

  document.documentElement.classList.add("cloud");
  route();
}
