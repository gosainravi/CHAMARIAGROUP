/* Chamaria Group – Geo-fence attendance: UI */
"use strict";
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const app = $("#app");
API.init();
const CLOUD = new URLSearchParams(location.search).get("cloud") !== "0";   // shared server (Firebase) by default; ?cloud=0 = old browser-only demo
// with ?cloud=1, cloud.js checks the saved session against the server

/* ---------- Router ---------- */
let cleanup = [];
function route() {
  cleanup.forEach(f => f()); cleanup = [];
  const me = API.me(), h = location.hash || "#/";
  $("#who").innerHTML = me ? `${esc(me.name)}<br><a href="#/logout">Sign out</a> · <a href="javascript:installHelp()">📲 Install app</a>${isAdminRole(me.role) ? ` · <a href="${h.startsWith("#/admin") ? "#/" : "#/admin"}">${h.startsWith("#/admin") ? "My attendance" : "Admin"}</a>` : ""}` : "";
  if (h === "#/logout") { API.logout(); location.hash = "#/"; return; }
  if (!me) return viewLogin();
  ensureGeo();
  if (h.startsWith("#/admin")) { if (!isAdminRole(me.role)) { location.hash = "#/"; return; } return viewAdmin(h.split("/")[2] || "dash"); }
  const sub = h.split("/")[1] || "";
  ({ att: () => viewMyAttendance(), hist: () => viewAccess(), leaves: viewLeaves, outduty: () => viewOutDuty(), holidays: viewHolidays, profile: viewProfile, team: () => viewTeam() }[sub] || viewEmployee)();
}
addEventListener("hashchange", route);

