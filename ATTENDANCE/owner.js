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
  const emp = { id: "__owner" };
  this._oTries = 0;
  this.session = { id: emp.id, at: Date.now(), admin: true, owner: true }; sessionStorage.setItem(KEY + "-s", JSON.stringify(this.session));
  LocalServer.audit(emp.id, "login", "owner"); LocalServer.save();
  return emp;
};

/* sign-in page: ONE form. Mobile number → employee; admin user name → admin panel; owner e-mail → owner panel */
(function () {
  const adminUser = () => (window.CLOUD_STATE?.adminAuth?.user || API.db.settings.adminLogin?.user || "").toLowerCase();
  const _v = viewLogin;
  window.OWNER_LINK = new URLSearchParams(location.search).has("owner");
  viewLogin = function () {
    const r = _v.apply(this, arguments);
    const f = app.querySelector("#pwl"); if (!f) return r;
    // keep only the one sign-in card
    app.querySelectorAll(".card").forEach(c => { if (!c.contains(f)) c.style.display = "none"; });
    const inp = f.querySelector("#pmob"); inp.type = "text"; inp.removeAttribute("oninput"); inp.maxLength = 80; inp.inputMode = "text"; inp.placeholder = "98XXXXXXXX";
    const lab = f.querySelector('label[for="pmob"]'); if (lab) lab.textContent = OWNER_LINK ? "Owner e-mail" : "Mobile number / user ID";
    if (OWNER_LINK) {
      inp.type = "email"; inp.placeholder = "owner e-mail"; inp.autocomplete = "username";
      const c = f.closest(".card"); c.querySelector("h1").textContent = "Geo Attendance – Owner sign in";
      c.querySelectorAll("p").forEach(x => { if (!x.closest("form")) x.textContent = x.classList.contains("small") ? "" : "Provider console of Geo Attendance. Customers' staff use their own link."; });
      app.querySelectorAll(".note").forEach(x => x.style.display = "none");
    }
    const card = f.closest(".card"), p = card?.querySelector("p.muted"); if (p) p.textContent = OWNER_LINK ? "Provider console of Geo Attendance." : "Sign in with your mobile number (or user ID) and password. You stay signed in on this phone.";
    return r;
  };
  addEventListener("submit", async e => {
    if (e.target?.id !== "pwl") return;
    e.preventDefault(); e.stopImmediatePropagation();
    const form = e.target, id = String($("#pmob").value).trim().toLowerCase(), pw = $("#ppw").value, msg = $("#plm");
    const employee = () => form.onsubmit({ preventDefault() {}, target: form });     // the normal mobile + password sign-in
    msg.innerHTML = '<div class="muted small">Checking…</div>';
    try {
      if (!OWNER_LINK && id.includes("@")) { msg.innerHTML = '<div class="err">Wrong user ID or password.</div>'; return; }
      if (OWNER_LINK && !id.includes("@")) { msg.innerHTML = '<div class="err">Enter the owner e-mail.</div>'; return; }
      if (id.includes("@")) { if (API.switchCo) await API.switchCo("main"); await API.ownerLogin(id, pw); location.hash = "#/owner"; route(); return; }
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
      ["Licensed users", list.reduce((a, c) => a + subOf(c).limit, 0)], ["Monthly value ₹", list.filter(c => coStatus(c) === "Active").reduce((a, c) => a + subOf(c).bill, 0).toLocaleString("en-IN")]]
      .map(([k, v], i) => `<div class="oc-stat s${i}"><span>${k}</span><b>${v}</b></div>`).join("");
    $("#oclist").innerHTML = `<table class="oc-t"><thead><tr><th>Company</th><th>Code</th><th>Admin</th><th>Plan</th><th>Users<br><small class="muted">free + bought</small></th><th>Live tracking</th><th>Bill / month</th><th>Valid till</th><th>Keep data</th><th>Status</th><th></th></tr></thead><tbody>${L.map(c => {
      const st = coStatus(c), col = st === "Active" ? "ok" : st === "Trial" ? "warn" : "bad";
      return `<tr><td><div class="oc-co"><div class="oc-av">${esc(String(c.name || "?").slice(0, 2).toUpperCase())}</div><div><b>${esc(c.name)}</b><br><small class="muted">${esc([c.city, c.gst && "GST " + c.gst].filter(Boolean).join(" · "))}</small></div></div></td><td>${esc(c.code)}</td><td>${esc(c.adminName || "")}<br><small class="muted">${esc(c.adminMobile || "")}</small></td>
        <td>${esc(c.plan || "")}</td><td><b>${subOf(c).limit}</b><br><small class="muted">${subOf(c).free} + ${subOf(c).paid}</small></td><td>${subOf(c).live} days${subOf(c).live > 2 ? "" : ' <small class="muted">free</small>'}</td><td>₹${subOf(c).bill.toLocaleString("en-IN")}</td><td>${c.validTill ? fmtDay(c.validTill) : "—"}</td><td>${+c.retainMonths || 6} mo</td>
        <td><span class="pill ${col}">${esc(st)}</span></td><td style="white-space:nowrap"><button class="btn ghost sm" data-ed="${esc(c.code)}">Edit</button> <button class="btn red sm" data-op="${esc(c.code)}">Open</button></td></tr>`; }).join("") || '<tr><td colspan="11" class="muted">No customers.</td></tr>'}</tbody></table>`;
    p.querySelectorAll("[data-ed]").forEach(b => b.onclick = () => { location.hash = "#/owner/customer/" + encodeURIComponent(b.dataset.ed); });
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
  $("#ocnew").onclick = () => { location.hash = "#/owner/customer/new"; };
  load();
  $("#ocf").onsubmit = async e => {
    e.preventDefault(); const m = $("#ocm");
    try { if ($("#ocp").value !== $("#ocp2").value) throw new Error("Passwords do not match."); await API.setOwnerLogin($("#oce").value, $("#ocp").value); m.innerHTML = '<div class="okm">Owner login changed.</div>'; $("#ocp").value = $("#ocp2").value = ""; }
    catch (err) { m.innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
const PLANS = [["Free", 10, 0], ["Starter", 50, 15], ["Pro", 200, 25]];
/* subscription of a customer: free users + purchased users = user limit; live tracking package; monthly bill */
function subOf(c) {
  const free = c.freeUsers != null ? +c.freeUsers || 0 : (+c.maxEmp || 0), paid = +c.paidUsers || 0;
  const live = [2, 7, 15, 30, 60].includes(+c.liveMax) ? +c.liveMax : 2;
  return { free, paid, limit: free + paid, rate: +c.rate || 0, live, livePrice: live > 2 ? +c.livePrice || 0 : 0,
    bill: paid * (+c.rate || 0) + (live > 2 ? +c.livePrice || 0 : 0) };
}
function coStatus(c) { if (c.status === "Suspended") return "Suspended"; if (c.validTill && c.validTill < dayKey(Date.now())) return "Expired"; return c.status || "Active"; }
function ocPage(host, html) {   // the customer form as its own page inside the provider console
  host.innerHTML = `<div class="oc-form">${html}</div>`;
  host.querySelectorAll("[data-close]").forEach(b => b.onclick = () => { location.hash = "#/owner/customers"; });
  return host;
}
function companyForm(c, done, host) {
  const isNew = !c; c = c || { plan: "Starter", freeUsers: 10, paidUsers: 40, maxEmp: 50, rate: 15, liveMax: 2, status: "Trial", retainMonths: 6, validTill: dayKey(Date.now() + 30 * 864e5) };
  const S0 = subOf(c);
  const f = (id, label, v = "", attrs = "") => `<div><label>${label}</label><input id="${id}" value="${esc(v ?? "")}" ${attrs}></div>`;
  const sel = (id, label, opts, v) => `<div><label>${label}</label><select id="${id}">${opts.map(o => `<option ${String(o) === String(v) ? "selected" : ""}>${o}</option>`).join("")}</select></div>`;
  const m = (host ? html => ocPage(host, html) : modal)(`<div class="oc-fhead"><div class="oc-av lg">${esc((c.name || "New").slice(0, 2).toUpperCase())}</div><div><h2 style="margin:0">${isNew ? "Register customer" : esc(c.name)}</h2><div class="muted small">${isNew ? "New subscription" : "Code " + esc(c.code) + " · " + esc(coStatus(c))}</div></div></div>
    <section class="oc-sec"><h3>🏢 Company</h3><div class="setgrid">${f("cn", "Company name *", c.name)}${f("cc", "Company code * (small letters/digits, cannot change later)", c.code, isNew ? 'maxlength="12" placeholder="e.g. abcltd"' : "disabled")}
      ${f("cgst", "GST number", c.gst, 'maxlength="15" style="text-transform:uppercase"')}${f("cpan", "PAN", c.pan, 'maxlength="10" style="text-transform:uppercase"')}${f("ccity", "City", c.city)}${f("cstate", "State", c.state)}</div>
      <label>Address</label><input id="caddr" value="${esc(c.address || "")}"></section>
    <section class="oc-sec"><h3>👤 Contact person</h3><div class="setgrid">${f("cct", "Name", c.contact)}${f("ccm", "Mobile", c.contactMobile, 'inputmode="numeric" maxlength="13"')}${f("cem", "E-mail (bills, alerts)", c.email, 'type="email"')}</div>
</section>
    <section class="oc-sec"><h3>🔑 Company admin <small class="muted">(signs in with this mobile)</small></h3><div class="setgrid">${f("can", "Admin name *", c.adminName)}${f("cam", "Admin mobile * (user ID)", c.adminMobile, 'inputmode="numeric" maxlength="13"' + (c.code === "main" ? " disabled" : ""))}
      ${c.code === "main" ? "" : f("cap", isNew ? "Temporary admin password * (6+)" : "Reset admin password (empty = keep)", "", 'type="password" autocomplete="new-password"')}</div>
</section>
    <section class="oc-sec oc-subs"><h3>💳 Subscription <small class="muted">(what the customer bought – applies to their admin panel automatically)</small></h3>
    <div class="setgrid">${sel("cpl", "Plan", PLANS.map(x => x[0]).concat("Custom"), c.plan)}${sel("cst", "Status", ["Trial", "Active", "Suspended"], c.status || "Active")}${f("cvt", "Valid till", c.validTill, 'type="date"')}</div>
    <h4 style="margin:10px 0 4px">Users</h4><div class="setgrid">${f("cfu", "Free users", S0.free, 'type="number" min="0"')}${f("cpu", "Purchased users (package)", S0.paid, 'type="number" min="0"')}${f("crt", "Rate ₹ / purchased user / month", c.rate || 0, 'type="number" min="0"')}</div>
    <h4 style="margin:10px 0 4px">Live tracking</h4><div class="setgrid">${sel("cld", "Live tracking package", ["2 days (free)", "7 days", "15 days", "30 days", "60 days"], (S0.live === 2 ? "2 days (free)" : S0.live + " days"))}${f("clp", "Live tracking ₹ / month", c.livePrice || 0, 'type="number" min="0"')}</div>
    <h4 style="margin:10px 0 4px">Data & billing</h4><div class="setgrid">${sel("crm", "Keep data for (months)", [3, 6, 12], c.retainMonths || 6)}${sel("cbc", "Billing", ["Monthly", "Quarterly", "Yearly"], c.billing || "Monthly")}${f("cpd", "Last payment / ref", c.lastPayment)}</div>
    <div id="csum" class="oc-sum"></div></section>
    <section class="oc-sec"><h3>📝 Notes <small class="muted">(owner only)</small></h3><textarea id="cno" rows="2">${esc(c.notes || "")}</textarea></section>
    <div class="err" id="cerr" hidden></div>
    <div class="oc-actions"><button class="btn ghost" data-close>Cancel</button><button class="btn red" id="cgo">${isNew ? "Register customer" : "Save changes"}</button></div>`);
  const q = s => m.querySelector(s);
  const sumUp = () => { const s = subOf({ freeUsers: q("#cfu").value, paidUsers: q("#cpu").value, rate: q("#crt").value, liveMax: parseInt(q("#cld").value), livePrice: q("#clp").value });
    q("#clp").disabled = s.live === 2; if (s.live === 2) q("#clp").value = 0;
    q("#csum").innerHTML = `<b>Customer gets:</b> up to <b>${s.limit}</b> active users (${s.free} free + ${s.paid} purchased) · live tracking history <b>${s.live} days</b> · keep data <b>${q("#crm").value} months</b><br><b>Monthly bill:</b> ₹${s.bill.toLocaleString("en-IN")} (${s.paid} × ₹${s.rate}${s.livePrice ? ` + live tracking ₹${s.livePrice}` : ""})`; };
  q("#cpl").onchange = () => { const pl = PLANS.find(x => x[0] === q("#cpl").value); if (pl) { q("#cfu").value = Math.min(10, pl[1]); q("#cpu").value = Math.max(0, pl[1] - 10); q("#crt").value = pl[2]; } sumUp(); };
  ["#cfu", "#cpu", "#crt", "#cld", "#clp", "#crm"].forEach(s => q(s).oninput = q(s).onchange = sumUp); sumUp();
  q("#cgo").onclick = async () => {
    const err = x => { const b = q("#cerr"); b.hidden = false; b.textContent = x; };
    const v = s => (q(s)?.value || "").trim(), mob = v("#cam").replace(/\D/g, "").slice(-10), pw = q("#cap")?.value || "";
    const o = { ...c, name: v("#cn"), code: isNew ? v("#cc").toLowerCase() : c.code, gst: v("#cgst").toUpperCase(), pan: v("#cpan").toUpperCase(), city: v("#ccity"), state: v("#cstate"), address: v("#caddr"),
      contact: v("#cct"), contactMobile: v("#ccm"), email: v("#cem"), adminName: v("#can"), adminMobile: c.code === "main" ? c.adminMobile : mob,
      plan: v("#cpl"), freeUsers: +v("#cfu") || 0, paidUsers: +v("#cpu") || 0, maxEmp: (+v("#cfu") || 0) + (+v("#cpu") || 0), rate: +v("#crt") || 0,
      liveMax: parseInt(v("#cld")) || 2, livePrice: parseInt(v("#cld")) > 2 ? +v("#clp") || 0 : 0,
      billing: v("#cbc"), validTill: v("#cvt"), lastPayment: v("#cpd"), status: v("#cst"), retainMonths: +v("#crm"), notes: v("#cno") };
    if (!o.maxEmp) return err("Give at least 1 user (free or purchased).");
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
      await API.saveCompany(o, pw || null); LocalServer.audit(API.me().id, isNew ? "customer-add" : "customer-edit", o.code); LocalServer.save(); if (!host) m.remove();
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
    if (API.isOwner() && API.session.id !== "__owner") document.body.insertAdjacentHTML("afterbegin", `<div id="cobar" style="background:#1e3a8a;color:#fff;padding:6px 12px;font-size:.85rem;text-align:center;position:relative;z-index:50">Owner view: <b>${esc(c?.name || co)}</b> · <a href="javascript:backToOwner()" style="color:#fff;text-decoration:underline">Back to Geo Attendance console</a></div>`);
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
/* ================= Geo Attendance provider console (#/owner) =================
   The owner is Geo Attendance, the company that sells the product. Customers (Chamaria Group, …) are managed here.
   Nothing of a customer's own admin layout or menus is shown in this console. */
const OWNER_ME = { id: "__owner", name: "Geo Attendance – Owner", role: "owner", status: "Active", office: "" };
(function () {
  const _me = API.me;
  API.me = function () { if (this.session?.owner && this.session.id === "__owner") return OWNER_ME; return _me.apply(this, arguments); };
})();
ADMIN_PAGES.owner = () => { location.hash = "#/owner"; };
async function backToOwner() {
  if (API.switchCo) await API.switchCo("main");
  API.session.id = "__owner"; sessionStorage.setItem(KEY + "-s", JSON.stringify(API.session)); if (localStorage.getItem(KEY + "-s")) localStorage.setItem(KEY + "-s", JSON.stringify(API.session));
  location.hash = "#/owner"; route();
}
const OC_TABS = [["customers", "Customers", "🏢"], ["plans", "Plans & pricing", "🏷️"], ["account", "Owner account", "🔐"]];
function ownerConsole(tab) {
  const sub = tab === "customer" ? decodeURIComponent(location.hash.split("/")[3] || "new") : null;   // #/owner/customer/<code|new>
  tab = sub ? "customers" : OC_TABS.some(t => t[0] === tab) ? tab : "customers";
  document.body.classList.add("oc-mode");
  app.innerHTML = `<style>
      body.oc-mode .mc-bar, body.oc-mode .fcnote, body.oc-mode #fcnote, body.oc-mode #isrep, body.oc-mode .mbar, body.oc-mode #instpop { display:none !important }
      .oc { display:grid; grid-template-columns: 230px 1fr; gap:18px; max-width:1280px; margin:0 auto; padding:16px }
      .oc-side { background:#0f172a; color:#e2e8f0; border-radius:14px; padding:16px; align-self:start; position:sticky; top:12px }
      .oc-brand { display:flex; gap:10px; align-items:center; margin-bottom:18px } .oc-logo { width:42px; height:42px; border-radius:10px; background:linear-gradient(135deg,#2563eb,#16a34a); display:grid; place-items:center; font-weight:800; color:#fff }
      .oc-side a { display:block; color:#cbd5e1; text-decoration:none; padding:10px 12px; border-radius:8px; margin:2px 0; font-weight:600 } .oc-side a.on, .oc-side a:hover { background:#1e293b; color:#fff }
      .oc-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px } .oc-head h1 { margin:0; font-size:1.5rem }
      body.oc-mode { background:#f1f5f9 }
      .oc-stat { flex:1; min-width:130px; border-radius:14px; padding:12px 14px; color:#fff; box-shadow:0 6px 16px -8px rgba(15,23,42,.45) }
      .oc-stat span { display:block; font-size:.78rem; opacity:.9; text-transform:uppercase; letter-spacing:.04em } .oc-stat b { font-size:1.6rem }
      .oc-stat.s0 { background:linear-gradient(135deg,#2563eb,#1d4ed8) } .oc-stat.s1 { background:linear-gradient(135deg,#16a34a,#15803d) } .oc-stat.s2 { background:linear-gradient(135deg,#f59e0b,#d97706) }
      .oc-stat.s3 { background:linear-gradient(135deg,#ef4444,#b91c1c) } .oc-stat.s4 { background:linear-gradient(135deg,#7c3aed,#6d28d9) } .oc-stat.s5 { background:linear-gradient(135deg,#0f766e,#115e59) }
      .oc-t { width:100%; border-collapse:separate; border-spacing:0 8px } .oc-t thead th { font-size:.75rem; text-transform:uppercase; letter-spacing:.04em; color:#64748b; text-align:left; padding:4px 10px; font-weight:700 }
      .oc-t tbody tr { background:#fff; box-shadow:0 1px 3px rgba(15,23,42,.08); transition:transform .1s, box-shadow .1s } .oc-t tbody tr:hover { transform:translateY(-1px); box-shadow:0 6px 18px -8px rgba(15,23,42,.35) }
      .oc-t td { padding:12px 10px; vertical-align:middle; border-top:1px solid #eef2f7; border-bottom:1px solid #eef2f7 } .oc-t td:first-child { border-left:1px solid #eef2f7; border-radius:12px 0 0 12px } .oc-t td:last-child { border-right:1px solid #eef2f7; border-radius:0 12px 12px 0 }
      .oc-co { display:flex; gap:10px; align-items:center } .oc-av { width:38px; height:38px; border-radius:10px; background:linear-gradient(135deg,#E2382B,#7c3aed); color:#fff; display:grid; place-items:center; font-weight:800; font-size:.85rem; flex:none }
      .oc-av.lg { width:54px; height:54px; border-radius:14px; font-size:1.1rem }
      .oc-form { background:#fff; border-radius:16px; padding:20px; box-shadow:0 1px 3px rgba(15,23,42,.08) } .oc-fhead { display:flex; gap:14px; align-items:center; margin-bottom:6px }
      .oc-sec { border:1px solid #e2e8f0; border-radius:14px; padding:14px 16px; margin:14px 0 } .oc-sec h3 { margin:0 0 8px; font-size:1.05rem } .oc-sec h4 { color:#475569 }
      .oc-subs { background:linear-gradient(180deg,#f8fafc,#fff) }
      .oc-sum { margin-top:12px; padding:12px 14px; border-radius:12px; background:#0f172a; color:#e2e8f0; line-height:1.7 } .oc-sum b { color:#fff }
      .oc-actions { display:flex; gap:10px; justify-content:flex-end; position:sticky; bottom:0; background:#fff; padding:12px 0 2px; border-top:1px solid #e2e8f0 } .oc-actions .btn { min-width:150px }
      @media (max-width: 800px) { .oc { grid-template-columns: 1fr } .oc-side { position:static } }
    </style>
    <div class="oc"><aside class="oc-side"><div class="oc-brand"><div class="oc-logo">GA</div><div><b style="color:#fff">Geo Attendance</b><div class="small" style="color:#94a3b8">Provider console</div></div></div>
      ${OC_TABS.map(([k, l, i]) => `<a href="#/owner/${k}" class="${k === tab ? "on" : ""}">${i} ${l}</a>`).join("")}
      <hr style="border-color:#1e293b"><a href="javascript:API.logout();location.href='index.html?owner'">↩ Sign out</a></aside>
    <main><div class="oc-head"><h1>${sub ? `<a href="#/owner/customers" style="text-decoration:none;color:#64748b">Customers</a> › ${sub === "new" ? "Register" : "Edit"}` : OC_TABS.find(t => t[0] === tab)[1]}</h1><span class="muted small">Signed in as owner</span></div><div id="ocbody"></div></main></div>`;
  const body = $("#ocbody");
  const who = document.querySelector("#who"); if (who) who.innerHTML = `Geo Attendance owner<br><a href="javascript:API.logout();location.href='index.html?owner'">Sign out</a>`;
  const A = window.CLOUD_STATE?.ownerAuth || API.db.settings.ownerLogin || {};
  if (A.temp) { adOwner(body); return; }   // first sign-in: set own password first
  if (sub) {
    body.innerHTML = '<p class="muted">Loading…</p>';
    (sub === "new" ? Promise.resolve(null) : API.listCompanies().then(L => L.find(c => c.code === sub) || Promise.reject(new Error("Customer not found."))))
      .then(c => companyForm(c, () => { location.hash = "#/owner/customers"; }, body)).catch(e => { body.innerHTML = `<div class="err">${esc(e.message)}</div>`; });
    return;
  }
  if (tab === "customers") { adOwner(body); body.querySelectorAll(".card").forEach((c, i) => { if (i > 0 && c.querySelector("#ocf")) c.remove(); }); }
  if (tab === "account") { adOwner(body); const cards = body.querySelectorAll(".card"); if (cards[0]?.querySelector("#oclist")) cards[0].style.display = "none"; }
  if (tab === "plans") body.innerHTML = `<div class="card"><p class="muted">Default plans offered when registering a customer. The rate and employee limit can be changed per customer.</p>
    <table><thead><tr><th>Plan</th><th>Max employees</th><th>Rate ₹ / employee / month</th><th>Example monthly bill</th></tr></thead><tbody>
    ${PLANS.map(([n, mx, r]) => `<tr><td><b>${n}</b></td><td>${mx}</td><td>${r}</td><td>₹${(mx * r).toLocaleString("en-IN")}</td></tr>`).join("")}<tr><td><b>Custom</b></td><td colspan="3" class="muted">Any limit and rate, set on the customer.</td></tr></tbody></table></div>`;
}
(function () {
  const r0 = route;
  route = function () {
    const h = location.hash || "";
    // the owner link never shows a customer's session: sign that out and ask for the owner login
    if (window.OWNER_LINK && API.session && !API.session.owner) { try { API.logout(); } catch (e) {} localStorage.removeItem(KEY + "-s"); sessionStorage.removeItem(KEY + "-s"); }
    if (API.isOwner?.() && API.session.id === "__owner") {
      if (!h.startsWith("#/owner")) { history.replaceState(null, "", "#/owner"); }
      cleanup.forEach(f => f()); cleanup = [];
      document.querySelector("#cobar")?.remove();
      return ownerConsole((location.hash.split("/")[2] || "customers"));
    }
    document.body.classList.remove("oc-mode");
    if (h.startsWith("#/owner")) { location.hash = "#/"; }
    return r0.apply(this, arguments);
  };
  removeEventListener("hashchange", r0); addEventListener("hashchange", () => route());
})();


/* once an owner exists, only the owner changes how long data is kept */
(function () {
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const sel = p.querySelector("#retm");
    // the plan Geo Attendance set for this company (read-only here; changes apply automatically)
    const c = API.db.company;
    if (c && !p.querySelector("#myplan")) p.insertAdjacentHTML("afterbegin", `<div class="card" id="myplan"><h2 style="margin-top:0">Your Geo Attendance plan</h2>
      <div class="row" style="gap:18px;flex-wrap:wrap"><div><div class="muted small">Plan</div><b>${esc(c.plan || "—")}</b></div><div><div class="muted small">Users</div><b>${API.db.employees.filter(e => e.status === "Active").length} of ${subOf(c).limit || "unlimited"}</b><div class="muted small">${subOf(c).free} free + ${subOf(c).paid} purchased</div></div>
      <div><div class="muted small">Valid till</div><b>${c.validTill ? fmtDay(c.validTill) : "—"}</b></div><div><div class="muted small">Status</div><b>${esc(coStatus(c))}</b></div><div><div class="muted small">Data kept</div><b>${+c.retainMonths || 6} months</b></div><div><div class="muted small">Live tracking</div><b>${subOf(c).live} days history</b><div class="muted small">${API.db.employees.filter(e => e.liveTrack === "1").length} users on</div></div></div>
      <p class="muted small" style="margin-bottom:0">Set by Geo Attendance. To change the plan, contact your service provider.</p></div>`);
    if (sel && API.ownerSet() && !API.isOwner()) { sel.disabled = true; p.querySelector("#retnote")?.insertAdjacentHTML("beforeend", " Set by the owner."); }
  };
})();
try { route(); } catch (e) {}
