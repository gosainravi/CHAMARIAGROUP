/* 1) Stay signed in on the phone; sign in with mobile + password (company default first, then own password).
   2) Face match on check-in / check-out: only the registered person's face is accepted.
      Several reference faces are kept (e.g. with and without spectacles) and new good matches are learnt,
      so normal changes in look do not block the person. Admin chooses: Block mismatch / Only flag / Off. */

/* ---------- stay signed in (session kept in localStorage instead of the tab-only sessionStorage) ---------- */
(function () {
  const k = KEY + "-s";
  let restored = false;
  try { if (!API.session) { const s = JSON.parse(localStorage.getItem(k)); if (s) { API.session = s; sessionStorage.setItem(k, JSON.stringify(s)); restored = true; } } } catch (e) {}
  if (restored) setTimeout(() => { try { route(); } catch (e) {} }, 0);
  const keep = () => { try { const s = sessionStorage.getItem(k); if (s) localStorage.setItem(k, s); } catch (e) {} };
  const _ss = Storage.prototype.setItem, _rm = Storage.prototype.removeItem;
  Storage.prototype.setItem = function (a, b) { _ss.call(this, a, b); if (this === sessionStorage && a === k) _ss.call(localStorage, a, b); };
  Storage.prototype.removeItem = function (a) { _rm.call(this, a); if (this === sessionStorage && a === k) _rm.call(localStorage, a); };
  keep();
})();

/* ---------- mobile + password sign-in ----------
   Everyone starts with the company default password (only its hash is stored here; Admin can change it in Settings).
   After the first sign-in the person sets their own password; it is kept (hashed) on their registered phone and
   from then on the default no longer works on that phone. The phone stays signed in until "Sign out". */
const PWD_KEY = "cg-att-pwd";
const DEFAULT_PWD_HASH = "89a7ffedd0fd3bf8d94187993a0ce1f3397fa24ba535f878fbce4c321f232072";
const sha = async s => { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); };
const pwdBook = () => { try { return JSON.parse(localStorage.getItem(PWD_KEY)) || {}; } catch (e) { return {}; } };
async function checkPwd(emp, pw) {
  // a password set by Admin for this person comes first; otherwise the company default
  if (emp.pwd?.hash) return await sha(emp.pwd.salt + ":" + pw) === emp.pwd.hash;
  const d = API.db.settings.defaultPwd;
  return d ? await sha(d.salt + ":" + pw) === d.hash : await sha("cg-att-default:" + pw) === DEFAULT_PWD_HASH;
}
function askOwnPwd(emp, forced) {
  if (pwdBook()[emp.id]) return;
  const m = modal(`<h2>Create your password</h2><p class="muted">${forced ? "You signed in with the company default password. " : ""}Make your own password now. You stay signed in on this phone; you need the password only after you sign out.</p>
    <form id="pwf"><label>New password (at least 6 characters)</label><input id="p1" type="password" autocomplete="new-password" minlength="6" required>
    <label>Confirm password</label><input id="p2" type="password" autocomplete="new-password" required><div id="pwm"></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save password</button>${forced ? "" : '<button type="button" class="btn ghost" data-close>Later</button>'}</div></form>`);
  $("#pwf", m).onsubmit = async e => {
    e.preventDefault(); const a = $("#p1", m).value, b = $("#p2", m).value;
    if (a.length < 6) { $("#pwm", m).innerHTML = '<div class="err">Use at least 6 characters.</div>'; return; }
    if (a !== b) { $("#pwm", m).innerHTML = '<div class="err">The two passwords do not match.</div>'; return; }
    if (await sha("cg-att-default:" + a) === DEFAULT_PWD_HASH) { $("#pwm", m).innerHTML = '<div class="err">Choose a password different from the company default.</div>'; return; }
    const salt = uid(), book = pwdBook(); book[emp.id] = { salt, hash: await sha(salt + ":" + a + ":" + deviceId()), at: Date.now() };
    localStorage.setItem(PWD_KEY, JSON.stringify(book)); LocalServer.audit(emp.id, "password-set", "own"); LocalServer.save(); m.remove();
  };
}
(function () {
  const base = viewLogin;
  viewLogin = function () {
    base();
    if (typeof CLOUD !== "undefined" && CLOUD && !window.cloudReady) return;
    const card = document.createElement("div"); card.className = "card";
    card.innerHTML = `<h1>Sign in</h1><p class="muted">Mobile number and password. You stay signed in on this phone.</p>
      <form id="pwl"><label for="pmob">Mobile number</label><input id="pmob" inputmode="numeric" autocomplete="username" placeholder="98XXXXXXXX" maxlength="20" required>
      <label for="ppw">Password</label><input id="ppw" type="password" autocomplete="current-password" required><div id="plm"></div>
      <button class="btn red block" style="margin-top:12px">Sign in</button></form>
      <p class="small muted" style="margin:10px 0 0">Use the company password given by HR.</p>`;
    const first = app.querySelector(".card"); first ? first.before(card) : app.prepend(card);
    // the OTP form stays available below as "Sign in with OTP"
    const otpCard = card.nextElementSibling; if (otpCard?.querySelector("#f1")) { const h = otpCard.querySelector("h1"); if (h) h.outerHTML = "<h2>Sign in with OTP</h2>"; }
    let tries = +(sessionStorage.getItem("cg-pw-tries") || 0);
    $("#pwl").onsubmit = async e => {
      e.preventDefault(); const msg = $("#plm"); msg.innerHTML = "";
      if (tries >= 5) { msg.innerHTML = '<div class="err">Too many wrong attempts. Sign in with OTP below, or ask Admin.</div>'; return; }
      const mob = $("#pmob").value.replace(/\D/g, "").slice(-10), mh = mob.length === 10 ? sha256("cg-att:" + mob) : "", emp = API.db.employees.find(x => x.mobile === mob || (mh && x.mobileHash === mh));
      if (!emp || emp.status !== "Active" || !(await checkPwd(emp, $("#ppw").value))) { tries++; sessionStorage.setItem("cg-pw-tries", tries); msg.innerHTML = `<div class="err">Wrong mobile number or password (${5 - tries} tries left).</div>`; return; }
      try {
        const own = !!emp.pwd?.hash;
        const code = API.requestOtp(mob); const r = API.verifyOtp(mob, code); if (r && r.then) await r;   // same phone-binding checks as the OTP sign-in
        sessionStorage.removeItem("cg-pw-tries"); LocalServer.audit(emp.id, "login", own ? "password" : "default password");
        location.hash = "#/"; route();
      } catch (err) { msg.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    };
  };
  // Settings: change the company default password
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const card = p.querySelector(".card");
    card?.insertAdjacentHTML("beforeend", `<label>Company default password for new sign-ins</label><div class="row"><input id="dpw" type="password" placeholder="New default password" style="flex:1" autocomplete="new-password"><button type="button" class="btn ghost sm" id="dpws">Change</button></div>
      <p class="muted small">Used only until a person creates their own password on their phone.</p>`);
    const b = $("#dpws"); if (b) b.onclick = async () => { API.requireAdmin(); const v = $("#dpw").value; if (v.length < 6) return alert("At least 6 characters."); const salt = uid(); API.db.settings.defaultPwd = { salt, hash: await sha(salt + ":" + v), at: Date.now() }; API.saveSettings ? API.saveSettings(API.db.settings) : LocalServer.save(); $("#dpw").value = ""; alert("Default password changed."); };
  };
  if (ADMIN_PAGES.settings) ADMIN_PAGES.settings = q => adSettings(q);
})();