/* ---------- Login ---------- */
function viewLogin() {
  if (CLOUD && !window.cloudReady) { app.innerHTML = `<div class="narrow"><div class="card"><h1>${API.session ? "Please wait" : "Sign in"}</h1><p class="muted">Loading…</p></div></div>`; return; }
  app.innerHTML = `<div class="narrow">
  <div class="card"><h1>Sign in</h1><p class="muted">Only registered employees can mark attendance.</p>
    <form id="f1"><label for="mob">Mobile number</label><input id="mob" inputmode="numeric" autocomplete="tel" placeholder="98XXXXXXXX, 098… or +91 98…" maxlength="20" required>
    <div id="otpBox" hidden><label for="otp">OTP</label><input id="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="6-digit code"></div>
    <div id="msg"></div>
    <button class="btn red block" id="go" style="margin-top:12px">Send OTP</button></form>
  </div>
  <div class="card"><h2>Admin sign in</h2>
    <form id="fa">${API.adminSet() ? "" : `<div class="note" style="margin:0 0 10px">First time: choose the admin user name and password now.</div>`}
    <label for="au">Admin user name</label><input id="au" autocomplete="username" value="${API.adminSet() ? "" : "admin"}" required>
    <label for="ap">Password</label><input id="ap" type="password" autocomplete="${API.adminSet() ? "current-password" : "new-password"}" minlength="6" required>
    ${API.adminSet() ? "" : `<label for="ap2">Confirm password</label><input id="ap2" type="password" autocomplete="new-password" minlength="6" required>`}
    <div id="amsg"></div>
    <button class="btn red block" style="margin-top:12px">${API.adminSet() ? "Sign in as Admin" : "Create admin login"}</button></form>
  </div>
  <div class="note">${CLOUD ? "Testing: the OTP is shown on screen instead of being sent by SMS." : "<b>Demo mode.</b> Data is kept in this browser and the OTP is shown on screen instead of being sent by SMS."}</div></div>`;
  $("#fa").onsubmit = async e => {
    e.preventDefault(); const m = $("#amsg"); m.innerHTML = "";
    try {
      if (!API.adminSet()) { if ($("#ap").value !== $("#ap2").value) throw new Error("Passwords do not match."); await API.setAdminLogin($("#au").value, $("#ap").value); }
      await API.adminLogin($("#au").value, $("#ap").value); location.hash = "#/admin"; route();
    } catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
  let sent = false;
  $("#f1").onsubmit = e => {
    e.preventDefault(); const msg = $("#msg"); msg.innerHTML = "";
    try {
      if (!sent) { const code = API.requestOtp($("#mob").value); sent = true; $("#otpBox").hidden = false; $("#otp").focus(); $("#go").textContent = "Verify & sign in"; msg.innerHTML = `<div class="okm">Demo OTP: <b>${code}</b></div>`; }
      else { API.verifyOtp($("#mob").value, $("#otp").value); route(); }
    } catch (err) { msg.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

/* ---------- Employee dashboard ---------- */
const G = { fix: null, prev: null, err: null, watch: null, lastTs: 0, onFix: null, recent: [] };
/* D2 (10 Dec 2026): indoors one GPS reading can be poor while the next is fine, so the punch uses the most accurate
   reading of the last 15 seconds (not just the latest one). The site's geo-fence shape is not touched. */
const BEST_WINDOW_MS = 15000;
function bestFix() {
  const now = Date.now(), r = (G.recent || []).filter(f => now - f.at <= BEST_WINDOW_MS);
  if (G.fix && now - G.lastTs <= BEST_WINDOW_MS && !r.some(f => f.ts === G.fix.ts)) r.push({ ...G.fix, at: G.lastTs });
  if (!r.length) return G.fix;
  const b = r.reduce((a, c) => c.accuracy < a.accuracy ? c : a); const { at, ...fix } = b; return fix;
}
/* One GPS watch for the whole session: started at sign-in, kept running across tabs, so the
   location is already warm when the employee opens Check in. */
function ensureGeo() {
  if (G.watch != null) return;
  if (!("geolocation" in navigator)) { G.err = "This browser can't read location."; return; }
  const ping = () => G.onFix && G.onFix();
  // quick approximate reading first (Wi-Fi / mobile network) so distance shows at once
  navigator.geolocation.getCurrentPosition(p => {
    if (G.fix) return;
    G.fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: p.timestamp || Date.now() };
    G.lastTs = Date.now(); G.err = null; ping();
  }, () => {}, { enableHighAccuracy: false, maximumAge: 60000, timeout: 4000 });
  G.since = Date.now();   // D4: when this search for location started
  G.watch = navigator.geolocation.watchPosition(p => {
    G.prev = G.fix;
    G.fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: p.timestamp || Date.now(), speed: p.coords.speed };
    G.err = null; G.lastTs = Date.now();
    G.recent = [...(G.recent || []).filter(f => G.lastTs - f.at <= BEST_WINDOW_MS), { ...G.fix, at: G.lastTs }].slice(-30);
    try { API.track(G.fix, G.prev); } catch (e) { console.warn(e); }
    ping();
  }, e => {
    try { if (!document.hidden && (e.code === 1 || e.code === 2 || (e.code === 3 && (!G.lastTs || Date.now() - G.lastTs > 120000)))) API.markGpsOff(e.code === 1 ? "Location permission turned off" : e.code === 2 ? "GPS / location turned off" : "No GPS signal"); } catch (x) { console.warn(x); }
    if (e.code === 1) { G.err = "Location is off or not allowed. Turn on Location to check in / check out."; navigator.geolocation.clearWatch(G.watch); G.watch = null; }
    else if (!G.fix) G.err = "Still looking for GPS… make sure Location is turned on in your phone.";
    ping();
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
}
/* D4: ask for location by itself – at most once in 2 minutes, never on top of the camera or another dialog */
const _autoAsk = { at: 0 };
function autoAskLocation() {
  if (Date.now() - _autoAsk.at < 120000 || document.hidden || document.querySelector(".modal, .cam") || typeof geoRecover !== "function") return;
  _autoAsk.at = Date.now();
  geoRecover(true).then(ok => { if (ok) window._redraw?.(); }).catch(() => {});
}
function startGeo(onFix) { G.onFix = onFix; ensureGeo(); cleanup.push(() => { G.onFix = null; }); }

function viewEmployee() {
  const me = API.me(), office = API.officeOf(me);
  if (!window.isSecureContext) { app.innerHTML = `<div class="narrow"><div class="err">Attendance needs a secure (https) page for GPS and camera.</div></div>`; return; }
  const draw = () => {
    const today = openDay(me) || dayKey(Date.now()), evs = API.events(me.id, today), s = summarise(evs, Date.now());   // after midnight: yesterday's open check-in
    const offSrv = CLOUD && !window.cloudReady, loading = offSrv || !!window.attLoading?.(), slow = loading && (offSrv ? performance.now() > 20000 : !!window.attLoadSlow?.());   // 29 Dec 2026: no CHECK IN button before today's attendance has come from the server
    const checkedIn = !!openDay(me), doneIn = !!evs.some(e => e.kind === "IN");
    const f = bestFix(), fresh = f && Date.now() - G.lastTs < CFG.maxFixAgeMs;
    const dist = f && office ? distanceM(f, office) : null;
    const goodAcc = f && f.accuracy <= CFG.maxAccuracyM;
    const inside = dist != null && (anyWhere(me) || inFence(f, office));
    const can = fresh && goodAcc && inside;
    let st, dot, msg = "";
    if (!office) { st = "No office assigned"; dot = "bad"; msg = "Ask Admin to assign your office location."; }
    else if (window._locOff) { st = "Location is off"; dot = "bad"; msg = "Turn on your phone's location to check in / check out."; }   // app: the phone says Location is off
    else if (G.err) { st = "Location unavailable"; dot = "bad"; msg = G.err; }
    else if (!f) { st = "Finding your location…"; dot = "warn"; msg = "Keep this page open. GPS can take up to 30 seconds."; }
    else if (!goodAcc) { st = "GPS accuracy too low"; dot = "warn"; msg = `Accuracy ±${Math.round(f.accuracy)} m — need ±${CFG.maxAccuracyM} m. Move closer to a window or open area.`; }
    else if (!inside) { st = "Outside Office"; dot = "bad"; msg = "You must be physically present inside the authorized office premises to mark attendance."; }
    else { st = "Inside Office"; dot = "ok"; }
    // D4 (10 Dec 2026, changed same day): no location after 20 s (or an error) → the phone's own "turn on location"
    // popup is asked for straight away (same as tapping CHECK IN), no Try again message on the screen
    const stuck = !!office && (!!G.err || !!window._locOff || (!f && G.since && Date.now() - G.since > 20000));
    if (stuck) setTimeout(autoAskLocation, 0); else _autoAsk.at = 0;
    const inEv = [...evs].reverse().find(e => e.kind === "IN"), outEv = [...evs].reverse().find(e => e.kind === "OUT");
    const html = `<div class="narrow">${empNav("")}
      <div class="card"><div class="status"><span class="dot ${dot}"></span><div style="flex:1"><div style="font-weight:800;font-size:1.15rem">${st}</div>
        <div class="muted small">${office ? esc(office.name) : ""}${dist != null && !window._locOff ? ` · ${dist < 1000 ? Math.round(dist) + " m" : (dist / 1000).toFixed(2) + " km"} from office (${fenceText(office)})` : ""}${f && !window._locOff ? ` · ±${Math.round(f.accuracy)} m` : ""}</div></div></div>
        ${msg ? `<p class="${dot === "ok" ? "muted" : ""}" style="margin:12px 0 0;${dot === "bad" ? "color:var(--bad);font-weight:600" : ""}">${esc(msg)}</p>` : ""}
        ${stuck ? `<button class="btn red block" id="locon" style="margin-top:12px">📍 Turn on location</button>` : ""}
        ${typeof wakeRow === "function" ? wakeRow(me) : ""}
      </div>
      ${(window.punchLostToday?.(me.id) || []).map(x => `<div class="err" style="margin-bottom:12px">Your ${x.kind === "IN" ? "check-in" : "check-out"} of ${tm(x.ts)} did not reach the server. Apply for regularisation.</div>`).join("")}
      ${loading ? `<div class="card" style="text-align:center"><div class="pill grey" style="margin-bottom:10px">LOADING</div>
        <button class="btn block big" id="punch" style="margin-top:14px" disabled>Loading your attendance…</button>
        ${slow ? `<p style="margin:12px 0 8px">The internet is slow. Today's attendance has not come from the server yet.</p><button class="btn ghost block" id="attre">Try again</button>
        ${offSrv ? "" : `<p class="small" style="margin:12px 0 0">Not checked in today? <a href="javascript:void 0" id="attforce" style="font-weight:700">Check in now</a></p>`}` : ""}<div id="pmsg"></div></div>` : `<div class="card" style="text-align:center">
        <div class="pill ${checkedIn ? "ok" : s.firstIn ? "grey" : "warn"}" style="margin-bottom:10px">${checkedIn ? "CHECKED IN" : s.firstIn ? "CHECKED OUT" : "NOT CHECKED IN"}</div>
        ${doneIn && !checkedIn ? `<div class="muted small">Checked out at ${tm(s.lastOut)}. Came back? Tap CHECK IN again. Day = first check-in to last check-out.</div>` : ""}
        ${checkedIn ? `<div class="stat" id="live">${dur(Date.now() - s.firstIn)}</div><div class="muted small">since check-in at ${tm(s.firstIn)}</div>` : ""}
        <button class="btn ${checkedIn ? "" : "red"} block big" id="punch" style="margin-top:14px" ${office ? "" : "disabled"}>${checkedIn ? "CHECK OUT" : "CHECK IN"}</button>
        ${checkedIn && openDay(me) !== dayKey(Date.now()) ? `<div class="muted small" style="margin-top:10px">Still checked in from ${esc(openDay(me))}. Forgot to check out? <a href="javascript:void 0" id="newday" style="font-weight:700">Start today's check-in</a> (yesterday will show check-out missing)</div>` : ""}
        ${evs.some(e => window.punchPending?.(e.id)) ? `<div class="small" style="margin-top:10px;color:#b45309;font-weight:600">Not sent to the server yet. It goes by itself when the internet is back; open the app again once you have internet.</div>` : ""}
        <div id="pmsg"></div>
      </div>`}
      ${offSrv || window.attHistoryLoading?.() ? "" : lateCard(me)}
      ${s.firstIn ? `<div class="card"><h2>Today</h2><div class="grid2">
        <div class="kv"><span>First check-in</span><b>${tm(s.firstIn)}</b></div><div class="kv"><span>Last check-out</span><b>${tm(s.lastOut)}</b></div>
        <div class="kv"><span>Working hours (first in → last out)</span><b>${dur(s.span)}</b></div><div class="kv"><span>Out duty / out of office (OUT → IN)</span><b>${dur(s.outDuty)}</b></div>
        ${s.outList.length ? `<div class="kv" style="grid-column:1/-1"><span>Out periods</span><b>${s.outList.map(([a, b]) => `${tm(a)} → ${tm(b)}`).join(", ")}</b></div>` : ""}</div>
        <div class="photos" style="margin-top:12px">${inEv?.photo ? `<figure><img src="${inEv.photo}" alt="Check-in photo"><figcaption>Check-in ${tm(inEv.ts)}${inEv.method === "fp" ? " · 👆 Fingerprint" : ""}</figcaption></figure>` : inEv?.method === "fp" ? `<figure><figcaption>Check-in ${tm(inEv.ts)} · 👆 Fingerprint (no photo)</figcaption></figure>` : ""}${outEv?.photo ? `<figure><img src="${outEv.photo}" alt="Check-out photo"><figcaption>Check-out ${tm(outEv.ts)}${outEv.method === "fp" ? " · 👆 Fingerprint" : ""}</figcaption></figure>` : outEv?.method === "fp" ? `<figure><figcaption>Check-out ${tm(outEv.ts)} · 👆 Fingerprint (no photo)</figcaption></figure>` : ""}</div>
        <h3 style="margin-top:14px">Activity</h3>${timeline(evs, true)}</div>` : ""}
      ${offSrv || window.attHistoryLoading?.() ? '<div class="card"><p class="muted" style="margin:0">Loading attendance history…</p></div>' : historyCard(me.id)}
    </div>`;
    if (html === draw._last && $("#punch")) return;   // nothing changed → don't rebuild (stops the screen jumping)
    const y = scrollY, keep = ["#instcard", "#fcnote"].map(q => app.querySelector(q)).filter(Boolean); draw._last = html; app.innerHTML = html;
    const nw = app.querySelector(".narrow"); if (nw) keep.reverse().forEach(k => nw.prepend(k));   // keep the banners in place so the page doesn't jump
    scrollTo(0, y);
    $("#punch").onclick = () => doPunch(checkedIn ? "OUT" : "IN");
    $("#attre")?.addEventListener("click", () => { if (!window.cloudReady) return location.reload(); window.attReload?.(); draw(); });
    $("#attforce")?.addEventListener("click", async () => {
      if (!confirm("Check in only if you have not checked in today. Continue?")) return;
      window._punchForce = true; try { await doPunch("IN"); } finally { window._punchForce = false; }
    });
    // the phone's / browser's "turn on location" popup on demand (10 Dec 2026)
    $("#locon")?.addEventListener("click", async e => { const b = e.currentTarget; b.disabled = true; try { if (await geoRecover(true)) { window._locOff = false; } } finally { b.disabled = false; draw._last = null; draw(); } });   // button works every time (it stayed disabled when the card did not change)
    if (typeof wakeWire === "function") wakeWire(me);
    $("#newday")?.addEventListener("click", async () => {
      if (!confirm(`Check in for today? ${openDay(me)} will show "check-out missing" (you can ask for regularisation).`)) return;
      window._punchNewDay = true; try { await doPunch("IN"); } finally { window._punchNewDay = false; }
    });
  };
  startGeo(draw); draw();
  const iv = setInterval(() => { if (!$("#cam")) draw(); }, 15000); cleanup.push(() => clearInterval(iv));
  const vis = () => { if (document.hidden) API.markGap(); };
  document.addEventListener("visibilitychange", vis); addEventListener("pagehide", vis);
  cleanup.push(() => { document.removeEventListener("visibilitychange", vis); removeEventListener("pagehide", vis); });
  window._redraw = draw;
}

/* Late coming this month so far (late check-in minutes, same rule as the Excel report). Early check-out is shown
   on its own and is not added to late coming (12 Dec 2026). */
let _lateMemo = null;
function lateCard(me) {
  const today = dayKey(Date.now()), key = me.id + today + API.db.events.length;
  if (!_lateMemo || _lateMemo.key !== key) {
    let late = 0, early = 0, days = 0; const list = [];
    try {
      for (let d = today.slice(0, 8) + "01"; d <= today; d = dayKey(new Date(d + "T12:00").getTime() + 864e5)) {
        const x = detailedDay(me, d), l = Math.max(x.lateM, 0), e = d < today ? Math.max(x.earlyAll, 0) : 0;
        late += l; early += e; if (l > 0 || e > 0) { days++; list.push({ d, l, e, inT: x.inT, outT: x.outT }); }
      }
    } catch (e) { console.warn(e); }
    _lateMemo = { key, late, early, days, list };
  }
  const m = _lateMemo, t = m.late, hm = n => n >= 60 ? `${Math.floor(n / 60)} hr ${n % 60} min` : `${n} min`;
  return `<details class="card" style="cursor:pointer" ${window._lateOpen ? "open" : ""} ontoggle="window._lateOpen=this.open"><summary style="list-style:none"><h2>Late coming – ${new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })} (so far)</h2>
    <div class="stat" style="color:${t ? "var(--bad)" : "inherit"}">${Math.round(t)} min</div><div class="muted small">${t ? hm(Math.round(t)) + " · " : ""}${m.days} day(s)</div>
    <div class="grid2" style="margin-top:10px"><div class="kv"><span>Late check-in</span><b>${Math.round(m.late)} min</b></div><div class="kv"><span>Early check-out (shown separately, not added)</span><b>${Math.round(m.early)} min</b></div></div>${m.list.length ? `<div class="muted small" style="margin-top:8px">Tap to see dates ▾</div>` : ""}</summary>
    ${m.list.length ? `<table class="tbl" style="margin-top:10px"><thead><tr><th>Date</th><th>Check-in</th><th>Late</th><th>Check-out</th><th>Early</th></tr></thead><tbody>${m.list.map(r => `<tr><td>${new Date(r.d + "T12:00").toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" })}</td><td>${r.inT}</td><td style="color:${r.l ? "var(--bad)" : ""}">${r.l ? Math.round(r.l) + " min" : "-"}</td><td>${r.outT}</td><td style="color:${r.e ? "var(--bad)" : ""}">${r.e ? Math.round(r.e) + " min" : "-"}</td></tr>`).join("")}</tbody></table>` : `<p class="muted small">No late coming this month.</p>`}</details>`;
}

function historyCard(empId) {
  const days = [...new Set(API.db.events.filter(e => e.empId === empId && (e.kind === "IN" || e.kind === "OUT")).map(e => e.day))].sort().reverse();
  const rows = days.map(d => {
    const evs = API.events(empId, d), s = summarise(evs, d === dayKey(Date.now()) ? Date.now() : new Date(d + "T23:59:59").getTime());
    const p = evs.filter(e => e.kind === "IN" || e.kind === "OUT");
    return `<tr><td><b>${new Date(d + "T12:00").toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short", year: "numeric" })}</b></td><td>${tm(s.firstIn)}</td><td>${tm(s.lastOut)}</td><td><b>${dur(s.span)}</b></td><td>${dur(s.outDuty)}${s.outList.length ? `<div class="muted small">${s.outList.map(([a, b]) => `${tm(a)}→${tm(b)}`).join(", ")}</div>` : ""}</td>
      <td class="small">${p.map(e => `<span class="pill ${e.kind === "IN" ? "ok" : "grey"}" style="margin:1px">${e.kind === "IN" ? "In" : "Out"} ${tm(e.ts)}</span>`).join(" ")}</td></tr>`;
  });
  return `<div class="card"><h2>My attendance history</h2>${rows.length ? `<div class="scroll" style="max-height:60vh"><table class="tbl"><thead><tr><th>Date</th><th>First in</th><th>Last out</th><th>Working hours</th><th>Out duty*</th><th>All check-ins / check-outs</th></tr></thead><tbody>${rows.join("")}</tbody></table></div><p class="muted small">* Time between a check-out and the next check-in (out duty / out of office), for record only. Working hours = first check-in to last check-out.</p>` : `<p class="muted">No attendance yet.</p>`}</div>`;
}

function timeline(evs, forEmp) {
  if (forEmp) evs = evs.filter(e => !["GAP_START", "GAP_END", "EXIT", "ENTRY"].includes(e.kind));   // left / re-entered office: Admin only
  const L = { IN: "Checked in", OUT: "Checked out", EXIT: "Left office", ENTRY: "Re-entered office", GAP_START: "Tracking stopped (page closed / no GPS)", GAP_END: "Tracking resumed" };
  return `<ul class="timeline">${evs.map(e => `<li><time>${tm(e.ts)}</time><span>${L[e.kind] || e.kind}${e.source === "biometric" ? ` <span class="pill grey">Biometric · ${esc(e.device)}</span>` : ""}${e.offline ? ` <span class="pill warn">No internet · sent ${e.recvAt ? tm(e.recvAt.toMillis ? e.recvAt.toMillis() : (e.recvAt.seconds || 0) * 1000) : "later"}</span>` : window.punchPending?.(e.id) ? ' <span class="pill warn">Not sent yet</span>' : ""}${e.dist != null ? ` <span class="muted small">${e.dist} m</span>` : ""}${e.flags?.length ? ` <span class="pill bad">${esc(e.flags.join("; "))}</span>` : ""}</span></li>`).join("") || "<li class='muted'>No activity</li>"}</ul>`;
}

/* Geo gate shown inside the camera: same checks the server runs */
function geoGate() {
  const office = API.officeOf(API.me()), f = bestFix();
  if (!office) return { ok: false, text: "No office assigned" };
  if (G.err) return { ok: false, text: G.err };
  if (!f || Date.now() - G.lastTs > CFG.maxFixAgeMs) return { ok: false, text: "Finding your location…" };
  const d = distanceM(f, office);
  if (f.accuracy > CFG.maxAccuracyM) return { ok: false, text: `Getting a better GPS reading (±${Math.round(f.accuracy)} m now, need ±${CFG.maxAccuracyM} m) — wait a few seconds or move near a window` };
  if (anyWhere(API.me())) return { ok: true, text: inFence(f, office) ? `Inside office · ${Math.round(d)} m from centre` : `Outside office (allowed for you) · location recorded` };
  if (!inFence(f, office)) return { ok: false, text: `Outside office · ${d < 1000 ? Math.round(d) + " m" : (d / 1000).toFixed(2) + " km"} away` };
  return { ok: true, text: `Inside office · ${Math.round(d)} m from centre` };
}

/* ---------- Face check (face-api, runs on the phone; production repeats it on the server) ---------- */
const FACE_CDN = "https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15";
let faceReady = null;
function loadFace() {
  if (faceReady) return faceReady;
  faceReady = new Promise((res, rej) => {
    const sc = document.createElement("script"); sc.src = FACE_CDN + "/dist/face-api.js"; sc.crossOrigin = "anonymous";
    sc.onload = async () => {
      try {
        const m = FACE_CDN + "/model/";
        await Promise.all([faceapi.nets.tinyFaceDetector.loadFromUri(m), faceapi.nets.faceLandmark68Net.loadFromUri(m), faceapi.nets.faceRecognitionNet.loadFromUri(m)]);
        res(faceapi);
      } catch (e) { faceReady = null; rej(e); }
    };
    sc.onerror = () => { faceReady = null; rej(new Error("Face check could not load. Check your internet and try again.")); };
    document.head.append(sc);
  });
  return faceReady;
}
async function faceOf(canvas, inputSize = 416) {
  const fa = await loadFace();
  const all = await fa.detectAllFaces(canvas, new fa.TinyFaceDetectorOptions({ inputSize, scoreThreshold: 0.4 })).withFaceLandmarks().withFaceDescriptors();
  if (all.length === 0) throw new Error("No face found. Look straight at the camera in good light.");
  if (all.length > 1) throw new Error("More than one face in the photo. Only you should be in the picture.");
  if (all[0].detection.box.width < canvas.width * 0.18) throw new Error("Face is too far away. Hold the phone closer.");
  return Array.from(all[0].descriptor);
}

/* ---------- Live camera capture (no gallery uploads) ---------- */
async function capturePhoto(label) {
  // Admin exception: this user may punch without the camera (e.g. broken camera); location is still checked
  if (API.me()?.noCam === "1") { const g = geoGate(); if (!g.ok) throw new Error(g.text); if (!confirm(label + " now? (camera not required for you)")) throw new Error("Cancelled — attendance not marked."); return { photo: null, fix: bestFix(), face: null }; }
  // Admin → Settings → "Ways to check in / check out" (11 Dec 2026): camera and / or phone lock (fingerprint / PIN / pattern).
  // If Admin allowed only the phone lock but this phone has none, the camera is used so the employee is never stuck.
  const M = window.FP ? FP.methods() : { camera: true, lock: false };
  const lockOk = M.lock && !!window.FP && await FP.available();
  const useCam = M.camera || !lockOk;
  // APK (11 Dec 2026, user's choice): the 👆 button stays on screen next to the camera even though the app can't use it yet
  const showFp = lockOk || (M.lock && !!window.FP && FP.inApp());
  if (useCam && !navigator.mediaDevices?.getUserMedia) throw new Error("This browser can't open the camera.");
  const stream = !useCam ? null : await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 960 } }, audio: false })
    .catch(e => { if (e.name === "NotAllowedError" || e.name === "SecurityError") { camHelp(); throw new Error("Camera is not allowed. Follow the steps shown, then try again."); }
      if (/NotReadable|TrackStart|Abort/.test(e.name) && typeof camBusy === "function") { camBusy(); throw new Error("The camera is being used by another app. Close it and try again."); }
      throw new Error("Camera unavailable: " + e.message); });
  const box = document.createElement("div"); box.className = "cam"; box.id = "cam";
  box.innerHTML = `<video playsinline autoplay muted ${useCam ? "" : "hidden"}></video>${useCam ? "" : `<div class="nocam">Camera not used · confirm with your phone lock</div>`}
    <div class="hint" hidden></div>
    <div class="bar"><div class="gline"><i class="gdot"></i><span class="gl">Checking location…</span></div><div class="btns"><button class="btn ghost" data-a="x">Cancel</button><button class="btn" data-a="c" disabled ${useCam ? "" : "hidden"}>📷 ${label}<small class="gtxt">Checking location…</small></button><button class="btn fpb" data-a="f" hidden disabled>${window.FP ? FP.icon : "👆"}${label}</button></div></div>`;
  document.body.append(box);
  const v = $("video", box); if (stream) v.srcObject = stream;
  const cap = $('[data-a="c"]', box);
  const fpb = $('[data-a="f"]', box);
  // GPS rule for this employee (office geo-fence, or anywhere if allowed): green dot = OK, red = not; both buttons follow it
  const tick = () => { const g = geoGate(); box.classList.toggle("in", g.ok); $(".gtxt", box).textContent = g.text; $(".gl", box).textContent = g.text; cap.disabled = !g.ok; if (!fpBusy) fpb.disabled = !g.ok; };
  let fpBusy = false;
  tick(); const iv = setInterval(tick, 500);
  const stop = () => { clearInterval(iv); stream?.getTracks().forEach(t => t.stop()); box.remove(); };
  if (showFp) { fpb.hidden = false; box.classList.add("has-fp"); }
  // current camera picture with date stamp; null when the picture is blank / dark (covered lens)
  const grab = () => {
    if (!v.videoWidth) return { photo: null, blank: true };
    const w = Math.min(720, v.videoWidth), h = Math.round(w * v.videoHeight / v.videoWidth);
    const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d");
    x.translate(w, 0); x.scale(-1, 1); x.drawImage(v, 0, 0, w, h); x.setTransform(1, 0, 0, 1, 0, 0);
    // simple liveness hint: reject an almost uniform frame (covered lens / black screen)
    const d = x.getImageData(0, 0, w, h).data; let sum = 0, sq = 0, n = 0;
    for (let i = 0; i < d.length; i += 400) { const g = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += g; sq += g * g; n++; }
    if (Math.sqrt(sq / n - (sum / n) ** 2) < 12) return { photo: null, blank: true };
    const stamp = new Date().toLocaleString("en-IN");
    x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(0, h - 34, w, 34); x.fillStyle = "#fff"; x.font = "bold 18px system-ui"; x.fillText(stamp, 12, h - 11);
    return { photo: c.toDataURL("image/jpeg", 0.72), blank: false };
  };
  return new Promise((res, rej) => {
    let busy = false;
    box.onclick = async e => {
      const a = e.target.closest("[data-a]")?.dataset.a; if (!a) return;
      if (a === "x") { stop(); rej(new Error("Cancelled — attendance not marked.")); return; }
      if (!geoGate().ok) return;
      if (a === "f") {   // fingerprint: the phone's own fingerprint / screen-lock prompt; no face match
        if (busy || fpBusy) return; fpBusy = true; fpb.disabled = true; $(".hint", box).hidden = true;
        try { await FP.verify(); }
        catch (err) {
          fpBusy = false; fpb.disabled = !geoGate().ok;
          $(".hint", box).hidden = false; $(".hint", box).textContent = err?.name === "NotAllowedError" ? "Fingerprint cancelled — try again or use the camera" : (err?.message || "Fingerprint not confirmed");
          return;
        }
        if (busy) return; busy = true;
        const g = grab(), fix = bestFix(); stop(); res({ photo: g.photo, fix, face: null, method: "fp" }); return;
      }
      if (!v.videoWidth) return;
      const g = grab();
      if (g.blank) { $(".hint", box).hidden = false; $(".hint", box).textContent = "Image too dark or blank — face the camera in good light"; return; }
      if (busy) return; busy = true;
      const fix = bestFix(); stop(); res({ photo: g.photo, fix, face: null });
    };
  });
}

