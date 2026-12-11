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
      <form id="pwl"><label for="pmob">Mobile number</label><input id="pmob" type="tel" inputmode="numeric" autocomplete="username" placeholder="98XXXXXXXX" maxlength="13" oninput="this.value=this.value.replace(/[^0-9+]/g,'')" required>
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
  // match % (Admin setting, default 50% = face distance 0.60, the usual "same person" limit; higher % = stricter)
  // new scale from 10 Dec 2026 (old faceMatchPct values meant something else, so a new key is used): 50 = same person (0.60) … 65 = very strict (0.42)
  pct: () => Math.min(65, Math.max(50, +(API.db.settings.faceMatchPct2 || 50))),
  get MATCH() { return +(1.2 * (1 - this.pct() / 100)).toFixed(3); },
  // check-in and check-out are allowed from a 50% face match (company decision, 9 Dec 2026); calibration still uses pct()
  punchPct: () => FACE.pct(),   // Admin setting applies to check-in and check-out
  matchFor(type) { return +(1.2 * (1 - this.punchPct() / 100)).toFixed(3); },
  pctFor(type) { return this.punchPct(); },
  score: d => Math.max(0, Math.round(100 * (1 - d / 1.2))),   // 50% = distance 0.60, the usual "same person" limit (was 2.4 before 10 Dec 2026: 50% then allowed 1.2, which let other people match)
  LEARN_MAX: 0.45, NEW_MIN: 0.25, KEEP: 16,
  /* 10 Dec 2026 – stricter match (other people were shown green). Measured on the company's own faces: the old rule
     "any one stored photo within 0.60" let another employee pass 99% of the time. New rule:
       1. average distance to the 3 closest stored photos of this user must be within T (default 0.45; Admin % makes it stricter)
       2. 1:N – the face must be closer to this user than to every other employee's stored face (margin 0.03)
     On the same data: right person passes ~97%, another employee 0%. */
  K: 3, MARGIN: 0.03, LEARN3: 0.40,
  T3() { return +(0.45 - (this.pct() - 50) * 0.005).toFixed(3); },
  near(d, refs) { const x = refs.map(r => faceDistance(r, d)).sort((a, b) => a - b), n = Math.min(this.K, x.length); return n ? x.slice(0, n).reduce((a, b) => a + b, 0) / n : 9; },
  judge(emp, d) {
    const own = this.near(d, this.refs(emp));
    let other = 9, who = null;
    for (const o of API.db.employees) {
      if (o.id === emp.id || o.status === "Inactive") continue;
      const r = this.refs(o); if (!r.length) continue;
      const v = this.near(d, r); if (v < other) { other = v; who = o; }
    }
    const ok = own <= this.T3() && own + this.MARGIN < other;
    return { ok, own, other, who, why: own > this.T3() ? "far" : ok ? "" : "other" };
  },
  /* Stored faces (10 Dec 2026): calibration pictures are kept for good – one per calibration step, up to 13 –
     plus learnt looks: the first 3 ever learnt stay, the last 3 roll (a new look replaces the oldest of those 3).
     Layout of the "face" list: a header (128 numbers: -999, calibration count, zeros), the calibration faces,
     then the learnt faces. Older lists without the header are treated as calibration (nothing is lost). */
  CAL_MAX: 13, LEARN_FIRST: 3, LEARN_LAST: 3,
  slow() { return localStorage.getItem("cg-face-slow") === "1"; },
  _ms: [], timed(ms) { this._ms = [...this._ms, ms].slice(-4); if (this._ms.length >= 3) { const avg = this._ms.reduce((a, b) => a + b, 0) / this._ms.length; if (!this.slow() && avg > 900) localStorage.setItem("cg-face-slow", "1"); else if (this.slow() && avg < 250) localStorage.removeItem("cg-face-slow"); } },
  parts(emp) {
    const f = emp?.face; if (!Array.isArray(f) || !f.length || f.length % 128) return { cal: [], learnt: [] };
    const v = []; for (let i = 0; i < f.length; i += 128) v.push(f.slice(i, i + 128));
    if (v[0][0] === -999) { const c = Math.max(0, Math.min(v.length - 1, +v[0][1] || 0)); return { cal: v.slice(1, 1 + c), learnt: v.slice(1 + c) }; }
    return { cal: v, learnt: [] };
  },
  store(emp, cal, learnt, photo) {
    const hdr = [-999, cal.length, ...new Array(126).fill(0)];
    emp.face = [hdr, ...cal, ...learnt].flat().map(v => +(+v).toFixed(5));
    if (photo) emp.facePhoto = photo; emp.faceAt = Date.now(); LocalServer.save();
  },
  // reference faces live on the employee record ("face": flat list of 128-number descriptors) — the only
  // face field an employee may write on the server
  refs(emp) { const p = this.parts(emp); return [...p.cal, ...p.learnt]; },
  setRefs(emp, list, photo) { this.store(emp, list.slice(0, this.CAL_MAX), [], photo); },   // a new set of calibration faces
  // draws the image and lifts brightness / contrast when the picture is dark (low light)
  canvasOf(src, w, h) {
    const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h).data; let sum = 0, n = 0; for (let i = 0; i < px.length; i += 160) { sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; n++; }
    const mean = sum / n;
    if (mean < 95) { const k = Math.min(2.6, 115 / Math.max(mean, 20)); g.filter = `brightness(${k}) contrast(1.15)`; g.drawImage(src, 0, 0, w, h); g.filter = "none"; }
    return c;
  },
  async descr(dataUrl) {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Photo could not be read.")); i.src = dataUrl; });
    return faceOf(this.canvasOf(img, img.naturalWidth, img.naturalHeight), this.slow() ? 320 : 416);
  }
};
(function () {
  const _punch = API.punch;
  API.punch = async function (type, opts) {
    const emp = API.me(), mode = FACE.mode();
    if (!emp || mode === "off" || !opts?.photo || opts?.method === "fp") return _punch.call(API, type, opts);   // fingerprint punch: no face match
    let d, note = null, best = null, enrol = false, learn = false;
    const lv = FACE.live; FACE.live = null;
    try { d = lv && Date.now() - lv.ts < 2500 ? lv.d : await FACE.descr(opts.photo); }
    catch (e) { if (mode === "block") throw new Error(e.message + " Try again."); note = "Face not checked: " + e.message; }
    if (d) {
      const refs = FACE.refs(emp);
      if (!refs.length) enrol = true;
      else {
        const j = FACE.judge(emp, d); best = j.own;
        if (!j.ok) {
          LocalServer.notify("SPOOF", emp.id, `${emp.name}: face did not match the registered face (${type === "IN" ? "check-in" : "check-out"})${j.why === "other" && j.who ? ` – looks more like ${j.who.name}` : ""}`);
          if (mode === "block") { LocalServer.audit(emp.id, "face-mismatch", FACE.score(best) + "% (need " + FACE.pctFor(type) + "%)"); LocalServer.save(); throw new Error("Face does not match the registered person. Only the registered employee can mark attendance. Try again facing the camera in good light; if your look has changed a lot, ask Admin to reset your face."); }
          note = "Face did not match";
        } else if (j.own <= FACE.LEARN3 && Math.min(...refs.map(r => faceDistance(r, d))) >= FACE.NEW_MIN && FACE.near(d, FACE.parts(emp).cal) <= FACE.T3()) learn = true;   // learn a new look (spectacles off, beard, weight); never drifts away from the calibration faces
      }
    }
    const r = await _punch.call(API, type, opts);
    if (enrol) FACE.store(emp, [d], [], opts.photo);   // first punch registers the face (kept like a calibration face)
    else if (learn) { const { cal, learnt } = FACE.parts(emp), F3 = FACE.LEARN_FIRST, max = F3 + FACE.LEARN_LAST;
      // first 3 learnt looks stay; of the last 3 the oldest makes room for the new one; calibration is never touched
      FACE.store(emp, cal, learnt.length < max ? [...learnt, d] : [...learnt.slice(0, F3), ...learnt.slice(F3 + 1, max), d]); }
    if (note) LocalServer.audit(emp.id, "face-note", note);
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
      <label>Face match needed to allow attendance</label><select id="fpct">${[50, 55, 60, 65].map(v => `<option value="${v}" ${FACE.pct() === v ? "selected" : ""}>${v}%${v === 50 ? " – same person (recommended)" : v === 65 ? " – very strict" : " – stricter"}</option>`).join("")}</select>
      <p class="muted small">The first check-in photo registers the face. Spectacles on/off are learnt automatically. Reset a person's face from User management.</p>
      <p class="muted small">Match rule: the face must be close to this person's own calibration photos <b>and</b> closer to them than to any other employee's face – so another employee is never accepted.</p>`);
    $("#fpct")?.addEventListener("change", e => { API.requireAdmin(); S.faceMatchPct2 = +e.target.value; API.saveSettings ? API.saveSettings(S) : LocalServer.save(); });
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

/* ---------- Face calibration (My profile): reads the face in several looks once, so check-in / check-out
   recognise the person with or without spectacles, with untidy hair, at an angle or in low light ---------- */
const CAL_STEPS = [
  ["Look straight at the camera", false, "•"], ["Slowly turn your head to the LEFT", false, "←"], ["Slowly turn your head to the RIGHT", false, "→"],
  ["Tilt your head UP", false, "↑"], ["Tilt your head DOWN", false, "↓"],
  ["Turn to the UPPER-LEFT", false, "↖"], ["Turn to the UPPER-RIGHT", false, "↗"],
  ["Turn to the LOWER-LEFT", false, "↙"], ["Turn to the LOWER-RIGHT", false, "↘"],
  ["Look straight again (move your head in a slow circle)", false, "⟳"],
  ["Now WITH spectacles (skip if you never wear them)", true, "👓"], ["Now WITHOUT spectacles (skip if you always wear them)", true, "🙂"],
  ["Move to a dimmer spot or turn away from the light", true, "🌙"]
];
(function () {
  const st = document.createElement("style");
  st.textContent = `#fcal .oval{display:none}
  #fcal .fring{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);width:min(78vw,52vh,360px);aspect-ratio:1;border-radius:50%;
    box-shadow:0 0 0 200vmax rgba(0,0,0,.55);pointer-events:none}
  #fcal .fring svg{position:absolute;inset:-14px;width:calc(100% + 28px);height:calc(100% + 28px)}
  #fcal .fring .arw{position:absolute;inset:0;display:grid;place-items:center;font-size:64px;color:#fff;opacity:.9;text-shadow:0 2px 8px #000;transition:transform .3s}
  #fcal .fring.go .arw{animation:fcp 1.2s ease-in-out infinite}
  @keyframes fcp{50%{opacity:.35}}
  #fcal .hint{top:calc(42% + min(39vw,26vh,180px) + 26px)!important;bottom:auto!important}`;
  document.head.append(st);
})();
function ringSvg(done, cur) {
  let t = ""; const N = 60;
  for (let k = 0; k < N; k++) { const a = k / N * 2 * Math.PI - Math.PI / 2, x1 = 50 + 46 * Math.cos(a), y1 = 50 + 46 * Math.sin(a), x2 = 50 + 50 * Math.cos(a), y2 = 50 + 50 * Math.sin(a);
    const on = k / N < done; t += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${on ? "#2ecc71" : "#ffffff66"}" stroke-width="${on ? 1.6 : 1}" stroke-linecap="round"/>`; }
  return `<svg viewBox="0 0 100 100">${t}</svg>`;
}
async function faceCalibrate() {
  const me = API.me(); if (!me) return;
  if (!navigator.mediaDevices?.getUserMedia) return alert("This browser can't open the camera.");
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 720 }, height: { ideal: 960 } }, audio: false }); }
  catch (e) { if ((e.name === "NotAllowedError" || e.name === "SecurityError") && typeof camHelp === "function") return camHelp(); if (/NotReadable|TrackStart|Abort/.test(e.name) && typeof camBusy === "function") return camBusy(); return alert("Camera unavailable: " + e.message); }
  const box = document.createElement("div"); box.className = "cam"; box.id = "fcal";
  box.innerHTML = `<video playsinline muted autoplay></video><div class="oval"></div><div class="fring go" id="fring"><div id="fsv"></div><div class="arw" id="farw">•</div></div>
    <div class="hint" style="font-size:1.05rem"><div id="fcs">Loading face reader…</div><div id="fcp" style="font-size:.85rem;opacity:.85;margin-top:6px"></div></div>
    <div class="bar"><div style="height:6px;background:#ffffff33;border-radius:9px;overflow:hidden;margin-bottom:12px"><i id="fcb" style="display:block;height:100%;width:0;background:#E2382B;transition:width .3s"></i></div>
    <div class="btns"><button class="btn ghost" id="fcx">Cancel</button><button class="btn ghost" id="fck" hidden>Skip this step</button></div></div>`;
  document.body.append(box);
  const v = $("video", box); v.srcObject = stream;
  let stop = false; const end = () => { stop = true; stream.getTracks().forEach(t => t.stop()); box.remove(); };
  $("#fcx", box).onclick = end;
  try { await loadFace(); } catch (e) { end(); return alert(e.message); }
  await new Promise(r => v.readyState >= 2 ? r() : (v.onloadeddata = r));
  const got = [], gotStep = [], per = 2, snap = () => FACE.canvasOf(v, v.videoWidth, v.videoHeight);
  let photo = null;
  for (let i = 0; i < CAL_STEPS.length && !stop; i++) {
    const [txt, optional, arw] = CAL_STEPS[i]; $("#farw", box).textContent = arw; let skip = false, n = 0;
    $("#fcs", box).textContent = `Step ${i + 1} of ${CAL_STEPS.length}: ${txt}`; $("#fck", box).style.display = optional ? "" : "none"; $("#fck", box).onclick = () => { skip = true; };
    $("#fsv", box).innerHTML = ringSvg(i / CAL_STEPS.length); const t0 = Date.now();
    while (!stop && !skip && n < per) {
      await new Promise(r => setTimeout(r, 450));
      try {
        const c = snap(), d = await faceOf(c);
        if (got.length && Math.min(...got.map(x => faceDistance(x, d))) > 0.62) { $("#fcp", box).textContent = "That looks like a different person. Only you should be in front of the camera."; continue; }
        if (got.some(x => faceDistance(x, d) < 0.12)) { $("#fcp", box).textContent = "Hold this pose…"; if (Date.now() - t0 > 6000) n++; continue; }
        got.push(d); gotStep.push(i); n++; if (!photo) photo = c.toDataURL("image/jpeg", 0.7);
        $("#fcp", box).textContent = `✓ captured (${got.length})`;
      } catch (e) { $("#fcp", box).textContent = e.message; if (optional && Date.now() - t0 > 15000) skip = true; }
      $("#fcb", box).style.width = Math.round(((i + n / per) / CAL_STEPS.length) * 100) + "%"; $("#fsv", box).innerHTML = ringSvg((i + n / per) / CAL_STEPS.length);
    }
  }
  if (stop) return;
  end();
  if (got.length < 4) return alert("Not enough clear face pictures. Try again in front of the camera.");
  // re-calibration must be the same person as the registered face (stops someone else registering on this phone)
  const old = FACE.refs(me);
  if (old.length) { const best = Math.min(...got.map(d => Math.min(...old.map(r => faceDistance(r, d))))); if (best > FACE.MATCH) { LocalServer.notify("SPOOF", me.id, `${me.name}: face calibration by a different face was refused`); LocalServer.save(); return alert("This face does not match the registered face, so it was not saved. Ask Admin to reset your face first if needed."); } }
  const cal = got.filter((_, k) => gotStep.indexOf(gotStep[k]) === k);   // one picture per calibration step (up to 13), all kept for good
  FACE.store(me, cal, [], photo); LocalServer.audit(me.id, "face-calibrated", cal.length + " calibration pictures");
  alert(`Face calibrated with ${got.length} pictures. Check-in and check-out will now recognise you more reliably.`);
  route();
}
(function () {
  const base = viewProfile;
  viewProfile = function () {
    base();
    const me = API.me(), fp = FACE.parts(me), n = fp.cal.length + fp.learnt.length;
    const card = document.createElement("div"); card.className = "card";
    card.innerHTML = `<div class="row" style="justify-content:space-between"><div><h2 style="margin:0">Face calibration</h2>
      <div class="muted small">${n ? `${fp.cal.length} calibration + ${fp.learnt.length} learnt face pictures saved${me.faceAt ? " · " + new Date(me.faceAt).toLocaleDateString("en-IN") : ""}` : "Not done yet"}</div></div>
      <span class="pill ${n >= 6 ? "ok" : n ? "warn" : "grey"}">${n >= 6 ? "Calibrated" : n ? "Basic" : "Not set"}</span></div>
      <p class="muted small" style="margin:10px 0">Read your face once in a few looks (straight, left, right, with and without spectacles, low light). After this, check-in and check-out recognise you even if your look changes a little. Takes about 30 seconds.</p>
      <button class="btn red block" id="fcgo">${n ? "Calibrate again" : "Start face calibration"}</button>`;
    const nar = app.querySelector(".narrow"); (nar || app).append(card);
    $("#fcgo").onclick = faceCalibrate;
    if (!(matchMedia("(display-mode: standalone)").matches || navigator.standalone)) {
      const ic = document.createElement("div"); ic.className = "card";
      ic.innerHTML = `<div style="display:flex;gap:12px;align-items:center"><img src="icon-192.png" alt="" style="width:46px;height:46px;border-radius:12px">
        <div style="flex:1"><h2 style="margin:0">App icon on phone</h2><div class="muted small">Put the CG Attendance icon on your home screen.</div></div></div>
        <button class="btn red block" id="icgo" style="margin-top:10px">📲 Add app icon to home screen</button>`;
      (nar || app).append(ic); $("#icgo").onclick = installHelp;
    }
  };
})();
(function () {
  const base = viewEmployee;
  viewEmployee = function (...a) {
    const r = base.apply(this, a); fcBanner(); if (API.me()?.noCam !== "1" && FACE.mode() !== "off") setTimeout(faceWarm, 300); return r;
  };
  // load the face models and run one blank scan once, so the first real scan in the camera is quick (warm-up takes 2–3 s)
  let warmed = null;
  function faceWarm() {
    warmed ||= loadFace().then(() => { const c = document.createElement("canvas"); c.width = 320; c.height = 320; c.getContext("2d").fillRect(0, 0, 320, 320); return faceOf(c, 320).catch(() => {}); }).catch(() => { warmed = null; });
  }
  function fcBanner() {
    // 10 Dec 2026: wait for the cloud copy first (the app opened with an empty local copy and showed the banner before
    // the saved face arrived), and take the banner away as soon as the face is calibrated
    if (window.CLOUD && !window.cloudReady) return;
    const me = API.me(), skip = !me || me.noCam === "1" || FACE.mode() === "off" || FACE.refs(me).length >= 6 || !/^#\/?$/.test(location.hash || "#/");
    if (skip) { document.querySelector("#fcnote")?.remove(); return; }
    const n = app.querySelector(".narrow") || app; if (n.querySelector("#fcnote")) return;
    const none = FACE.refs(me).length < 6;
    n.insertAdjacentHTML("afterbegin", none
      ? `<div class="card" id="fcnote" style="border:2px solid #E2382B;background:#fff5f4;display:flex;gap:12px;align-items:center;padding:14px">
          <div style="font-size:34px">🙂</div><div style="flex:1"><b style="color:#B3261E">Calibrate your face reading for attendance</b>
          <div class="muted small">One time, about 30 seconds. After this, check-in recognises you with or without spectacles and in low light.</div></div>
          <button class="btn red sm" id="fcnow">Calibrate now</button></div>`
      : `<div class="note" id="fcnote" style="margin-bottom:10px">Finish your <b>face calibration</b> for better recognition. <a href="#/profile">Open My profile →</a></div>`);
    const b = n.querySelector("#fcnow"); if (b) b.onclick = faceCalibrate;
  }
  setInterval(fcBanner, 1000);
})();

