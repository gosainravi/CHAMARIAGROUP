/* Owner (super admin) of Geo Attendance: signs in with e-mail + password, sees every company and its admins,
   and decides how long each company's data is kept. Only a PBKDF2 hash of the password is stored, never the password.
   The company admins keep their own login and work under the owner. */
const OWNER_ITER = 150000;
// first owner login: a temporary password (only its hash is here); the owner must set a new one on first sign-in
const OWNER_SEED = {"eh":"cda947ffcc3f153ca49505a2aa932bc8117ea13c20f23298280bd49bc7019ed6","salt":"12fce04201a1e216a08e174e","iter":150000,"check":"2247c81797b17e00e32f63313b257642089337319eecc7dfe632621abd97c8eb","temp":true,"at":1796647144931};
const ownerEmailOk = (a, email) => { email = String(email).trim().toLowerCase(); return a.email ? email === a.email : sha256("owner:" + email) === a.eh; };
async function ownerHash(salt, pw, iter = OWNER_ITER) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(pw)), "PBKDF2", false, ["deriveBits"]);
  const b = await crypto.subtle.deriveBits({ name: "PBKDF2", salt: new TextEncoder().encode(salt), iterations: iter, hash: "SHA-256" }, k, 256);
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
}
API.isOwner = () => !!(API.session && API.session.owner && API.me());
// demo mode (no server): the hash lives in this browser's settings; cloud.js replaces these three
API.ownerSet = () => !!API.db.settings.ownerLogin;
if (!API.db.settings.ownerLogin) API.db.settings.ownerLogin = { ...OWNER_SEED };
API.setOwnerLogin = async function (email, pw) {
  if (!isAdminRole(API.me()?.role)) throw new Error("Sign in as Admin first.");
  if (API.ownerSet() && !API.isOwner()) throw new Error("Only the owner can change the owner login.");
  email = String(email).trim().toLowerCase(); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Enter a valid e-mail.");
  if (String(pw).length < 8) throw new Error("Password must be at least 8 characters.");
    if (sha256("owner:" + email) !== OWNER_SEED.eh) throw new Error("Only the registered owner e-mail can be the owner.");
  const salt = uid() + uid();
  API.db.settings.ownerLogin = { email, salt, iter: OWNER_ITER, check: sha256(await ownerHash(salt, pw)), at: Date.now() }; LocalServer.save();
};
API.ownerLogin = async function (email, pw) {
  const a = API.db.settings.ownerLogin; if (!a) throw new Error("The owner account is not created yet. Sign in once as Admin, open the Owner menu and tap Create owner account.");
  this._oTries = (this._oTries || 0) + 1; if (this._oTries > 5) throw new Error("Too many attempts. Reload the page and try again.");
  if (!ownerEmailOk(a, email) || sha256(await ownerHash(a.salt, pw, a.iter)) !== a.check) throw new Error("Wrong e-mail or password.");
  const emp = API.db.employees.find(e => e.id === "123-CG") || API.db.employees.find(e => e.role === "admin" && e.status === "Active");
  this._oTries = 0;
  this.session = { id: emp.id, at: Date.now(), admin: true, owner: true }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
  LocalServer.audit(emp.id, "login", "owner"); LocalServer.save();
  return emp;
};