async function doPunch(type) {
  const pm = $("#pmsg"), btn = $("#punch");
  btn.disabled = true; pm.innerHTML = "";
  try {
    const { photo, fix, face, method } = await capturePhoto(type === "IN" ? "CHECK IN" : "CHECK OUT");
    const device = `${navigator.userAgent.slice(0, 160)} | ${screen.width}x${screen.height}`;
    const ev = await API.punch(type, { fix, prevFix: G.prev, photo, device, face, method });
    window._redraw(); $("#pmsg").innerHTML = `<div class="okm">Checked ${type === "IN" ? "in" : "out"} at ${tm(ev?.ts || Date.now())}.${ev?.queued ? " No internet: saved on this phone, it will be sent by itself when the internet is back (keep the app open or open it again)." : ""}</div>`;
  } catch (e) { pm.innerHTML = `<div class="err">${esc(e.message)}</div>`; btn.disabled = false; }
}

/* ---------- Admin ---------- */
const TABS = [["today", "Today"], ["employees", "Employees"], ["offices", "Offices"], ["reports", "Reports"], ["alerts", "Alerts"], ["biometric", "Biometric (Phase 2)"]];
function viewAdmin(tab) {
  const unread = API.db.notes.filter(n => !n.read).length;
  app.innerHTML = `<nav class="tabs">${TABS.map(([k, l]) => `<a href="#/admin/${k}" class="${k === tab ? "on" : ""}">${l}${k === "alerts" && unread ? ` (${unread})` : ""}</a>`).join("")}</nav><div id="pane"></div>`;
  ({ today: adToday, employees: adEmployees, offices: adOffices, reports: adReports, alerts: adAlerts, biometric: adBio, leaves: adLeaves, holidays: adHolidays })[tab]?.($("#pane"));
}