function appIconLink() { return (matchMedia("(display-mode: standalone)").matches || navigator.standalone) ? "" : `<a href="javascript:installHelp()" id="icb"><b>📲</b>App icon</a>`; }
/* ---------- Add the app icon to the phone's home screen ---------- */
function installHelp() {
  const ua = navigator.userAgent, inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|wv\)/i.test(ua), ios = /iphone|ipad|ipod/i.test(ua), sam = /samsungbrowser/i.test(ua);
  if (typeof installEvt !== "undefined" && installEvt) { installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; route(); }); return; }
  modal(`<h2>Add CG Attendance to your home screen</h2>
    ${inApp ? `<p><b>You opened this inside another app (WhatsApp etc.).</b> The icon can't be added from here.</p><ol><li>Tap ⋮ (or the share button) at the top.</li><li>Choose <b>Open in Chrome</b> / <b>Open in browser</b>${ios ? " (Safari)" : ""}.</li><li>There, tap <b>📲 App icon</b> again.</li></ol>` : ios ? `<ol><li>Open this page in <b>Safari</b>.</li><li>Tap the <b>Share</b> button (square with an arrow ↑) at the bottom.</li><li>Scroll and tap <b>Add to Home Screen</b>, then <b>Add</b>.</li></ol>`
      : sam ? `<ol><li>Tap the menu <b>≡</b> at the bottom right.</li><li>Tap <b>Add page to</b> → <b>Home screen</b>.</li><li>Tap <b>Add</b>.</li></ol>`
      : `<ol><li>Tap the menu <b>⋮</b> at the top right of Chrome.</li><li>Tap <b>Install app</b> or <b>Add to Home screen</b>.</li><li>Tap <b>Install</b> / <b>Add</b>.</li></ol>`}
    <p class="muted small">The red CG icon appears on your phone. Open attendance from that icon; you stay signed in.</p>
    <div class="row" style="margin-top:12px"><button class="btn red" data-close>OK</button></div>`);
}
(function () {
  const standalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const card = () => {
    if (standalone() || !API.me()) return;
    if (+localStorage.getItem("cg-inst-later") > Date.now()) return;
    if (!/^#\/(console)?$/.test(location.hash || "#/") ) return;
    const host = app.querySelector(".narrow") || app; if (host.querySelector("#instcard")) return;
    host.insertAdjacentHTML("afterbegin", `<div class="card" id="instcard" style="display:flex;gap:12px;align-items:center;padding:14px">
      <img src="icon-192.png" alt="" style="width:46px;height:46px;border-radius:12px;flex:none">
      <div style="flex:1;min-width:0"><b>Add app icon to your phone</b><div class="muted small">Open attendance in one tap from your home screen.</div></div>
      <div style="display:flex;flex-direction:column;gap:6px"><button class="btn red sm" id="instgo">Add</button><button class="btn ghost sm" id="instno">Later</button></div></div>`);
    $("#instgo").onclick = installHelp;
    $("#instno").onclick = () => { localStorage.setItem("cg-inst-later", Date.now() + 7 * 864e5); $("#instcard")?.remove(); };
  };
  new MutationObserver(() => card()).observe(app, { childList: true });
  addEventListener("beforeinstallprompt", () => setTimeout(card, 50));
  addEventListener("appinstalled", () => $("#instcard")?.remove());
  setTimeout(card, 500);
})();
(function () {
  const put = () => {
    if (matchMedia("(display-mode: standalone)").matches || navigator.standalone || !API.me()) return;
    document.querySelector("#icl")?.remove(); document.querySelector("#inst")?.remove();
  };
  setInterval(put, 1500); setTimeout(put, 300);
})();
/* auto popup: as soon as the link opens on a phone, offer to install the app icon (once per visit) */
(function () {
  const ask = () => {
    if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return;
    if (!API.me() || sessionStorage.getItem("cg-inst-asked") || document.querySelector(".modal, .cam")) return;
    sessionStorage.setItem("cg-inst-asked", "1");
    const m = modal(`<div style="text-align:center"><img src="icon-192.png" alt="" style="width:72px;height:72px;border-radius:18px">
      <h2 style="margin:10px 0 4px">Install CG Attendance on this phone</h2>
      <p class="muted small">Add the app icon to your home screen once. After that, open attendance directly from the icon — no link needed.</p>
      <div style="display:flex;gap:10px;justify-content:center;margin-top:14px"><button class="btn ghost" data-close>Not now</button><button class="btn red" id="autoinst">📲 Install</button></div></div>`);
    const b = document.querySelector("#autoinst"); if (b) b.onclick = () => { m.remove(); installHelp(); };
  };
  setTimeout(ask, 2500);
  addEventListener("hashchange", () => setTimeout(ask, 800));
})();
/* keep the top tab strip where the user slid it: the page redraws on every GPS update, which reset it */
(function () {
  let x = 0, at = "";
  document.addEventListener("scroll", e => { if (e.target.matches?.("nav.tabs")) { x = e.target.scrollLeft; at = location.hash; } }, true);
  const fix = () => { const n = document.querySelector("nav.tabs"); if (n && at === location.hash && x && Math.abs(n.scrollLeft - x) > 2) n.scrollLeft = x; };
  new MutationObserver(() => { requestAnimationFrame(fix); setTimeout(fix, 120); }).observe(app, { childList: true, subtree: true });
  let last = null; setInterval(() => { const n = document.querySelector("nav.tabs"); if (n && n === last && n.clientWidth) { x = n.scrollLeft; at = location.hash; } last = n; }, 250);
  addEventListener("hashchange", () => { x = 0; });
})();
try { route(); } catch (e) {}

/* Camera screen: buttons lifted clear of the phone's bottom edge / app bar, and a live face check —
   the CHECK IN / CHECK OUT button turns orange while the person in front of the camera is not the registered one */
(function () {
  document.head.insertAdjacentHTML("beforeend", `<style>
  .cam{z-index:3000}body:has(.cam) .mc-bar{display:none!important}
  .cam .bar{padding-bottom:calc(env(safe-area-inset-bottom) + 34px)!important;padding-top:40px}
  @media (max-height:740px){.cam .bar{padding-bottom:calc(env(safe-area-inset-bottom) + 26px)!important}}
  .cam.face-no .bar .btn[data-a="c"]{background:#F59E0B!important;opacity:1}
  .cam .ftxt{display:block;font-size:.78rem;font-weight:700;margin-top:3px}
  .cam.face-ok .ftxt{color:#DCFCE7}.cam.face-no .ftxt{color:#fff}</style>`);
  const watch = box => {
    const me = API.me(); if (!me || me.noCam === "1" || FACE.mode() === "off" || box.id !== "cam") return;
    const refs = FACE.refs(me); if (!refs.length) return;          // first punch registers the face; nothing to compare yet
    const v = box.querySelector("video"), btn = box.querySelector('[data-a="c"]'); if (!v || !btn) return;
    const f = document.createElement("small"); f.className = "ftxt"; f.textContent = "Checking face…"; btn.append(f);
    let alive = true, busy = false;
    const loop = async () => {
      if (!alive || !document.body.contains(box)) return;
      if (!busy && v.videoWidth) {
        busy = true;
        try {
          // D9 (10 Dec 2026): on a slow phone (a scan takes over 0.9 s) the scan uses a smaller picture; remembered on the phone
          const slow = FACE.slow(), w = Math.min(slow ? 360 : 480, v.videoWidth), h = Math.round(w * v.videoHeight / v.videoWidth), t0 = performance.now();
          const d = await faceOf(FACE.canvasOf(v, w, h), slow ? 224 : 320), jj = FACE.judge(me, d), best = jj.own;
          FACE.timed(performance.now() - t0);
          FACE.live = { d, best, ts: Date.now() };   // reused at punch time if fresh (saves a second scan)
          const ok = jj.ok;
          box.classList.toggle("face-ok", ok); box.classList.toggle("face-no", !ok);
          f.textContent = ok ? "✓ Face matched" : "Face not matched · not the registered person";
        } catch (e) { box.classList.remove("face-ok"); box.classList.add("face-no"); f.textContent = /No face/.test(e.message) ? "No face seen · look at the camera" : e.message.replace(/\.$/, ""); }
        busy = false;
      }
      setTimeout(loop, FACE.slow() ? 450 : 250);
    };
    loadFace().then(loop).catch(() => { f.textContent = ""; });
    new MutationObserver((_, o) => { if (!document.body.contains(box)) { alive = false; o.disconnect(); } }).observe(document.body, { childList: true });
  };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.classList?.contains("cam")) watch(n); }))).observe(document.body, { childList: true });
})();
