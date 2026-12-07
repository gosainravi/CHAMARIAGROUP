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
    e.preventDefault(); e.stopImmediatePropagation();
    const form = e.target, id = String($("#pmob").value).trim().toLowerCase(), pw = $("#ppw").value, msg = $("#plm");
    const employee = () => form.onsubmit({ preventDefault() {}, target: form });     // the normal mobile + password sign-in
    msg.innerHTML = '<div class="muted small">Checking…</div>';
    try {
      if (id.includes("@")) { if (API.switchCo) await API.switchCo("main"); await API.ownerLogin(id, pw); location.hash = "#/admin/owner"; route(); return; }
      // find the customer company of this mobile number / admin user (same link for every company)
      if (API.resolveCo) await API.switchCo(await API.resolveCo(id));
      msg.innerHTML = "";
      const digits = id.replace(/\D/g, ""), norm = /^[+\d\s-]+$/.test(id) && digits.length >= 10 ? digits.slice(-10) : id;
      const isAdmin = API.adminSet() && (norm === adminUser() || id === adminUser());
      if (isAdmin) {
        try { await API.adminLogin(adminUser(), pw); location.hash = "#/admin"; route(); return; }
        catch (err) { if (/^[+\d\s-]+$/.test(id) && /Wrong/.test(err.message)) return employee(); throw err; }
      }
      if (/^[+\d\s-]+$/.test(id)) return employee();
      msg.innerHTML = '<div class="err">Wrong user ID or password.</div>';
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
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Customers</h2>
      <div class="row" style="gap:8px"><button class="btn ghost sm" id="ocref">⟳ Refresh</button><button class="btn red sm" id="ocnew">+ Register customer</button></div></div>
      <div class="filters" style="margin-top:10px"><div><input id="ocq" placeholder="Search company, code, admin, GST…"></div><div><select id="ocst"><option value="">All status</option><option>Active</option><option>Trial</option><option>Suspended</option><option>Expired</option></select></div></div>
      <div id="ocsum" class="row" style="gap:10px;flex-wrap:wrap;margin:10px 0"></div><div class="scroll" id="oclist"><p class="muted">Loading…</p></div></div>
    <div class="card"><h2 style="margin-top:0">Owner login</h2><form id="ocf"><label>Owner e-mail</label><input id="oce" type="email" value="${esc(window.CLOUD_STATE?.ownerAuth?.email || S.ownerLogin?.email || "")}" required>
      <label>New password (8+ characters)</label><input id="ocp" type="password" autocomplete="new-password" minlength="8" required><label>Confirm password</label><input id="ocp2" type="password" autocomplete="new-password" minlength="8" required>
      <div id="ocm"></div><button class="btn red" style="margin-top:12px">Change owner login</button></form></div>`;
  let list = [];
  const draw = () => {
    const q = ($("#ocq")?.value || "").toLowerCase(), st = $("#ocst")?.value || "", today = dayKey(Date.now());
    const L = list.filter(c => (!st || coStatus(c) === st) && (!q || [c.name, c.code, c.adminName, c.adminMobile, c.gst, c.contact, c.email, c.city].join(" ").toLowerCase().includes(q)));
    const n = f => list.filter(f).length;
    $("#ocsum").innerHTML = [["Customers", list.length], ["Active", n(c => coStatus(c) === "Active")], ["Trial", n(c => coStatus(c) === "Trial")], ["Suspended / expired", n(c => /Suspended|Expired/.test(coStatus(c)))],
      ["Licensed users", list.reduce((a, c) => a + (+c.maxEmp || 0), 0)], ["Monthly value ₹", list.filter(c => coStatus(c) === "Active").reduce((a, c) => a + (+c.maxEmp || 0) * (+c.rate || 0), 0).toLocaleString("en-IN")]]
      .map(([k, v]) => `<div class="card" style="margin:0;padding:8px 12px;min-width:110px"><div class="muted small">${k}</div><b style="font-size:1.2rem">${v}</b></div>`).join("");
    $("#oclist").innerHTML = `<table><thead><tr><th>Company</th><th>Code</th><th>Admin</th><th>Plan</th><th>Users</th><th>Valid till</th><th>Keep data</th><th>Status</th><th></th></tr></thead><tbody>${L.map(c => {
      const st = coStatus(c), col = st === "Active" ? "ok" : st === "Trial" ? "warn" : "bad";
      return `<tr><td><b>${esc(c.name)}</b><br><small class="muted">${esc([c.city, c.gst && "GST " + c.gst].filter(Boolean).join(" · "))}</small></td><td>${esc(c.code)}</td><td>${esc(c.adminName || "")}<br><small class="muted">${esc(c.adminMobile || "")}</small></td>
        <td>${esc(c.plan || "")}</td><td>${+c.maxEmp || "—"}</td><td>${c.validTill ? fmtDay(c.validTill) : "—"}</td><td>${+c.retainMonths || 6} mo</td>
        <td><span class="pill ${col}">${esc(st)}</span></td><td style="white-space:nowrap"><button class="btn ghost sm" data-ed="${esc(c.code)}">Edit</button> <button class="btn red sm" data-op="${esc(c.code)}">Open</button></td></tr>`; }).join("") || '<tr><td colspan="9" class="muted">No customers.</td></tr>'}</tbody></table>`;
    p.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => companyForm(list.find(c => c.code === b.dataset.ed), () => adOwner(p)));
    p.querySelectorAll("[data-op]").forEach(b => b.onclick = () => openCompany(b.dataset.op).catch(err => alert(err.message)));
  };
  const load = async () => {
    try { list = await API.listCompanies(); } catch (err) { $("#oclist").innerHTML = `<div class="err">${esc(err.message)}</div>`; return; }
    if (!list.some(c => c.code === "main")) {   // Chamaria Group = customer #1 (the data that was already here)
      const adm = D.employees.find(e => e.id === "123-CG");
      const cg = { code: "main", name: "Chamaria Group", adminName: adm?.name || "Ravi Gosain", adminMobile: "9811147925", plan: "Pro", maxEmp: Math.max(50, D.employees.length), rate: 0,
        status: "Active", retainMonths: RETAIN.months(), validTill: "", city: "", createdAt: Date.now() };
      await API.saveCompany(cg).catch(e => console.warn("customer #1", e.message)); list.push(cg);
    }
    list.sort((a, b) => (a.code === "main" ? -1 : b.code === "main" ? 1 : String(a.name).localeCompare(b.name)));
    draw();
  };
  $("#ocref").onclick = load; $("#ocq").oninput = draw; $("#ocst").onchange = draw;
  $("#ocnew").onclick = () => companyForm(null, () => adOwner(p));
  load();
  $("#ocf").onsubmit = async e => {
    e.preventDefault(); const m = $("#ocm");
    try { if ($("#ocp").value !== $("#ocp2").value) throw new Error("Passwords do not match."); await API.setOwnerLogin($("#oce").value, $("#ocp").value); m.innerHTML = '<div class="okm">Owner login changed.</div>'; $("#ocp").value = $("#ocp2").value = ""; }
    catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
const PLANS = [["Free", 10, 0], ["Starter", 50, 15], ["Pro", 200, 25]];
function coStatus(c) { if (c.status === "Suspended") return "Suspended"; if (c.validTill && c.validTill < dayKey(Date.now())) return "Expired"; return c.status || "Active"; }
function companyForm(c, done) {
  const isNew = !c; c = c || { plan: "Starter", maxEmp: 50, rate: 15, status: "Trial", retainMonths: 6, validTill: dayKey(Date.now() + 30 * 864e5) };
  const f = (id, label, v = "", attrs = "") => `<div><label>${label}</label><input id="${id}" value="${esc(v ?? "")}" ${attrs}></div>`;
  const sel = (id, label, opts, v) => `<div><label>${label}</label><select id="${id}">${opts.map(o => `<option ${String(o) === String(v) ? "selected" : ""}>${o}</option>`).join("")}</select></div>`;
  const m = modal(`<h2 style="margin-top:0">${isNew ? "Register customer" : "Edit customer – " + esc(c.name)}</h2>
    <h3>Company</h3><div class="setgrid">${f("cn", "Company name *", c.name)}${f("cc", "Company code * (small letters/digits, cannot change later)", c.code, isNew ? 'maxlength="12" placeholder="e.g. abcltd"' : "disabled")}
      ${f("cgst", "GST number", c.gst, 'maxlength="15" style="text-transform:uppercase"')}${f("cpan", "PAN", c.pan, 'maxlength="10" style="text-transform:uppercase"')}${f("ccity", "City", c.city)}${f("cstate", "State", c.state)}</div>
      <label>Address</label><input id="caddr" value="${esc(c.address || "")}">
    <h3>Contact person</h3><div class="setgrid">${f("cct", "Name", c.contact)}${f("ccm", "Mobile", c.contactMobile, 'inputmode="numeric" maxlength="13"')}${f("cem", "E-mail (bills, alerts)", c.email, 'type="email"')}</div>
    <h3>Company admin (signs in with this mobile)</h3><div class="setgrid">${f("can", "Admin name *", c.adminName)}${f("cam", "Admin mobile * (user ID)", c.adminMobile, 'inputmode="numeric" maxlength="13"' + (c.code === "main" ? " disabled" : ""))}
      ${c.code === "main" ? "" : f("cap", isNew ? "Temporary admin password * (6+)" : "Reset admin password (empty = keep)", "", 'type="password" autocomplete="new-password"')}</div>
    <h3>Plan & billing</h3><div class="setgrid">${sel("cpl", "Plan", PLANS.map(x => x[0]).concat("Custom"), c.plan)}${f("cmx", "Max employees", c.maxEmp, 'type="number" min="1"')}${f("crt", "Rate ₹ / employee / month", c.rate, 'type="number" min="0"')}
      ${sel("cbc", "Billing", ["Monthly", "Quarterly", "Yearly"], c.billing || "Monthly")}${f("cvt", "Valid till", c.validTill, 'type="date"')}${f("cpd", "Last payment / ref", c.lastPayment)}</div>
    <h3>Account</h3><div class="setgrid">${sel("cst", "Status", ["Trial", "Active", "Suspended"], c.status || "Active")}${sel("crm", "Keep data for (months)", [3, 6, 12], c.retainMonths || 6)}</div>
    <label>Notes (owner only)</label><textarea id="cno" rows="2">${esc(c.notes || "")}</textarea>
    <div class="err" id="cerr" hidden></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="cgo" style="flex:1">${isNew ? "Register" : "Save"}</button></div>`);
  const q = s => m.querySelector(s);
  q("#cpl").onchange = () => { const pl = PLANS.find(x => x[0] === q("#cpl").value); if (pl) { q("#cmx").value = pl[1]; q("#crt").value = pl[2]; } };
  q("#cgo").onclick = async () => {
    const err = x => { const b = q("#cerr"); b.hidden = false; b.textContent = x; };
    const v = s => (q(s)?.value || "").trim(), mob = v("#cam").replace(/\D/g, "").slice(-10), pw = q("#cap")?.value || "";
    const o = { ...c, name: v("#cn"), code: isNew ? v("#cc").toLowerCase() : c.code, gst: v("#cgst").toUpperCase(), pan: v("#cpan").toUpperCase(), city: v("#ccity"), state: v("#cstate"), address: v("#caddr"),
      contact: v("#cct"), contactMobile: v("#ccm"), email: v("#cem"), adminName: v("#can"), adminMobile: c.code === "main" ? c.adminMobile : mob,
      plan: v("#cpl"), maxEmp: +v("#cmx") || 0, rate: +v("#crt") || 0, billing: v("#cbc"), validTill: v("#cvt"), lastPayment: v("#cpd"), status: v("#cst"), retainMonths: +v("#crm"), notes: v("#cno") };
    if (!o.name) return err("Company name is required.");
    if (!/^[a-z0-9]{2,12}$/.test(o.code)) return err("Company code: 2–12 small letters or digits.");
    if (isNew && o.code === "main") return err("This code is reserved.");
    if (o.gst && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(o.gst)) return err("GST number looks wrong (15 characters, e.g. 07ABCDE1234F1Z5).");
    if (!o.adminName || String(o.adminMobile).length !== 10) return err("Admin name and a 10-digit admin mobile are required.");
    if (isNew && pw.length < 6) return err("Temporary admin password: at least 6 characters.");
    q("#cgo").disabled = true;
    try {
      if (isNew && (await API.listCompanies()).some(x => x.code === o.code)) throw new Error("This company code is already used.");
      if (isNew) o.createdAt = Date.now();
      await API.saveCompany(o, pw || null); LocalServer.audit(API.me().id, isNew ? "customer-add" : "customer-edit", o.code); LocalServer.save(); m.remove();
      if (isNew) alert(`Registered ${o.name}.\n\nThe admin signs in on the same link with:\nUser ID: ${o.adminMobile}\nPassword: the temporary password you set.`);
      done && done();
    } catch (e) { q("#cgo").disabled = false; err(e.message); }
  };
}
// owner opens a customer's admin panel (and comes back to the owner panel)
async function openCompany(co) {
  if (API.switchCo) await API.switchCo(co);
  const adm = (co === "main" && API.db.employees.find(e => e.id === "123-CG")) || API.db.employees.find(e => isAdminRole(e.role) && e.status === "Active");
  if (!adm) throw new Error("This company has no active admin yet.");
  API.session.id = adm.id; sessionStorage.setItem(KEY + "-s", JSON.stringify(API.session)); if (localStorage.getItem(KEY + "-s")) localStorage.setItem(KEY + "-s", JSON.stringify(API.session));
  location.hash = "#/admin"; route();
}
// demo mode (no server): customers are kept in this browser
if (!API.listCompanies) {
  API.listCompanies = async () => [...(API.db.settings.companies || [])];
  API.saveCompany = async c => { const L = API.db.settings.companies ||= []; const i = L.findIndex(x => x.code === c.code); if (i >= 0) L[i] = c; else L.push(c); if (c.code === "main") API.db.settings.retainMonths = c.retainMonths; LocalServer.save(); };
}
// owner looking at a customer: a bar to go back; a suspended / expired company is blocked for its users
(function () {
  const r0 = route;
  route = function () {
    const out = r0.apply(this, arguments);
    const co = API.company ? API.company() : "main", c = API.db.company;
    document.querySelector("#cobar")?.remove();
    if (API.isOwner() && co !== "main") document.body.insertAdjacentHTML("afterbegin", `<div id="cobar" style="background:#1e3a8a;color:#fff;padding:6px 12px;font-size:.85rem;text-align:center;position:relative;z-index:50">Owner view: <b>${esc(c?.name || co)}</b> · <a href="javascript:openCompany('main').then(()=>{location.hash='#/admin/owner';route()})" style="color:#fff;text-decoration:underline">Back to owner panel</a></div>`);
    if (c && API.me() && !API.isOwner() && /Suspended|Expired/.test(coStatus(c))) app.innerHTML = `<div class="narrow"><div class="card"><h1>Account ${coStatus(c) === "Expired" ? "expired" : "suspended"}</h1><p class="muted">The Geo Attendance account of ${esc(c.name || "your company")} is ${coStatus(c).toLowerCase()}. Please contact the service provider.</p><a class="btn ghost" href="javascript:API.logout();location.hash='#/';location.reload()">Sign out</a></div></div>`;
    return out;
  };
  removeEventListener("hashchange", r0); addEventListener("hashchange", () => route());
})();
// employee limit of the plan
(function () {
  const _se = API.saveEmployee;
  API.saveEmployee = function (e, isNew) {
    const max = +API.db.company?.maxEmp || 0;
    if (isNew && max && e.status !== "Inactive" && API.db.employees.filter(x => x.status === "Active").length >= max) throw new Error(`Your plan allows ${max} active employees. Ask the service provider to increase the limit.`);
    return _se.apply(this, arguments);
  };
})();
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
