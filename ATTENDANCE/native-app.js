/* Geo Attendance Android app (10 Dec 2026).
 * The APK opens this same site in its own window (no Chrome). When the page runs inside the app:
 *  - the "Install app / App icon" prompts are hidden (it already is an app)
 *  - during the shift, after check-in, for live-tracking users, a native background location watcher runs, so
 *    location keeps coming when the screen is off or the app is in the background. Android then shows a fixed
 *    notification "Attendance: live tracking on". It stops at check-out, outside shift hours, on week off /
 *    holiday / short leave – the same rule as live-notice.js.
 *  - only the phone that made the check-in tracks (API.trackingPhone), and no "app closed" gap is written while
 *    the background watcher is running.
 * In Chrome nothing here runs. */
"use strict";
(function () {
  const C = window.Capacitor;
  const native = !!(C && typeof C.isNativePlatform === "function" && C.isNativePlatform());
  window.isNativeApp = native;
  /* 10 Dec 2026: inside the app the site's offline cache (service worker) must not serve the page – a page served by it
     does not get the app's bridge, so the app then acted like Chrome (no phone location popup, no background location).
     In the app (Android WebView): no service worker, the old one and its cache are removed, and the page is reloaded once
     so it comes straight from the internet with the bridge. */
  const inApp = native || /GeoAttendanceApp|; wv\)/.test(navigator.userAgent);
  window.noServiceWorker = inApp;
  // inside the app the page's own permission check is not reliable (it can say "denied" while the phone allows
  // location), so location is always tried again instead of stopping at "blocked"
  if (inApp && typeof geoPermState === "function") geoPermState = async () => "granted";
  /* Location report (10 Dec 2026): when the page still has no location 10 s after opening, one line goes to the audit
     log ("location-report") – Chrome or app, whether the app bridge is there, the site's location permission, the
     error shown and the version – so a phone that does not show the popup can be understood without the phone. */
  setTimeout(async () => {
    try {
      const me = API.me?.(); if (!me || sessionStorage.getItem("cg-locrep")) return;
      if (G.fix && !G.err && !window._locOff) return;
      sessionStorage.setItem("cg-locrep", "1");
      const ua = navigator.userAgent, wv = /; wv\)/.test(ua);
      const mode = native ? (window.capBridgeRebuilt ? "app (bridge rebuilt by site)" : "app (bridge from app)")
        : window.androidBridge ? "app channel present but bridge not started" : wv ? "in-app page without app channel (another app's browser?)" : "Chrome / browser";
      let perm = "?"; try { perm = (await navigator.permissions.query({ name: "geolocation" })).state; } catch (e) {}
      const ver = (document.querySelector('script[src^="core.js"]')?.getAttribute("src") || "").split("v=")[1] || "";
      const dev = (ua.match(/Android [\d.]+/) || [""])[0] + (/GeoAttendanceApp/.test(ua) ? " · app tag" : "") + " · Chrome " + ((ua.match(/Chrome\/(\d+)/) || [])[1] || "?");
      LocalServer.audit(me.id, "location-report", `${mode} · site permission ${perm} · ${window._locOff ? "phone location OFF" : (G.err || "no fix yet").slice(0, 50)} · ${dev} · v ${ver}`.slice(0, 230));
      LocalServer.save();
    } catch (e) {}
  }, 10000);
  if (inApp && navigator.serviceWorker) {
    navigator.serviceWorker.getRegistrations().then(rs => {
      if (!rs.length) return;
      return Promise.all(rs.map(r => r.unregister()))
        .then(() => (window.caches ? caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("cg-attendance")).map(k => caches.delete(k)))) : null))
        .then(() => {
          if (!native && !sessionStorage.getItem("cg-swfix")) { sessionStorage.setItem("cg-swfix", "1"); location.reload(); }
        });
    }).catch(() => {});
  }
  if (!native) {
    // in the app but without its bridge (should not happen any more): note it once so Admin can see it
    if (/GeoAttendanceApp/.test(navigator.userAgent)) setTimeout(() => { try { const me = API.me?.(); if (me && !sessionStorage.getItem("cg-nobridge")) { sessionStorage.setItem("cg-nobridge", "1"); LocalServer.audit(me.id, "app-report", "page opened without the app bridge"); LocalServer.save(); } } catch (e) {} }, 6000);
    return;
  }

  // it is an installed app: the PWA install card / popup check this
  try { Object.defineProperty(navigator, "standalone", { value: true, configurable: true }); } catch (e) {}
  document.documentElement.classList.add("native-app");
  document.head.insertAdjacentHTML("beforeend", `<style>.native-app a[href="javascript:installHelp()"],.native-app #instcard{display:none!important}</style>`);

  // the app keeps tracking with the screen off, so the "Keep screen on during my shift" option is not needed here
  try { Object.keys(localStorage).filter(k => k.startsWith("cg-wake-")).forEach(k => localStorage.removeItem(k)); } catch (e) {}
  window.wakeRow = () => ""; window.wakeWire = () => {};

  const P = C.Plugins || {};
  const BG = P.BackgroundGeolocation, LN = P.LocalNotifications;
  /* App report (10 Dec 2026): a few lines in the audit log so Admin can see what the app did on a phone –
     app version, whether Location was on, what the popup answered or why it failed. At most 8 per app start. */
  let diagN = 0, appVer = "";
  window.appDiag = function (text) {
    try {
      const me = API.me?.(); if (!me || diagN >= 8) return; diagN++;
      LocalServer.audit(me.id, "app-report", `${appVer ? "app " + appVer + " · " : ""}${text}`.slice(0, 180)); LocalServer.save();
    } catch (e) {}
  };
  P.App?.getInfo?.().then(i => { appVer = `${i.version} (${i.build})`; }).catch(() => {});
  if (window.capBridgeRebuilt) setTimeout(() => appDiag("app bridge rebuilt by the site (page came without it)"), 3000);
  const within = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("no answer in " + ms / 1000 + " s")), ms))]);
  let wid = null, busy = false, askedNotif = false;

  /* Location off / not allowed inside the app (10 Dec 2026): the page cannot show Chrome's prompt here, so the app's
     LocationOn plugin asks instead – Android's permission popup, then the phone's own "Turn on location?" popup.
     No "Try again" help box in the app. Needs APK 1.0 build 2 or later (older APK: the old help box stays). */
  const LO = P.LocationOn;
  if (LO) {
    let asking = null, askAt = 0;   // askAt: when our popup was last opened (it sends the app to the background briefly)
    const fixFrom = p => {
      G.prev = G.fix;
      G.fix = { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: p.timestamp || Date.now(), speed: p.coords.speed };
      G.lastTs = Date.now(); G.err = null;
    };
    async function appRecover(fromUser) {
      let s; try { s = await within(LO.status(), 4000); } catch (e) { appDiag("location status failed: " + e.message); return false; }
      const ready = s.gps && s.perm === "granted";
      if (!fromUser) { if (ready) { geoRestart(); return !G.err; } return false; }
      // always asked (not only when Location is off): when Location is on but "Location Accuracy" is off the phone
      // still reports "on" and no reading comes – the phone's popup then asks for Location Accuracy (as ride apps do).
      // When everything is already on, the phone answers at once and nothing is shown.
      if (!asking) { askAt = Date.now(); asking = LO.ask().finally(() => { asking = null; askAt = Date.now(); }); }
      let r; try { r = await asking; } catch (e) { appDiag("location popup failed: " + (e.message || e)); askFailed = true; return false; }
      if (!ready || !r?.on) appDiag(`location popup: was ${s.gps ? "on" : "OFF"}/${s.perm}, answer ${r?.on ? "turned on" : "no"}${r?.settings ? " (settings page)" : ""}`);
      if (!r || !r.on) return false;            // "No thanks" / not allowed: nothing more on screen
      const g = await geoAskOnce();
      if (g.ok) { window._locOff = false; wasReady = true; fixFrom(g.p); geoRestart(); G.onFix && G.onFix(); window._redraw?.(); return true; }
      geoRestart(); return false;
    }
    geoRecover = appRecover;                    // used by CHECK IN / CHECK OUT and the "Turn on location" button
    // in the app only locCheck below asks by itself (the home screen's own auto-ask would open a second popup)
    if (typeof autoAskLocation === "function") autoAskLocation = function () {};
    geoHelp = function () { appRecover(true); }; // any old "Location help" box → the phone popup instead
    // approximate location only → ask again: Android offers "precise", and the phone asks to turn on Location accuracy
    let preAt = 0;
    window.preciseHelp = function () {
      if (Date.now() - preAt < 60000) return; preAt = Date.now();
      (asking || (askAt = Date.now(), asking = LO.ask({ precise: true }).finally(() => { asking = null; askAt = Date.now(); }))).then(() => { try { geoRestart(); } catch (e) {} });
    };

    // the popup comes by itself: when the app opens or comes back on screen and Location is off / not allowed
    // (no waiting for the 20 s "not found" check); at most once a minute so "No thanks" is respected for a while
    /* Like ride apps (Ola): the phone's "Turn on location" popup comes by itself when the app opens, when it comes back
       on screen, and at once when Location is switched off while the app is open (checked every 3 s, any page).
       After "No thanks" it is not forced again: a dark bar stays on top – "Allow Geo Attendance to turn on your phone
       location… [Turn On]" – and tapping Turn On opens the popup. The bar goes away by itself when Location is on. */
    let wasReady = true, checking = false, askNext = true, askFailed = false, failTries = 0;
    const openedAt = Date.now();
    function setOff(off) { if (!!window._locOff !== off) { window._locOff = off; window._redraw?.(); } }
    function bar(show) {
      let b = document.querySelector("#locbar");
      // home has its own "Turn on location" button in the location card, so the bar is for the other pages
      if (!show || /^#\/?$/.test(location.hash || "#/")) { b?.remove(); return; }
      if (b) return;
      document.querySelector("#app")?.insertAdjacentHTML("beforebegin", `<div id="locbar" style="position:sticky;top:0;z-index:50;background:#323232;color:#fff;display:flex;align-items:center;gap:12px;padding:12px 14px;font-size:15px;line-height:1.35">
        <div style="flex:1">Allow Geo Attendance to turn on your phone location for attendance</div>
        <button id="locbaron" style="background:#4a4a4a;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-size:15px;font-weight:600">Turn On</button></div>`);
      document.querySelector("#locbaron").onclick = () => appRecover(true).then(ok => ok && bar(false));
    }
    async function locCheck() {
      if (checking || asking || !API.me?.() || document.hidden) return;
      checking = true;
      try {
        let s; try { s = await within(LO.status(), 4000); } catch (e) { return; }
        const ready = s.gps && s.perm === "granted", justOff = wasReady && !ready;
        wasReady = ready;
        setOff(!ready);
        // Location on but no reading for a while (e.g. Location Accuracy off) → ask the phone once at app start / return
        const noFix = !G.fix || Date.now() - (G.lastTs || 0) > 20000;
        if (ready && !(askNext && noFix && Date.now() - openedAt > 6000)) { bar(false); if (!noFix) askNext = false; return; }
        if (!ready) bar(true);
        if ((justOff || askNext) && !document.querySelector(".cam")) {
          askNext = false; askFailed = false;
          if (await appRecover(true)) bar(false);
          if (askFailed && ++failTries <= 3) askNext = true;   // the popup could not open (app still starting?) → try again in 3 s
        }
      } finally { checking = false; }
    }
    setTimeout(() => within(LO.status(), 4000).then(s => appDiag(`app opened · Location ${s.gps ? "on" : "OFF"} · permission ${s.perm}`)).catch(e => appDiag("app opened · status failed: " + e.message)), 2500);
    setTimeout(locCheck, 1500); setInterval(locCheck, 3000);
    addEventListener("hashchange", () => setTimeout(locCheck, 300));   // bar on/off when moving between pages
    // our own popup sends the app to the background for a moment: coming back from it is not "the app was reopened"
    let hiddenByPopup = false;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { hiddenByPopup = !!asking || Date.now() - askAt < 2000; return; }
      if (!hiddenByPopup) askNext = true;
      hiddenByPopup = false; setTimeout(locCheck, 600);
    });
  } else {
    setTimeout(() => appDiag("app opened · old APK without location popup"), 4000);
    // first test APK (1.0) has no location popup: ask the user to install the new one
    setInterval(() => {
      if (!API.me?.() || !/^#\/?$/.test(location.hash || "#/")) return;
      const n = document.querySelector("#app .narrow") || document.querySelector("#app"); if (!n || n.querySelector("#appold")) return;
      n.insertAdjacentHTML("afterbegin", `<div class="note" id="appold" style="margin-bottom:10px"><b>New app version available.</b> Please install the latest Geo Attendance app (ask your Admin for the file) – it turns on Location for you automatically.</div>`);
    }, 2000);
  }

  /* The app is not reloaded when it is reopened (Android keeps it in the background), so a fixed page never arrived.
     When the app comes back on screen after 30 s or more, check the live page and reload if a newer version is out. */
  const myVer = ([...document.scripts].map(s => s.src).find(s => /native-app\.js\?v=/.test(s)) || "").split("v=")[1] || "";
  let hiddenAt = 0;
  async function freshCheck() {
    try {
      const html = await fetch("index.html?fresh=" + Date.now(), { cache: "no-store" }).then(r => r.text());
      const live = (html.match(/native-app\.js\?v=([\w]+)/) || [])[1];
      if (live && myVer && live !== myVer && !document.querySelector(".modal, .cam")) location.reload();
    } catch (e) {}
  }
  window._appFreshCheck = freshCheck;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt && Date.now() - hiddenAt > 30000) freshCheck();
  });
  setInterval(() => { if (!document.hidden) freshCheck(); }, 30 * 60000);

  function feed(loc) {
    G.prev = G.fix;
    G.fix = { lat: loc.latitude, lng: loc.longitude, accuracy: loc.accuracy, ts: loc.time || Date.now(), speed: loc.speed };
    G.err = null; G.lastTs = Date.now();
    G.recent = [...(G.recent || []).filter(f => G.lastTs - f.at <= BEST_WINDOW_MS), { ...G.fix, at: G.lastTs }].slice(-30);
    try { API.track(G.fix, G.prev); } catch (e) { console.warn(e); }
  }

  function shouldTrack() {
    const me = API.me?.(); if (!me || typeof liveTrackState !== "function") return false;
    const st = liveTrackState(me); if (!st?.active) return false;
    const lp = API.lastPunch(me.id);
    return !!lp && lp.type === "IN" && API.trackingPhone(lp);
  }

  async function sync() {
    if (!BG) { if (!sync.noBg) { sync.noBg = true; setTimeout(() => appDiag("no background location plugin"), 5000); } return; }
    if (busy) return; busy = true;
    try {
      const want = shouldTrack();
      if (want && wid == null) {
        if (!askedNotif && LN?.requestPermissions) { askedNotif = true; try { await LN.requestPermissions(); } catch (e) {} }
        wid = await BG.addWatcher({
          backgroundTitle: "Attendance: live tracking on",
          backgroundMessage: "Your location is taken during your shift. It stops at check-out.",
          requestPermissions: true, stale: false, distanceFilter: 15
        }, (loc, err) => {
          if (err) { appDiag("background location error: " + (err.code || err.message || err)); if (err.code === "NOT_AUTHORIZED") G.err = "Location is off or not allowed. Turn on Location to check in / check out."; return; }
          // while the app is on screen the normal location watch already feeds the page
          if (loc && document.hidden) feed(loc);
        });
      } else if (!want && wid != null) {
        const w = wid; wid = null; await BG.removeWatcher({ id: w }); appDiag("background location stopped");
      }
      if (want && wid != null && !sync.told) { sync.told = true; appDiag("background location started"); }
    } catch (e) { console.warn("background location", e); appDiag("background location could not start: " + (e.message || e)); wid = null; }
    finally { busy = false; }
  }
  window.nativeTrackingOn = () => wid != null;

  // no "app closed" gap while the background watcher keeps tracking
  const _markGap = API.markGap;
  API.markGap = function () { if (wid != null) return; return _markGap.apply(this, arguments); };

  setInterval(sync, 30000); setTimeout(sync, 3000);
  addEventListener("hashchange", () => setTimeout(sync, 500));
  document.addEventListener("visibilitychange", () => setTimeout(sync, 500));
  // right after a check-in / check-out
  const _punch = API.punch;
  API.punch = async function () { const r = await _punch.apply(this, arguments); setTimeout(sync, 800); return r; };
})();