/* ---------- face match on punch ---------- */
const FACE = {
  mode: () => API.db.settings.faceMode || "block",           // block | flag | off
  MATCH: 0.55, LEARN_MAX: 0.45, NEW_MIN: 0.28, KEEP: 6,
  refs(emp) { const reset = +emp.faceResetAt || 0; return API.db.events.filter(x => x.empId === emp.id && Array.isArray(x.faceRef) && x.ts > reset).sort((a, b) => b.ts - a.ts).slice(0, this.KEEP).map(x => x.faceRef); },
  async descr(dataUrl) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Photo could not be read.")); i.src = dataUrl; });
    const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
    return faceOf(c);
  }
};
(function () {
  const _punch = API.punch;
  API.punch = async function (type, opts) {
    const emp = API.me(), mode = FACE.mode();
    if (!emp || mode === "off" || !opts?.photo) return _punch.call(API, type, opts);
    let d, note = null, best = null, enrol = false, learn = false;
    try { d = await FACE.descr(opts.photo); }
    catch (e) { if (mode === "block") throw new Error(e.message + " Try again."); note = "Face not checked: " + e.message; }
    if (d) {
      const refs = FACE.refs(emp);
      if (!refs.length) enrol = true;
      else {
        best = Math.min(...refs.map(r => faceDistance(r, d)));
        if (best > FACE.MATCH) {
          LocalServer.notify("SPOOF", emp.id, `${emp.name}: face did not match the registered face (${type === "IN" ? "check-in" : "check-out"})`);
          if (mode === "block") { LocalServer.audit(emp.id, "face-mismatch", best.toFixed(2)); LocalServer.save(); throw new Error("Face does not match the registered person. Only the registered employee can mark attendance. Try again facing the camera in good light; if your look has changed a lot, ask Admin to reset your face."); }
          note = "Face did not match";
        } else if (best <= FACE.LEARN_MAX && best >= FACE.NEW_MIN && refs.length < FACE.KEEP) learn = true;   // learn a new look (e.g. spectacles off)
      }
    }
    const r = await _punch.call(API, type, opts);
    const ev = API.db.events.filter(x => x.empId === emp.id && x.kind === type).sort((a, b) => b.ts - a.ts)[0];
    if (ev && Date.now() - ev.ts < 60000) {
      if (best != null) ev.faceScore = +best.toFixed(3);
      if (enrol || learn) ev.faceRef = d.map(v => +v.toFixed(5));
      if (enrol) ev.faceEnrolled = true;
      if (note) { ev.flags = [...(ev.flags || []), note]; }
      LocalServer.save();
    }
    return r;
  };
  if (API.resetFace) { const _rf = API.resetFace; API.resetFace = function (id) { const e = API.db.employees.find(x => x.id === id); if (e) e.faceResetAt = Date.now(); return _rf.call(API, id); }; }
  // admin setting
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const S = API.db.settings, card = p.querySelectorAll(".card")[1] || p.querySelector(".card");
    card?.insertAdjacentHTML("beforeend", `<label>Face match on check-in / check-out</label><select id="fmode">
      <option value="block" ${FACE.mode() === "block" ? "selected" : ""}>Block if the face does not match (recommended)</option>
      <option value="flag" ${FACE.mode() === "flag" ? "selected" : ""}>Allow, but flag and alert Admin</option>
      <option value="off" ${FACE.mode() === "off" ? "selected" : ""}>Off (photo only)</option></select>
      <p class="muted small">The first check-in photo registers the face. Spectacles on/off are learnt automatically. Reset a person's face from User management.</p>`);
    $("#fmode")?.addEventListener("change", e => { API.requireAdmin(); S.faceMode = e.target.value; API.saveSettings ? API.saveSettings(S) : LocalServer.save(); });
  };
  if (ADMIN_PAGES.settings) ADMIN_PAGES.settings = q => adSettings(q);
  // preload the face model while the employee is on the check-in page
  addEventListener("hashchange", () => { if (API.me() && FACE.mode() !== "off" && (location.hash === "#/" || location.hash === "")) loadFace().catch(() => {}); });
  if (API.me() && FACE.mode() !== "off") setTimeout(() => loadFace().catch(() => {}), 1500);
})();
if (!API.me()) try { route(); } catch (e) {}

