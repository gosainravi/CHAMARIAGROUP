/* User management on the phone / Android app (29 Dec 2026). Only for a user whose role is Admin.
   Admin console > User management: list with search, add user (with password), edit, set / reset password,
   deactivate, delete and restore. Computers keep the full table of users.js.
   Delete never erases the person: the record is kept as status "Inactive" + deletedAt, so old attendance and
   reports keep the name, the person cannot sign in or punch, and Admin can restore them. */
"use strict";
document.head.insertAdjacentHTML("beforeend", `<style>
.um-seg{display:flex;gap:6px;margin:10px 0}.um-seg button{flex:1;padding:9px 4px;border:1px solid #e5e7eb;border-radius:10px;background:#fff;color:#374151;font:600 13px inherit;font-family:inherit}
.um-seg button.on{background:var(--red-d,#c62828);border-color:var(--red-d,#c62828);color:#fff}
.um-row{display:flex;align-items:center;gap:12px;width:100%;padding:11px 2px;border:0;border-bottom:1px solid #f1f1f1;background:none;text-align:left;font:inherit;color:inherit}
.um-row:last-child{border-bottom:0}.um-row .nm{flex:1;min-width:0}.um-row .nm b,.um-row .nm small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.um-row .nm small{color:#6b7280}
.um-act{display:grid;gap:8px;margin-top:14px}.um-act .btn{width:100%}.um-act .del{color:#c62828}
@media (max-width:760px){#umf{padding-bottom:64px}}
.um-pw{display:flex;gap:6px}.um-pw input{flex:1;min-width:0}
</style>`);

const UM = { tab: "Active", q: "", full: false };
const umAdmin = () => API.me()?.role === "admin";
const umPhone = () => matchMedia("(max-width:760px)").matches || !!window.Capacitor?.isNativePlatform?.();
const umGet = id => API.db.employees.find(e => e.id === id);
const umDeleted = e => e.status !== "Active" && !!e.deletedAt;
const umTab = e => e.status === "Active" ? "Active" : umDeleted(e) ? "Deleted" : "Inactive";
const umPhoneNo = e => e.mobile ? "+91 " + e.mobile : e.mobileLast4 ? "•••••• " + e.mobileLast4 : "No mobile";
const umNeedAdmin = () => { if (!umAdmin()) throw new Error("Only Admin can manage users."); };

/* save, then wait for the server's answer: the ordinary save is silent when the server refuses or there is no internet */
async function umSave(id, change) {
  umNeedAdmin();
  const S = window.CLOUD_STATE, live = typeof CLOUD !== "undefined" && CLOUD && S;
  if (live && navigator.onLine === false) throw new Error("No internet. Connect and try again.");
  const wait = [], sv = LocalServer.save;
  LocalServer.save = () => { sv(); if (live) wait.push(S.pending); };
  try { change(); } finally { LocalServer.save = sv; }
  if (!live) return;
  const done = (async () => { await Promise.all(wait); await new Promise(r => setTimeout(r, 250)); await S.pending; return "ok"; })();
  const r = await Promise.race([done, new Promise(res => setTimeout(() => res("slow"), 15000))]);
  if (r === "slow") throw new Error("The server has not confirmed yet. Keep the app open and check the internet; it is sent as soon as the connection is back.");
  if (!S.sent.has("employees/" + id)) throw new Error("The server did not accept this change. Sign out, sign in as Admin again and retry.");
}
const umHash = async v => { const salt = uid(); return { salt, hash: await sha(salt + ":" + v), at: Date.now(), by: API.me().id }; };   // same format as the password card in face-auth.js
const umRandom = () => { const c = "abcdefghjkmnpqrstuvwxyz23456789"; return [...crypto.getRandomValues(new Uint32Array(8))].map(n => c[n % c.length]).join(""); };