/* sign-in page: ONE form. Mobile number → employee; admin user name → admin panel; owner e-mail → owner panel */
(function () {
  const adminUser = () => (window.CLOUD_STATE?.adminAuth?.user || API.db.settings.adminLogin?.user || "").toLowerCase();
  const _v = viewLogin;
  viewLogin = function () {
    const r = _v.apply(this, arguments);
    const f = app.querySelector("#pwl"); if (!f) return r;
    // keep only the one sign-in card
    app.querySelectorAll(".card").forEach(c => { if (!c.contains(f)) c.style.display = "none"; });
    const inp = f.querySelector("#pmob"); inp.type = "text"; inp.removeAttribute("oninput"); inp.maxLength = 80; inp.inputMode = "text"; inp.placeholder = "98XXXXXXXX";
    const lab = f.querySelector('label[for="pmob"]'); if (lab) lab.textContent = "Mobile number / user ID";
    const card = f.closest(".card"), p = card?.querySelector("p.muted"); if (p) p.textContent = "Sign in with your mobile number (or user ID) and password. You stay signed in on this phone.";
    return r;
  };
  addEventListener("submit", async e => {
    if (e.target?.id !== "pwl") return;
    const id = String($("#pmob").value).trim().toLowerCase(), pw = $("#ppw").value, msg = $("#plm");
    const isOwner = id.includes("@"), isAdmin = !isOwner && API.adminSet() && id === adminUser();
    if (!isOwner && !isAdmin) {
      if (/^[+\d\s-]+$/.test(id)) return;                       // employee: the normal mobile + password sign-in
      e.preventDefault(); e.stopImmediatePropagation(); msg.innerHTML = '<div class="err">Wrong user ID or password.</div>'; return;
    }
    e.preventDefault(); e.stopImmediatePropagation(); msg.innerHTML = "";
    try {
      if (isOwner) { await API.ownerLogin(id, pw); location.hash = "#/admin/owner"; }
      else {
        try { await API.adminLogin(id, pw); location.hash = "#/admin"; }
        catch (err) { if (/^\d{10,13}$/.test(id.replace(/\D/g, "")) && /Wrong/.test(err.message)) { e.target.onsubmit({ preventDefault() {}, target: e.target }); return; } throw err; }
      }
      route();
    } catch (err) { msg.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  }, true);
})();

/* Admin › Owner */
function adOwner(p) {
  const D = API.db, S = D.settings, own = API.isOwner(), set = API.ownerSet();
  if (!own) {
    p.innerHTML = set ? `<div class="card"><h2 style="margin-top:0">Owner only</h2><p class="muted">This page is for the owner of Geo Attendance. Sign out and use "Owner sign in".</p></div>`
      : `<div class="card"><h2 style="margin-top:0">Create the owner account</h2><p class="muted">The owner sees every company and decides how long data is kept. Only a secure hash of the password is saved. This can be done once; after that only the owner can change it.</p>
        <form id="ocf"><label>Owner e-mail</label><input id="oce" type="email" autocomplete="off" required><label>Password (8+ characters)</label><input id="ocp" type="password" autocomplete="new-password" minlength="8" required>
        <label>Confirm password</label><input id="ocp2" type="password" autocomplete="new-password" minlength="8" required><div id="ocm"></div><button class="btn red block" style="margin-top:12px">Create owner account</button></form></div>`;
    if ($("#ocf")) $("#ocf").onsubmit = async e => {
      e.preventDefault(); const m = $("#ocm");
      try { if ($("#ocp").value !== $("#ocp2").value) throw new Error("Passwords do not match."); await API.setOwnerLogin($("#oce").value, $("#ocp").value); $("#ocp").value = $("#ocp2").value = ""; LocalServer.audit(API.me().id, "owner-created", ""); LocalServer.save(); alert("Owner account created. Sign out and use \"Owner sign in\" to open the owner page."); adOwner(p); }
      catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    };
    return;
  }
  const A = window.CLOUD_STATE?.ownerAuth || S.ownerLogin || {};
  if (A.temp) {
    p.innerHTML = `<div class="card" style="max-width:520px"><h2 style="margin-top:0">Set your own password</h2><p class="muted">You signed in with the temporary owner password. Choose your own password now (8+ characters).</p>
      <form id="ocf"><label>Owner e-mail</label><input id="oce" type="email" autocomplete="username" required>
      <label>New password</label><input id="ocp" type="password" autocomplete="new-password" minlength="8" required><label>Confirm password</label><input id="ocp2" type="password" autocomplete="new-password" minlength="8" required>
      <div id="ocm"></div><button class="btn red block" style="margin-top:12px">Save my password</button></form></div>`;
    $("#ocf").onsubmit = async e => {
      e.preventDefault(); const m = $("#ocm");
      try { if (!ownerEmailOk(A, $("#oce").value)) throw new Error("This is not the owner e-mail."); if ($("#ocp").value !== $("#ocp2").value) throw new Error("Passwords do not match.");
        await API.setOwnerLogin($("#oce").value, $("#ocp").value); LocalServer.audit(API.me().id, "owner-password", "changed from temporary"); LocalServer.save(); alert("Password saved. Use it from now on."); adOwner(p); }
      catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
    };
    return;
  }
  const act = D.employees.filter(e => e.status === "Active"), admins = act.filter(e => isAdminRole(e.role));
  const company = { name: S.companyName || "Chamaria Group", employees: act.length, sites: D.offices.length, admins, records: D.events.length };
  p.innerHTML = `<div class="card"><h2 style="margin-top:0">Companies</h2><div class="scroll"><table><thead><tr><th>Company</th><th>Active employees</th><th>Sites</th><th>Admins</th><th>Records</th><th>Keep data for</th><th>Last clean-up</th></tr></thead><tbody>
      <tr><td><b>${esc(company.name)}</b></td><td>${company.employees}</td><td>${company.sites}</td><td>${company.admins.map(a => `${esc(a.name)} <small class="muted">(${esc(a.role)})</small>`).join("<br>") || "—"}</td><td>${company.records}</td>
      <td><select id="oret">${[3, 6, 12].map(m => `<option value="${m}" ${m === RETAIN.months() ? "selected" : ""}>${m} months</option>`).join("")}</select></td>
      <td>${S.lastPurge ? fmtDay(S.lastPurge) + ` (${S.lastPurgeCount || 0})` : "—"}</td></tr></tbody></table></div>
      <p class="muted small">More companies appear here once the multi-company version is ready. Admin user name for this company: <b>${esc((window.CLOUD_STATE?.adminAuth?.user) || S.adminLogin?.user || "—")}</b>.</p>
      <a class="btn ghost sm" href="#/admin">Open this company's admin panel</a></div>
    <div class="card"><h2 style="margin-top:0">Owner login</h2><form id="ocf"><label>Owner e-mail</label><input id="oce" type="email" value="${esc(window.CLOUD_STATE?.ownerAuth?.email || S.ownerLogin?.email || "")}" required>
      <label>New password (8+ characters)</label><input id="ocp" type="password" autocomplete="new-password" minlength="8" required><label>Confirm password</label><input id="ocp2" type="password" autocomplete="new-password" minlength="8" required>
      <div id="ocm"></div><button class="btn red" style="margin-top:12px">Change owner login</button></form></div>`;
  $("#oret").onchange = e => {
    const m = +e.target.value;
    if (m < RETAIN.months() && !confirm(`Records before ${fmtDay(RETAIN.cutoffDay(m))} will be deleted permanently. Continue?`)) { e.target.value = RETAIN.months(); return; }
    S.retainMonths = m; LocalServer.audit(API.me().id, "retention-set", m + " months"); LocalServer.save();
    RETAIN.run(true).then(n => { alert(`Saved. ${n} old records deleted.`); adOwner(p); });
  };
  $("#ocf").onsubmit = async e => {
    e.preventDefault(); const m = $("#ocm");
    try { if ($("#ocp").value !== $("#ocp2").value) throw new Error("Passwords do not match."); await API.setOwnerLogin($("#oce").value, $("#ocp").value); m.innerHTML = '<div class="okm">Owner login changed.</div>'; $("#ocp").value = $("#ocp2").value = ""; }
    catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
NAV.push(["owner", "Owner", "shield"]);
TITLES.owner = "Owner";
ADMIN_PAGES.owner = adOwner;

/* once an owner exists, only the owner changes how long data is kept */
(function () {
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const sel = p.querySelector("#retm");
    if (sel && API.ownerSet() && !API.isOwner()) { sel.disabled = true; p.querySelector("#retnote")?.insertAdjacentHTML("beforeend", " Set by the owner."); }
  };
})();
try { route(); } catch (e) {}