/* Admin only: set or reset a person's password (User management > user > details) */
(function () {
  const base = bindPhoneFace;
  bindPhoneFace = function (t, e) {
    base(t, e);
    if (!isAdminRole(API.me()?.role)) return;
    const c = document.createElement("div"); c.className = "card";
    c.innerHTML = `<h3 style="margin-top:0">Sign-in password</h3><p class="muted small">${e.pwd?.hash ? "This user has a personal password set by Admin (" + new Date(e.pwd.at).toLocaleDateString("en-IN") + ")." : "This user signs in with the company default password."} Only Admin can change it.</p>
      <div class="row"><input id="upw" type="password" placeholder="New password (min 6)" autocomplete="new-password" style="flex:1;min-width:180px"><button type="button" class="btn red sm" id="upws">Set password</button>
      ${e.pwd?.hash ? '<button type="button" class="btn ghost sm" id="upwd">Back to company default</button>' : ""}</div><div id="upwm"></div>`;
    t.append(c);
    const done = msg => { LocalServer.audit(API.me().id, "password-reset", e.id); LocalServer.save(); $("#upwm", c).innerHTML = `<div class="okm">${msg}</div>`; };
    $("#upws", c).onclick = async () => { API.requireAdmin(); const v = $("#upw", c).value; if (v.length < 6) { $("#upwm", c).innerHTML = '<div class="err">At least 6 characters.</div>'; return; } const salt = uid(); e.pwd = { salt, hash: await sha(salt + ":" + v), at: Date.now(), by: API.me().id }; $("#upw", c).value = ""; done("Password set. Tell the user their new password."); };
    const d = $("#upwd", c); if (d) d.onclick = () => { API.requireAdmin(); if (!confirm("Remove this user's personal password? They will sign in with the company default password.")) return; delete e.pwd; done("Back to the company default password."); };
  };
})();

/* Face not matched -> CHECK IN / CHECK OUT button turns orange (with a hint) until a punch succeeds */
(function () {
  document.head.insertAdjacentHTML("beforeend", `<style>body.face-bad #punch{flex-direction:column;gap:2px;background:#F59E0B!important;border-color:#F59E0B!important;color:#fff!important}
  body.face-bad #punch::after{content:"Face not matched · try again";display:block;font-size:.72rem;font-weight:600;letter-spacing:0;opacity:.95;margin-top:2px}</style>`);
  const base = doPunch;
  doPunch = async function (type) {
    await base(type);
    const err = $("#pmsg")?.innerText || "";
    if (/face does not match|no face found|more than one face|face is too far/i.test(err)) document.body.classList.add("face-bad");
    else if (/checked (in|out) at/i.test(err)) document.body.classList.remove("face-bad");
  };
  addEventListener("hashchange", () => { if (!API.me()) document.body.classList.remove("face-bad"); });
})();