function dayRows(day) {
  const now = Date.now(), isToday = day === dayKey(now);
  return API.db.employees.map(e => {
    const evs = API.events(e.id, day);
    const endOfDay = new Date(day + "T23:59:59").getTime();
    const s = summarise(evs, isToday ? now : Math.min(endOfDay, now));
    return { e, s, evs, day, office: API.officeOf(e) };
  });
}

function adToday(p, day = dayKey(Date.now())) {
  const rows = dayRows(day), st = API.db.employees.filter(e => e.status === "Active");
  const act = rows.filter(r => r.e.status === "Active");
  const present = act.filter(r => r.s.firstIn), cin = act.filter(r => r.s.status.startsWith("Checked in"));
  const inside = cin.filter(r => r.s.status.endsWith("inside")), outside = cin.filter(r => !r.s.status.endsWith("inside"));
  const depts = [...new Set(API.db.employees.map(e => e.dept).filter(Boolean))];
  p.innerHTML = `<div class="tiles">
    <div class="tile"><b>${st.length}</b><span>Total employees</span></div><div class="tile hero"><b>${present.length}</b><span>Present</span></div>
    <div class="tile"><b>${inside.length}</b><span>Inside office now</span></div><div class="tile"><b>${outside.length}</b><span>Outside / not tracked</span></div>
    <div class="tile"><b>${act.length - present.length}</b><span>Not checked in</span></div><div class="tile"><b>${act.filter(r => r.s.status === "Checked out").length}</b><span>Checked out</span></div>
    <div class="tile"><b>${act.filter(r => r.s.gaps || r.s.flags).length}</b><span>Incomplete / flagged</span></div></div>
  <div class="filters"><div><label>Date</label><input type="date" id="fd" value="${day}"></div>
    <div><label>Department</label><select id="fdep"><option value="">All</option>${depts.map(d => `<option>${esc(d)}</option>`).join("")}</select></div>
    <div><label>Employee</label><input id="fq" placeholder="Name or ID"></div></div>
  <div class="scroll"><table class="tbl"><thead><tr><th>Employee</th><th>Department</th><th>First check-in</th><th>Last check-out</th><th>Inside</th><th>Outside</th><th class="hide-m">Not tracked</th><th>GPS off</th><th>Status</th></tr></thead><tbody id="tb"></tbody></table></div>`;
  const fill = () => {
    const dep = $("#fdep").value, q = $("#fq").value.toLowerCase();
    const list = rows.filter(r => (!dep || r.e.dept === dep) && (!q || (r.e.name + r.e.id).toLowerCase().includes(q)));
    $("#tb").innerHTML = list.map((r, i) => `<tr class="click" data-i="${rows.indexOf(r)}"><td><b>${esc(r.e.name)}</b> <span class="muted small">${esc(r.e.id)}</span></td><td>${esc(r.e.dept)}</td><td>${tm(r.s.firstIn)}</td><td>${tm(r.s.lastOut)}</td><td>${dur(r.s.inside)}</td><td>${dur(r.s.outside)}</td><td class="hide-m">${dur(r.s.unknown)}</td><td>${r.s.gpsOff ? `<b style="color:#B3261E">${dur(r.s.gpsOff)}</b>` : "—"}</td><td>${statusPill(r.s)}</td></tr>`).join("") || `<tr><td colspan="9" class="muted">No employees match.</td></tr>`;
  };
  fill(); $("#fdep").onchange = fill; $("#fq").oninput = fill;
  $("#fd").onchange = e => adToday(p, e.target.value);
  $("#tb").onclick = e => { const tr = e.target.closest("tr[data-i]"); if (tr) showDetail(rows[tr.dataset.i]); };
}
const statusPill = s => `<span class="pill ${s.status === "Absent" ? "grey" : s.status.endsWith("inside") || s.status === "Checked out" ? "ok" : "warn"}">${s.status}</span>${s.flags ? ' <span class="pill bad">GPS flag</span>' : ""}`;

