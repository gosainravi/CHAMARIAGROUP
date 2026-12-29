/* Chamaria Group – Geo attendance: user management.
   User list (active/deactivated, site + column filters, bulk actions, CSV), Add single user, Bulk upload,
   and a user profile with tabs: User details, Access logs, Credential management, Permissions, Leave & holidays.
   Each user's allowed methods (mobile, GPS, fingerprint, face, card, QR, Bluetooth) and sites are enforced on every punch. */
"use strict";

/* ---------- per-user access switches (flat fields so they travel through forms and CSV) ---------- */
const ACC = [
  ["mobile", "Mobile access", "Sign in on the phone app. Off = only card / fingerprint / face at a machine", true],
  ["gps", "GPS attendance", "Check in / out on the phone inside the geo-fence", true],
  ["single", "Lock to a single phone", "Only the first phone used can sign in until Admin resets it", true],
  ["finger", "Fingerprint", "Punches from fingerprint machines are accepted", true],
  ["face", "Face recognition (machine)", "Punches from face terminals are accepted", true],
  ["card", "Card access", "RFID / NFC card on a machine", false],
  ["qr", "QR code", "Scan the site QR code", false],
  ["ble", "Bluetooth (tap / click to access)", "Bluetooth reader near the door (needs a Bluetooth reader + its app)", false]
];
const acc = (e, k) => { const v = e?.["acc_" + k]; return v === undefined || v === "" ? ACC.find(a => a[0] === k)[3] : v === "1" || v === true; };
// home site + other sites + sites reached through access groups (access.js)
const sitesOf = e => isAdminRole(e?.role) ? [e.office, ...API.db.offices.filter(o => o.active !== false && (!o.onlyFor || o.onlyFor === e.id)).map(o => o.id)].filter((s, i, a) => s && a.indexOf(s) === i) : [e?.office, ...String(e?.otherSites || "").split(",").map(s => s.trim()), ...(window.groupSitesOf ? groupSitesOf(e) : [])].filter((s, i, a) => s && a.indexOf(s) === i);
const signup = e => e.device || API.db.audit.some(a => a.actor === e.id && a.action === "login") ? "Complete" : "Pending";
const nameOf = id => API.db.employees.find(e => e.id === id)?.name || "";

/* ---------- enforcement ---------- */
// the office used for the geo-fence: the nearest of the user's allowed sites (home + other sites)
const _officeOf = API.officeOf.bind(API);
API.officeOf = function (emp) {
  const ids = sitesOf(emp); if (ids.length < 2 || !G?.fix) return _officeOf(emp);
  const os = ids.map(id => this.db.offices.find(o => o.id === id && o.active !== false)).filter(Boolean);
  return os.sort((a, b) => distanceM(G.fix, a) - distanceM(G.fix, b))[0] || _officeOf(emp);
};
const _me = API.me.bind(API);
API.me = function () {
  const r = _me(); if (r || !this.session) return r;
  const e = this.db.employees.find(x => x.id === this.session.id);
  return e && !acc(e, "single") && !(e.deletedAt && e.status !== "Active") ? e : null;     // single-phone lock switched off for this user
};
const _vOtp = API.verifyOtp;
API.verifyOtp = function (m, c) {
  const e = API.db.employees.find(x => x.mobile && x.mobile === String(m).replace(/\D/g, "").slice(-10));
  if (e && !acc(e, "mobile")) throw new Error("Mobile access is switched off for you. Use your card / fingerprint / face at the office machine.");
  if (e && !acc(e, "single")) { delete e.device; }
  return _vOtp.call(API, m, c);
};
const _requestOtp = API.requestOtp.bind(API);
API.requestOtp = function (m) {
  const e = API.db.employees.find(x => x.mobile && x.mobile === String(m).replace(/\D/g, "").slice(-10));
  if (e && !acc(e, "mobile")) throw new Error("Mobile access is switched off for you. Use your card / fingerprint / face at the office machine.");
  return _requestOtp(m);
};
const _punchU = API.punch;
API.punch = function (type, o) {
  const e = API.me();
  if (e && !acc(e, "gps")) throw new Error("GPS attendance is switched off for you. Mark attendance at the office machine.");
  if (e && !acc(e, "single")) delete e.device;
  return _punchU.call(API, type, o);
};
// biometric machines: map by machine user ID or card number, and respect the user's credentials and sites
API.importBiometric = function (deviceId, rows) {
  this.requireAdmin();
  const dev = this.db.devices.find(d => d.id === deviceId); if (!dev) throw new Error("Unknown device.");
  let added = 0, dup = 0, unmapped = 0, blocked = 0;
  rows = [...rows].sort((a, b) => new Date(a.time) - new Date(b.time));   // oldest first, so the overnight rule sees the check-in
  for (const r of rows) {
    const key = String(r.bioId).trim();
    const emp = this.db.employees.find(e => (e.bioId && e.bioId === key) || (e.cardNo && e.cardNo === key));
    if (!emp) { unmapped++; continue; }
    const ts = new Date(r.time).getTime(); if (!isFinite(ts)) { unmapped++; continue; }
    const method = String(r.method || dev.kind || "").toLowerCase();
    const cred = /card|rfid|nfc/.test(method) || (emp.cardNo === key && emp.bioId !== key) ? "card" : /face/.test(method) ? "face" : /qr/.test(method) ? "qr" : /ble|blue/.test(method) ? "ble" : "finger";
    if (emp.status !== "Active" || !acc(emp, cred) || (dev.office && !sitesOf(emp).includes(dev.office))) { blocked++; continue; }
    const txId = `${deviceId}:${key}:${ts}`;
    if (this.db.events.some(e => e.txId === txId)) { dup++; continue; }
    // overnight rule (10 Dec 2026), same as the app: a check-out after midnight (before 06:00, night shift: end + 3 h)
    // with yesterday's check-in still open belongs to yesterday; a punch with no direction there counts as that check-out
    const dirTxt = String(r.dir || "").trim(); let kind = /out/i.test(dirTxt) ? "OUT" : "IN", day = dayKey(ts);
    const prev = this.db.events.filter(e => e.empId === emp.id && (e.kind === "IN" || e.kind === "OUT") && e.ts < ts).sort((a, b) => b.ts - a.ts)[0];
    if (prev?.type === "IN" && prev.day !== day && overnightDay(emp, prev, ts)) { if (!dirTxt) kind = "OUT"; if (kind === "OUT") day = prev.day; }
    this.db.events.push({ id: uid(), empId: emp.id, day, kind, type: kind, ts, source: "biometric", device: dev.name, office: dev.office, txId, method: cred });
    added++;
  }
  this.db.syncLogs.push({ ts: Date.now(), device: dev.name, added, dup, unmapped, blocked });
  dev.lastSync = Date.now();
  LocalServer.audit(this.me().id, "bio-import", `${dev.name}: +${added}, dup ${dup}, unmapped ${unmapped}, not allowed ${blocked}`); LocalServer.save();
  return { added, dup, unmapped, blocked };
};

