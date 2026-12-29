/* Chamaria Group – Geo-fence attendance: core logic + data layer.
 *
 * Everything the UI calls goes through `API`. Today API is backed by LocalServer, which
 * keeps data in this browser (demo mode) but runs the SAME validation a real server must run
 * (validatePunch). For production, swap LocalServer for the HTTP/Firebase backend described
 * in README.md — the UI does not change. The client never decides whether a punch is valid;
 * it only shows a preview of what the server will decide.
 */
"use strict";

const CFG = {
  maxAccuracyM: 50,          // reject fixes whose reported accuracy is worse than this
  maxFixAgeMs: 60000,        // reject stale fixes
  maxSpeedMps: 70,           // jump faster than ~250 km/h between fixes = suspicious
  gapMs: 5 * 60 * 1000,      // no location for 5 min = tracking gap
  tripMoveM: 50,              // live tracking: store a trail point only after moving this far
  sampleEveryMs: 60 * 1000,  // store a location sample at most once a minute (plus on every transition)
  lateGraceMin: 10, earlyGraceMin: 10,
  faceMaxDistance: 0.5      // face descriptor distance: lower = stricter (0.6 is the library default)
};

/* ---------- Roles: admin = everything, hr = admin pages, manager = own team, employee = self ---------- */
const ROLES = [["admin", "Admin"], ["hr", "HR"], ["manager", "Manager"], ["employee", "Employee"]];
const isAdminRole = r => r === "admin" || r === "hr";
const roleName = r => (ROLES.find(x => x[0] === r) || [r, r])[1];

/* ---------- Geometry ---------- */
/* Site fence: circle (radius, the original) or rectangle (shape "rect": width x length in m, rotation, extra margin) */
function rectDims(o) { const pad = +o.rectPad || 0, th = (+o.rectAngle || 0) * Math.PI / 180; return { hw: (+o.rectW || 0) / 2 + pad, hh: (+o.rectL || 0) / 2 + pad, ca: Math.cos(th), sa: Math.sin(th) }; }
function inFence(fix, o) {
  if (!fix || !o) return false;
  if (o.shape === "quad") return inQuadXY(quadXY(o), (fix.lng - o.lng) * Math.cos(o.lat * Math.PI / 180) * 111320, (fix.lat - o.lat) * 110540);
  if (o.shape !== "rect") return distanceM(fix, o) <= o.radius;
  const R = rectDims(o), dx = (fix.lng - o.lng) * Math.cos(o.lat * Math.PI / 180) * 111320, dy = (fix.lat - o.lat) * 110540;
  return Math.abs(dx * R.ca + dy * R.sa) <= R.hw && Math.abs(dy * R.ca - dx * R.sa) <= R.hh;
}
function rectCorners(o) {
  const R = rectDims(o), k = Math.cos(o.lat * Math.PI / 180) * 111320;
  return [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([a, b]) => { const u = a * R.hw, v = b * R.hh; return [o.lat + (u * R.sa + v * R.ca) / 110540, o.lng + (u * R.ca - v * R.sa) / k]; });
}
/* 4-corner boundary (shape "quad"): quad = [{lat,lng} x4], rectPad = extra metres around it */
function qPts(o) { return Array.isArray(o.quad) && o.quad.length === 4 ? o.quad.map(p => Array.isArray(p) ? [+p[0], +p[1]] : [+p.lat, +p.lng]) : []; }
function quadCentre(Q) { return [Q.reduce((a, p) => a + p[0], 0) / Q.length, Q.reduce((a, p) => a + p[1], 0) / Q.length]; }
function sortQuad(Q) { const c = quadCentre(Q), k = Math.cos(c[0] * Math.PI / 180); return [...Q].sort((p, q) => Math.atan2(p[0] - c[0], (p[1] - c[1]) * k) - Math.atan2(q[0] - c[0], (q[1] - c[1]) * k)); }
function quadLocal(Q, lat0, lng0) { const k = Math.cos(lat0 * Math.PI / 180) * 111320; return Q.map(p => [(p[1] - lng0) * k, (p[0] - lat0) * 110540]); }
function quadConvex(Q) {
  if (Q.length !== 4) return false; const c = quadCentre(Q), X = quadLocal(Q, c[0], c[1]);
  return X.every((p, i) => { const q = X[(i + 1) % 4], r = X[(i + 2) % 4]; return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 0; });
}
function quadXY(o) {   // corners in metres around the site centre, counter-clockwise, pushed out by the extra margin
  const X = quadLocal(sortQuad(qPts(o)), o.lat, o.lng), pad = +o.rectPad || 0; if (!pad) return X;
  const nrm = (p, q) => { const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1; return [dy / L, -dx / L]; };
  return X.map((p, i) => { const n1 = nrm(X[(i + 3) % 4], p), n2 = nrm(p, X[(i + 1) % 4]), d = 1 + n1[0] * n2[0] + n1[1] * n2[1]; return [p[0] + pad * (n1[0] + n2[0]) / d, p[1] + pad * (n1[1] + n2[1]) / d]; });
}
function quadOuter(o) { const k = Math.cos(o.lat * Math.PI / 180) * 111320; return quadXY(o).map(([x, y]) => [o.lat + y / 110540, o.lng + x / k]); }
function inQuadXY(V, x, y) { return V.every((p, i) => { const q = V[(i + 1) % 4]; return (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]) >= 0; }); }
function awayText(s) { return (s.awayList || []).map(([a, b, why]) => `${tm(a)} → ${b ? tm(b) : "still out"} (${dur((b || Date.now()) - a)}, ${why})`).join("; "); }
/* per-user exception set by Admin: check in / check out from anywhere (time and location are still recorded) */
function anyWhere(e) { return e?.anywhere === "1"; }
/* live tracking (per user, set by Admin): the location trail is shown on a map and kept for the company's chosen days.
   Owner sells the package: 2 days included; 7 / 15 / 30 / 60 days when purchased. */