/* ---------- list ---------- */
function umList(p) {
  const E = API.db.employees, n = t => E.filter(e => umTab(e) === t).length;
  p.innerHTML = `<button class="btn red block" id="umadd">+ Add user</button>
    <input id="umq" type="search" placeholder="Search name, code or mobile" value="${esc(UM.q)}" style="margin-top:10px">
    <div class="um-seg">${[["Active", "Active"], ["Inactive", "Deactivated"], ["Deleted", "Deleted"]].map(([k, l]) => `<button type="button" data-t="${k}" class="${UM.tab === k ? "on" : ""}">${l} (${n(k)})</button>`).join("")}</div>
    <div class="card" id="uml" style="padding:4px 12px"></div>
    <p style="text-align:center"><a href="javascript:void 0" id="umfull" class="small">Open the full table (bulk upload, download)</a></p>`;
  const draw = () => {
    const q = UM.q.trim().toLowerCase();
    const L = E.filter(e => umTab(e) === UM.tab && (!q || [e.name, e.id, e.mobile, e.dept, e.designation].join(" ").toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
    $("#uml", p).innerHTML = L.map(e => `<button type="button" class="um-row" data-u="${esc(e.id)}">${avatar(e, 40)}<span class="nm"><b>${esc(e.name)}</b><small>${esc(e.id)} · ${esc(roleName(e.role))} · ${esc(umPhoneNo(e))}</small></span><span style="color:#9ca3af">›</span></button>`).join("") || `<p class="muted">${q ? "No user matches this search." : "No users here."}</p>`;
  };
  draw();
  $("#umq", p).oninput = e => { UM.q = e.target.value; draw(); };
  p.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { UM.tab = b.dataset.t; umList(p); });
  $("#uml", p).onclick = e => { const b = e.target.closest("[data-u]"); if (b) umCard(b.dataset.u); };
  $("#umadd", p).onclick = () => umForm(null);
  $("#umfull", p).onclick = () => { UM.full = true; route(); };
  if (window.UM_OPEN) { const id = window.UM_OPEN; window.UM_OPEN = null; if (umGet(id)) umCard(id); }
}

/* ---------- one user: what Admin can do ---------- */
function umCard(id) {
  const e = umGet(id); if (!e) return;
  const self = id === API.me().id, t = umTab(e), site = API.db.offices.find(o => o.id === e.office)?.name || "—";
  const m = modal(`<div style="display:flex;gap:12px;align-items:center">${avatar(e, 52)}<div style="min-width:0"><h2 style="margin:0">${esc(e.name)}</h2><div class="muted small">${esc(e.id)} · ${esc(roleName(e.role))}</div></div>
      <span class="pill ${t === "Active" ? "ok" : "grey"}" style="margin-left:auto">${t === "Inactive" ? "Deactivated" : t}</span></div>
    <p class="small" style="margin:12px 0 0">${esc(umPhoneNo(e))}<br>${esc(site)}${e.designation ? " · " + esc(e.designation) : ""}<br>Password: ${e.pwd?.hash ? "set by Admin on " + new Date(e.pwd.at).toLocaleDateString("en-IN") : "company password"} · Phone: ${e.device ? "linked" : "not linked yet"}</p>
    <div class="um-act">
      ${t === "Deleted" ? `<button class="btn red" data-a="restore">↩ Restore user</button>` : `<button class="btn red" data-a="edit">✏️ Edit details</button><button class="btn ghost" data-a="pwd">🔑 Set / reset password</button>
      ${e.device ? '<button class="btn ghost" data-a="phone">📱 Reset phone</button>' : ""}
      <button class="btn ghost" data-a="more">⚙ More settings</button>
      ${self ? "" : `<button class="btn ghost" data-a="${t === "Active" ? "off" : "on"}">${t === "Active" ? "⏸ Deactivate" : "▶ Activate"}</button><button class="btn ghost del" data-a="del">🗑 Delete user</button>`}`}
      <button class="btn ghost" data-close>Close</button></div><div id="umc"></div>`);
  const run = async (b, fn) => { b.disabled = true; try { await fn(); m.remove(); route(); } catch (x) { b.disabled = false; $("#umc", m).innerHTML = `<div class="err">${esc(x.message)}</div>`; } };
  m.addEventListener("click", ev => {
    const b = ev.target.closest("[data-a]"); if (!b) return; const a = b.dataset.a;
    if (a === "edit") { m.remove(); umForm(id); }
    if (a === "pwd") { m.remove(); umPwd(id); }
    if (a === "phone") { m.remove(); resetPhoneForm(id); }
    if (a === "more") { m.remove(); location.hash = "#/admin/user/" + encodeURIComponent(id); }
    if (a === "off" && confirm(`Deactivate ${e.name}? They cannot check in until you activate them again.`)) run(b, () => umStatus(id, "Inactive"));
    if (a === "on" || a === "restore") { if (confirm(`${a === "on" ? "Activate" : "Restore"} ${e.name}?`)) run(b, () => umStatus(id, "Active")); }
    if (a === "del") {
      const team = API.db.employees.filter(x => x.status === "Active" && x.manager === id).length;
      if (confirm(`Delete ${e.name} (${e.id})?\n\nThey will be signed out and cannot check in. Old attendance stays in reports, and you can restore them from the Deleted list.${team ? `\n\n${team} user(s) report to this person. Choose a new reporting manager for them.` : ""}`)) run(b, () => umStatus(id, "Deleted"));
    }
  });
}
function umStatus(id, to) {
  if (id === API.me().id) throw new Error("You cannot do this to your own account.");
  if (to === "Active") { const max = +API.db.company?.maxEmp || 0; if (max && API.db.employees.filter(x => x.status === "Active").length >= max) throw new Error(`Your plan allows ${max} active employees. Ask the service provider to increase the limit.`); }
  return umSave(id, () => {
    const e = umGet(id), del = to === "Deleted";
    e.status = to === "Active" ? "Active" : "Inactive"; e.deletedAt = del ? Date.now() : ""; e.deletedBy = del ? API.me().id : "";
    LocalServer.audit(API.me().id, del ? "user-delete" : to === "Active" ? "user-active" : "user-inactive", id);
    if (window.syncCompanyGroups) syncCompanyGroups();
    LocalServer.save();
  });
}

/* ---------- password box used by "Add user" and "Set / reset password" ---------- */
const umPwBox = ph => `<div class="um-pw"><input name="pw" type="password" autocomplete="new-password" autocapitalize="off" placeholder="${ph}"><button type="button" class="btn ghost sm" data-show>Show</button><button type="button" class="btn ghost sm" data-gen>Generate</button></div>`;
function umPwBind(m) {
  const i = $("[name=pw]", m), s = $("[data-show]", m), vis = on => { i.type = on ? "text" : "password"; s.textContent = on ? "Hide" : "Show"; };
  s.onclick = () => vis(i.type === "password"); $("[data-gen]", m).onclick = () => { i.value = umRandom(); vis(true); };
  return i;
}
// shown once, so Admin can pass the sign-in details on; the password itself is never stored, only its hash
function umTell(title, e, pw) {
  const msg = `${coName()} attendance\nApp: ${location.origin + location.pathname}\nMobile: ${e.mobile || "your registered mobile number"}\nPassword: ${pw || "company password (ask HR)"}`;
  const m = modal(`<h2 style="margin-top:0">✓ ${esc(title)}</h2><div class="card" style="white-space:pre-wrap;overflow-wrap:anywhere;user-select:text">${esc(msg)}</div>
    ${pw ? '<p class="muted small">Note the password now. It is not shown again; you can only set a new one.</p>' : ""}
    <div class="row" style="margin-top:12px"><button class="btn red" id="umcp" style="flex:1">Copy message</button><button class="btn ghost" data-close style="flex:1">Done</button></div>`);
  $("#umcp", m).onclick = async ev => {
    let ok = false; try { await navigator.clipboard.writeText(msg); ok = true; } catch (x) { const t = document.createElement("textarea"); t.value = msg; m.append(t); t.select(); try { ok = document.execCommand("copy"); } catch (y) {} t.remove(); }
    ev.target.textContent = ok ? "Copied ✓" : "Could not copy";
  };
}
function umPwd(id) {
  const e = umGet(id); if (!e) return;
  const m = modal(`<h2 style="margin-top:0">Set / reset password</h2><p style="margin:0"><b>${esc(e.name)}</b> <span class="muted small">(${esc(e.id)})</span></p>
    <p class="muted small">${e.pwd?.hash ? "This user has a password set by Admin." : "This user signs in with the company password."} The old password stops working at the next sign-in; a phone already signed in stays signed in.</p>
    <form id="ump"><label>New password (at least 6 characters)</label>${umPwBox("New password")}<div id="umm"></div>
    <div class="row" style="margin-top:14px"><button class="btn red" style="flex:1">Save password</button><button type="button" class="btn ghost" data-close style="flex:1">Cancel</button></div></form>
    ${e.pwd?.hash ? '<p style="margin:14px 0 0"><a href="javascript:void 0" id="umdef" class="small">Use the company password for this user again</a></p>' : ""}`);
  const i = umPwBind(m), fail = x => { $("#umm", m).innerHTML = `<div class="err">${esc(x.message)}</div>`; };
  const put = async (pwd, after) => { await umSave(id, () => { const x = umGet(id); if (pwd) x.pwd = pwd; else delete x.pwd; LocalServer.audit(API.me().id, "password-reset", id); LocalServer.save(); }); m.remove(); route(); after(); };
  $("#ump", m).onsubmit = async ev => {
    ev.preventDefault(); const b = $("button.red", m), v = i.value;
    if (v.length < 6) return fail(new Error("Use at least 6 characters."));
    b.disabled = true; try { await put(await umHash(v), () => umTell("Password saved", umGet(id), v)); } catch (x) { b.disabled = false; fail(x); }
  };
  const d = $("#umdef", m); if (d) d.onclick = async () => { if (!confirm(`${e.name} will sign in with the company password. Continue?`)) return; try { await put(null, () => umTell("Company password is back", umGet(id), "")); } catch (x) { fail(x); } };
}

/* ---------- add / edit ---------- */
function umForm(id) {
  const D = API.db, isNew = !id, e = isNew ? { status: "Active", role: "employee", office: D.offices.find(o => o.active !== false)?.id, joinDate: dayKey(Date.now()), shift: D.shifts[0]?.id, company: companyList()[0] } : umGet(id);
  if (!e) return;
  const self = !isNew && id === API.me().id;
  // the current value is always in the list, so saving another field never changes this one by accident
  const sel = (name, list, cur, blank) => { cur = cur || ""; const has = list.some(x => x[0] === cur); return `<select name="${name}">${blank || !has ? `<option value="${has ? "" : esc(cur)}" ${has ? "" : "selected"}>${has || !cur ? "—" : esc(cur)}</option>` : ""}${list.map(([v, l]) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`; };
  const people = D.employees.filter(x => x.id !== id && (x.status === "Active" || x.id === e.manager)).sort((a, b) => a.name.localeCompare(b.name)).map(x => [x.id, `${x.name} (${x.id})`]);
  const m = modal(`<h2 style="margin-top:0">${isNew ? "Add user" : "Edit user"}</h2><form id="umf" autocomplete="off">
    <label>Full name *</label><input name="name" value="${esc(e.name || "")}" required>
    <label>Mobile number ${isNew ? "*" : ""} <small class="muted">(used to sign in)</small></label><input name="mobile" type="tel" inputmode="numeric" maxlength="14" value="${esc(e.mobile || "")}" placeholder="${e.mobileLast4 ? "•••••• " + esc(e.mobileLast4) : "10-digit mobile"}" ${isNew ? "required" : ""}>
    <label>Employee code *</label><input name="id" value="${esc(id || nextId())}" ${isNew ? "required" : "readonly"}>
    ${isNew ? `<label>Password <small class="muted">(empty = company password)</small></label>${umPwBox("At least 6 characters")}` : ""}
    <label>Role</label>${self ? `<input value="${esc(roleName(e.role))}" disabled>` : sel("role", ROLES, e.role || "employee")}
    <label>Home site</label>${sel("office", D.offices.filter(o => o.active !== false || o.id === e.office).map(o => [o.id, o.name]), e.office)}
    <label>Shift</label>${sel("shift", D.shifts.map(s => [s.id, `${s.name} (${s.start}–${s.end})`]), e.shift)}
    <label>Reporting manager</label>${sel("manager", people, e.manager, true)}
    <label>Department</label><input name="dept" value="${esc(e.dept || "")}">
    <label>Designation</label><input name="designation" value="${esc(e.designation || "")}">
    <label>E-mail</label><input name="email" type="email" value="${esc(e.email || "")}">
    <label>Joining date</label><input name="joinDate" type="date" value="${esc(e.joinDate || "")}">
    <label>Company</label>${sel("company", companyList().map(c => [c, c]), e.company)}
    <div id="umm"></div><div class="row" style="margin-top:14px"><button class="btn red" style="flex:1">${isNew ? "Create user" : "Save changes"}</button><button type="button" class="btn ghost" data-close style="flex:1">Cancel</button></div></form>`);
  const f = $("#umf", m), pw = isNew ? umPwBind(m) : null, read = () => Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, String(v).trim()])), was = read();
  m.onclick = ev => { if (ev.target.dataset.close != null) m.remove(); };   // a tap outside must not throw away a half-filled form
  f.onsubmit = async ev => {
    ev.preventDefault(); const b = $("button.red", f), now = read(), msg = $("#umm", m); msg.innerHTML = "";
    try {
      umNeedAdmin();
      const pwd = pw ? pw.value : ""; delete now.pw; delete was.pw;
      if (now.email) now.email = now.email.toLowerCase();
      if (!now.name) throw new Error("Enter the full name.");
      const mob = now.mobile.replace(/\D/g, "").slice(-10), newMob = isNew || now.mobile !== was.mobile;
      if (newMob && !/^[6-9]\d{9}$/.test(mob)) throw new Error("Enter a correct 10-digit mobile number.");
      if (newMob) {
        const h = sha256("cg-att:" + mob), d = D.employees.find(x => x.id !== id && (x.mobile === mob || x.mobileHash === h));
        if (d) throw new Error(`This mobile number belongs to ${d.name} (${d.id})${umDeleted(d) ? ", who is in the Deleted list. Restore that user instead of adding them again." : "."}`);
        now.mobile = mob;
      }
      if (isNew) {
        if (!/^[A-Za-z0-9_-]+$/.test(now.id)) throw new Error("Employee code: only letters, digits, - and _.");
        const c = D.employees.find(x => x.id.toLowerCase() === now.id.toLowerCase()); if (c) throw new Error(`Employee code ${now.id} is already used by ${c.name}${umDeleted(c) ? " (Deleted list)" : ""}.`);
        if (pwd && pwd.length < 6) throw new Error("Password: use at least 6 characters, or leave it empty.");
      }
      b.disabled = true; b.textContent = "Saving…";
      let d;
      if (isNew) {
        d = { ...now, status: "Active", createdAt: Date.now(), otAllowed: "0", empType: D.settings.empTypes?.[0] || "", ...Object.fromEntries(ACC.map(([k, , , def]) => ["acc_" + k, def ? "1" : "0"])) };
        if (pwd) d.pwd = await umHash(pwd);
      } else {
        const cur = umGet(id); d = { id, mobile: cur.mobile };   // only what was changed here; the rest of the record is not touched
        for (const k in now) if (now[k] !== was[k]) d[k] = now[k];
        if (d.office) d.otherSites = String(cur.otherSites || "").split(",").map(s => s.trim()).filter(s => s && s !== d.office).join(",");
      }
      await umSave(d.id, () => API.saveEmployee(d, isNew));
      m.remove(); if (isNew) UM.tab = "Active"; route();
      if (isNew) umTell("User created", umGet(d.id), pwd);
    } catch (x) { b.disabled = false; b.textContent = isNew ? "Create user" : "Save changes"; msg.innerHTML = `<div class="err">${esc(x.message)}</div>`; msg.scrollIntoView({ block: "nearest" }); }
  };
}

/* ---------- wire in ---------- */
{
  const table = ADMIN_PAGES.employees;
  ADMIN_PAGES.employees = p => {
    if (!umPhone() || !umAdmin()) return table(p);
    if (!UM.full) return umList(p);
    table(p); p.insertAdjacentHTML("afterbegin", `<button class="btn ghost sm" id="umback" style="margin-bottom:10px">‹ Phone view</button>`);
    $("#umback", p).onclick = () => { UM.full = false; route(); };
  };
}
