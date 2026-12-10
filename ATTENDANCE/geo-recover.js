/* Location recovery.
   Problem: the app stays open, the user turns phone Location OFF (Chrome then reports an error and the
   location watch stops). When Location is turned ON again, the open app kept showing the old error.
   Fix:
   - when the app comes back to the screen, or every 10 s while an error is showing, location is retried quietly;
   - on CHECK IN / CHECK OUT with a location error, location is asked again: this brings the browser's
     permission popup (if not yet decided) or the phone's "turn on location" prompt where Chrome offers it;
     if the site is blocked, or Location stays off, a short help popup shows the steps and a "Try again" button. */
function geoRestart() {
  if (G.watch != null) { try { navigator.geolocation.clearWatch(G.watch); } catch (e) {} G.watch = null; }
  ensureGeo();
}
function geoPermState() {
  try { return navigator.permissions?.query({ name: "geolocation" }).then(p => p.state).catch(() => "unknown") ?? Promise.resolve("unknown"); }
  catch (e) { return Promise.resolve("unknown"); }
}
/* ask for one fresh high-accuracy reading: this is what makes Chrome show its prompts */
function geoAskOnce() {
  return new Promise(res => navigator.geolocation.getCurrentPosition(
    p => res({ ok: true, p }), e => res({ ok: false, code: e.code }),
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }));
}
/* D3 (10 Dec 2026): camera can be blocked in three places – this site in Chrome, Chrome in the phone settings,
   or (rarely) the phone's camera privacy switch. One help screen with all steps and a Try again button. */
async function camHelp() {
  let st = "unknown"; try { st = (await navigator.permissions.query({ name: "camera" })).state; } catch (e) {}
  if (document.querySelector("#camhelp")) return;
  const site = `<li>Tap the <b>settings / 🔒 icon</b> at the left of the address bar → <b>Permissions</b> → <b>Camera</b> → <b>Allow</b>.</li>`;
  const phone = `<li>Phone <b>Settings</b> → <b>Apps</b> → <b>Chrome</b> → <b>Permissions</b> → <b>Camera</b> → <b>Allow</b>.</li>`;
  const priv = `<li>If your phone has a <b>Camera access</b> switch in quick settings (pull down the top bar), turn it <b>on</b>.</li>`;
  const m = modal(`<div id="camhelp"><h2>Allow camera for attendance</h2><p class="muted small">A live photo is needed to check in / check out.</p>
    <ol>${st === "denied" ? site + phone : phone + site}${priv}<li>Come back here and tap <b>Try again</b>.</li></ol>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn red" id="camtry">Try again</button><button class="btn ghost" data-close>Close</button></div></div>`);
  m.querySelector("#camtry").onclick = () => { m.remove(); document.querySelector("#punch")?.click(); };
}
/* 10 Dec 2026: no "Try again" box. Location OFF → only the browser's own "turn on location" popup (asked again on
   CHECK IN / CHECK OUT and by the home screen). Location BLOCKED for the site → the browser cannot ask, so the steps
   are shown with only Close; the box closes by itself as soon as location works (quiet retry every 10 s). */
function geoOkNow() { return !G.err && G.fix && Date.now() - (G.lastTs || 0) < 20000; }
function closeWhenLocationWorks(m, test) {
  const t = setInterval(() => { if (!document.body.contains(m)) return clearInterval(t); if ((test || geoOkNow)()) { clearInterval(t); m.remove(); window._redraw?.(); } }, 1500);
}
function geoHelp(kind) {
  const blocked = kind === "blocked";
  if (!blocked) return;                       // Location off: the browser's own popup is the only thing shown
  /* 10 Dec 2026 (user): only the phone's / Google's "turn on location" popup anywhere, no other box. When the site's
     location is BLOCKED the browser cannot show that popup, so the steps are written in the location card instead. */
  G.err = window.isIOS
    ? "Location is blocked for this site. In Safari tap aA → Website Settings → Location → Allow."
    : "Location is blocked for this site. Tap the 🔒 icon next to the address → Permissions → Location → Allow.";
  window._redraw?.();
  return;
  if (document.querySelector("#geohelp")) return;
  const m = modal(`<div id="geohelp"><h2>${blocked ? "Allow location for attendance" : "Turn on Location"}</h2>
    ${blocked
      ? `<ol><li>Tap the <b>settings / 🔒 icon</b> at the left of the address bar.</li><li>Tap <b>Permissions</b> → <b>Location</b> → <b>Allow</b>.</li></ol>
         <p class="muted small" style="margin:8px 0 0"><b>Still blocked?</b> The phone may be stopping Chrome itself: open phone <b>Settings</b> → <b>Apps</b> → <b>Chrome</b> → <b>Permissions</b> → <b>Location</b> → <b>Allow</b> (and turn on <b>Use precise location</b>).</p>`
      : ""}
    <p class="muted small" style="margin:8px 0 0">This box closes by itself when your location is found.</p>
    <div class="row" style="gap:8px;margin-top:10px"><button class="btn ghost" data-close>Close</button></div></div>`);
  closeWhenLocationWorks(m);
}
/* returns true when location is working again */
async function geoRecover(fromUser) {
  if (!("geolocation" in navigator)) return false;
  const st = await geoPermState();
  if (st === "denied") { if (fromUser) geoHelp("blocked"); return false; }
  if (!fromUser) { if (st === "prompt") return false; geoRestart(); return !G.err; }   // quiet retry never triggers the permission popup by itself
  const r = await geoAskOnce();
  if (r.ok) {
    const p = r.p; G.prev = G.fix;
    G.fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: p.timestamp || Date.now(), speed: p.coords.speed };
    G.lastTs = Date.now(); G.err = null; geoRestart(); G.onFix && G.onFix(); return true;
  }
  geoHelp(r.code === 1 && (await geoPermState()) === "denied" ? "blocked" : "off");
  return false;
}
(function () {
  // back on screen → retry quietly
  document.addEventListener("visibilitychange", () => { if (!document.hidden && G.err) geoRecover(false).then(() => G.onFix && G.onFix()); });
  // while an error is showing and the app is open → retry quietly every 10 s
  setInterval(() => { if (!document.hidden && G.err && API.me()) geoRecover(false).then(() => G.onFix && G.onFix()); }, 10000);
  // CHECK IN / CHECK OUT with a location error → ask again first
  const base = doPunch;
  doPunch = async function (type) {
    // location off / not allowed / not found yet → the location popup first (10 Dec 2026: also when no reading yet)
    if (G.err || window._locOff || !G.fix) {
      const ok = await geoRecover(true);
      if (!ok) { const pm = document.querySelector("#pmsg"); if (pm) pm.innerHTML = `<div class="err">Location is off or not found yet. Turn on location to check in / check out.</div>`; return; }
    }
    return base.apply(this, arguments);
  };
})();
