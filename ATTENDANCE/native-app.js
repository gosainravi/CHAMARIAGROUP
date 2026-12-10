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
  if (!native) return;

  // it is an installed app: the PWA install card / popup check this
  try { Object.defineProperty(navigator, "standalone", { value: true, configurable: true }); } catch (e) {}
  document.documentElement.classList.add("native-app");
  document.head.insertAdjacentHTML("beforeend", `<style>.native-app a[href="javascript:installHelp()"],.native-app #instcard{display:none!important}</style>`);

  const P = C.Plugins || {};
  const BG = P.BackgroundGeolocation, LN = P.LocalNotifications;
  let wid = null, busy = false, askedNotif = false;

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
    if (!BG || busy) return; busy = true;
    try {
      const want = shouldTrack();
      if (want && wid == null) {
        if (!askedNotif && LN?.requestPermissions) { askedNotif = true; try { await LN.requestPermissions(); } catch (e) {} }
        wid = await BG.addWatcher({
          backgroundTitle: "Attendance: live tracking on",
          backgroundMessage: "Your location is taken during your shift. It stops at check-out.",
          requestPermissions: true, stale: false, distanceFilter: 15
        }, (loc, err) => {
          if (err) { if (err.code === "NOT_AUTHORIZED") G.err = "Location is off or not allowed. Turn on Location, then tap CHECK IN / CHECK OUT to try again."; return; }
          // while the app is on screen the normal location watch already feeds the page
          if (loc && document.hidden) feed(loc);
        });
      } else if (!want && wid != null) {
        const w = wid; wid = null; await BG.removeWatcher({ id: w });
      }
    } catch (e) { console.warn("background location", e); wid = null; }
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