function modal(html) {
  const m = document.createElement("div"); m.className = "modal"; m.innerHTML = `<div class="card">${html}</div>`;
  m.onclick = e => { if (e.target === m || e.target.dataset.close != null) m.remove(); };
  document.body.append(m); return m;
}
function showDetail(r) {
  const ph = r.evs.filter(e => e.photo || e.photoPurged || e.method === "fp");  // earlier check-out photos are dropped (only first in + last out are kept)
  const samples = API.db.samples.filter(s => s.empId === r.e.id && s.day === r.day);
  const md = modal(`<div class="row" style="justify-content:space-between"><h2 style="margin:0">${esc(r.e.name)} · ${r.day}</h2><button class="btn ghost sm" data-close>Close</button></div>
    <p class="muted small">${esc(r.e.id)} · ${esc(r.e.dept)} · ${esc(r.e.designation)} · ${esc(r.office?.name || "")}</p>
    <div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
      <div class="kv"><span>First in</span><b>${tm(r.s.firstIn)}</b></div><div class="kv"><span>Last out</span><b>${tm(r.s.lastOut)}</b></div>
      <div class="kv"><span>Inside</span><b>${dur(r.s.inside)}</b></div><div class="kv"><span>Outside</span><b>${dur(r.s.outside)}</b></div>${r.s.awayList?.length ? `<div class="kv" style="grid-column:1/-1"><span>Out of geo-fence</span><b>${esc(awayText(r.s))}</b></div>` : ""}
      <div class="kv"><span>Not tracked</span><b>${dur(r.s.unknown)}</b></div><div class="kv"><span>GPS off (info only)</span><b>${dur(r.s.gpsOff)}${r.s.gpsOffList.length ? ` · ${r.s.gpsOffList.map(([a, b]) => `${tm(a)}→${b ? tm(b) : "now"}`).join(", ")}` : ""}</b></div><div class="kv"><span>In → out span</span><b>${dur(r.s.span)}</b></div><div class="kv"><span>Exits</span><b>${r.s.exits}</b></div></div>
    <h3 style="margin-top:16px">Photos</h3><div class="photos">${ph.map(e => e.photo ? `<figure><img src="${e.photo}" alt=""><figcaption>${e.kind} ${tm(e.ts)}${e.method === "fp" ? " · 👆 Fingerprint" : ""} · ${e.dist} m · ±${e.accuracy} m</figcaption></figure>` : e.method === "fp" && !e.photoPurged ? `<figure><figcaption>${e.kind} ${tm(e.ts)} · 👆 Fingerprint (no photo) · ${e.dist} m · ±${e.accuracy} m</figcaption></figure>` : `<figure><figcaption>${e.kind} ${tm(e.ts)}: photo purged (demo storage full)</figcaption></figure>`).join("") || '<span class="muted">None</span>'}</div>
    <h3 style="margin-top:16px">Exit / re-entry history</h3>${timeline(r.evs)}
    <h3 style="margin-top:16px">${isLive(r.e) ? "Live tracking" : "Location history"} (${samples.length} points)</h3>
    ${isLive(r.e) ? `<div id="trkmap" style="height:300px;border-radius:12px;margin:6px 0 10px"></div><p class="small" id="triplist"></p>` : ""}${isLive(r.e) ? `<p class="muted small">Live tracking on: points are saved only while travelling (moved 50 m or more), nothing while staying in one place. Kept for ${liveDays()} days (more with a live tracking package). Punch time and place are kept as per the data retention.</p>` : ""}
    <div class="scroll" style="max-height:240px"><table class="tbl"><thead><tr><th>Time</th><th>Lat, Lng</th><th>Accuracy</th><th>Distance</th><th>Inside</th></tr></thead><tbody>
    ${samples.map(s => `<tr><td>${tm(s.ts)}</td><td>${s.lat.toFixed(6)}, ${s.lng.toFixed(6)}</td><td>±${s.accuracy} m</td><td>${s.dist} m</td><td>${s.inside ? "Yes" : "No"}${s.flags?.length ? ` <span class="pill bad">${esc(s.flags.join("; "))}</span>` : ""}</td></tr>`).join("") || "<tr><td colspan=5 class=muted>No samples</td></tr>"}</tbody></table></div>
    <h3 style="margin-top:16px">Punch details</h3><div class="scroll" style="max-height:200px"><table class="tbl"><thead><tr><th>Event</th><th>Source</th><th>Lat, Lng</th><th>Device</th><th>IP</th></tr></thead><tbody>
    ${r.evs.filter(e => e.kind === "IN" || e.kind === "OUT").map(e => `<tr><td>${e.kind} ${tm(e.ts)}</td><td>${e.source}</td><td>${e.lat != null ? e.lat.toFixed(6) + ", " + e.lng.toFixed(6) : "—"}</td><td title="${esc(e.device)}">${esc((e.device || "").slice(0, 40))}</td><td>${esc(e.ip || "—")}</td></tr>`).join("")}</tbody></table></div>`);
  const mapEl = md?.querySelector?.("#trkmap");
  if (mapEl && window.L) setTimeout(() => {
    const map = L.map(mapEl), pts = samples.map(s => [s.lat, s.lng]);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(map);
    const o = r.office, fs = { color: "#E01828", weight: 1, fillOpacity: .05 };
    if (o) (o.shape === "quad" ? L.polygon(quadOuter(o), fs) : o.shape === "rect" ? L.polygon(rectCorners(o), fs) : L.circle([o.lat, o.lng], { radius: o.radius, ...fs })).addTo(map);
    // trips: consecutive travel points; a pause of 10+ minutes (stayed within 50 m) starts a new trip
    const trips = []; samples.forEach((s, i) => { if (!i || s.ts - samples[i - 1].ts > 600000) trips.push([]); trips.at(-1).push(s); });
    const TC = ["#2563eb", "#9333ea", "#0891b2", "#ea580c", "#16a34a"];
    trips.forEach((t, i) => { const km = t.slice(1).reduce((a, s, j) => a + distanceM(t[j], s), 0) / 1000;
      L.polyline(t.map(s => [s.lat, s.lng]), { color: TC[i % TC.length], weight: 4 }).bindTooltip(`Trip ${i + 1}: ${tm(t[0].ts)} → ${tm(t.at(-1).ts)} · ${km.toFixed(1)} km`).addTo(map); });
    const tl = md.querySelector("#triplist"); if (tl) tl.innerHTML = trips.length ? trips.map((t, i) => `Trip ${i + 1}: ${tm(t[0].ts)} → ${tm(t.at(-1).ts)} · ${(t.slice(1).reduce((a, s, j) => a + distanceM(t[j], s), 0) / 1000).toFixed(1)} km`).join("<br>") : "No travel recorded (stayed in one place).";
    samples.forEach(s => L.circleMarker([s.lat, s.lng], { radius: 3, color: "#2563eb", fillOpacity: 1 }).bindTooltip(tm(s.ts)).addTo(map));
    const P = r.evs.filter(e => (e.kind === "IN" || e.kind === "OUT") && e.lat != null);
    P.forEach(e => L.circleMarker([e.lat, e.lng], { radius: 7, color: e.kind === "IN" ? "#16a34a" : "#E01828", fillOpacity: .9 }).bindTooltip(`${e.kind} ${tm(e.ts)}`).addTo(map));
    const all = [...pts, ...P.map(e => [e.lat, e.lng])];
    if (all.length) map.fitBounds(L.latLngBounds(all).pad(0.2), { maxZoom: 18 }); else map.setView([r.office.lat, r.office.lng], 16);
  }, 80);
}

