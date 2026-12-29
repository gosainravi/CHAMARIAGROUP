/* Notice and consent screen (12 Dec 2026)
 * Shown once per phone to NEW users only: employees created on or after 12 Dec 2026 (createdAt). Existing users
 * never see it. It says what the app collects, why, who sees it and how long it is kept, using this person's real
 * settings (live tracking on/off, the company's retention). Until the person agrees, the app shows only this
 * screen and punches are refused. "Not now" leaves them signed in but unable to punch; they can read it again.
 * Proof: kept on the phone (localStorage) and written to the audit log ("consent" / "consent-declined"), which
 * Admin sees in Activity logs. Owner sessions never see it. */
(function () {
  const FROM = Date.parse("2026-12-12T00:00:00+05:30"), V = "1", KEYC = id => "ga-consent-" + id;
  const given = e => { try { return JSON.parse(localStorage.getItem(KEYC(e.id)) || "null")?.v === V; } catch (x) { return false; } };
  window.needsConsent = function (e = API.me()) {
    if (!e || e.id === "__owner" || (API.isOwner && API.isOwner())) return false;
    if (typeof CLOUD !== "undefined" && CLOUD && !window.cloudReady) return false;   // the built-in list has no real joining data; decide after the server has answered (29 Dec 2026)
    return +e.createdAt >= FROM && !given(e);
  };
  let declined = false;

  function screen(e) {
    const co = esc(API.db.company?.name || "Your company");
    const months = typeof RETAIN !== "undefined" ? RETAIN.months() : 6;
    const live = typeof isLive === "function" && isLive(e);
    const items = [
      ["Location", live
        ? "When you check in or out, and – because your company has turned on live tracking for you – when you move during your shift. Live tracking stops outside shift time, on week offs, holidays and during short leave."
        : "When you check in or out, and while the app is open on your screen. Your company has not turned on live tracking for you."],
      ["Photo and face check", "A photo when you check in or out, compared with your registered face to confirm it is you. Your face is stored as a set of numbers and one reference photo."],
      ["Fingerprint or phone lock", "Checked by your own phone. Your fingerprint, PIN or pattern never leaves the phone – the app only gets a signed “yes” from it."],
      ["Phone and number", "Your mobile number and this phone's model, to link your account to this phone."]];
    app.innerHTML = `<div class="narrow"><div class="card" id="cns">
      <h1>Before you start</h1>
      <p><b>${co}</b> uses Geo Attendance to record your attendance. Please read what the app collects.</p>
      ${items.map(([h, t]) => `<h3 style="margin:14px 0 2px">${h}</h3><p class="muted" style="margin:0">${t}</p>`).join("")}
      <h3 style="margin:14px 0 2px">Why</h3><p class="muted" style="margin:0">Only for attendance, working hours, leave and salary. It is not sold or used for advertising.</p>
      <h3 style="margin:14px 0 2px">Who sees it</h3><p class="muted" style="margin:0">You, and ${co}'s Admin / HR. Your reporting manager sees your leave requests.</p>
      <h3 style="margin:14px 0 2px">How long</h3><p class="muted" style="margin:0">Attendance records and photos are deleted automatically after ${months} months.</p>
      <h3 style="margin:14px 0 2px">Your rights</h3><p class="muted" style="margin:0">You can see your own attendance in the app, ask HR to correct a mistake, and ask HR to delete your data when you leave, as the company's record-keeping rules allow.</p>
      ${declined ? `<div class="err" style="margin-top:14px">Attendance can't be marked in the app without your agreement. Talk to HR, or read again and agree.</div>` : ""}
      <label class="opt" style="margin-top:16px;display:flex;gap:10px;align-items:flex-start"><input type="checkbox" id="cnsok" style="width:22px;height:22px;flex:none;margin-top:2px"> <span>I have read this and agree that my location, photo, face data and phone details are used as described above.</span></label>
      <div class="row" style="margin-top:14px"><button class="btn red" id="cnsy" disabled>Agree and continue</button><button class="btn ghost" id="cnsn" type="button">Not now</button></div>
      <p class="small muted" style="margin-top:12px"><a href="#/logout">Sign out</a></p></div></div>`;
    const ok = $("#cnsok"), y = $("#cnsy");
    ok.onchange = () => { y.disabled = !ok.checked; };
    y.onclick = () => {
      if (!ok.checked) return;
      try { localStorage.setItem(KEYC(e.id), JSON.stringify({ v: V, at: Date.now() })); } catch (x) {}
      LocalServer.audit(e.id, "consent", `notice v${V} accepted on this phone${live ? " (live tracking on)" : ""}`); LocalServer.save();
      declined = false; route();
    };
    $("#cnsn").onclick = () => {
      if (!declined) { LocalServer.audit(e.id, "consent-declined", `notice v${V}`); LocalServer.save(); }
      declined = true; screen(e); window.scrollTo(0, 0);
    };
  }

  // every screen waits for the agreement (sign out still works)
  // (screens render late / async, so: don't build them at all while consent is pending, and put the notice back
  // if anything still writes over it)
  const block = () => needsConsent() && !/^#\/logout/.test(location.hash);
  const r0 = route;
  route = function () {
    if (block()) { screen(API.me()); return; }
    return r0.apply(this, arguments);
  };
  const guard = new MutationObserver(() => { if (block() && !app.querySelector("#cns")) screen(API.me()); });
  guard.observe(app, { childList: true });
  // no punch before the agreement
  const _punch = API.punch;
  API.punch = function () {
    if (needsConsent()) throw new Error("Please read and accept the data notice first.");
    return _punch.apply(this, arguments);
  };
})();
