/* Live tracking notice (10 Dec 2026).
 * Users with live tracking always see whether their location is being taken right now, and are told once,
 * clearly, that location is taken only during shift hours after check-in. When the phone allows notifications,
 * a notification stays in the phone's notification bar while tracking is on and is removed when it stops.
 * Mirrors the tracking rule in API.track (core.js): checked in today, inside shift hours, not week off /
 * holiday / short leave. */
"use strict";
(function () {
  const hmNow = (t = new Date(Date.now())) => pad(t.getHours()) + ":" + pad(t.getMinutes());
  const shiftText = sh => sh && sh !== "OFF" ? `${sh.start}–${sh.end}` : "";

  function liveState(me) {
    if (!me || !isLive(me)) return null;
    // the open check-in may be yesterday's (night shift after midnight): use that day's shift, like API.track
    const od = openDay(me), today = od || dayKey(Date.now()), sh = typeof shiftFor === "function" ? shiftFor(me, today) : null, hm = hmNow();
    const off = !sh || sh === "OFF" || !!(API.holiday && API.holiday(today));
    const checkedIn = !!od;
    const inShift = !off && (sh.start <= sh.end ? hm >= sh.start && hm < sh.end : hm >= sh.start || hm < sh.end);
    const stl = (API.db.outduty || []).some(o => o.kind === "STL" && o.empId === me.id && o.day === today && !["Rejected", "Cancelled"].includes(o.status) && hm >= o.fromT && hm < o.toT);
    // the shift shown is today's, or the user's usual shift on a day off
    const shown = off ? (API.db.shifts || []).find(s => s.id === me.shift) || (API.db.shifts || [])[0] : sh;
    return { active: checkedIn && inShift && !stl, checkedIn, off, stl, inShift, shift: shiftText(shown) };
  }
  window.liveTrackState = liveState;

  /* ---- one-time notice, per user on this phone ---- */
  function askAck(me, st) {
    const key = "cg-live-ack-" + me.id;
    if (localStorage.getItem(key) || document.querySelector(".modal, .cam")) return;   // never on top of the camera or another dialog
    const m = modal(`<h2>📍 Live location tracking</h2>
      <p>Your company has turned on <b>live tracking</b> for you.</p>
      <ul style="margin:0 0 10px 18px;padding:0">
        <li>Your location is taken <b>only during your shift${st.shift ? ` (${st.shift})` : ""}</b>, after you check in, while this app is open.</li>
        <li>It is <b>not</b> taken outside shift hours, on week off, on holidays or during short leave (STL).</li>
        <li>The location and photo of every check-in and check-out are always saved.</li>
        <li>While tracking is on, a bar at the top of the app (and a phone notification, if allowed) shows it.</li></ul>
      <p style="background:#FFF3DC;border-radius:8px;padding:8px 10px;margin:0 0 12px"><b>Shift ke dauran aapki location li jayegi.</b> Shift ke bahar, week off, chhutti aur short leave mein nahi.</p>
      <button class="btn red" id="lvok" style="width:100%">I understand</button>`);
    m.classList.add("livack"); m.onclick = null;   // must be answered with the button
    m.querySelector("#lvok").onclick = () => { localStorage.setItem(key, String(Date.now())); LocalServer.audit(me.id, "live-tracking-notice", "accepted on this phone"); LocalServer.save(); m.remove(); update(); };
  }

  /* ---- phone notification while tracking is on ---- */
  let shown = false;
  async function notify(on, st) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !navigator.serviceWorker) return;
    try {
      const reg = await navigator.serviceWorker.ready;
      if (on && !shown) {
        await reg.showNotification("📍 Live tracking is on", { tag: "cg-livetrack", body: `Your location is being taken during your shift${st.shift ? ` (${st.shift})` : ""}. Shift ke dauran location li ja rahi hai.`, icon: "icon-192.png", badge: "icon-192.png", silent: true, renotify: false, requireInteraction: true });
        shown = true;
      } else if (!on) {
        (await reg.getNotifications({ tag: "cg-livetrack" })).forEach(n => n.close()); shown = false;
      }
    } catch (_) {}
  }

  /* ---- bar at the top of the app ---- */
  function bar() {
    let b = document.getElementById("livebar");
    if (!b) { b = document.createElement("div"); b.id = "livebar"; document.querySelector("header.top")?.after(b); }
    return b;
  }
  function update() {
    const me = API.me(), adminPage = (location.hash || "").startsWith("#/admin"), st = me && !adminPage ? liveState(me) : null;
    const b = document.getElementById("livebar");
    if (!st) { if (b) b.remove(); notify(false); return; }
    const canAsk = "Notification" in window && Notification.permission === "default";
    const txt = st.active
      ? `<b>📍 Live tracking ON</b> — your location is being taken during your shift${st.shift ? ` (${st.shift})` : ""}. <span style="opacity:.85">Shift ke dauran aapki location li ja rahi hai.</span>`
      : `<b>📍 Live tracking</b> — location is taken only during your shift${st.shift ? ` (${st.shift})` : ""} after check-in. <span style="opacity:.85">Abhi location nahi li ja rahi${st.off ? " (week off / holiday)" : st.stl ? " (short leave)" : !st.checkedIn ? " (check-in nahi hua)" : " (shift ka samay nahi)"}.</span>`;
    const html = `<div style="max-width:980px;margin:0 auto;display:flex;gap:10px;align-items:center;flex-wrap:wrap"><div style="flex:1;min-width:220px">${txt}</div>${canAsk ? `<button class="btn ghost sm" id="lvnot" style="background:#fff">🔔 Allow notification</button>` : ""}</div>`;
    const el = bar(), style = `padding:8px 14px;font-size:.9rem;line-height:1.35;${st.active ? "background:#0F7B45;color:#fff" : "background:#E8F1FF;color:#1D3A6E"}`;
    if (el.dataset.h !== html) { el.innerHTML = html; el.dataset.h = html; }
    if (el.getAttribute("style") !== style) el.setAttribute("style", style);
    const nb = el.querySelector("#lvnot"); if (nb) nb.onclick = async () => { try { await Notification.requestPermission(); } catch (_) {} shown = false; update(); };
    notify(st.active, st);
    askAck(me, st);
  }
  window.liveNoticeUpdate = update;
  addEventListener("hashchange", () => setTimeout(update, 50));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) update(); });
  setInterval(update, 30000);
  // after a check-in / check-out the state changes at once
  if (typeof doPunch === "function") { const _dp = doPunch; doPunch = async function (...a) { try { return await _dp.apply(this, a); } finally { setTimeout(update, 300); } }; }
  // every redraw (also when the shared server sends new data)
  if (typeof route === "function") { const _rt = route; route = function (...a) { const r = _rt.apply(this, a); setTimeout(update, 50); return r; }; }
  setTimeout(update, 800);
})();