/* Employees */
const EF = [["id", "Employee ID"], ["name", "Employee name"], ["mobile", "Mobile number"], ["email", "Gmail ID"], ["dept", "Department"], ["designation", "Designation"], ["manager", "Reporting manager (Emp ID)"], ["bioId", "Biometric machine ID (Phase 2)"]];
function adEmployees(p) {
  const E = API.db.employees;
  p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Employees (${E.length})</h2><button class="btn red" id="add">Add employee</button></div>
  <div class="scroll"><table class="tbl"><thead><tr><th>ID</th><th>Name</th><th>Mobile</th><th>Department</th><th>Designation</th><th>Office</th><th>Role</th><th>Status</th><th>Phone</th><th>Face</th><th></th></tr></thead><tbody>
  ${E.map((e, i) => `<tr><td>${esc(e.id)}</td><td>${esc(e.name)}</td><td>${esc(e.mobile)}</td><td>${esc(e.dept)}</td><td>${esc(e.designation)}</td><td>${esc(API.officeOf(e)?.name || "—")}</td><td>${e.role}</td><td><span class="pill ${e.status === "Active" ? "ok" : "grey"}">${e.status}</span></td>
    <td>${e.device ? `<span class="pill ok" title="${esc(e.deviceInfo)}">Linked</span> <button class="btn ghost sm" data-rd="${e.id}">Reset</button>` : '<span class="pill grey">None yet</span>'}</td>
    <td>${e.face ? `${e.facePhoto ? `<img src="${e.facePhoto}" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover;vertical-align:middle">` : ""} <button class="btn ghost sm" data-rf="${e.id}">Reset</button>` : '<span class="pill grey">Not registered</span>'}</td>
    <td><button class="btn ghost sm" data-i="${i}">Edit</button></td></tr>`).join("")}</tbody></table></div>`;
  $("#add").onclick = () => empForm({ status: "Active", role: "employee", office: API.db.offices[0]?.id }, true);
  p.querySelector("tbody").onclick = e => {
    const rd = e.target.closest("[data-rd]"), rf = e.target.closest("[data-rf]"), b = e.target.closest("[data-i]");
    if (rd) resetPhoneForm(rd.dataset.rd);
    else if (rf && confirm("Clear the registered face? Their next check-in photo becomes the new registered face.")) { API.resetFace(rf.dataset.rf); route(); }
    else if (b) empForm({ ...E[b.dataset.i] }, false);
  };
}
function empForm(emp, isNew) {
  const m = modal(`<h2>${isNew ? "Add" : "Edit"} employee</h2><form id="ef"><div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">
    ${EF.map(([k, l]) => `<div><label>${l}</label><input name="${k}" value="${esc(emp[k] || "")}" ${k === "id" && !isNew ? "readonly" : ""}></div>`).join("")}
    <div><label>Assigned office</label><select name="office">${API.db.offices.map(o => `<option value="${o.id}" ${o.id === emp.office ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div>
    <div><label>Employment status</label><select name="status">${["Active", "Inactive"].map(s => `<option ${s === emp.status ? "selected" : ""}>${s}</option>`).join("")}</select></div>
    <div><label>Role</label><select name="role">${ROLES.map(([k, l]) => `<option value="${k}" ${k === emp.role ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    ${(window.empExtraFields || (() => ""))(emp)}</div>
    <div id="em"></div><div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#ef", m).onsubmit = e => {
    e.preventDefault();
    try { API.saveEmployee(Object.fromEntries(new FormData(e.target)), isNew); m.remove(); route(); }
    catch (err) { $("#em", m).innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

/* Offices (interactive map) */
function adOffices(p) {
  const O = API.db.offices;
  p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><h2 style="margin:0">Office geo-fences</h2><button class="btn red" id="add">Add office</button></div>
  ${O.map((o, i) => `<div class="card row" style="justify-content:space-between"><div><b>${esc(o.name)}</b> <span class="pill ${o.active ? "ok" : "grey"}">${o.active ? "Active" : "Inactive"}</span><div class="muted small">${esc(o.address)} · ${o.lat.toFixed(6)}, ${o.lng.toFixed(6)} · ${fenceText(o)} · ${o.start}–${o.end} · ${API.db.employees.filter(e => e.office === o.id).length} employees</div></div><button class="btn ghost sm" data-i="${i}">Edit</button></div>`).join("")}`;
  $("#add").onclick = () => officeForm({ name: "", address: "", lat: 28.6139, lng: 77.2090, radius: 50, start: "10:00", end: "19:00", active: true });
  p.onclick = e => { const b = e.target.closest("[data-i]"); if (b) officeForm({ ...O[b.dataset.i] }); };
}
/* "28.613939, 77.209021", "28.613939 77.209021", 28°36'50.2"N 77°12'32.5"E, or a Google Maps link (@lat,lng / q=lat,lng / !3dlat!4dlng) → [lat, lng] with full digits */
function parseLatLng(t) {
  t = String(t || "").trim(); if (!t) return null;
  try { t = decodeURIComponent(t); } catch (e) {}
  const ok = (a, b) => isFinite(a) && isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180 && !(a === 0 && b === 0) ? [+(+a).toFixed(7), +(+b).toFixed(7)] : null;
  let x = t.match(/!3d(-?\d+\.?\d*)!4d(-?\d+\.?\d*)/) || t.match(/[@?&](?:q=|ll=|query=|destination=)?(-?\d+\.\d+)\s*,\s*(-?\d+\.\d+)/);
  if (x) return ok(+x[1], +x[2]);
  const dms = [...t.matchAll(/(\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['′]\s*)?(?:(\d+(?:\.\d+)?)\s*["″]\s*)?([NSEW])?/gi)];
  if (dms.length >= 2) { const v = dms.slice(0, 2).map(d => { let n = +d[1] + (+d[2] || 0) / 60 + (+d[3] || 0) / 3600; if (/[SW]/i.test(d[4] || "")) n = -n; return n; });
    if (/[EW]/i.test(dms[0][4] || "") && /[NS]/i.test(dms[1][4] || "")) v.reverse(); return ok(v[0], v[1]); }
  x = t.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
  return x ? ok(+x[1], +x[2]) : null;
}
function officeForm(o) {
  const m = modal(`<h2>${o.id ? "Edit" : "Add"} office</h2><form id="of"><div class="grid2" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
    <div><label>Office name</label><input name="name" value="${esc(o.name)}" required></div><div><label>Address</label><input name="address" value="${esc(o.address)}"></div>
    <div style="grid-column:1/-1"><label>Full location – paste latitude, longitude together</label><div class="row" style="gap:8px;flex-wrap:nowrap"><input id="llp" placeholder="e.g. 28.613939, 77.209021  or a Google Maps link" style="flex:1"><button type="button" class="btn ghost sm" id="llgo">Go</button></div><div class="muted small" id="llh">Google Maps: right-click the place → click the numbers to copy → paste here.</div></div>
    <div><label>Latitude</label><input name="lat" value="${o.lat}" inputmode="decimal"></div><div><label>Longitude</label><input name="lng" value="${o.lng}" inputmode="decimal"></div>
    <div><label>Geo-fence type</label><select name="shape"><option value="circle" ${!o.shape || o.shape === "circle" ? "selected" : ""}>Radius (circle)</option><option value="quad" ${o.shape === "quad" ? "selected" : ""}>Boundary – draw 4 corners</option><option value="rect" ${o.shape === "rect" ? "selected" : ""}>Rectangle by size (width × length)</option></select></div>
    <div class="fc-c"><label>Geo-fence radius (m)</label><input name="radius" type="number" min="10" max="2000" value="${o.radius}"></div>
    <div class="fc-r"><label>Boundary width (m)</label><input name="rectW" type="number" min="5" max="3000" value="${o.rectW || 60}"></div>
    <div class="fc-r"><label>Boundary length (m)</label><input name="rectL" type="number" min="5" max="3000" value="${o.rectL || 40}"></div>
    <div class="fc-r"><label>Rotate (degrees)</label><input name="rectAngle" type="number" min="-180" max="180" step="1" value="${o.rectAngle || 0}"></div>
    <div class="fc-p"><label>Extra area around boundary (m)</label><input name="rectPad" type="number" min="0" max="200" value="${o.rectPad || 0}"></div>
    <div><label>Status</label><select name="active"><option value="1" ${o.active ? "selected" : ""}>Active</option><option value="" ${o.active ? "" : "selected"}>Inactive</option></select></div>
    <div><label>Work starts</label><input name="start" type="time" value="${o.start}"></div><div><label>Work ends</label><input name="end" type="time" value="${o.end}"></div></div>
    <div class="shpbar" style="margin:12px 0 0"><b class="small">Geo-fence shape:</b> <button type="button" class="btn ghost sm" data-shp="circle">⭕ Circle</button> <button type="button" class="btn ghost sm" data-shp="quad">✏️ Draw shape (4 corners)</button> <button type="button" class="btn ghost sm" data-shp="rect">▭ Rectangle by size</button></div>
    <p class="muted small fc-np" style="margin:10px 0 0">Click the map or drag the pin to set the office centre. <button type="button" class="btn ghost sm" id="here">Use my current location</button></p>
    <p class="small fc-q" style="margin:10px 0 0"><button type="button" class="btn ghost sm" id="drawb">✏️ Draw again</button> <span class="muted" id="drawh"></span></p>
    <div id="map"></div><div id="om"></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  const f = $("#of", m); window.__ofRef = null;
  if (isFinite(o.refLat) && isFinite(o.refLng)) $("#llp", m).value = `${o.refLat}, ${o.refLng}`;
  let Q = qPts(o);   // 4 corners [lat,lng]
  // 21 Dec 2026: the shape was only inside the "Geo-fence type" list, so Admins did not find it; same choice as buttons above the map
  m.querySelectorAll("[data-shp]").forEach(b => b.onclick = () => { f.shape.value = b.dataset.shp; f.shape.dispatchEvent(new Event("change")); });
  const show = () => { const s = f.shape.value; m.querySelectorAll("[data-shp]").forEach(b => { const on = b.dataset.shp === s; b.classList.toggle("red", on); b.classList.toggle("ghost", !on); }); const vis = (c, on) => m.querySelectorAll(c).forEach(x => x.style.display = on ? "" : "none");
    vis(".fc-c", s === "circle"); vis(".fc-r", s === "rect"); vis(".fc-p", s !== "circle"); vis(".fc-q", s === "quad"); vis(".fc-np", s !== "quad"); };
  let draw = show; f.shape.onchange = () => draw(); show();
  if (!window.L) { $("#map", m).innerHTML = '<p class="muted" style="padding:12px">Map could not load (offline). Enter latitude/longitude directly.</p>'; }
  else {
    const map = L.map($("#map", m)).setView([o.lat, o.lng], 18);
    const street = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, maxNativeZoom: 19, attribution: "© OpenStreetMap" });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 20, maxNativeZoom: 19, attribution: "Imagery © Esri" });
    const labels = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}", { maxZoom: 20, maxNativeZoom: 19 });
    const hybrid = L.layerGroup([sat, labels]);
    (localStorage.getItem("cg-mapview") === "sat" ? hybrid : street).addTo(map);
    L.control.layers({ "Map": street, "Satellite": hybrid }, null, { collapsed: innerWidth < 700 }).addTo(map);
    map.on("baselayerchange", e => localStorage.setItem("cg-mapview", e.layer === hybrid ? "sat" : "map"));
    const pin = L.marker([o.lat, o.lng], { draggable: true }).addTo(map), circ = L.circle([o.lat, o.lng], { radius: o.radius, color: "#E01828" }).addTo(map);
    // 21 Dec 2026: the site's latitude / longitude stays visible on the map for every shape (box at the bottom + label on the pin)
    const llBox = L.control({ position: "bottomleft" });
    llBox.onAdd = () => { const d = L.DomUtil.create("div"); d.style.cssText = "background:#fff;padding:6px 10px;border-radius:8px;box-shadow:0 1px 4px #0005;font:600 13px system-ui;color:#111;user-select:all"; L.DomEvent.disableClickPropagation(d); return d; };
    llBox.addTo(map);
    const llTxt = () => `${(+f.lat.value).toFixed(7).replace(/0+$/, "").replace(/\.$/, "")}, ${(+f.lng.value).toFixed(7).replace(/0+$/, "").replace(/\.$/, "")}`;
    pin.bindTooltip("", { permanent: true, direction: "top", offset: [0, -38], className: "llpin" });
    // 21 Dec 2026: the location the Admin pasted / typed stays on the map as its own point (orange), whatever shape is drawn around it; saved as refLat / refLng
    let REF = isFinite(o.refLat) && isFinite(o.refLng) ? [+o.refLat, +o.refLng] : null;
    const refMk = L.marker([o.lat, o.lng], { interactive: false, keyboard: false, zIndexOffset: 1000, icon: L.divIcon({ className: "", html: `<div style="width:18px;height:18px;border-radius:50%;background:#f97316;border:3px solid #fff;box-shadow:0 0 0 2px #f97316,0 1px 4px #0008"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] }) })
      .bindTooltip("", { permanent: true, direction: "bottom", offset: [0, 10] });
    const f7 = v => (+v).toFixed(7).replace(/0+$/, "").replace(/\.$/, "");
    const setRef = (lat, lng) => { REF = [+(+lat).toFixed(7), +(+lng).toFixed(7)]; refMk.setLatLng(REF).addTo(map); refMk.setTooltipContent(`📌 Location point: ${f7(REF[0])}, ${f7(REF[1])}`); showLL(); };
    const showLL = () => { const t = llTxt(), s = f.shape.value;
      llBox.getContainer().innerHTML = (REF ? `<div style="color:#c2410c">📌 Location point: ${f7(REF[0])}, ${f7(REF[1])}</div>` : "") + `<div>📍 ${s === "quad" ? "Boundary centre" : "Site centre"}: ${t}</div>`; pin.setTooltipContent(t); };
    const set = (lat, lng) => { f.lat.value = +lat.toFixed(7); f.lng.value = +lng.toFixed(7); pin.setLatLng([lat, lng]); circ.setLatLng([lat, lng]); draw(); };
    // 4-corner boundary: click 4 points; each corner can be dragged with the mouse afterwards
    const qOuter = L.polygon([[o.lat, o.lng]], { color: "#E01828", dashArray: "6 4", weight: 1 }), qCore = L.polygon([[o.lat, o.lng]], { color: "#E01828", weight: 2 }), qDots = L.layerGroup();
    const hint = $("#drawh", m);
    const quadObj = () => ({ lat: +f.lat.value, lng: +f.lng.value, shape: "quad", quad: Q, rectPad: +f.rectPad.value || 0 });
    const drawQuad = () => {
      qDots.clearLayers();
      Q.forEach((p, i) => {
        const mk = L.marker(p, { draggable: true, icon: L.divIcon({ className: "", html: `<div style="width:16px;height:16px;border-radius:50%;background:#2563eb;border:2px solid #fff;box-shadow:0 0 3px #0008;cursor:move"></div>`, iconSize: [16, 16], iconAnchor: [8, 8] }) }).addTo(qDots);
        mk.on("drag", () => { const ll = mk.getLatLng(); Q[i] = [ll.lat, ll.lng]; paintQuad(); });
        mk.on("dragend", () => { Q = sortQuad(Q); centre(); drawQuad(); });
      });
      if (Q.length === 4) {   // centre handle: drag it to move the whole boundary
        const c0 = quadCentre(Q), start = Q.map(p => [...p]);
        const mv = L.marker(c0, { draggable: true, title: "Drag to move the whole boundary", icon: L.divIcon({ className: "", html: `<div style="width:30px;height:30px;border-radius:50%;background:#fff;border:2px solid #E01828;box-shadow:0 0 4px #0008;display:grid;place-items:center;font-size:18px;color:#E01828;cursor:move">✥</div>`, iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(qDots);
        mv.on("drag", () => { const ll = mv.getLatLng(), dl = ll.lat - c0[0], dg = ll.lng - c0[1]; Q = start.map(p => [p[0] + dl, p[1] + dg]); paintQuad(); });
        mv.on("dragend", () => { centre(); drawQuad(); });
      }
      paintQuad();
    };
    const centre = () => { if (Q.length === 4) { const c = quadCentre(Q); f.lat.value = +c[0].toFixed(7); f.lng.value = +c[1].toFixed(7); } if (typeof showLL === "function") showLL(); };
    const paintQuad = () => {
      if (Q.length < 4) { qCore.setLatLngs(Q.length ? Q : [[o.lat, o.lng]]); map.removeLayer(qOuter); hint.textContent = `Click corner ${Q.length + 1} of 4 on the map.`; return; }
      const ok = quadConvex(Q);
      qCore.setStyle({ color: ok ? "#E01828" : "#f59e0b" }).setLatLngs(Q);
      if (ok && (+f.rectPad.value || 0) > 0) qOuter.setLatLngs(quadOuter(quadObj())).addTo(map); else map.removeLayer(qOuter);
      hint.textContent = ok ? "Drag a blue corner to reshape, or the ✥ centre to move the whole boundary." : "The corners cross or dent inwards; drag them to make a proper 4-sided shape.";
    };
    $("#drawb", m).onclick = () => { Q = []; drawQuad(); };
    map.on("click", e => {
      if (f.shape.value === "quad") { if (Q.length < 4) { Q.push([e.latlng.lat, e.latlng.lng]); if (Q.length === 4) { Q = sortQuad(Q); centre(); } drawQuad(); } return; }
      set(e.latlng.lat, e.latlng.lng);
    });
    pin.on("dragend", () => { const p = pin.getLatLng(); set(p.lat, p.lng); });
    const rect = L.polygon([[o.lat, o.lng]], { color: "#E01828", dashArray: "6 4" }), core = L.polygon([[o.lat, o.lng]], { color: "#E01828", weight: 2, fill: false });
    const vals = () => ({ lat: +f.lat.value, lng: +f.lng.value, shape: "rect", rectW: +f.rectW.value, rectL: +f.rectL.value, rectAngle: +f.rectAngle.value, rectPad: +f.rectPad.value });
    draw = () => {
      show(); const s = f.shape.value;
      [circ, rect, core, qOuter, qCore, qDots, pin].forEach(l => map.removeLayer(l));
      if (s === "rect") { pin.addTo(map); rect.setLatLngs(rectCorners(vals())).addTo(map); core.setLatLngs(rectCorners({ ...vals(), rectPad: 0 })).addTo(map); }
      else if (s === "quad") { qCore.addTo(map); qDots.addTo(map); map.getContainer().style.cursor = "crosshair"; drawQuad(); showLL(); return; }
      else { pin.addTo(map); circ.addTo(map).setRadius(+f.radius.value || 10); }
      map.getContainer().style.cursor = "";
      showLL();
    };
    f.radius.oninput = draw; ["shape", "rectW", "rectL", "rectAngle", "rectPad"].forEach(n => f[n].oninput = f[n].onchange = draw); draw();
    [f.lat, f.lng].forEach(i => i.onchange = () => { const ll = parseLatLng(i.value); if (ll) { f.lat.value = ll[0]; f.lng.value = ll[1]; } const a = +f.lat.value, b = +f.lng.value; if (isFinite(a) && isFinite(b)) { set(a, b); setRef(a, b); map.panTo([a, b]); } });
    // 21 Dec 2026: paste the full location ("28.613939, 77.209021", 28°36'50"N 77°12'32"E or a Google Maps link) in one go
    const llGo = () => { const ll = parseLatLng($("#llp", m).value), h = $("#llh", m);
      if (!ll) { h.innerHTML = '<span style="color:#E01828">Could not read a location. Paste like 28.613939, 77.209021</span>'; return; }
      set(ll[0], ll[1]); f.lat.value = ll[0]; f.lng.value = ll[1]; setRef(ll[0], ll[1]); map.setView([ll[0], ll[1]], 19); h.textContent = `Set: ${ll[0]}, ${ll[1]}` + (f.shape.value === "quad" ? " – now click the 4 corners around it." : ""); };
    $("#llgo", m).onclick = llGo; $("#llp", m).onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); llGo(); } }; $("#llp", m).onpaste = () => setTimeout(llGo, 0);
    $("#here", m).onclick = () => navigator.geolocation.getCurrentPosition(p => { set(p.coords.latitude, p.coords.longitude); setRef(p.coords.latitude, p.coords.longitude); map.setView([p.coords.latitude, p.coords.longitude], 19); }, e => alert(e.message), { enableHighAccuracy: true });
    if (REF) setRef(REF[0], REF[1]);
    window.__ofRef = () => REF;
    if (Q.length === 4) map.fitBounds(L.latLngBounds(REF ? [...Q, REF] : Q).pad(0.4));
    setTimeout(() => map.invalidateSize(), 50);
  }
  f.onsubmit = e => {
    e.preventDefault(); const d = Object.fromEntries(new FormData(f));
    try {
      const RK = ["rectW", "rectL", "rectAngle", "rectPad", "quad"], s = d.shape;
      let r = {};
      if (s === "rect") r = { shape: "rect", rectW: +d.rectW, rectL: +d.rectL, rectAngle: +d.rectAngle || 0, rectPad: +d.rectPad || 0 };
      if (s === "quad") { if (Q.length !== 4) throw new Error("Click all 4 corners of the boundary on the map."); if (!quadConvex(Q)) throw new Error("The 4 corners must make a proper 4-sided shape (no crossing or inward dent)."); r = { shape: "quad", quad: Q.map(p => ({ lat: +p[0].toFixed(7), lng: +p[1].toFixed(7) })), rectPad: +d.rectPad || 0 }; }
      const base = { ...o }; RK.forEach(k => delete base[k]); delete base.shape;
      RK.forEach(k => delete d[k]); delete d.shape;
      const rf = window.__ofRef?.(); delete base.refLat; delete base.refLng;
      API.saveOffice({ ...base, ...d, ...r, ...(rf ? { refLat: rf[0], refLng: rf[1] } : {}), lat: +d.lat, lng: +d.lng, radius: s === "circle" ? +d.radius : 10, active: !!d.active }); m.remove(); route(); }
    catch (err) { $("#om", m).innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

/* Reports */
const REPORTS = [["daily", "Daily attendance"], ["monthly", "Monthly attendance"], ["employee", "Employee-wise"], ["department", "Department-wise"], ["late", "Late arrival"], ["early", "Early departure"], ["presence", "Total office presence"], ["outside", "Outside office duration"], ["missing", "Missing check-in / check-out"], ["gps", "GPS tracking exceptions"]];
function adReports(p) {
  const t = dayKey(Date.now()), m1 = t.slice(0, 8) + "01";
  p.innerHTML = `<div class="filters"><div><label>Report</label><select id="rt">${REPORTS.map(([k, l]) => `<option value="${k}">${l}</option>`).join("")}</select></div>
    <div><label>From</label><input type="date" id="rf" value="${m1}"></div><div><label>To</label><input type="date" id="rto" value="${t}"></div>
    <div><label>Department</label><select id="rd"><option value="">All</option>${[...new Set(API.db.employees.map(e => e.dept).filter(Boolean))].map(d => `<option>${esc(d)}</option>`).join("")}</select></div>
    <div><label>Employee</label><select id="re"><option value="">All</option>${API.db.employees.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join("")}</select></div></div>
    <div class="row noprint" style="margin-bottom:10px"><button class="btn red" id="run">Show report</button><button class="btn ghost" id="csv">CSV</button><button class="btn ghost" id="xls">Excel</button><button class="btn ghost" id="pdf">PDF / Print</button></div>
    <h2 id="rh"></h2><div class="scroll" id="rout"></div>`;
  let cur = null;
  const run = () => { cur = buildReport($("#rt").value, $("#rf").value, $("#rto").value, $("#rd").value, $("#re").value); $("#rh").textContent = cur.title; $("#rout").innerHTML = tableHtml(cur); };
  $("#run").onclick = run; ["rt", "rf", "rto", "rd", "re"].forEach(id => $("#" + id).onchange = run); run();
  $("#csv").onclick = () => download(cur.title + ".csv", "﻿" + [cur.head, ...cur.rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
  $("#xls").onclick = () => download(cur.title + ".xls", `<html><head><meta charset="utf-8"></head><body>${tableHtml(cur)}</body></html>`, "application/vnd.ms-excel");
  $("#pdf").onclick = () => print();
}
function download(name, data, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name.replace(/[^\w .-]/g, "_"); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const tableHtml = r => `<table class="tbl" border="1"><thead><tr>${r.head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${r.rows.map(x => `<tr>${x.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${r.head.length}">No records</td></tr>`}</tbody></table>`;
const toMin = hhmm => { const [h, m] = (hhmm || "0:0").split(":").map(Number); return h * 60 + m; };
const minOf = ts => { const d = new Date(ts); return d.getHours() * 60 + d.getMinutes(); };
/* Late grace (Admin → Settings → "Late grace in reports"):
   off   = no grace anywhere: 10:01 = 1 min late
   full  = within grace is on time; after grace, late is counted from shift start (10:12 = 12 min)
   after = within grace is on time; only minutes after the grace are late (10:12 = 2 min) */
const graceMode = () => API.db.settings.graceMode || "off";   // default off (company decision 10 Dec 2026); Admin can turn it on in Settings
const graceOf = sh => graceMode() === "off" ? 0 : +(sh?.grace ?? CFG.lateGraceMin) || 0;
const lateMinsOf = (ts, sh) => { const raw = minOf(ts) - toMin(sh.start), g = graceOf(sh); return raw <= g ? 0 : graceMode() === "after" ? raw - g : raw; };
function buildReport(type, from, to, dep, emp) {
  const days = []; for (let d = new Date(from + "T12:00"); dayKey(d) <= to && days.length < 370; d.setDate(d.getDate() + 1)) days.push(dayKey(d));
  const all = days.flatMap(d => dayRows(d)).filter(r => (!dep || r.e.dept === dep) && (!emp || r.e.id === emp) && r.e.status === "Active");
  const title = `${REPORTS.find(x => x[0] === type)[1]} ${from} to ${to}`;
  const base = r => [r.day, r.e.id, r.e.name, r.e.dept];
  const H = ["Date", "Emp ID", "Name", "Department"];
  const sumBy = (key, rows) => { const g = {}; rows.forEach(r => { const k = key(r); (g[k] ||= { k, days: 0, present: 0, inside: 0, outside: 0, unknown: 0, late: 0 }); const x = g[k]; x.days++; if (r.s.firstIn) x.present++; x.inside += r.s.inside; x.outside += r.s.outside; x.unknown += r.s.unknown; if (isLate(r)) x.late++; }); return Object.values(g); };
  const isLate = r => r.s.firstIn && r.office && minOf(r.s.firstIn) > toMin(r.office.start) + (graceMode() === "off" ? 0 : CFG.lateGraceMin);
  const isEarly = r => r.s.lastOut && r.office && minOf(r.s.lastOut) < toMin(r.office.end) - CFG.earlyGraceMin;
  switch (type) {
    case "daily": case "employee": return { title, head: [...H, "First in", "Last out", "Inside", "Outside", "Not tracked", "GPS off", "Exits", "Status", "Sources"], rows: all.map(r => [...base(r), tm(r.s.firstIn), tm(r.s.lastOut), dur(r.s.inside), dur(r.s.outside), dur(r.s.unknown), dur(r.s.gpsOff), r.s.exits, r.s.status, [...new Set(r.evs.map(e => e.source))].join("+")]) };
    case "monthly": return { title, head: ["Emp ID", "Name", "Department", "Days", "Present", "Absent", "Late", "Inside total", "Outside total"], rows: sumBy(r => r.e.id, all).map(x => { const e = API.db.employees.find(y => y.id === x.k); return [e.id, e.name, e.dept, x.days, x.present, x.days - x.present, x.late, dur(x.inside), dur(x.outside)]; }) };
    case "department": return { title, head: ["Department", "Employee-days", "Present", "Absent", "Late", "Inside total", "Outside total"], rows: sumBy(r => r.e.dept || "—", all).map(x => [x.k, x.days, x.present, x.days - x.present, x.late, dur(x.inside), dur(x.outside)]) };
    case "late": return { title, head: [...H, "Office start", "First in", "Late by"], rows: all.filter(isLate).map(r => [...base(r), r.office.start, tm(r.s.firstIn), dur((minOf(r.s.firstIn) - toMin(r.office.start)) * 60000)]) };
    case "early": return { title, head: [...H, "Office end", "Last out", "Early by"], rows: all.filter(isEarly).map(r => [...base(r), r.office.end, tm(r.s.lastOut), dur((toMin(r.office.end) - minOf(r.s.lastOut)) * 60000)]) };
    case "presence": return { title, head: [...H, "Inside office", "In → out span"], rows: all.filter(r => r.s.firstIn).map(r => [...base(r), dur(r.s.inside), dur(r.s.span)]) };
    case "outside": return { title, head: [...H, "Outside time", "Times out", "Went out", "Came back", "Periods"], rows: all.filter(r => r.s.awayList?.length).map(r => [...base(r), dur(r.s.outside), r.s.awayList.length, r.s.awayList.map(x => tm(x[0])).join(" "), r.s.awayList.map(x => x[1] ? tm(x[1]) : "still out").join(" "), awayText(r.s)]) };
    case "missing": { const today = dayKey(Date.now()); return { title, head: [...H, "Problem"], rows: all.filter(r => !r.s.firstIn || (r.day < today && r.s.status.startsWith("Checked in"))).map(r => [...base(r), r.s.firstIn ? "No check-out" : "No check-in"]) }; }
    case "gps": return { title, head: [...H, "Time", "Exception"], rows: all.flatMap(r => [...r.evs.filter(e => e.flags?.length).map(e => [...base(r), tm(e.ts), e.flags.join("; ")]), ...r.evs.filter(e => e.kind === "GAP_START").map(e => [...base(r), tm(e.ts), (e.cause === "gps" ? "GPS off: " : "Tracking gap: ") + (e.reason || "no location received")]), ...API.db.samples.filter(s => s.empId === r.e.id && s.day === r.day && s.flags?.length).map(s => [...base(r), tm(s.ts), s.flags.join("; ")])]) };
  }
}

/* Alerts + notification settings */
function adAlerts(p) {
  const N = [...API.db.notes].reverse().slice(0, 300), S = API.db.settings.notify;
  const K = { IN: "Successful check-in", OUT: "Successful check-out", EXIT: "Employee leaves office", ENTRY: "Employee re-enters office", MISSING: "Missing attendance", SPOOF: "Unusual GPS activity", GAP: "Incomplete location tracking" };
  p.innerHTML = `<div class="card"><h2>Notify me about</h2><div class="row">${Object.entries(K).map(([k, l]) => `<label style="font-weight:500;margin:0 14px 0 0;display:flex;gap:6px;align-items:center"><input type="checkbox" data-k="${k}" ${S[k] !== false ? "checked" : ""} style="width:auto"> ${l}</label>`).join("")}</div>
    <p class="muted small">Shown here in the portal. Email / WhatsApp delivery plugs into the same events once the backend is connected.</p></div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Alerts</h2><button class="btn ghost sm" id="mr">Mark all read</button></div>
    <ul class="notes" style="list-style:none;padding:0">${N.map(n => `<li>${n.read ? "" : "<b>●</b> "}<span class="muted small">${new Date(n.ts).toLocaleString("en-IN")}</span> · <span class="pill grey">${K[n.kind] || n.kind}</span> ${esc(n.text)}</li>`).join("") || "<li class=muted>No alerts yet.</li>"}</ul></div>`;
  p.querySelectorAll("[data-k]").forEach(c => c.onchange = () => { API.db.settings.notify[c.dataset.k] = c.checked; API.saveSettings(API.db.settings); });
  $("#mr").onclick = () => { API.db.notes.forEach(n => n.read = true); LocalServer.save(); route(); };
  // missing-attendance check: after office start + 1h, alert once per day per absent employee
  const today = dayKey(Date.now());
  API.db.employees.filter(e => e.status === "Active").forEach(e => {
    const o = API.officeOf(e); if (!o || minOf(Date.now()) < toMin(o.start) + 60) return;
    if (!API.events(e.id, today).some(x => x.kind === "IN") && !API.db.notes.some(n => n.kind === "MISSING" && n.empId === e.id && dayKey(n.ts) === today)) LocalServer.notify("MISSING", e.id, `${e.name} has not checked in today`);
  });
  LocalServer.save();
}

/* Phase 2: biometric devices */
function adBio(p) {
  const D = API.db.devices;
  p.innerHTML = `<div class="note" style="margin-bottom:12px">Phase 2. Each machine model is integrated through its own API, SDK, database or file export — evaluate the exact model before buying. Every connector converts its punches to the same format (<code>bioId, time, dir, method</code>) and they merge here with geo punches, de-duplicated by device + ID + timestamp, keeping the machine's original time.</div>
  <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Devices</h2><button class="btn red sm" id="add">Add device</button></div>
  <table class="tbl" style="margin-top:10px"><thead><tr><th>Name</th><th>Make / model</th><th>Type</th><th>Office</th><th>Integration</th><th>Last sync</th><th></th></tr></thead><tbody>
  ${D.map(d => `<tr><td>${esc(d.name)}</td><td>${esc(d.make)}</td><td>${esc(d.kind)}</td><td>${esc(API.db.offices.find(o => o.id === d.office)?.name || "")}</td><td>${esc(d.method)}</td><td>${d.lastSync ? new Date(d.lastSync).toLocaleString("en-IN") : "never"}</td><td><label class="btn ghost sm" style="margin:0">Import CSV<input type="file" accept=".csv,text/csv" data-d="${d.id}" hidden></label></td></tr>`).join("") || "<tr><td colspan=7 class=muted>No devices yet.</td></tr>"}</tbody></table>
  <p class="muted small">CSV columns: <code>bioId,time,dir,method</code> e.g. <code>101,2026-12-05 09:14:22,in,fingerprint</code>. Map each employee's machine ID in Employees → Biometric machine ID.</p><div id="bm"></div></div>
  <div class="card"><h2>Sync log</h2><table class="tbl"><thead><tr><th>Time</th><th>Device</th><th>Added</th><th>Duplicates skipped</th><th>Unmapped</th></tr></thead><tbody>
  ${[...API.db.syncLogs].reverse().map(l => `<tr><td>${new Date(l.ts).toLocaleString("en-IN")}</td><td>${esc(l.device)}</td><td>${l.added}</td><td>${l.dup}</td><td>${l.unmapped}</td></tr>`).join("") || "<tr><td colspan=5 class=muted>No syncs yet.</td></tr>"}</tbody></table></div>`;
  $("#add").onclick = () => {
    const m = modal(`<h2>Add biometric device</h2><form id="df"><label>Name</label><input name="name" required><label>Make / model</label><input name="make" placeholder="e.g. ZKTeco, eSSL, Matrix, Suprema">
      <label>Type</label><select name="kind"><option>Fingerprint</option><option>Face</option><option>RFID card</option><option>Multi</option></select>
      <label>Office</label><select name="office">${API.db.offices.map(o => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select>
      <label>Integration</label><select name="method"><option>Vendor cloud API</option><option>On-site SDK agent</option><option>Device database (SQL)</option><option>File export (CSV)</option></select>
      <div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
    $("#df", m).onsubmit = e => { e.preventDefault(); API.saveDevice(Object.fromEntries(new FormData(e.target))); m.remove(); route(); };
  };
  p.querySelectorAll("input[type=file]").forEach(inp => inp.onchange = async () => {
    const txt = await inp.files[0].text();
    const rows = txt.trim().split(/\r?\n/).map(l => l.split(",").map(s => s.trim())).filter(r => r[0] && !/^bio/i.test(r[0])).map(([bioId, time, dir, method]) => ({ bioId, time, dir, method }));
    try { const r = API.importBiometric(inp.dataset.d, rows); route(); $("#bm").innerHTML = `<div class="okm">Imported ${r.added}, skipped ${r.dup} duplicates, ${r.unmapped} unmapped.</div>`; }
    catch (e) { $("#bm").innerHTML = `<div class="err">${esc(e.message)}</div>`; }
  });
}