const LIVE_PACKS = [2, 7, 15, 30, 60];
function isLive(e) { return e?.liveTrack === "1"; }
function liveMax() { const v = +(API.db.company?.liveMax); return LIVE_PACKS.includes(v) ? v : 2; }
function liveDays() { const v = +(API.db.settings?.liveDays) || 2; return Math.min(v, liveMax()); }
function fenceText(o) { if (o.shape === "quad") return `4-corner boundary${+o.rectPad ? ` +${+o.rectPad} m` : ""}`; return o.shape === "rect" ? `boundary ${+o.rectW || 0}x${+o.rectL || 0} m${+o.rectPad ? ` +${+o.rectPad} m` : ""}` : `radius ${o.radius} m`; }
function distanceM(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/* ---------- Spoof heuristics (flags, not proof) ---------- */
function spoofFlags(fix, prev) {
  const f = [];
  if (!(fix.accuracy > 0)) f.push("Accuracy reported as zero");
  const dec = v => (String(v).split(".")[1] || "").length;
  if (dec(fix.lat) <= 3 && dec(fix.lng) <= 3) f.push("Suspiciously round coordinates");
  if (prev && fix.ts > prev.ts) {
    // compare only precise readings, and allow for each reading's own error margin:
    // a rough tower/Wi-Fi fix (±1–3 km in rural areas) followed by the real GPS fix is not a "jump"
    const precise = prev.accuracy > 0 && prev.accuracy <= 100 && fix.accuracy <= 100;
    const v = precise ? Math.max(0, distanceM(prev, fix) - prev.accuracy - fix.accuracy) / ((fix.ts - prev.ts) / 1000) : 0;
    if (v > CFG.maxSpeedMps) f.push(`Impossible jump (${Math.round(v * 3.6)} km/h)`);
    if (prev.lat === fix.lat && prev.lng === fix.lng && prev.accuracy === fix.accuracy && fix.ts - prev.ts > 120000)
      f.push("Location frozen (identical readings)");
  }
  return f;
}

/* overnight check-out (10 Dec 2026): a check-in with no check-out can be closed after midnight –
   until 06:00 next morning (night shift: shift end + 3 h). That check-out belongs to the check-in's day,
   so 9 Dec 10:00 AM → 10 Dec 1:00 AM is 15 h on 9 Dec. After the cut-off the next punch is a new day's check-in. */
function overnightDay(emp, lp, now = Date.now()) {
  if (!emp || !lp || lp.type !== "IN") return null;
  const y = new Date(dayKey(now) + "T12:00"); y.setDate(y.getDate() - 1);
  if (lp.day !== dayKey(y.getTime())) return null;
  const sh = typeof shiftFor === "function" ? shiftFor(emp, lp.day) : null;
  const night = sh && sh !== "OFF" && toMin(sh.end) <= toMin(sh.start);
  const cut = night ? Math.min(toMin(sh.end) + 180, 720) : 360, n = new Date(now);
  return n.getHours() * 60 + n.getMinutes() < cut ? lp.day : null;
}
// the day whose check-in is still open (today's, or yesterday's before the cut-off), else null
function openDay(emp, now = Date.now()) {
  const lp = emp && API.lastPunch(emp.id); if (!lp || lp.type !== "IN") return null;
  return lp.day === dayKey(now) ? lp.day : overnightDay(emp, lp, now);
}

/* ---------- The server-side rule set (must run on the server in production) ---------- */
function validatePunch({ emp, office, fix, prevFix, type, lastPunch, inToday, photo, now, newDay, method }) {
  if (!emp || emp.status !== "Active") return { ok: false, reason: "Employee account is not active." };
  if (!office || !office.active) return { ok: false, reason: "No active office is assigned to you." };
  if (!fix || typeof fix.lat !== "number") return { ok: false, reason: "Location could not be verified." };
  if (now - fix.ts > CFG.maxFixAgeMs) return { ok: false, reason: "Location reading is too old. Wait for a fresh GPS fix." };
  if (!(fix.accuracy > 0) || fix.accuracy > CFG.maxAccuracyM)
    return { ok: false, reason: `GPS accuracy is too poor (±${Math.round(fix.accuracy || 0)} m, need ±${CFG.maxAccuracyM} m or better). Move near a window or step outside the building lobby and try again.` };
  const dist = distanceM(fix, office);
  if (!anyWhere(emp) && !inFence(fix, office))
    return { ok: false, dist, reason: `You are ${office.shape === "rect" || office.shape === "quad" ? "outside the boundary of" : Math.round(dist) + " m from"} ${office.name}. You must be physically present inside the authorized office premises to mark attendance.` };
  const flags = spoofFlags(fix, prevFix);
  if (flags.some(x => x.startsWith("Impossible"))) return { ok: false, dist, flags, reason: "Location looks spoofed and was rejected: " + flags.join("; ") };
  // fingerprint punch (11 Dec 2026): the phone's fingerprint replaces the photo; a photo is kept only if the camera had one
  if (emp?.noCam !== "1" && method !== "fp" && (!photo || !/^data:image\/jpeg;base64,/.test(photo) || photo.length < 4000)) return { ok: false, dist, reason: "A live camera photo is required." };
  // IN and OUT alternate; any number of pairs per day. Day = first check-in to last check-out.
  // newDay (10 Dec 2026): forgot to check out yesterday and came in before the cut-off (06:00) – a fresh check-in
  // for today is allowed; yesterday stays without check-out ("check-out missing" → A, can be regularised)
  const isIn = !!lastPunch && lastPunch.type === "IN" && (lastPunch.day === dayKey(now) || (!newDay && !!overnightDay(emp, lastPunch, now)));
  if (type === "IN" && isIn) return { ok: false, dist, reason: "You are already checked in. Check out first." };
  if (type === "OUT" && !isIn) return { ok: false, dist, reason: inToday ? "You are already checked out. Check in again first." : "You can't check out without checking in today." };
  if (lastPunch && now - lastPunch.ts < 2000) return { ok: false, dist, reason: "Duplicate punch blocked — wait 2 seconds." };
  return { ok: true, dist, flags };
}

/* ---------- Day summary from the event stream ---------- */
// events: [{kind:"IN"|"OUT"|"EXIT"|"ENTRY"|"GAP_START"|"GAP_END", ts}]
/* phone login: multiple phones unless Admin set this user to one phone (company default: multiple) */
function multiPhone(e) { return !!e && (e.acc_single === "0" || (e.acc_single !== "1" && API?.db?.settings?.multiPhone !== false)); }
function summarise(events, untilTs) {
  const ev = [...events].sort((a, b) => a.ts - b.ts);
  const ins = ev.filter(e => e.kind === "IN"), outs = ev.filter(e => e.kind === "OUT");
  const s = { firstIn: ins[0]?.ts || null, lastOut: null, inside: 0, outside: 0, unknown: 0, gpsOff: 0, gpsOffList: [], exits: 0, exitTimes: [], entryTimes: [], gaps: 0, flags: 0 };
  s.worked = 0; let openIn = null;
  for (const e of ev) { if (e.kind === "IN" && openIn == null) openIn = e.ts; else if (e.kind === "OUT" && openIn != null) { s.worked += e.ts - openIn; openIn = null; } }
  if (openIn != null && untilTs) s.worked += untilTs - openIn;
  s.pairs = ins.length; s.outDuty = 0; s.outList = []; let lastO = null;
  for (const e of ev) { if (e.kind === "OUT") lastO = e.ts; else if (e.kind === "IN" && lastO != null) { s.outDuty += e.ts - lastO; s.outList.push([lastO, e.ts]); lastO = null; } }
  let state = null, t = null; // state: inside | outside | unknown | null (not checked in)
  const add = to => { if (state && t != null) { s[state] += to - t; if (state === "unknown" && s._gps) { s.gpsOff += to - t; } } t = to; };
  for (const e of ev) {
    if (e.flags?.length) s.flags++;
    switch (e.kind) {
      case "IN": add(e.ts); state = "inside"; break;
      case "OUT": add(e.ts); state = null; s.lastOut = e.ts; break;
      case "EXIT": if (state) { add(e.ts); state = "outside"; } s.exits++; s.exitTimes.push(e.ts); break;
      case "ENTRY": if (state) { add(e.ts); state = "inside"; } s.entryTimes.push(e.ts); break;
      case "GAP_START": if (state) { add(e.ts); s._before = state; state = "unknown"; s._gps = e.cause === "gps"; if (s._gps) s.gpsOffList.push([e.ts, null]); } s.gaps++; break;
      case "GAP_END": if (state === "unknown") { add(e.ts); if (s._gps && s.gpsOffList.length) s.gpsOffList.at(-1)[1] = e.ts; s._gps = false; state = e.state || s._before || "inside"; } break;
    }
  }
  const lastKind = [...ev].reverse().find(e => e.kind === "IN" || e.kind === "OUT")?.kind;
  if (state && untilTs) add(untilTs);
  delete s._before; delete s._gps;
  // Out-of-office periods (only between a check-in and the check-out; nothing is counted after check-out):
  //  - left the fence: from the exit until back inside
  //  - location off / not found, and when it came back the person was outside: from the moment location went off
  //    until back inside (that lost time counts as outside, not "not tracked")
  s.awayList = []; { let away = null, g0 = null, on = false;
    const move = (a, b) => { if (b > a) { s.unknown = Math.max(0, s.unknown - (b - a)); s.outside += b - a; } };
    const close = ts => { if (away) { away[1] = ts; s.awayList.push(away); away = null; } };
    for (const e of ev) {
      if (e.kind === "IN") { on = true; g0 = null; }
      else if (!on) continue;
      else if (e.kind === "EXIT") { if (!away && g0 == null) away = [e.ts, null, "left the site"]; }
      else if (e.kind === "ENTRY") close(e.ts);
      else if (e.kind === "GAP_START") { if (g0 == null) g0 = e.ts; }
      else if (e.kind === "GAP_END" && g0 != null) {
        if (e.state === "outside") { if (!away) away = [g0, null, "location off, came back outside"]; move(g0, e.ts); }
        else if (away) { move(g0, e.ts); close(e.ts); }
        g0 = null;
      }
      else if (e.kind === "OUT") { if (away) { if (g0 != null) move(g0, e.ts); close(e.ts); } g0 = null; on = false; }
    }
    if (away) { if (g0 != null && untilTs) move(g0, untilTs); away[1] = null; s.awayList.push(away); }
  }
  // attendance machine rule: every punch is recorded; the day = first punch to last punch.
  // While today's last punch is a check-in the person is still at work, so the day runs to now.
  const punches = ev.filter(e => e.kind === "IN" || e.kind === "OUT"), lastP = punches[punches.length - 1];
  const live = untilTs && Math.abs(untilTs - Date.now()) < 120000;
  if (lastKind === "IN" && live) s.span = s.firstIn ? untilTs - s.firstIn : 0;
  else { s.lastOut = punches.length > 1 && s.firstIn && lastP.ts > s.firstIn ? lastP.ts : null; s.span = s.lastOut ? s.lastOut - s.firstIn : 0; }
  s.lastPunch = lastP?.ts || null;
  s.status = !s.firstIn ? "Absent" : lastKind === "IN" ? (state === "outside" ? "Checked in · outside" : state === "unknown" ? "Checked in · not tracked" : "Checked in · inside") : "Checked out";
  return s;
}

/* ---------- Formatting ---------- */
const pad = n => String(n).padStart(2, "0");
const dayKey = ts => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// 18 Dec 2026: history lists show one check-in and one check-out per person per day – the first check-in and the last check-out,
// whether it came from the phone, biometric or an approved OD (same as First check-in / Last check-out in Daily attendance).
function dayPunches(list) {
  const g = {}, keep = new Set();
  for (const e of list) if (e.kind === "IN" || e.kind === "OUT") (g[e.empId + "|" + e.day] ||= []).push(e);
  for (const L of Object.values(g)) {
    L.sort((a, b) => a.ts - b.ts);
    const fi = L.find(e => e.kind === "IN"), lo = [...L].reverse().find(e => e.kind === "OUT");
    if (fi) keep.add(fi);
    if (lo && (!fi || lo.ts > fi.ts)) keep.add(lo);
  }
  return list.filter(e => keep.has(e));
}
// 18 Dec 2026: how a punch was made, for history lists – approved out duty and regularisation are not GPS punches
/* each customer company sees its own name (20 Dec 2026): Admin's "Company name" setting > the name Geo Attendance gave
   the company > Chamaria Group (customer #1, data root "main") */
const isMainCo = () => !API.company || API.company() === "main";
// the old Settings form came pre-filled with "Chamaria Group", so another customer may have saved that name by mistake
const coOwnSet = () => { const v = (API.db?.settings?.company || "").trim(); return v && (isMainCo() || !/^chamaria\s*group$/i.test(v)) ? v : ""; };
const coName = () => coOwnSet() || (API.db?.company?.name || "").trim() || (isMainCo() ? "Chamaria Group" : String(API.company() || "").toUpperCase());
const coInitials = () => coName().split(/\s+/).filter(w => /[A-Za-z0-9]/.test(w)).slice(0, 2).map(w => w.replace(/[^A-Za-z0-9]/g, "")[0] || "").join("").toUpperCase() || "GA";
const punchSrc = (e, gps = "GPS", bio = "Biometric") => e.od ? "OD" : e.fgtp ? "FGTP" : e.reg ? "Regularised" : e.source === "biometric" ? (e.method || e.device || bio) : gps;
// 18 Dec 2026: a time that comes from an approved out duty shows "(OD)" after it, wherever it is shown
// 19 Dec 2026: a time from an approved forgot-to-punch request shows "(FGTP)" the same way
const _odTs = { a: null, n: -1, map: new Map() };
const odTag = ts => { const ev = typeof API !== "undefined" && API.db?.events; if (!ev || !ts) return "";
  if (_odTs.a !== ev || _odTs.n !== ev.length) { _odTs.a = ev; _odTs.n = ev.length; _odTs.map = new Map(ev.filter(e => e.od || e.fgtp).map(e => [e.ts, e.od ? " (OD)" : " (FGTP)"])); }
  return _odTs.map.get(ts) || ""; };
const tm = ts => ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: !(typeof API !== "undefined" && API.db?.settings?.time24) }) + odTag(ts) : "—";
const dur = ms => { if (!ms || ms < 0) return "0m"; const m = Math.round(ms / 60000); return (m >= 60 ? Math.floor(m / 60) + "h " : "") + (m % 60) + "m"; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- This phone's identity (one phone per employee) ---------- */
function deviceId() {
  let id = localStorage.getItem("cg-att-device");
  if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : uid() + uid()); localStorage.setItem("cg-att-device", id); }
  return id;
}
const faceDistance = (a, b) => Math.sqrt(a.reduce((s, v, i) => s + (v - b[i]) ** 2, 0));