/* ---------- User list ---------- */
const UCOLS = [["name", "Name"], ["id", "ID"], ["email", "Email"], ["signup", "Signup status"], ["mobile", "Phone"], ["created", "Created"], ["accessExpiry", "Access expiry"], ["joinDate", "Joining date"], ["role", "Role"], ["manager", "Reporting manager"], ["empType", "Employee type"]];
const UF = { tab: "Active", site: "", f: {}, sel: new Set() };
const ucell = (e, k) => k === "signup" ? signup(e) : k === "created" ? (e.createdAt ? fmtDay(dayKey(e.createdAt)) : "") : k === "accessExpiry" || k === "joinDate" ? (e[k] ? fmtDay(e[k]) : "") : k === "role" ? roleName(e.role) : k === "manager" ? nameOf(e.manager) : k === "mobile" ? (e.mobile ? "+91 " + e.mobile : "") : String(e[k] || "");
const avatar = (e, s = 34) => e.photo ? `<img src="${e.photo}" alt="" style="width:${s}px;height:${s}px;border-radius:50%;object-fit:cover;vertical-align:middle">` : `<span class="av" style="width:${s}px;height:${s}px;font-size:${s * .38}px">${esc(e.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase())}</span>`;

window.adEmployees = function (p) {
  const D = API.db;
  const list = () => D.employees.filter(e => (UF.tab === "Active" ? e.status === "Active" : e.status !== "Active") && (!UF.site || sitesOf(e).includes(UF.site))
    && UCOLS.every(([k]) => !UF.f[k] || ucell(e, k).toLowerCase().includes(UF.f[k].toLowerCase())));
  p.innerHTML = `<div class="row" style="justify-content:flex-end;gap:8px;margin-bottom:12px">
      <select id="usite" style="width:auto"><option value="">All sites</option>${D.offices.map(o => `<option value="${o.id}" ${o.id === UF.site ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>
      <button class="btn ghost" id="urall">Reset phone</button><button class="btn red" id="uadd">Add user</button></div>
    <div class="card"><div class="row" style="justify-content:space-between">
      <div class="row" style="gap:18px"><label class="rad"><input type="radio" name="ut" value="Active" ${UF.tab === "Active" ? "checked" : ""}> Active users</label><label class="rad"><input type="radio" name="ut" value="Inactive" ${UF.tab !== "Active" ? "checked" : ""}> Deactivated users</label></div>
      <div class="row"><span id="ubulk"></span><button class="btn ghost sm" id="ucsv">Download</button></div></div>
    <div class="scroll" style="margin-top:10px"><table class="tbl utbl"><thead><tr><th><input type="checkbox" id="uall"></th>${UCOLS.map(([, l]) => `<th>${l}</th>`).join("")}</tr>
      <tr class="flt"><th></th>${UCOLS.map(([k, l]) => `<th><input data-f="${k}" placeholder="${l}" value="${esc(UF.f[k] || "")}"></th>`).join("")}</tr></thead><tbody id="ub"></tbody></table></div>
    <p class="muted small" id="ucount"></p></div>`;
  const draw = () => {
    const L = list();
    $("#ub").innerHTML = L.map(e => `<tr><td><input type="checkbox" data-s="${esc(e.id)}" ${UF.sel.has(e.id) ? "checked" : ""}></td>${UCOLS.map(([k]) => {
      const v = ucell(e, k);
      return k === "name" ? `<td class="nm"><a href="#/admin/user/${encodeURIComponent(e.id)}">${avatar(e)} ${esc(v)}</a>${e.deletedAt && e.status !== "Active" ? ' <span class="pill bad">Deleted</span>' : ""}</td>` : k === "signup" ? `<td><span style="color:var(--${v === "Complete" ? "ok" : "bad"});font-weight:600">${v}</span></td>` : `<td>${esc(v) || "-"}</td>`;
    }).join("")}</tr>`).join("") || `<tr><td colspan="12" class="muted">No users.</td></tr>`;
    $("#ucount").textContent = `${L.length} of ${D.employees.length} users`;
    $("#ubulk").innerHTML = UF.sel.size ? `<b>${UF.sel.size} selected</b> <button class="btn ghost sm" id="uact">${UF.tab === "Active" ? "Deactivate" : "Activate"}</button>` : "";
    $("#uact")?.addEventListener("click", () => {
      API.requireAdmin(); const to = UF.tab === "Active" ? "Inactive" : "Active";
      if (!confirm(`${to === "Active" ? "Activate" : "Deactivate"} ${UF.sel.size} user(s)?`)) return;
      D.employees.forEach(e => { if (UF.sel.has(e.id) && e.id !== API.me().id) { e.status = to; if (to === "Active" && e.deletedAt) e.deletedAt = e.deletedBy = ""; LocalServer.audit(API.me().id, "user-" + to.toLowerCase(), e.id); } });
      UF.sel.clear(); LocalServer.save(); draw();
    });
  };
  draw();
  p.querySelectorAll("[name=ut]").forEach(r => r.onchange = () => { UF.tab = r.value; UF.sel.clear(); draw(); });
  $("#usite").onchange = e => { UF.site = e.target.value; draw(); };
  p.querySelectorAll("[data-f]").forEach(i => i.oninput = () => { UF.f[i.dataset.f] = i.value; draw(); });
  $("#ub").onchange = e => { const c = e.target.closest("[data-s]"); if (c) { c.checked ? UF.sel.add(c.dataset.s) : UF.sel.delete(c.dataset.s); draw(); } };
  $("#uall").onchange = e => { list().forEach(u => e.target.checked ? UF.sel.add(u.id) : UF.sel.delete(u.id)); draw(); };
  $("#ucsv").onclick = () => download(`Users ${dayKey(Date.now())}.csv`, "﻿" + [UCOLS.map(c => c[1]), ...list().map(e => UCOLS.map(([k]) => ucell(e, k)))].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
  $("#urall").onclick = () => resetPhoneForm();
  $("#uadd").onclick = () => {
    const m = modal(`<h2>Add user</h2><div class="row" style="gap:12px;margin-top:14px"><button class="btn red" id="one">Add single user</button><button class="btn red" id="many">Add multiple users</button></div>`);
    $("#one", m).onclick = () => { m.remove(); location.hash = "#/admin/user/new"; };
    $("#many", m).onclick = () => { m.remove(); bulkUpload(); };
  };
};

/* ---------- Add single user / User details form ---------- */
const nextId = () => { const n = API.db.employees.map(e => +String(e.id).replace(/\D/g, "")).filter(isFinite); return "CG" + pad3((n.length ? Math.max(...n) : 0) + 1); };
const pad3 = n => String(n).padStart(3, "0");
function userForm(e, isNew) {
  const D = API.db, S = D.settings, onoff = k => `<div class="seg"><label><input type="radio" name="acc_${k}" value="1" ${acc(e, k) ? "checked" : ""}> Enable</label><label><input type="radio" name="acc_${k}" value="0" ${acc(e, k) ? "" : "checked"}> Disable</label></div>`;
  return `<form id="uf"><div class="ugrid">
    <div class="card"><div class="row" style="gap:14px;margin-bottom:10px"><label class="avup" title="Profile photo">${avatar(e.name ? e : { name: "?" }, 64)}<input type="file" accept="image/*" id="uph" hidden><span>+</span></label><h2 style="margin:0">Profile details</h2></div>
      <h3>Default info</h3>
      <div class="grid2">
        <div><label>Full name*</label><input name="name" value="${esc(e.name || "")}" required></div>
        <div><label>Email address (Gmail)</label><input name="email" type="email" value="${esc(e.email || "")}"></div>
        <div><label>Phone (+91)</label><input name="mobile" inputmode="numeric" maxlength="10" value="${esc(e.mobile || "")}" placeholder="10-digit mobile"></div>
        <div><label>Employee code*</label><input name="id" value="${esc(e.id || nextId())}" ${isNew ? "" : "readonly"} required></div>
        <div><label>Home site*</label><select name="office">${D.offices.map(o => `<option value="${o.id}" ${o.id === e.office ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div>
        <div style="grid-column:1/-1"><label>Allowed sites for attendance <small class="muted">(tick one or more; the home site is always allowed)</small></label>
          <div class="row" style="gap:16px;flex-wrap:wrap">${D.offices.filter(o => o.active !== false).map(o => `<label class="rad"><input type="checkbox" name="sites" value="${o.id}" ${o.id === e.office || String(e.otherSites || "").split(",").includes(o.id) ? "checked" : ""}> ${esc(o.name)} <small class="muted">(${o.shape === "rect" || o.shape === "quad" ? "boundary" : o.radius + " m"})</small></label>`).join("")}</div></div>
        <div><label>Access expires on</label><input type="date" name="accessExpiry" value="${esc(e.accessExpiry || "")}"></div>
        <div><label>Reporting manager</label><select name="manager"><option value="">—</option>${D.employees.filter(x => x.id !== e.id && x.status === "Active").map(x => `<option value="${x.id}" ${x.id === e.manager ? "selected" : ""}>${esc(x.name)} (${esc(x.id)})</option>`).join("")}</select></div>
        <div><label>Joining date</label><input type="date" name="joinDate" value="${esc(e.joinDate || dayKey(Date.now()))}"></div>
        <div><label>Company</label><select name="company" id="ucomp">${(window.companyList ? companyList() : []).map(c => `<option ${c === (e.company || (window.companyOf ? companyOf(e) : "")) ? "selected" : ""}>${esc(c)}</option>`).join("")}<option value="__new">+ Add new company…</option></select></div>
        <div><label>Department</label><input name="dept" value="${esc(e.dept || "")}"></div>
        <div><label>Designation</label><input name="designation" value="${esc(e.designation || "")}"></div>
        <div><label>Default shift</label><select name="shift">${D.shifts.map(s => `<option value="${s.id}" ${s.id === e.shift ? "selected" : ""}>${esc(s.name)} (${s.start}–${s.end})</option>`).join("")}</select></div>
        <div><label>Status</label><select name="status">${["Active", "Inactive"].map(s => `<option ${s === (e.status || "Active") ? "selected" : ""}>${s}</option>`).join("")}</select></div>
      </div>
      <h3>Custom attributes</h3>
      ${window.customAttrFields ? customAttrFields(e) : ""}
      <div class="grid2"><div><label>Overtime (OT)</label><select name="otAllowed"><option value="0" ${e.otAllowed !== "1" ? "selected" : ""}>OT not allowed</option><option value="1" ${e.otAllowed === "1" ? "selected" : ""}>OT allowed (calculate OT)</option></select></div>
        <div><label>Early exit (Early By)</label><div class="muted small" style="padding:10px 0">Always noted and added to the month's late coming</div></div></div>
      <div class="grid2"><div><label>Employee type</label><select name="empType">${empTypeOptions(e.empType)}</select></div>
        ${S.customFields.map(f => `<div><label>${esc(f)}</label><input name="cf_${esc(f)}" value="${esc(e["cf_" + f] || "")}"></div>`).join("")}</div>
    </div>
    <div class="card">
      <label>Choose user role</label><select name="role">${ROLES.map(([k, l]) => `<option value="${k}" ${k === (e.role || "employee") ? "selected" : ""}>${l}</option>`).join("")}</select>
      <h3>On probation</h3><div class="seg"><label><input type="radio" name="probation" value="0" ${e.probation === "1" ? "" : "checked"}> No</label><label><input type="radio" name="probation" value="1" ${e.probation === "1" ? "checked" : ""}> Yes</label></div>
      <h3>Mobile based access</h3>${onoff("mobile")}<p class="muted small">Enable allows mobile access in addition to card / fingerprint / face. Disable allows only the office machines.</p>
      <h3>GPS access</h3>${onoff("gps")}
      <h3>Lock to a single phone</h3>${onoff("single")}
      <h3>Allow to add / update own profile picture</h3><div class="seg"><label><input type="radio" name="photoEdit" value="1" ${e.photoEdit === "1" ? "checked" : ""}> Yes</label><label><input type="radio" name="photoEdit" value="0" ${e.photoEdit === "1" ? "" : "checked"}> No</label></div>
      ${isNew ? `<h3>Welcome message</h3><label class="rad"><input type="checkbox" id="wem"> Send welcome email</label>` : ""}
    </div></div>
    <div id="um"></div><div class="row" style="margin-top:12px"><button class="btn red">${isNew ? "Save & next: permissions" : "Save changes"}</button><a class="btn ghost" href="#/admin/employees">Cancel</a></div></form>`;
}
function bindUserForm(p, e, isNew) {
  let photo = e.photo;
  $("#uph", p).onchange = ev => {
    const f = ev.target.files[0]; if (!f) return;
    const img = new Image(); img.onload = () => { const c = document.createElement("canvas"), s = 160, k = Math.max(s / img.width, s / img.height); c.width = c.height = s; c.getContext("2d").drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k); photo = c.toDataURL("image/jpeg", .8); $(".avup", p).firstElementChild.outerHTML = `<img src="${photo}" alt="" style="width:64px;height:64px;border-radius:50%;object-fit:cover">`; URL.revokeObjectURL(img.src); };
    img.src = URL.createObjectURL(f);
  };
  $("#ucomp", p)?.addEventListener("change", ev => {
    if (ev.target.value !== "__new") return;
    const n = (prompt("New company name") || "").trim(); if (!n) { ev.target.selectedIndex = 0; return; }
    const o = new Option(n, n, true, true); ev.target.add(o, ev.target.options.length - 1);
  });
  $("#uf", p).onsubmit = ev => {
    ev.preventDefault();
    const fd = new FormData(ev.target), d = Object.fromEntries(fd); d.photo = photo || "";
    d.otherSites = fd.getAll("sites").filter(x => x !== d.office).join(","); delete d.sites;
    if (d.email) d.email = d.email.trim().toLowerCase();
    if (isNew) { d.createdAt = Date.now(); ACC.forEach(([k, , , def]) => { if (!("acc_" + k in d)) d["acc_" + k] = def ? "1" : "0"; }); }
    try {
      API.saveEmployee(d, isNew);
      if (isNew) {
        const msg = `Welcome to ${coName()} attendance, ${d.name}. Open ${location.origin + location.pathname} and sign in with your mobile number ${d.mobile}.`;
        if ($("#wem", p)?.checked && d.email) open(`mailto:${d.email}?subject=${encodeURIComponent("Chamaria Group attendance")}&body=${encodeURIComponent(msg)}`);
        location.hash = `#/admin/user/${encodeURIComponent(d.id)}/permissions`;
      } else { location.hash = "#/admin/employees"; }   // back to All users after saving
    } catch (err) { $("#um", p).innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}

/* ---------- Bulk upload ---------- */
const BULK = ["Employee code", "Full name", "Phone", "Email", "Home site ID", "Reporting manager code", "Joining date (YYYY-MM-DD)", "Access expiry (YYYY-MM-DD)", "Department", "Designation", "Employee type", "Role (admin/hr/manager/employee)", "Mobile access (Y/N)", "GPS access (Y/N)", "Biometric machine ID", "Card number"];
const BKEY = ["id", "name", "mobile", "email", "office", "manager", "joinDate", "accessExpiry", "dept", "designation", "empType", "role", "acc_mobile", "acc_gps", "bioId", "cardNo"];
function parseCsv(t) {
  const rows = [], r = [""]; let q = false, row = [""];
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (q) { if (c === '"' && t[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else if (c === '"') q = false; else row[row.length - 1] += c; }
    else if (c === '"') q = true; else if (c === ",") row.push(""); else if (c === "\n") { rows.push(row); row = [""]; } else if (c !== "\r") row[row.length - 1] += c;
  }
  if (row.some(x => x !== "")) rows.push(row);
  return rows.filter(x => x.some(c => c.trim()));
}
function bulkUpload() {
  const m = modal(`<h2>Add multiple users</h2>
    <ol class="small"><li>Download the template and fill one user per row (Excel: save as <b>CSV UTF-8</b>).</li><li>Upload it. Rows with an existing employee code update that user; new codes add users.</li></ol>
    <div class="row"><button class="btn ghost" id="tpl">Download template</button><label class="btn red">Upload CSV<input type="file" accept=".csv,text/csv" id="bf" hidden></label></div><div id="bm" style="margin-top:12px"></div>`);
  $("#tpl", m).onclick = () => download("User upload template.csv", "﻿" + [BULK, ["CG101", "Sample Name", "9876543210", "sample@gmail.com", API.db.offices[0]?.id || "HO", "CG001", dayKey(Date.now()), "", "Accounts", "Executive", API.db.settings.empTypes[0] || "Staff", "employee", "Y", "Y", "101", ""]].map(r => r.map(c => `"${c}"`).join(",")).join("\r\n"), "text/csv");
  $("#bf", m).onchange = async ev => {
    const f = ev.target.files[0]; if (!f) return;
    const rows = parseCsv((await f.text()).replace(/^﻿/, "")); rows.shift();
    let add = 0, upd = 0; const errs = [];
    rows.forEach((r, i) => {
      const d = {}; BKEY.forEach((k, j) => { const v = (r[j] || "").trim(); if (v !== "") d[k] = v; });
      if (d.acc_mobile) d.acc_mobile = /^y/i.test(d.acc_mobile) ? "1" : "0";
      if (d.acc_gps) d.acc_gps = /^y/i.test(d.acc_gps) ? "1" : "0";
      if (d.email) d.email = d.email.toLowerCase();
      if (d.role && !ROLES.some(x => x[0] === d.role)) d.role = "employee";
      if (d.office && !API.db.offices.some(o => o.id === d.office)) { errs.push(`Row ${i + 2}: unknown site "${d.office}"`); return; }
      const exists = API.db.employees.some(e => e.id === d.id);
      if (!exists) Object.assign(d, { status: "Active", role: d.role || "employee", office: d.office || API.db.offices[0]?.id, createdAt: Date.now(), ...Object.fromEntries(ACC.filter(([k]) => !("acc_" + k in d)).map(([k, , , def]) => ["acc_" + k, def ? "1" : "0"])) });
      else { const cur = API.db.employees.find(e => e.id === d.id); if (!d.mobile) d.mobile = cur.mobile; if (!("acc_mobile" in d)) d.acc_mobile = cur.acc_mobile; }
      try { API.saveEmployee(d, !exists); exists ? upd++ : add++; } catch (e) { errs.push(`Row ${i + 2} (${d.id || "no code"}): ${e.message}`); }
    });
    $("#bm", m).innerHTML = `<div class="okm">Added ${add}, updated ${upd}.</div>${errs.length ? `<div class="err">${errs.map(esc).join("<br>")}</div>` : ""}`;
    UF.tab = "Active";
  };
  m.addEventListener("click", e => { if (e.target.closest("[data-close]") || e.target === m) route(); });
}

/* ---------- User profile ---------- */
const UTABS = [["details", "User details"], ["logs", "Access logs"], ["creds", "Credential management"], ["permissions", "Permissions"], ["leave", "Leave and holiday management"]];
function adUser(p) {
  const [, , , rawId, tab0] = location.hash.split("/"), id = decodeURIComponent(rawId || "");
  if (id === "new") { $(".mh h1").textContent = "Add single user"; p.innerHTML = `<nav class="tabs"><a class="on">Basic info</a><a class="muted">Select permissions</a></nav>` + userForm({ status: "Active", role: "employee", office: API.db.offices[0]?.id }, true); return bindUserForm(p, {}, true); }
  const e = API.db.employees.find(x => x.id === id); if (!e) { p.innerHTML = `<div class="card">User not found. <a href="#/admin/employees">Back to users</a></div>`; return; }
  const tab = UTABS.some(t => t[0] === tab0) ? tab0 : "details";
  $(".mh h1").textContent = "User profile";
  p.innerHTML = `<div class="card row" style="gap:14px;align-items:center">${avatar(e, 56)}<div><h2 style="margin:0">${esc(e.name)}</h2><span class="muted">${esc(roleName(e.role))} · ${esc(API.db.offices.find(o => o.id === e.office)?.name || "")} · ${esc(e.id)}</span></div>
      <span class="pill ${e.status === "Active" ? "ok" : "grey"}" style="margin-left:auto">${e.status}</span><a class="btn ghost sm" href="#/admin/employees">All users</a></div>
    <nav class="tabs">${UTABS.map(([k, l]) => `<a href="#/admin/user/${encodeURIComponent(e.id)}/${k}" class="${k === tab ? "on" : ""}">${l}</a>`).join("")}</nav><div id="ut"></div>`;
  const t = $("#ut");
  ({ details: () => { t.innerHTML = userForm(e, false) + phoneFace(e); bindUserForm(t, e, false); bindPhoneFace(t, e); }, logs: () => userLogs(t, e), creds: () => userCreds(t, e), permissions: () => userPerms(t, e), leave: () => userLeave(t, e) })[tab]();
}
const phoneFace = e => `<div class="card"><h3 style="margin-top:0">Registered phone and face</h3><div class="row" style="gap:24px">
  <div>Phone: ${e.device ? `<span class="pill ok" title="${esc(e.deviceInfo)}">Linked</span> <button class="btn ghost sm" id="rdv">Refresh binding</button>` : '<span class="pill grey">None yet</span>'}${(e.devices || []).length && multiPhone(e) ? ` <span class="muted small">+${e.devices.length} more phone(s)</span>` : ""}</div>
  <div>Camera: <select id="pcam" style="width:auto;display:inline-block;padding:6px 8px"><option value="">Required (photo + face)</option><option value="1" ${e.noCam === "1" ? "selected" : ""}>Not required (temporary)</option></select></div>
  <div>Punch location: <select id="pany" style="width:auto;display:inline-block;padding:6px 8px"><option value="">Only inside the site geo-fence</option><option value="1" ${e.anywhere === "1" ? "selected" : ""}>From anywhere (location recorded)</option></select></div>
  <div>Live tracking: <select id="plive" style="width:auto;display:inline-block;padding:6px 8px"><option value="">Off</option><option value="1" ${e.liveTrack === "1" ? "selected" : ""}>On (trail kept ${liveDays()} days)</option></select></div>
  <div>Phone login: <select id="pmode" style="width:auto;display:inline-block;padding:6px 8px"><option value="1">One phone only</option><option value="0" ${multiPhone(e) ? "selected" : ""}>Multiple phones (up to 5)</option></select></div>
  <div>Face: ${e.face ? `${e.facePhoto ? `<img src="${e.facePhoto}" alt="" style="width:40px;height:40px;border-radius:50%;object-fit:cover;vertical-align:middle">` : ""} <span class="pill ok">Registered</span> <button class="btn ghost sm" id="rfc">Reset face</button>` : '<span class="pill grey">Registered at first check-in</span>'}</div></div></div>`;
function bindPhoneFace(t, e) {
  $("#rdv", t)?.addEventListener("click", () => resetPhoneForm(e.id));
  $("#pcam", t)?.addEventListener("change", ev => { API.requireAdmin(); const x = API.db.employees.find(y => y.id === e.id); x.noCam = ev.target.value; LocalServer.audit(API.me().id, "camera-exception", x.id + ":" + (x.noCam === "1" ? "off" : "on")); LocalServer.save(); alert(x.noCam === "1" ? x.name + " can now mark attendance without the camera (location is still checked). Switch it back when the phone is fixed." : "Camera is required again for " + x.name + "."); });
  $("#pany", t)?.addEventListener("change", ev => { API.requireAdmin(); const x = API.db.employees.find(y => y.id === e.id); x.anywhere = ev.target.value; LocalServer.audit(API.me().id, "punch-anywhere", x.id + ":" + (x.anywhere === "1" ? "on" : "off")); LocalServer.save(); alert(x.anywhere === "1" ? x.name + " can now check in and check out from anywhere. Time and location of every punch are recorded." : x.name + " must again be inside the site geo-fence to check in / out."); });
  $("#plive", t)?.addEventListener("change", ev => { API.requireAdmin(); const x = API.db.employees.find(y => y.id === e.id); x.liveTrack = ev.target.value; LocalServer.audit(API.me().id, "live-tracking", x.id + ":" + (x.liveTrack === "1" ? "on" : "off")); LocalServer.save(); alert(x.liveTrack === "1" ? `Live tracking is on for ${x.name}. While checked in with the app open, the location trail is shown on a map and kept for ${liveDays()} days.` : `Live tracking is off for ${x.name}.`); });
  $("#pmode", t)?.addEventListener("change", ev => { API.requireAdmin(); const x = API.db.employees.find(y => y.id === e.id); x.acc_single = ev.target.value; if (!multiPhone(x)) delete x.devices; LocalServer.audit(API.me().id, "phone-mode", x.id + ":" + (multiPhone(x) ? "multi" : "single")); LocalServer.save(); alert(multiPhone(x) ? "This user can now sign in on up to 5 phones." : "This user can sign in only on the linked phone."); });
  $("#rfc", t)?.addEventListener("click", () => { if (confirm("Clear the registered face? Their next check-in photo becomes the new registered face.")) { API.resetFace(e.id); route(); } });
}
function userLogs(t, e) {
  const L = { IN: "Check-in", OUT: "Check-out" };   // leaving / re-entering the office: Office exit / re-entry page (18 Dec 2026)
  const evs = dayPunches(API.db.events.filter(x => x.empId === e.id && L[x.kind])).sort((a, b) => b.ts - a.ts).slice(0, 300);
  t.innerHTML = `<div class="card scroll"><table class="tbl"><thead><tr><th>Date</th><th>Time</th><th>Activity</th><th>Method</th><th>Site / device</th><th>Distance</th><th>Photo</th></tr></thead><tbody>
    ${evs.map(x => `<tr><td>${fmtDay(x.day)}</td><td>${tm(x.ts)}</td><td>${L[x.kind]}</td><td>${esc(punchSrc(x, "Mobile GPS"))}</td><td>${esc(x.device && x.source === "biometric" ? x.device : API.db.offices.find(o => o.id === x.office)?.name || "")}</td><td>${x.dist != null ? x.dist + " m" : "—"}</td><td>${x.photo ? `<img src="${x.photo}" alt="" style="width:36px;height:36px;border-radius:50%;object-fit:cover">` : "—"}</td></tr>`).join("") || `<tr><td colspan="7" class="muted">No access logs yet.</td></tr>`}</tbody></table></div>`;
}
function userCreds(t, e) {
  const sw = k => `<label class="sw"><input type="checkbox" data-acc="${k}" ${acc(e, k) ? "checked" : ""}><span></span></label>`;
  t.innerHTML = `<div class="card"><h3 style="margin-top:0">Mobile access</h3>
      ${["mobile", "gps", "single", "ble"].map(k => { const a = ACC.find(x => x[0] === k); return `<div class="crow"><div><b>${a[1]}</b><br><small class="muted">${a[2]}</small></div>${sw(k)}</div>`; }).join("")}
      <div class="crow"><div><b>Bluetooth range</b><br><small class="muted">Click-to-access range for a Bluetooth reader</small></div><select id="blr" style="width:auto">${["Near (0.5 m)", "Medium (2 m)", "Far (5 m)"].map(x => `<option ${x === e.bleRange ? "selected" : ""}>${x}</option>`).join("")}</select></div></div>
    <div class="card"><h3 style="margin-top:0">Machine credentials</h3>
      <div class="crow"><div><b>Biometric machine user ID</b><br><small class="muted">The user number enrolled on the fingerprint / face machine</small></div><input id="bio" value="${esc(e.bioId || "")}" style="max-width:180px"></div>
      ${["finger", "face", "qr"].map(k => { const a = ACC.find(x => x[0] === k); return `<div class="crow"><div><b>${a[1]}</b><br><small class="muted">${a[2]}</small></div>${sw(k)}</div>`; }).join("")}
      <div class="crow"><div><b>Card access</b><br><small class="muted">${e.cardNo ? "Card <b>" + esc(e.cardNo) + "</b> assigned" : "No card is assigned to this user."}</small></div><div class="row">${sw("card")}<input id="card" placeholder="Card number" value="${esc(e.cardNo || "")}" style="max-width:160px"></div></div>
      <div id="cm"></div><button class="btn red" id="csave">Save credentials</button></div>`;
  $("#csave", t).onclick = () => {
    const d = { id: e.id, mobile: e.mobile, bioId: $("#bio", t).value.trim(), cardNo: $("#card", t).value.trim(), bleRange: $("#blr", t).value };
    t.querySelectorAll("[data-acc]").forEach(c => d["acc_" + c.dataset.acc] = c.checked ? "1" : "0");
    const clash = API.db.employees.find(x => x.id !== e.id && ((d.bioId && x.bioId === d.bioId) || (d.cardNo && x.cardNo === d.cardNo)));
    if (clash) { $("#cm", t).innerHTML = `<div class="err">That machine ID / card is already assigned to ${esc(clash.name)}.</div>`; return; }
    try { API.saveEmployee(d, false); LocalServer.audit(API.me().id, "credentials", e.id); LocalServer.save(); location.hash = "#/admin/employees"; } catch (err) { $("#cm", t).innerHTML = `<div class="err">${esc(err.message)}</div>`; }
  };
}
function userPerms(t, e) {
  const D = API.db, other = sitesOf(e).slice(1);
  t.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h3 style="margin:0">Assigned sites</h3><button class="btn red sm" id="asg">Assign sites</button></div>
    <p class="muted small">The user can punch by phone (GPS) inside any assigned site's geo-fence, and on machines installed at these sites.</p>
    <table class="tbl"><thead><tr><th>Site</th><th>Permission type</th><th>Radius</th><th>Machines here</th><th>Action</th></tr></thead><tbody>
    ${sitesOf(e).map((sid, i) => { const o = D.offices.find(x => x.id === sid); return `<tr><td>${esc(o?.name || sid)}</td><td>${i ? "Other site" : "Home site"}</td><td>${o ? fenceText(o) : "—"}</td><td>${D.devices.filter(d => d.office === sid).map(d => esc(d.name)).join(", ") || "—"}</td><td>${i ? `<button class="btn ghost sm" data-rm="${esc(sid)}">Remove</button>` : "—"}</td></tr>`; }).join("")}</tbody></table></div>`;
  const save = list => { API.saveEmployee({ id: e.id, mobile: e.mobile, acc_mobile: e.acc_mobile, otherSites: list.join(",") }, false); route(); };
  t.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => save(other.filter(s => s !== b.dataset.rm)));
  $("#asg", t).onclick = () => {
    const m = modal(`<h2>Assign sites</h2>${D.offices.filter(o => o.id !== e.office).map(o => `<label class="rad" style="display:block;margin:8px 0"><input type="checkbox" value="${o.id}" ${other.includes(o.id) ? "checked" : ""}> ${esc(o.name)}</label>`).join("") || `<p class="muted">Only the home site exists. Add more sites in Sites & geo-fences.</p>`}
      <div class="row" style="margin-top:12px"><button class="btn red" id="ok">Save</button><button class="btn ghost" data-close>Cancel</button></div>`);
    $("#ok", m).onclick = () => { m.remove(); save([...m.querySelectorAll("input:checked")].map(i => i.value)); };
  };
}
function userLeave(t, e) {
  const cyc = cycleOf(dayKey(Date.now())), types = API.db.leaveTypes || [];
  const mine = (API.db.leaves || []).filter(l => l.empId === e.id).sort((a, b) => b.ts - a.ts);
  t.innerHTML = `<div class="card"><h3 style="margin-top:0">Leaves overview <small class="muted">(${cyc.label})</small></h3><table class="tbl"><thead><tr><th>Type</th><th>Assigned</th><th>Used</th><th>Balance</th><th></th></tr></thead><tbody>
    ${types.map(lt => { const q = API.quota(e, lt.code), u = API.leaveUsed(e.id, lt.code, cyc), dd = typeof leaveDeducted === "function" ? leaveDeducted(e, lt.code, cyc.from) : 0;
      return `<tr><td>${esc(lt.name)} (${esc(lt.code)})</td><td>${q + dd}${dd ? ` <span class="muted small">− ${dd} encashed</span>` : ""}</td><td>${u}</td><td><b>${q - u}</b>${lvSplitTxt(e, lt.code) ? `<div class="muted small">${lvSplitTxt(e, lt.code)}</div>` : ""}</td><td><button class="btn ghost sm" data-ded="${esc(lt.code)}">Deduct days</button></td></tr>`; }).join("")}</tbody></table>
    ${(e.leaveAdj || []).length ? `<h3>Deducted days (encashed)</h3><table class="tbl"><thead><tr><th>Date</th><th>Type</th><th>Days</th><th>Note</th><th>By</th><th></th></tr></thead><tbody>${[...e.leaveAdj].sort((a, b) => b.at - a.at).map(a => `<tr><td>${fmtDay(dayKey(a.at))}</td><td>${esc(a.code)}</td><td>${a.days}</td><td>${esc(a.note || "")}</td><td>${esc(API.db.employees.find(x => x.id === a.by)?.name || a.by || "")}</td><td>${a.cyc === cyc.from ? `<button class="btn ghost sm" data-undo="${esc(a.id)}">Undo</button>` : ""}</td></tr>`).join("")}</tbody></table>` : ""}</div>
    <div class="card"><h3 style="margin-top:0">Applied leaves</h3><table class="tbl"><thead><tr><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Status</th><th>Reason</th></tr></thead><tbody>
    ${mine.map(l => `<tr><td>${esc(l.type)}</td><td>${fmtDay(l.from)}</td><td>${fmtDay(l.to)}</td><td>${l.days}</td><td>${esc(l.status)}</td><td>${esc(l.reason)}${lvExtra(l) ? `<div class="muted small">${esc(lvExtra(l))}</div>` : ""}</td></tr>`).join("") || `<tr><td colspan="6" class="muted">No leaves applied.</td></tr>`}</tbody></table>
    <a href="#/admin/leaves">Approve or reject leaves</a></div>`;
  // Admin: remove days from the balance (e.g. the employee was paid for them) – 11 Dec 2026
  t.querySelectorAll("[data-ded]").forEach(b => b.onclick = () => {
    const code = b.dataset.ded, lt = types.find(x => x.code === code), sp = lvSplit(e, code, cyc), left = sp.show ? sp.encash : sp.left;   // compulsory days can't be encashed (20 Dec 2026)
    const m = modal(`<h2>Deduct ${esc(lt?.name || code)}</h2><p class="muted small">${esc(e.name)} · ${sp.show ? `balance ${sp.left} day(s), of which <b>${left}</b> can be encashed (${sp.mustLeft} compulsory still to take)` : `balance as on today: <b>${left}</b> day(s)`}. The days are removed from this balance and are not carried forward.</p>
      <form id="dedf"><div class="grid2"><div><label>Days to deduct</label><input type="number" name="days" min="0.5" step="0.5" max="${Math.max(0, left)}" required></div>
      <div><label>Note</label><input name="note" value="Encashed (paid)" maxlength="80"></div></div><div id="dede"></div>
      <div class="row" style="margin-top:14px"><button class="btn red">Deduct</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
    $("#dedf", m).onsubmit = ev => {
      ev.preventDefault(); API.requireAdmin(); const d = Object.fromEntries(new FormData(ev.target)), n = +d.days;
      if (!(n > 0) || n > left) return $("#dede", m).innerHTML = `<div class="err">Enter 0.5 to ${left} day(s).</div>`;
      e.leaveAdj = [...(e.leaveAdj || []), { id: "LA" + Date.now().toString(36), code, days: n, cyc: cyc.from, note: d.note || "", by: API.me().id, at: Date.now() }];
      LocalServer.audit(API.me().id, "leave-deduct", `${e.name}: ${code} −${n} (${d.note || ""})`); LocalServer.save(); m.remove(); userLeave(t, e);
    };
  });
  t.querySelectorAll("[data-undo]").forEach(b => b.onclick = () => {
    const a = (e.leaveAdj || []).find(x => x.id === b.dataset.undo); if (!a || !confirm(`Give back ${a.days} ${a.code} day(s) to ${e.name}?`)) return;
    API.requireAdmin(); e.leaveAdj = e.leaveAdj.filter(x => x !== a);
    LocalServer.audit(API.me().id, "leave-deduct-undo", `${e.name}: ${a.code} +${a.days}`); LocalServer.save(); userLeave(t, e);
  });
}

/* ---------- employee: update own profile picture when allowed ---------- */
const _viewProfile = viewProfile;
window.viewProfile = function () {
  _viewProfile();
  const me = API.me(); if (!me || me.photoEdit !== "1") return;
  const card = app.querySelector(".card"); if (!card) return;
  card.insertAdjacentHTML("beforeend", `<label class="btn ghost" style="margin-top:12px">Update profile picture<input type="file" accept="image/*" capture="user" id="myph" hidden></label>`);
  $("#myph").onchange = ev => {
    const f = ev.target.files[0]; if (!f) return;
    const img = new Image(); img.onload = () => { const c = document.createElement("canvas"), s = 160, k = Math.max(s / img.width, s / img.height); c.width = c.height = s; c.getContext("2d").drawImage(img, (s - img.width * k) / 2, (s - img.height * k) / 2, img.width * k, img.height * k); me.photo = c.toDataURL("image/jpeg", .8); LocalServer.audit(me.id, "photo-update", ""); LocalServer.save(); route(); };
    img.src = URL.createObjectURL(f);
  };
};

/* ---------- wire into the admin console ---------- */
Object.assign(TITLES, { user: "User profile" });
Object.assign(ADMIN_PAGES, { employees: adEmployees, user: adUser });
// the profile is part of User management in the sidebar
const _viewAdmin = viewAdmin;
viewAdmin = function (tab) { _viewAdmin(tab); if (tab === "user") $(`.side a[href="#/admin/employees"]`)?.classList.add("on"); };
route();

/* ---------- built-in users: work on every phone (demo mode keeps data per browser) ----------
   The mobile number is stored only as SHA-256("cg-att:" + mobile), so it isn't readable in this public file. */
const SEED_USERS = [
  { id: "123-CG", name: "Ravi Gosain", mobileHash: "c807199d5d0a3798d0a9158ddeba1c586546fed4e57b4071be42fae0f00902e4", office: "HO", otherSites: "EVP,DH", role: "admin", empType: "Staff", designation: "Admin (all sites)", status: "Active" },
  { id: "EVP-Plant-0001", name: "SHASHIKANT SINHA", mobileHash: "0af268767ddd2ccdcd449d3a42da08947528a99a570a7021c78a237a40a2b835", office: "EVP", role: "employee", empType: "Permanent", status: "Active" },
  { id: "EVP-Plant-0002", name: "KIRAN PAL SINGH", mobileHash: "bf0f496c688f01fbca503ee180d59c183e460b9265aa14d818fd9392e8514f22", office: "EVP", role: "employee", empType: "Staff", dept: "EPL Chhata", status: "Active" },
  { id: "EVP-Plant-0003", name: "MAYANK RASTOGI", mobileHash: "d29ac97a27dc1db114cd549c51d0d1ae8cce98cf4a30cde0b73a909a1106bf66", office: "EVP", role: "employee", empType: "Staff", dept: "EPL Chhata", status: "Active" },
  { id: "EVP-Plant-0004", name: "RAMAGYA SINGH", mobileHash: "cf1eb3d46e8da9aed8daa759a82af79e530573f745a4a9ed356cc955f9821e2d", office: "EVP", role: "employee", empType: "Staff", dept: "EPL Chhata", status: "Active" },
  { id: "EVP-Plant-0005", name: "SIKANDER CHOUDHARY", mobileHash: "db76494231d427e54d1f88cc075a38bf1483f46f1ca8ded4df555260c91b4ab8", office: "EVP", role: "employee", empType: "Staff", dept: "EPL Chhata", status: "Active" }
];
function sha256(str) {
  const K = [], H = [], isP = n => { for (let f = 2; f * f <= n; f++) if (n % f === 0) return false; return true; }, fr = x => ((x - Math.floor(x)) * 4294967296) | 0;
  for (let n = 2, i = 0; i < 64; n++) if (isP(n)) { if (i < 8) H[i] = fr(Math.pow(n, 1 / 2)); K[i++] = fr(Math.pow(n, 1 / 3)); }
  const b = [...new TextEncoder().encode(str)], l = b.length * 8; b.push(0x80); while (b.length % 64 !== 56) b.push(0);
  for (let i = 7; i >= 0; i--) b.push(i > 3 ? 0 : (l >>> (i * 8)) & 255);
  const r = (x, n) => (x >>> n) | (x << (32 - n)), h = H.slice();
  for (let o = 0; o < b.length; o += 64) {
    const w = [];
    for (let i = 0; i < 64; i++) w[i] = i < 16 ? (b[o + i * 4] << 24) | (b[o + i * 4 + 1] << 16) | (b[o + i * 4 + 2] << 8) | b[o + i * 4 + 3]
      : (((r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10)) + w[i - 7] + (r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3)) + w[i - 16]) | 0);
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + w[i]) | 0, t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & bb) ^ (a & c) ^ (bb & c))) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = bb; bb = a; a = (t1 + t2) | 0;
    }
    [a, bb, c, d, e, f, g, hh].forEach((v, i) => h[i] = (h[i] + v) | 0);
  }
  return h.map(v => (v >>> 0).toString(16).padStart(8, "0")).join("");
}
(function seedUsers() {
  let added = false;
  SEED_USERS.forEach(s => { if (!API.db.employees.some(e => e.id === s.id || (e.mobile && sha256("cg-att:" + e.mobile) === s.mobileHash))) { API.db.employees.push({ ...s, mobile: "", createdAt: Date.now() }); added = true; } });
  // Evolvepack Chhata plant: general shift 10:00–19:00 (set once per browser; later admin edits stay)
  const D = API.db;
  if (!D.settings.evpShift) {
    if (!D.shifts.some(x => x.id === "EVPG")) D.shifts.push({ id: "EVPG", name: "Plant General Shift", start: "10:00", end: "19:00", grace: 10 });
    const evp = D.offices.find(o => o.id === "EVP"); if (evp) { evp.start = "10:00"; evp.end = "19:00"; }
    D.employees.forEach(e => { if (e.office === "EVP") e.shift = "EVPG"; });
    D.settings.evpShift = true; added = true;
  }
  SEED_USERS.forEach(s => { const e = D.employees.find(x => x.id === s.id); if (e && !e.shift && s.office === "EVP") { e.shift = "EVPG"; added = true; } });
  if (added) LocalServer.save();
})();
// a built-in user signs in with their number: match the hash, then remember the number in this browser
const _reqSeed = API.requestOtp;
API.requestOtp = function (m) {
  const mob = String(m).replace(/\D/g, "").slice(-10);
  if (mob.length === 10 && !API.db.employees.some(e => e.mobile === mob)) {
    const h = sha256("cg-att:" + mob), e = API.db.employees.find(x => x.mobileHash === h && !x.mobile);
    if (e) { e.mobile = mob; LocalServer.save(); }
  }
  const emp = API.db.employees.find(x => x.mobile === mob);
  if (emp && isAdminRole(emp.role) && emp.mobile === "9999900000") throw new Error("Admins sign in with the admin user name and password.");
  return _reqSeed.call(API, m);
};

