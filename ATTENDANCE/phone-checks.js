/* Phone checks before a punch (10 Dec 2026) – Chrome / phone problems list:
   D5  approximate location chosen → steps to turn on precise location
   D11 phone clock wrong → clear message before the camera opens (the server refuses such a punch anyway)
   D12 ask Chrome to keep this app's data (login, face) instead of clearing it when space runs low
   D13 one-time tip: battery setting so Chrome is not stopped in the background */
(function () {
  /* ---------- D5: approximate location ---------- */
  // "Approximate" location gives readings of about 1–3 km. One poor first reading is normal (network fix), so it
  // counts as approximate only when the last two GPS readings are both worse than 500 m.
  const APPROX_M = 500;
  function approxLocation() {
    const r = (G.recent || []).filter(f => Date.now() - f.at <= 30000);
    return r.length >= 2 && r.slice(-2).every(f => f.accuracy > APPROX_M) ? Math.round(Math.min(...r.slice(-2).map(f => f.accuracy))) : 0;
  }
  window.approxLocation = approxLocation;
  // closes the box once the phone gives an exact reading again (no Try again button, 10 Dec 2026)
  function preciseWatch(m) {
    try { geoRestart(); } catch (e) {}
    const t = setInterval(() => { if (!document.body.contains(m)) return clearInterval(t); if (!approxLocation() && G.fix && (G.fix.accuracy || 9e9) <= 500) { clearInterval(t); m.remove(); window._redraw?.(); } }, 1500);
  }
  let preciseHelp = function (acc) {
    if (document.querySelector("#precisehelp")) return;
    const m = modal(`<div id="precisehelp"><h2>Turn on precise location</h2>
      <p class="muted small">Your phone is giving only an approximate location (about ±${acc >= 1000 ? (acc / 1000).toFixed(1) + " km" : acc + " m"}). Attendance needs the exact location.</p>
      <ol><li>Tap the <b>settings / 🔒 icon</b> at the left of the address bar → <b>Permissions</b> → <b>Location</b> → turn on <b>Use precise location</b>.</li>
      <li>Phone <b>Settings</b> → <b>Apps</b> → <b>Chrome</b> → <b>Permissions</b> → <b>Location</b> → turn on <b>Use precise location</b>.</li>
      <li>Phone <b>Settings</b> → <b>Location</b> → <b>Location services</b> → <b>Google Location Accuracy</b> → <b>On</b>.</li></ol>
      <p class="muted small" style="margin:8px 0 0">This box closes by itself when the exact location is found.</p>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn ghost" data-close>Close</button></div></div>`);
    preciseWatch(m);
  };
  // 10 Dec 2026 (user): no boxes – the steps are one line under CHECK IN / CHECK OUT; the location is asked again
  preciseHelp = function (acc) {
    const pm = document.querySelector("#pmsg");
    if (pm) pm.innerHTML = `<div class="err">Your phone is giving only an approximate location (about ±${acc >= 1000 ? (acc / 1000).toFixed(1) + " km" : acc + " m"}). Turn on <b>Use precise location</b> for Chrome (phone Settings → Apps → Chrome → Permissions → Location) and <b>Google Location Accuracy</b> (Settings → Location).</div>`;
    try { geoRestart(); } catch (e) {}
  };
  window.preciseHelp = preciseHelp;
  if (typeof geoGate === "function") {
    const _gg = geoGate;
    geoGate = function () {
      const a = approxLocation();
      if (a && !G.err) return { ok: false, text: `Location is approximate (±${a >= 1000 ? (a / 1000).toFixed(1) + " km" : a + " m"}) – turn on precise location` };
      return _gg.apply(this, arguments);
    };
  }

  /* ---------- D8: camera busy (video call, camera app, scanner) ---------- */
  window.camBusy = function () {
    if (document.querySelector("#cambusy")) return;
    const m = modal(`<div id="cambusy"><h2>Camera is busy</h2><p>Another app is using the camera (video call, camera, scanner, WhatsApp).</p>
      <ol><li>Close that app or end the call.</li><li>Come back here and tap <b>Try again</b>.</li></ol>
      <div class="row" style="gap:8px;margin-top:10px"><button class="btn red" id="cbtry">Try again</button><button class="btn ghost" data-close>Close</button></div></div>`);
    m.querySelector("#cbtry").onclick = () => { m.remove(); document.querySelector("#punch")?.click(); };
  };

  /* ---------- D11: phone clock ---------- */
  // compares the phone clock with the web server's clock (the Date header), at most once in 10 minutes
  let skewAt = 0, skewVal = null;
  async function clockSkew() {
    if (navigator.onLine === false) return null;
    if (Date.now() - skewAt < 600000) return skewVal;
    try {
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 3000);
      const t0 = Date.now(), r = await fetch(location.href.split("#")[0], { method: "HEAD", cache: "no-store", signal: ctl.signal }); clearTimeout(t);
      const srv = new Date(r.headers.get("date")).getTime(); if (!isFinite(srv)) return null;
      skewVal = Math.round(((t0 + Date.now()) / 2 - srv) / 1000); skewAt = Date.now(); return skewVal;
    } catch (e) { return null; }
  }
  window.clockSkew = clockSkew;
  function clockHelp(sec) {
    const min = Math.max(1, Math.round(Math.abs(sec) / 60));
    modal(`<h2>Phone time is wrong</h2><p>Your phone clock is <b>${min} min ${sec > 0 ? "ahead" : "behind"}</b>. Attendance needs the correct time.</p>
      <ol><li>Phone <b>Settings</b> → <b>General management</b> / <b>System</b> → <b>Date &amp; time</b>.</li><li>Turn on <b>Automatic date and time</b> (Set automatically) and <b>Automatic time zone</b>.</li><li>Come back and tap CHECK IN / CHECK OUT again.</li></ol>
      <div class="row" style="margin-top:10px"><button class="btn red" data-close>OK</button></div>`);
  }

  /* ---------- doPunch: checks before the camera opens ---------- */
  if (typeof doPunch === "function") {
    const base = doPunch;
    doPunch = async function (type) {
      const a = approxLocation(); if (a && !G.err) { window.preciseHelp(a); return; }
      const sk = await clockSkew();
      if (sk != null && Math.abs(sk) > 100) { skewAt = 0; clockHelp(sk); const pm = document.querySelector("#pmsg"); if (pm) pm.innerHTML = `<div class="err">Phone time is wrong – turn on automatic date and time.</div>`; return; }
      return base.apply(this, arguments);
    };
  }

  /* ---------- D12: keep this app's data ---------- */
  let persistAsked = false;
  function keepData() {
    if (persistAsked || !API.me?.() || !navigator.storage?.persist) return; persistAsked = true;
    navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
  }

  /* ---------- D13: battery tip (Android, once per user, after the first check-in) ---------- */
  function batteryTip() {
    const me = API.me?.(); if (!me || isAdminRole(me.role) && location.hash.startsWith("#/admin")) return;
    if (!/Android/i.test(navigator.userAgent) || (location.hash || "#/") !== "#/" || localStorage.getItem("cg-battip-" + me.id)) return;
    if (!API.db.events.some(e => e.empId === me.id && e.kind === "IN")) return;
    const host = document.querySelector("#app .narrow"); if (!host || host.querySelector("#battip")) return;
    const c = document.createElement("div"); c.className = "card"; c.id = "battip"; c.style.borderLeft = "4px solid #F59E0B";
    c.innerHTML = `<b>Keep attendance working</b><p class="muted small" style="margin:6px 0">Battery saver can stop Chrome in the background. Phone <b>Settings</b> → <b>Apps</b> → <b>Chrome</b> → <b>Battery</b> → <b>Unrestricted</b> (or "Don't optimise").</p><button class="btn ghost sm" id="batok">Done, hide this</button>`;
    host.prepend(c);
    c.querySelector("#batok").onclick = () => { localStorage.setItem("cg-battip-" + me.id, "1"); c.remove(); };
  }

  /* ---------- D1: keep the screen on during the shift (live-tracking users) ----------
     Chrome gives no location while the screen is off, so tracking stops. The user may choose to keep the screen on
     while the app is open, checked in and inside shift hours (uses more battery). Off by default; remembered per user. */
  let wl = null;
  const wakeWant = me => localStorage.getItem("cg-wake-" + me.id) === "1";
  let wlBusy = false, wlAgain = false;
  async function wakeApply() {
    if (wlBusy) { wlAgain = true; return; }   // one request at a time, so a second lock is never left behind
    wlBusy = true;
    try { await wakeStep(); } finally { wlBusy = false; }
    if (wlAgain) { wlAgain = false; wakeApply(); }
  }
  async function wakeStep() {
    const me = API.me?.(), st = me && typeof liveTrackState === "function" ? liveTrackState(me) : null;
    const should = !!(me && st?.active && wakeWant(me) && !document.hidden && (location.hash || "#/") === "#/");
    try {
      if (should && !wl && navigator.wakeLock) { wl = await navigator.wakeLock.request("screen"); wl.addEventListener("release", () => { wl = null; }); }
      else if (!should && wl) { const w = wl; wl = null; await w.release(); }
    } catch (e) { wl = null; }
  }
  window.wakeRow = function (me) {
    if (!navigator.wakeLock || !me || typeof liveTrackState !== "function" || !liveTrackState(me)) return "";
    const st = liveTrackState(me);
    return `<label class="row" style="gap:8px;margin:12px 0 0;align-items:center;font-weight:600"><input type="checkbox" id="wakechk" ${wakeWant(me) ? "checked" : ""} style="width:auto">Keep screen on during my shift</label>
      <div class="muted small">Location tracking stops when the screen is off. ${wakeWant(me) ? (st.active ? "Screen stays on while this app is open." : "Will start after check-in, in shift hours.") : "Uses a little more battery."}</div>`;
  };
  window.wakeWire = function (me) {
    const c = document.querySelector("#wakechk");
    if (c) c.onchange = () => { c.checked ? localStorage.setItem("cg-wake-" + me.id, "1") : localStorage.removeItem("cg-wake-" + me.id); wakeApply(); window._redraw?.(); };
    wakeApply();
  };
  document.addEventListener("visibilitychange", () => setTimeout(wakeApply, 300));
  setInterval(wakeApply, 60000);
  addEventListener("hashchange", () => setTimeout(wakeApply, 300));
  window._wakeState = () => !!wl;

  /* ---------- D14: iPhone (Safari) – the help screens show iPhone steps, not Chrome / Android ones ---------- */
  const IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  window.isIOS = IOS;
  function iosHelp(id, title, what, steps) {
    if (document.querySelector("#" + id)) return;
    const cam = id === "camhelp";   // location boxes: no Try again, they close by themselves when location works
    const m = modal(`<div id="${id}"><h2>${title}</h2><p class="muted small">${what}</p><ol>${steps.map(x => `<li>${x}</li>`).join("")}${cam ? `<li>Come back here and tap <b>Try again</b>.</li>` : ""}</ol>
      ${cam ? "" : `<p class="muted small" style="margin:8px 0 0">This box closes by itself when your location is found.</p>`}
      <div class="row" style="gap:8px;margin-top:10px">${cam ? `<button class="btn red" id="${id}try">Try again</button>` : ""}<button class="btn ghost" data-close>Close</button></div></div>`);
    if (cam) m.querySelector(`#${id}try`).onclick = () => { m.remove(); document.querySelector("#punch")?.click(); };
    else if (id === "precisehelp") preciseWatch(m);
    else { try { geoRestart(); } catch (e) {} closeWhenLocationWorks(m); }
  }
  if (IOS) {
    window.camHelp = camHelp = () => iosHelp("camhelp", "Allow camera for attendance", "A live photo is needed to check in / check out.", [
      "In Safari tap <b>aA</b> (left of the address bar) → <b>Website Settings</b> → <b>Camera</b> → <b>Allow</b>.",
      "Or iPhone <b>Settings</b> → <b>Apps</b> → <b>Safari</b> → <b>Camera</b> → <b>Allow</b> (older iPhones: Settings → Safari → Camera).",
      "Using the Home Screen icon? Open the page once in Safari, allow the camera there, then open the icon again."]);
    if (typeof geoHelp === "function") {
      const _gh = geoHelp;
      geoHelp = function (kind) {
        if (kind === "off") return;   // Safari's own location popup only (no box) – 10 Dec 2026
        if (kind === "off-old") return iosHelp("geohelp", "Turn on location", "Attendance needs your location.", [
          "iPhone <b>Settings</b> → <b>Privacy &amp; Security</b> → <b>Location Services</b> → turn <b>On</b>."]);
        if (kind === "blocked") return _gh.apply(this, arguments);   // steps in the location card, no box (10 Dec 2026)
        if (kind === "blocked-old") return iosHelp("geohelp", "Allow location for attendance", "Location is blocked for this site.", [
          "In Safari tap <b>aA</b> → <b>Website Settings</b> → <b>Location</b> → <b>Allow</b>.",
          "iPhone <b>Settings</b> → <b>Privacy &amp; Security</b> → <b>Location Services</b> → <b>Safari Websites</b> → <b>While Using the App</b>, and turn on <b>Precise Location</b>."]);
        return _gh.apply(this, arguments);
      };
    }
    window.preciseHelp = preciseHelp = acc => { const pm = document.querySelector("#pmsg"); if (pm) pm.innerHTML = `<div class="err">Your iPhone is giving only an approximate location. iPhone Settings → Privacy &amp; Security → Location Services → Safari Websites → turn on <b>Precise Location</b>.</div>`; try { geoRestart(); } catch (e) {} };
    const _oldIosPrecise = acc => iosHelp("precisehelp", "Turn on precise location", `Your iPhone is giving only an approximate location (about ±${acc >= 1000 ? (acc / 1000).toFixed(1) + " km" : acc + " m"}).`, [
      "iPhone <b>Settings</b> → <b>Privacy &amp; Security</b> → <b>Location Services</b> → <b>Safari Websites</b> → turn on <b>Precise Location</b>."]);
  }

  if (typeof route === "function") {
    const _r = route;
    route = function (...a) { const r = _r.apply(this, a); setTimeout(() => { try { keepData(); /* batteryTip(); – D13 switched off 10 Dec 2026 on request, kept for later */ document.querySelector("#battip")?.remove(); } catch (e) { console.warn(e); } }, 60); return r; };
  }
})();