/* ---------- Local demo "server" ---------- */
const KEY = "chamaria-attendance-v1";
const LocalServer = {
  db: null,
  load() {
    try { this.db = JSON.parse(localStorage.getItem(KEY)); } catch { this.db = null; }
    if (!this.db) this.db = this.seed();
    // move the old placeholder head office to the real location (browsers that loaded the first version)
    const ho = this.db.offices.find(o => o.id === "HO" && o.lat === 28.6139 && o.lng === 77.2090);
    const ho10 = this.db.offices.find(o => o.id === "HO");
    if (ho10 && !this.db.settings.radius20) { ho10.radius = 20; this.db.settings.radius10 = this.db.settings.radius20 = true; this.save(); }
    if (ho) { Object.assign(ho, { lat: 28.665528, lng: 77.158778, radius: 20, address: "28°39'55.9\"N 77°09'31.6\"E" }); this.save(); }
    // Evolvepack Chhata plant (added 2026-12-05): every browser gets the site once
    if (!this.db.offices.some(o => o.id === "EVP")) { this.db.offices.push({ id: "EVP", name: "Evolvepack Chhata Plant", address: "27°43'51.4\"N 77°31'47.6\"E", lat: 27.730944, lng: 77.529889, radius: 50, start: "10:00", end: "19:00", active: true }); this.save(); }
    // Director Home (added 2026-12-05), 50 m
    if (!this.db.settings.shift1000) { (this.db.shifts || []).forEach(x => { x.start = "10:00"; x.end = "19:00"; }); this.db.offices.forEach(o => { o.start = "10:00"; o.end = "19:00"; }); this.db.settings.shift1000 = true; this.save(); }
    // Ravi's home (added 2026-12-05) for testing, 50 m, only for 123-CG
    if (!this.db.offices.some(o => o.id === "RH")) { this.db.offices.push({ id: "RH", name: "My Home (Ravi)", address: "28°42'38.0\"N 77°04'09.6\"E", lat: 28.710556, lng: 77.069333, radius: 50, start: "10:00", end: "19:00", active: true, onlyFor: "123-CG" }); this.save(); }
    if (!this.db.offices.some(o => o.id === "DH")) { this.db.offices.push({ id: "DH", name: "Director Home", address: "28°40'07.3\"N 77°07'38.9\"E", lat: 28.668694, lng: 77.127472, radius: 50, start: "10:00", end: "19:00", active: true }); this.save(); }
    // plant radius 50 m (2026-12-05), once per browser so later admin edits stay
    const evp = this.db.offices.find(o => o.id === "EVP");
    if (evp && !this.db.settings.evp50) { evp.radius = 50; this.db.settings.evp50 = true; this.save(); }
    return this.db;
  },
  save() {
    try { localStorage.setItem(KEY, JSON.stringify(this.db)); }
    catch (e) { // photos fill quota fast in demo mode: drop the oldest photos
      const withPhoto = this.db.events.filter(e => e.photo).sort((a, b) => a.ts - b.ts);
      if (!withPhoto.length) throw e;
      withPhoto.slice(0, Math.ceil(withPhoto.length / 3)).forEach(e => { e.photo = null; e.photoPurged = true; });
      this.save();
    }
  },
  seed() {
    const offices = [{ id: "HO", name: "Head Office", address: "28°39'55.9\"N 77°09'31.6\"E", lat: 28.665528, lng: 77.158778, radius: 20, start: "10:00", end: "19:00", active: true }];
    const employees = [
      { id: "CG001", name: "Admin User", mobile: "9999900000", email: "", dept: "IT", designation: "IT Head", manager: "", office: "HO", status: "Active", role: "admin", bioId: "" },
      { id: "CG002", name: "Rahul Sharma", mobile: "9999900001", email: "", dept: "Accounts", designation: "Executive", manager: "CG001", office: "HO", status: "Active", role: "employee", bioId: "" }
    ];
    return { offices, employees, events: [], samples: [], notes: [], devices: [], syncLogs: [], audit: [], settings: { notify: { IN: true, OUT: true, EXIT: true, ENTRY: true, MISSING: true, SPOOF: true, GAP: true } } };
  },
  audit(actor, action, detail) { this.db.audit.push({ ts: Date.now(), actor, action, detail }); },
  notify(kind, empId, text) {
    if (this.db.settings.notify[kind] === false) return;
    this.db.notes.push({ id: uid(), ts: Date.now(), kind, empId, text, read: false });
  }
};