/* ---------- admin box: only where an admin login exists, or with ?admin=1 for first-time setup ---------- */
const _viewLoginU = viewLogin;
window.viewLogin = function () {
  _viewLoginU();
  if (!API.adminSet() && !new URLSearchParams(location.search).has("admin")) $("#fa")?.closest(".card")?.remove();
};
route();

/* reset ONE person's phone, only after the admin password is entered again */
async function checkAdminPw(pw) {
  const C = window.CLOUD_STATE, a = C?.adminAuth, l = API.db.settings.adminLogin;
  if (a && sha256(await API._hash(a.salt, pw)) === a.check) return true;
  if (!C && l && await API._hash(l.salt, pw) === l.hash) return true;
  const o = C?.ownerAuth || API.db.settings.ownerLogin;
  return !!(API.isOwner?.() && o && sha256(await ownerHash(o.salt, pw, o.iter)) === o.check);
}
function resetPhoneForm(empId) {
  const e0 = empId && API.db.employees.find(x => x.id === empId);
  const m = modal(`<h2 style="margin-top:0">Reset phone</h2><p class="muted small">The person signs in again once and their new phone gets linked. Attendance data is not touched.</p>
    ${e0 ? `<p><b>${esc(e0.name)}</b> (${esc(e0.id)})</p>` : '<label>Mobile number of the person</label><input id="rpm" inputmode="numeric" maxlength="13" placeholder="98XXXXXXXX">'}
    <label>Your admin password</label><input id="rpp" type="password" autocomplete="current-password">
    <div class="err" id="rpe" hidden></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="rpg" style="flex:1">Reset phone</button></div>`);
  const q = s => m.querySelector(s), err = x => { const b = q("#rpe"); b.hidden = false; b.textContent = x; };
  q("#rpg").onclick = async () => {
    let e = e0;
    if (!e) {
      const mob = q("#rpm").value.replace(/\D/g, "").slice(-10); if (mob.length !== 10) return err("Enter the 10-digit mobile number.");
      const h = sha256("cg-att:" + mob); e = API.db.employees.find(x => x.mobile === mob || x.mobileHash === h);
      if (!e) return err("No user has this mobile number.");
    }
    q("#rpg").disabled = true;
    if (!(await checkAdminPw(q("#rpp").value))) { q("#rpg").disabled = false; return err("Wrong admin password."); }
    try { API.resetDevice(e.id); m.remove(); alert(`Phone reset for ${e.name}. They can sign in on the new phone now.`); route(); }
    catch (x) { q("#rpg").disabled = false; err(x.message); }
  };
}