const API = {
  session: null,
  init() { LocalServer.load(); try { this.session = JSON.parse(sessionStorage.getItem(KEY + "-s")); } catch {} },
  get db() { return LocalServer.db; },
  me() {
    const e = this.session && this.db.employees.find(e => e.id === this.session.id), d = deviceId();
    // this phone is the linked one, or one of the user's linked phones (multi-phone users, up to 5)
    if (e?.deletedAt && e.status !== "Active") return null;   // deleted by Admin (29 Dec 2026): signed out
    return e && (this.session.admin || !e.device || e.device === d || (e.devices || []).includes(d) || (window.CLOUD_STATE?.bindings?.[e.id]?.uids || []).includes(d)) ? e : null;
  },
  officeOf(emp) { return this.db.offices.find(o => o.id === emp?.office) || null; },

  /* Auth. Demo: OTP is generated here and shown on screen. Production: Firebase Phone Auth / Google. */
  requestOtp(mobile) {
    const m = String(mobile).replace(/\D/g, "").slice(-10);
    const emp = this.db.employees.find(e => e.mobile === m);
    if (!emp) throw new Error("This mobile number is not registered. Ask HR/Admin to add you.");
    if (emp.status !== "Active") throw new Error("Your account is deactivated. Contact Admin.");
    this._otp = { m, code: String(Math.floor(100000 + Math.random() * 900000)), exp: Date.now() + 5 * 60000, tries: 0 };
    return this._otp.code; // demo only — a real server sends this by SMS and never returns it
  },
  verifyOtp(mobile, code) {
    const m = String(mobile).replace(/\D/g, "").slice(-10), o = this._otp;
    if (!o || o.m !== m || Date.now() > o.exp) throw new Error("OTP expired. Request a new one.");
    if (++o.tries > 5) throw new Error("Too many attempts. Request a new OTP.");
    if (o.code !== String(code).trim()) throw new Error("Wrong OTP.");
    const emp = this.db.employees.find(e => e.mobile === m);
    // one phone per employee: bind on first sign-in, refuse any other phone until Admin resets it
    const dev = deviceId();
    if (emp.device && emp.device !== dev && multiPhone(emp)) emp.devices = [...new Set([...(emp.devices || []), dev])].slice(-5);
    if (emp.device && emp.device !== dev && !multiPhone(emp)) {
      LocalServer.audit(emp.id, "login-blocked", "other phone"); LocalServer.notify("SPOOF", emp.id, `${emp.name}: sign-in attempt from a different phone was blocked`); LocalServer.save();
      throw new Error("This account is linked to another phone. Only the registered phone can sign in. Ask Admin to reset your phone if you changed it.");
    }
    if (!emp.device) { emp.device = dev; emp.deviceInfo = navigator.userAgent.slice(0, 160); emp.deviceAt = Date.now(); LocalServer.audit(emp.id, "device-bound", emp.deviceInfo); }
    this._otp = null;
    this.session = { id: emp.id, at: Date.now() }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
    LocalServer.audit(emp.id, "login", "OTP"); LocalServer.save();
    return emp;
  },
  /* Admin user name + password. Only a salted SHA-256 hash is stored. */
  adminSet() { return !!this.db.settings.adminLogin; },
  async _hash(salt, pw) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(salt + ":" + pw)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); },
  async setAdminLogin(user, pw) {
    if (this.adminSet() && !isAdminRole(this.me()?.role)) throw new Error("Admins only.");
    user = String(user).trim().toLowerCase(); if (!user) throw new Error("Enter a user name.");
    if (String(pw).length < 6) throw new Error("Password must be at least 6 characters.");
    const salt = uid() + uid();
    this.db.settings.adminLogin = { user, salt, hash: await this._hash(salt, pw), at: Date.now() };
    LocalServer.save();
  },
  async adminLogin(user, pw) {
    const a = this.db.settings.adminLogin; if (!a) throw new Error("Admin login is not set up yet.");
    this._aTries = (this._aTries || 0) + 1; if (this._aTries > 5) throw new Error("Too many attempts. Reload the page and try again.");
    if (String(user).trim().toLowerCase() !== a.user || await this._hash(a.salt, pw) !== a.hash) throw new Error("Wrong user name or password.");
    const emp = this.db.employees.find(e => e.role === "admin" && e.status === "Active");
    if (!emp) throw new Error("No active admin employee found.");
    this._aTries = 0;
    this.session = { id: emp.id, at: Date.now(), admin: true }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
    LocalServer.audit(emp.id, "login", "admin password"); LocalServer.save();
    return emp;
  },
  logout() { this.session = null; sessionStorage.removeItem(KEY + "-s"); },

  events(empId, day) { return this.db.events.filter(e => e.empId === empId && e.day === day).sort((a, b) => a.ts - b.ts); },
  /* 10 Dec 2026: tracking, gap and "location off" records come only from the phone that made the open check-in.
     Another phone or a laptop signed in as the same user (no GPS, page hidden) must not write them. Old check-ins
     without the phone id keep the earlier behaviour. */
  trackingPhone(lp) { return !lp?.phone || lp.phone === deviceId(); },
  lastPunch(empId) { return this.db.events.filter(e => e.empId === empId && (e.kind === "IN" || e.kind === "OUT")).sort((a, b) => b.ts - a.ts)[0] || null; },

  punch(type, { fix, prevFix, photo, device, face }) {
    const emp = this.me(), office = this.officeOf(emp), now = Date.now();
    if (emp && emp.device && emp.device !== deviceId()) throw new Error("Attendance can only be marked from your registered phone.");
    // face recognition removed (Dec 2026): the live camera photo is kept with every punch for Admin to see
    const lastPunch = this.lastPunch(emp?.id);
    const inToday = !!emp && this.events(emp.id, dayKey(now)).some(e => e.kind === "IN");
    const newDay = type === "IN" && !!(arguments[1]?.newDay || window._punchNewDay) && !!lastPunch && lastPunch.type === "IN" && lastPunch.day !== dayKey(now);
    const method = arguments[1]?.method === "fp" ? "fp" : undefined;
    const v = validatePunch({ emp, office, fix, prevFix, type, lastPunch, inToday, photo, now, newDay, method });
    LocalServer.audit(emp?.id, "punch-" + type, (v.ok ? "accepted" : "rejected: " + v.reason) + (method === "fp" ? " (fingerprint)" : ""));
    if (!v.ok) { if (v.flags?.length) LocalServer.notify("SPOOF", emp.id, `${emp.name}: ${v.flags.join("; ")}`); LocalServer.save(); throw new Error(v.reason); }
    const ev = { id: uid(), empId: emp.id, day: type === "OUT" && lastPunch?.type === "IN" && lastPunch.day !== dayKey(now) ? lastPunch.day : dayKey(now), kind: type, type, ts: now, source: "geo", lat: fix.lat, lng: fix.lng, accuracy: Math.round(fix.accuracy), dist: Math.round(v.dist), photo, device, ip: "(recorded by server)", office: office.id, flags: v.flags, ...(anyWhere(emp) && !inFence(fix, office) ? { anywhere: true } : {}) };
    ev.phone = deviceId();
    if (method === "fp") ev.method = "fp";   // marked with 👆 in reports   // which phone made this punch: only that phone writes tracking / gap records afterwards
    this.db.events.push(ev);
    // photo retention: keep only the day's first check-in and last check-out photo
    if (type === "OUT") this.db.events.forEach(e => { if (e !== ev && e.empId === emp.id && e.day === ev.day && e.kind === "OUT" && e.photo) { e.photo = null; e.photoReplaced = true; } });
    LocalServer.notify(type, emp.id, `${emp.name} checked ${type === "IN" ? "in" : "out"} at ${tm(now)}`);
    if (newDay) { LocalServer.notify("GAP", emp.id, `${emp.name}: check-out missing on ${lastPunch.day} (new check-in at ${tm(now)})`); LocalServer.audit(emp.id, "checkout-missing", lastPunch.day); }
    if (v.flags?.length) LocalServer.notify("SPOOF", emp.id, `${emp.name}: ${v.flags.join("; ")}`);
    LocalServer.save();
    return ev;
  },

  /* Location samples while the app is open. The server recomputes inside/outside itself. */
  track(fix, prevFix) {
    const emp = this.me(); if (!emp) return null;
    // the open check-in may be yesterday's (night shift / overnight work after midnight): tracking keeps going for it,
    // and live points are still kept only inside the shift hours (offHrs below)
    const lp = this.lastPunch(emp.id); if (!lp || lp.type !== "IN" || openDay(emp, fix.ts) !== lp.day || !this.trackingPhone(lp)) return null;
    const live = isLive(emp), free = anyWhere(emp);
    // out-of-office time is worked out for everyone, field staff too (10 Dec 2026) – for Admin only, no effect on attendance
    const office = this.officeOf(emp); if (!office) return null;
    const dist = distanceM(fix, office);
    const usable = fix.accuracy <= Math.max(CFG.maxAccuracyM * 2, 60);
    const inside = inFence(fix, office);
    const day = lp.day, evs = this.events(emp.id, day);
    const last = [...evs].reverse().find(e => ["IN", "ENTRY", "EXIT", "GAP_START", "GAP_END"].includes(e.kind));
    const lastSample = this.db.samples.filter(s => s.empId === emp.id).at(-1);
    // last time this phone had a location (live users store points only when moving, so samples alone can't tell)
    const seenKey = "cg-seen-" + emp.id, seen = Math.max(lastSample?.ts || 0, +localStorage.getItem(seenKey) || 0);
    localStorage.setItem(seenKey, String(fix.ts));
    let changed = null;
    const push = (kind, extra = {}) => { const e = { id: uid(), empId: emp.id, day, kind, ts: fix.ts, source: "geo", lat: fix.lat, lng: fix.lng, accuracy: Math.round(fix.accuracy), dist: Math.round(dist), ...extra }; this.db.events.push(e); changed = e; return e; };
    if (!free && seen && seen >= lp.ts && fix.ts - seen > CFG.gapMs && last?.kind !== "GAP_START") {   // only gaps after today's check-in
      push("GAP_START", { ts: seen + 1 });
      LocalServer.notify("GAP", emp.id, `${emp.name}: no location from ${tm(seen)} to ${tm(fix.ts)}`);
    }
    const lastNow = [...this.events(emp.id, day)].reverse().find(e => ["IN", "ENTRY", "EXIT", "GAP_START", "GAP_END"].includes(e.kind));
    if (!usable) { this._fs = null; /* poor fix: don't flip state on it */ }
    else if (lastNow?.kind === "GAP_START") { this._fs = null; push("GAP_END", { state: inside ? "inside" : "outside" }); }
    else {
      // one bad GPS reading must not make a false "left office" (10 Dec 2026): leaving needs 3 readings in a row
      // outside the geo-fence over at least 30 s, coming back needs 2 inside. The time noted is the first of those
      // readings (the moment of crossing). For Admin only (Out of office line); no alert on the user's screen.
      const wasInside = lastNow && lastNow.kind !== "EXIT" && !(lastNow.kind === "GAP_END" && lastNow.state === "outside");
      if (!!wasInside === inside) this._fs = null;
      else {
        const k = emp.id + "|" + day + "|" + (inside ? "in" : "out");
        if (this._fs?.k !== k) this._fs = { k, n: 0, ts: fix.ts, lat: fix.lat, lng: fix.lng, acc: fix.accuracy, dist };
        this._fs.n++;
        const f0 = this._fs, enough = inside ? f0.n >= 2 : f0.n >= 3 && fix.ts - f0.ts >= 30000;
        if (enough) {
          const at = { ts: f0.ts, lat: f0.lat, lng: f0.lng, accuracy: Math.round(f0.acc), dist: Math.round(f0.dist), readings: f0.n };
          this._fs = null;
          if (inside) { push("ENTRY", at); if (!free) LocalServer.notify("ENTRY", emp.id, `${emp.name} re-entered the office at ${tm(at.ts)}`); }
          else { push("EXIT", at); if (!free) LocalServer.notify("EXIT", emp.id, `${emp.name} left the office at ${tm(at.ts)}`); }
        }
      }
    }
    const flags = spoofFlags(fix, prevFix);
    if (flags.length && !this._flagged) { this._flagged = true; LocalServer.notify("SPOOF", emp.id, `${emp.name}: ${flags.join("; ")}`); }
    // live tracking is trip based: a point is stored only after moving 50 m or more from the last stored point
    // (walking, road, bus, train); staying within 50 m of one place stores nothing
    const moved = lastSample ? distanceM(fix, lastSample) : Infinity;
    // short leave (STL) is personal time: no live tracking points during its from–to time
    const hm = (d => pad(d.getHours()) + ":" + pad(d.getMinutes()))(new Date(fix.ts));
    const onSTL = live && (this.db.outduty || []).some(o => o.kind === "STL" && o.empId === emp.id && o.day === day && !["Rejected", "Cancelled"].includes(o.status) && hm >= o.fromT && hm < o.toT);
    // live tracking only inside the company's official hours (the person's shift); none on week off / holiday or outside shift time
    const shL = live && typeof shiftFor === "function" ? shiftFor(emp, day) : null;
    const offHrs = live && (!shL || shL === "OFF" || (this.holiday && this.holiday(day)) || (shL.start <= shL.end ? (hm < shL.start || hm >= shL.end) : (hm < shL.start && hm >= shL.end)));   // night shift crosses midnight
    const keep = onSTL || offHrs || (free && !live) ? false : live ? (changed || !lastSample || (fix.accuracy <= 50 && moved >= Math.max(CFG.tripMoveM, fix.accuracy)))
      : (changed || !lastSample || fix.ts - lastSample.ts >= CFG.sampleEveryMs);
    if (keep) {
      this.db.samples.push({ empId: emp.id, day, ts: fix.ts, lat: fix.lat, lng: fix.lng, accuracy: Math.round(fix.accuracy), dist: Math.round(dist), inside, flags });
      if (this.db.samples.length > 20000) this.db.samples.splice(0, 5000);
    }
    LocalServer.save();
    return changed;
  },
  /* Called when the page is hidden/closed: tracking can't continue in a browser, so record a gap. */
  markGap() {
    const emp = this.me(); if (!emp) return;
    const lp = this.lastPunch(emp.id); if (!lp || lp.type !== "IN" || !this.trackingPhone(lp)) return;
    const evs = this.events(emp.id, lp.day), last = evs.at(-1);
    if (last?.kind === "GAP_START") return;
    this.db.events.push({ id: uid(), empId: emp.id, day: lp.day, kind: "GAP_START", ts: Date.now(), source: "geo", reason: "App closed or in background" });
    LocalServer.save();
  },

  /* GPS / location switched off on the phone while checked in: recorded for information only, never changes attendance */
  markGpsOff(reason) {
    const emp = this.me(); if (!emp) return;
    const lp = this.lastPunch(emp.id); if (!lp || lp.type !== "IN" || openDay(emp) !== lp.day || !this.trackingPhone(lp)) return;
    const evs = this.events(emp.id, lp.day), last = [...evs].reverse().find(e => ["IN", "ENTRY", "EXIT", "GAP_START", "GAP_END"].includes(e.kind));
    if (last?.kind === "GAP_START") return;
    this.db.events.push({ id: uid(), empId: emp.id, day: lp.day, kind: "GAP_START", ts: Date.now(), source: "geo", cause: "gps", reason });
    LocalServer.notify("GAP", emp.id, `${emp.name}: ${reason} at ${tm(Date.now())}`);
    LocalServer.save();
  },

  /* ---------- Admin ---------- */
  requireAdmin() { if (!isAdminRole(this.me()?.role)) throw new Error("Admins only."); },
  saveEmployee(e, isNew) {
    this.requireAdmin();
    if (!isNew) { const cur = this.db.employees.find(x => x.id === e.id); if (cur) e = { ...cur, ...e }; }   // partial updates keep the other fields
    if (e.status === "Active" && e.deletedAt) e.deletedAt = e.deletedBy = "";   // a deleted user made active again
    e.mobile = String(e.mobile || "").replace(/\D/g, "").slice(-10);
    if (!e.id || !e.name) throw new Error("Employee ID and full name are required.");
    if (e.acc_mobile !== "0" && e.mobile.length !== 10 && !(e.mobileHash && !e.mobile)) /* built-in users keep their number as a hash */ throw new Error("A 10-digit mobile number is required when mobile access is on.");
    const dupe = this.db.employees.find(x => x.id !== e.id && ((e.mobile && x.mobile === e.mobile) || (e.email && x.email?.toLowerCase() === e.email.toLowerCase())));
    if (dupe) throw new Error(`Mobile/Gmail already used by ${dupe.name}.`);
    const i = this.db.employees.findIndex(x => x.id === e.id);
    if (isNew && i >= 0) throw new Error("Employee ID already exists.");
    if (i >= 0) this.db.employees[i] = { ...this.db.employees[i], ...e }; else this.db.employees.push(e);
    LocalServer.audit(this.me().id, isNew ? "employee-add" : "employee-edit", e.id); LocalServer.save();
  },
  saveOffice(o) {
    this.requireAdmin();
    if (o.shape === "quad") { if (!quadConvex(qPts(o))) throw new Error("The boundary needs 4 corners making a proper 4-sided shape."); o.radius = Math.max(10, Math.ceil(Math.max(...quadXY(o).map(p => Math.hypot(p[0], p[1]))))); }
    if (o.shape === "rect") { if (!(o.rectW >= 5 && o.rectL >= 5)) throw new Error("Boundary width and length must be at least 5 m."); const R = rectDims(o); o.radius = Math.max(10, Math.ceil(Math.hypot(R.hw, R.hh))); }
    if (!o.name || !isFinite(o.lat) || !isFinite(o.lng) || !(o.radius >= 10)) throw new Error("Name, location and a radius of at least 10 m are required.");
    if (!o.id) o.id = "OF" + uid().slice(-5).toUpperCase();
    const i = this.db.offices.findIndex(x => x.id === o.id);
    if (i >= 0) this.db.offices[i] = o; else this.db.offices.push(o);
    LocalServer.audit(this.me().id, "office-save", o.id); LocalServer.save();
  },
  resetDevice(id) { this.requireAdmin(); const e = this.db.employees.find(x => x.id === id); delete e.device; delete e.deviceInfo; delete e.devices; LocalServer.audit(this.me().id, "device-reset", id); LocalServer.save(); },
  resetFace(id) { this.requireAdmin(); const e = this.db.employees.find(x => x.id === id); delete e.face; delete e.facePhoto; LocalServer.audit(this.me().id, "face-reset", id); LocalServer.save(); },
  saveSettings(s) { this.requireAdmin(); this.db.settings = s; LocalServer.save(); },

  /* ---------- Phase 2: biometric import (normalised transactions) ---------- */
  importBiometric(deviceId, rows) {
    this.requireAdmin();
    const dev = this.db.devices.find(d => d.id === deviceId); if (!dev) throw new Error("Unknown device.");
    let added = 0, dup = 0, unmapped = 0;
    for (const r of rows) {
      const emp = this.db.employees.find(e => e.bioId && e.bioId === String(r.bioId));
      if (!emp) { unmapped++; continue; }
      const ts = new Date(r.time).getTime(); if (!isFinite(ts)) { unmapped++; continue; }
      const txId = `${deviceId}:${r.bioId}:${ts}`;
      if (this.db.events.some(e => e.txId === txId)) { dup++; continue; }
      const kind = /out/i.test(r.dir || "") ? "OUT" : "IN";
      this.db.events.push({ id: uid(), empId: emp.id, day: dayKey(ts), kind, type: kind, ts, source: "biometric", device: dev.name, office: dev.office, txId, method: r.method || dev.kind });
      added++;
    }
    this.db.syncLogs.push({ ts: Date.now(), device: dev.name, added, dup, unmapped });
    dev.lastSync = Date.now();
    LocalServer.audit(this.me().id, "bio-import", `${dev.name}: +${added}, dup ${dup}, unmapped ${unmapped}`); LocalServer.save();
    return { added, dup, unmapped };
  },
  saveDevice(d) { this.requireAdmin(); if (!d.id) d.id = "BD" + uid().slice(-5).toUpperCase(); const i = this.db.devices.findIndex(x => x.id === d.id); if (i >= 0) this.db.devices[i] = d; else this.db.devices.push(d); LocalServer.save(); }
};
