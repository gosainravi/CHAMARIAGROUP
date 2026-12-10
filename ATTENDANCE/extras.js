/* Attendance features, Dec 2026:
 *  1. Attendance regularisation: employee asks to correct a day, Admin approves -> punches added, day shown as R
 *  2. Daily view tiles: On Time / Late / Absentees / Leaves with yesterday
 *  3. Filter box on Weekly | Monthly: reporting manager, role, department, company
 *  4. Role management page
 *  5. Custom attributes (up to 8) on users
 * Regularisation requests live in att/main/attRegs/{id} (empId, day, inT, outT, reason, status). */
const regs = () => (API.db.regs ||= []);
const regAllowed = () => API.db.settings.allowReg !== false;
const regOn = (empId, day) => regs().find(r => r.empId === empId && r.day === day && r.status === "Approved") || null;

/* Regularisation times (10 Dec 2026): standard method - both times are on the chosen date itself, 00:01 to 23:59
   (24-hour day). Check-out must be after check-in; no check-out after midnight through regularisation. */
function regCheck(empId, day, inT, outT) {
  const ok = t => !t || (/^\d{2}:\d{2}$/.test(t) && t >= "00:01" && t <= "23:59");
  if (!ok(inT) || !ok(outT)) throw new Error("Times must be on the same date, from 00:01 to 23:59.");
  const evs = API.db.events.filter(x => x.empId === empId && x.day === day && !x.reg), hm = ts => `${pad(new Date(ts).getHours())}:${pad(new Date(ts).getMinutes())}`;
  const firstIn = evs.filter(x => x.type === "IN").map(x => x.ts).sort((a, b) => a - b)[0];
  const lastOut = evs.filter(x => x.type === "OUT").map(x => x.ts).sort((a, b) => a - b).at(-1);
  const inn = inT || (firstIn && dayKey(firstIn) === day ? hm(firstIn) : ""), out = outT || (lastOut && dayKey(lastOut) === day ? hm(lastOut) : "");
  if (outT && !inn) throw new Error("There is no check-in on this date. Enter the check-in time too.");
  if (inn && out && out <= inn) throw new Error(`Check-out (${out}) must be after check-in (${inn}) on the same date. A check-out after midnight can't be regularised.`);
}

/* ---------- 1. regularisation: employee side ---------- */
API.requestReg = function ({ day, inT, outT, reason }) {
  const me = API.me(); if (!me) throw new Error("Sign in first.");
  if (!regAllowed()) throw new Error("Regularisation is turned off by Admin.");
  if (!day || day >= dayKey(Date.now()) && day !== dayKey(Date.now())) throw new Error("Pick a past date.");
  if (!inT && !outT) throw new Error("Enter the correct in time, out time, or both.");
  if (!String(reason || "").trim()) throw new Error("Write a reason.");
  regCheck(me.id, day, inT, outT);
  if (regs().some(r => r.empId === me.id && r.day === day && r.status === "Pending")) throw new Error("A request for this date is already pending.");
  regs().push({ id: uid(), empId: me.id, day, inT: inT || "", outT: outT || "", reason: String(reason).slice(0, 300), status: "Pending", ts: Date.now() });
  LocalServer.audit(me.id, "reg-request", day); return LocalServer.save();
};
function regForm(day = "") {
  const m = modal(`<h2>Request attendance correction</h2><form id="rgf"><label>Date</label><input type="date" name="day" value="${day}" max="${dayKey(Date.now())}" required>
    <div class="grid2"><div><label>Correct check-in time</label><input type="time" name="inT" min="00:01" max="23:59"></div><div><label>Correct check-out time</label><input type="time" name="outT" min="00:01" max="23:59"></div></div>
    <p class="muted small" style="margin:4px 0 0">Both times on the same date (00:01 to 11:59 PM). Check-out must be after check-in.</p>
    <label>Reason</label><input name="reason" required maxlength="300" placeholder="e.g. Forgot to check out, phone battery died">
    <p class="muted small">Admin will check and approve. Leave a time empty if that punch is already right.</p><div id="rge"></div>
    <div class="row" style="margin-top:12px"><button class="btn red">Send request</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#rgf", m).onsubmit = async e => { e.preventDefault(); try { await API.requestReg(Object.fromEntries(new FormData(e.target))); m.remove(); route(); } catch (x) { $("#rge", m).innerHTML = `<div class="err">${esc(x.message)}</div>`; } };
}
{
  const _hc = historyCard;
  historyCard = function (empId) {
    const mine = regs().filter(r => r.empId === empId).sort((a, b) => b.ts - a.ts).slice(0, 10);
    setTimeout(() => { $("#rgnew")?.addEventListener("click", () => regForm()); }, 0);
    return _hc(empId) + (regAllowed() ? `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Attendance correction (regularisation)</h2><button class="btn ghost sm" id="rgnew">Request correction</button></div>
      <p class="muted small">Missed a check-in or check-out, or it was marked wrong? Send a request; Admin approves it.</p>
      ${mine.length ? `<table class="tbl"><thead><tr><th>Date</th><th>In</th><th>Out</th><th>Reason</th><th>Status</th></tr></thead><tbody>${mine.map(r => `<tr><td>${fmtDay(r.day)}</td><td>${r.inT || "—"}</td><td>${r.outT || "—"}</td><td>${esc(r.reason)}</td><td><span class="pill ${r.status === "Approved" ? "ok" : r.status === "Rejected" ? "bad" : "warn"}">${r.status}</span></td></tr>`).join("")}</tbody></table>` : ""}</div>` : "");
  };
}

/* ---------- 1. regularisation: Admin side ---------- */
function adRegs(p) {
  const L = [...regs()].sort((a, b) => (a.status === "Pending" ? 0 : 1) - (b.status === "Pending" ? 0 : 1) || b.ts - a.ts);
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Attendance regularisation</h2>
    <label class="opt" style="margin:0"><input type="checkbox" id="rgon" ${regAllowed() ? "checked" : ""}> <span>Allow attendance regularisation</span></label></div>
    <p class="muted small">Approving adds the corrected check-in / check-out to the day (marked "regularised"); the day then shows <b>R</b> in the calendar and counts in Regularized.</p>
    ${L.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>Employee</th><th>Date</th><th>Recorded</th><th>Correct in</th><th>Correct out</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
    ${L.map(r => { const e = API.db.employees.find(x => x.id === r.empId), row = dayRows(r.day).find(x => x.e.id === r.empId);
      return `<tr><td><b>${esc(e?.name || r.empId)}</b><br><small class="muted">${esc(r.empId)}</small></td><td>${fmtDay(r.day)}</td><td class="small">${row?.s.firstIn ? `${tm(row.s.firstIn)} → ${tm(row.s.lastOut)}` : "No punch"}</td><td>${r.inT || "—"}</td><td>${r.outT || "—"}</td><td>${esc(r.reason)}</td>
        <td><span class="pill ${r.status === "Approved" ? "ok" : r.status === "Rejected" ? "bad" : "warn"}">${r.status}</span></td>
        <td>${r.status === "Pending" ? `<button class="btn red sm" data-a="${r.id}">Approve</button> <button class="btn ghost sm" data-x="${r.id}">Reject</button>` : ""}</td></tr>`; }).join("")}</tbody></table></div>` : `<p class="muted" style="text-align:center;padding:24px">No requests yet.</p>`}</div>`;
  $("#rgon").onchange = e => { API.requireAdmin(); API.db.settings.allowReg = e.target.checked; LocalServer.save(); };
  p.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { try { regDecide(b.dataset.a, true); } catch (x) { alert(x.message + "\nReject it and ask for a new request."); } route(); });
  p.querySelectorAll("[data-x]").forEach(b => b.onclick = () => { regDecide(b.dataset.x, false); route(); });
}
function regDecide(id, ok) {
  API.requireAdmin(); const r = regs().find(x => x.id === id); if (!r || r.status !== "Pending") return;
  if (ok) regCheck(r.empId, r.day, r.inT, r.outT);   // an older request with a time after midnight can't be approved
  r.status = ok ? "Approved" : "Rejected"; r.by = API.me().id; r.at = Date.now();
  if (ok) {
    const e = API.db.employees.find(x => x.id === r.empId), at = t => { const [h, m] = t.split(":").map(Number); const d = new Date(r.day + "T00:00"); d.setHours(h, m, 0, 0); return d.getTime(); };
    for (const [k, t] of [["IN", r.inT], ["OUT", r.outT]]) if (t)
      API.db.events.push({ id: "REG-" + r.id + "-" + k, empId: r.empId, day: r.day, kind: k, type: k, ts: at(t), source: "regularised", reg: true, office: e?.office || "", note: "Regularised: " + r.reason });
    API.db.events.sort((a, b) => a.ts - b.ts);
  }
  LocalServer.audit(API.me().id, ok ? "reg-approve" : "reg-reject", r.empId + " " + r.day); LocalServer.save();
}

/* ---------- R in calendar / weekly counts ---------- */
{
  const _cal = attCal;
  attCal = function (p, o) {
    _cal(p, o);
    // mark regularised days R and count them
    const month = o?.month || dayKey(Date.now()).slice(0, 7), emps = API.db.employees.filter(e => e.status === "Active" && (!o?.q || (e.name + " " + e.id).toLowerCase().includes(o.q.toLowerCase())));
    p.querySelectorAll("tbody tr").forEach((tr, i) => { const e = emps[i]; if (!e) return; let n = 0;
      [...tr.children].slice(1, -6).forEach((td, j) => { const d = `${month}-${pad(j + 1)}`; if (regOn(e.id, d)) { td.textContent = "R"; td.style.background = "#e6dcfa"; n++; } });
      if (n) tr.lastElementChild.innerHTML = `<b>${n}</b>`; });
  };
  const _grid = attGrid;
  attGrid = function (p, o = {}) {
    _grid(p, o);
    const [from, to] = periodOf(o.mode || "week", o.ref || dayKey(Date.now()));
    p.querySelectorAll("tbody tr").forEach(tr => { const id = tr.children[1]?.textContent.trim(); if (!id) return;
      const n = regs().filter(r => r.empId === id && r.status === "Approved" && r.day >= from && r.day <= to).length; if (n) tr.children[6].textContent = n; });
    addFilterBox(p, o);
  };
}

/* ---------- 3. filter box (Weekly | Monthly) ---------- */
function addFilterBox(p, o) {
  const f = p.querySelector(".filters"); if (!f || f.querySelector("#gfb")) return;
  const D = API.db, mgrs = [...new Set(D.employees.map(e => e.manager).filter(Boolean))];
  const sel = (id, label, opts, v) => `<div><label>${label}</label><select id="${id}"><option value="">All</option>${opts.map(([k, l]) => `<option value="${esc(k)}" ${k === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></div>`;
  f.insertAdjacentHTML("beforeend", `<span id="gfb" style="display:contents">${sel("gfm", "Reporting manager", mgrs.map(m => [m, D.employees.find(e => e.id === m)?.name || m]), o.mgr)}
    ${sel("gfr", "Role", [["admin", "Admin"], ["hr", "HR"], ["manager", "Manager"], ["employee", "Employee"]], o.role)}
    ${sel("gfc", "Company", (window.companyList ? companyList() : []).map(c => [c, c]), o.co)}</span>`);
  // hide rows that do not match
  p.querySelectorAll("tbody tr").forEach(tr => { const e = D.employees.find(x => x.id === tr.children[1]?.textContent.trim()); if (!e) return;
    if ((o.mgr && e.manager !== o.mgr) || (o.role && (e.role || "employee") !== o.role) || (o.co && companyOf(e) !== o.co)) tr.hidden = true; });
  const re = () => attGrid(p, { ...o, mode: $("#gm").value, q: $("#gq").value, type: $("#gt").value, mgr: $("#gfm").value, role: $("#gfr").value, co: $("#gfc").value });
  ["#gfm", "#gfr", "#gfc"].forEach(s => $(s).onchange = re);
}

/* ---------- 2. tiles on Daily view ---------- */
function dayCounts(day) {
  const rows = dayRows(day).filter(r => r.e.status === "Active"), c = { on: 0, late: 0, abs: 0, leave: 0 };
  rows.forEach(r => { const s = API.dayStatus(r.e, day);
    if (s === "Leave") c.leave++;
    else if (r.s.firstIn) { const sh = r.shift && r.shift !== "OFF" ? r.shift : null; if (sh && minOf(r.s.firstIn) > toMin(sh.start) + graceOf(sh)) c.late++; else c.on++; }
    else if (!["Week Off", "Holiday"].includes(s) && day < dayKey(Date.now())) c.abs++; });
  return c;
}
{
  const _daily = attDaily;
  attDaily = function (p, o = {}) {
    _daily(p, o);
    const day = o.day || dayKey(Date.now()), y = new Date(day + "T12:00"); y.setDate(y.getDate() - 1);
    const a = dayCounts(day), b = dayCounts(dayKey(y));
    const tile = (l, v, pv, col) => `<div class="card" style="flex:1;min-width:150px;margin:0"><div class="muted small">${l}</div><div style="font-size:26px;font-weight:700;color:${col}">${v}</div><div class="row small" style="justify-content:space-between"><span class="muted">Yesterday</span><b>${pv}</b></div></div>`;
    p.insertAdjacentHTML("afterbegin", `<div class="row" style="gap:12px;flex-wrap:wrap;margin-bottom:14px">${tile("On Time", a.on, b.on, "#1e7d32")}${tile("Late", a.late, b.late, "#c62828")}${tile("Absentees", a.abs, b.abs, "#c62828")}${tile("Leaves", a.leave, b.leave, "#b26a00")}</div>`);
  };
}

/* ---------- 4. role management ---------- */
const ROLE_LIST = [["admin", "Admin", "Full access: users, sites, rules, reports, settings."], ["hr", "HR", "Same as Admin: manages attendance, leaves, users and reports."],
  ["manager", "Manager", "Own attendance, and approves leaves of the team that reports to them."], ["employee", "Employee", "Marks own attendance, applies for leave and corrections."]];
function adRoles(p) {
  const E = API.db.employees.filter(e => e.status === "Active");
  p.innerHTML = `<div class="card"><h2>Role management</h2><p class="muted small">Change a user's role here; it takes effect at their next sign-in.</p>
    <table class="tbl"><thead><tr><th>Role</th><th>What it can do</th><th>Users</th></tr></thead><tbody>${ROLE_LIST.map(([k, l, d]) => { const u = E.filter(e => (e.role || "employee") === k);
      return `<tr><td><b>${l}</b></td><td class="small">${d}</td><td>${u.length} <small class="muted">${u.slice(0, 5).map(e => esc(e.name)).join(", ")}${u.length > 5 ? "…" : ""}</small></td></tr>`; }).join("")}</tbody></table></div>
    <div class="card"><h2>Users and roles</h2><input id="rq" placeholder="Search users" style="max-width:320px"><div class="scroll"><table class="tbl"><thead><tr><th>Name</th><th>ID</th><th>Company</th><th>Role</th></tr></thead><tbody>
    ${E.map(e => `<tr><td><b>${esc(e.name)}</b></td><td>${esc(e.id)}</td><td>${esc(companyOf(e))}</td><td><select data-u="${esc(e.id)}">${ROLE_LIST.map(([k, l]) => `<option value="${k}" ${(e.role || "employee") === k ? "selected" : ""}>${l}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div><div id="rm"></div></div>`;
  $("#rq").oninput = ev => p.querySelectorAll("tbody tr").forEach(tr => { if (tr.querySelector("select")) tr.hidden = !tr.textContent.toLowerCase().includes(ev.target.value.toLowerCase()); });
  p.querySelectorAll("[data-u]").forEach(s => s.onchange = () => {
    const e = API.db.employees.find(x => x.id === s.dataset.u);
    if (e.id === API.me()?.id && !isAdminRole(s.value) && !confirm("You are removing your own Admin rights. Continue?")) { s.value = e.role; return; }
    try { API.saveEmployee({ id: e.id, mobile: e.mobile, role: s.value }, false); $("#rm").innerHTML = `<div class="okm">${esc(e.name)} is now ${s.value}.</div>`; } catch (x) { $("#rm").innerHTML = `<div class="err">${esc(x.message)}</div>`; }
  });
}

/* ---------- 5. custom attributes ---------- */
const attrs = () => (API.db.settings.customAttrs ||= []);
window.customAttrFields = e => attrs().length ? `<div class="grid2">${attrs().map(a => `<div><label>${esc(a.name)}</label><select name="ca_${esc(a.key)}"><option value="">—</option>${a.values.map(v => `<option ${e?.["ca_" + a.key] === v ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></div>`).join("")}</div>` : "";
function adAttrs(p) {
  const A = attrs();
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Custom attributes</h2><button class="btn red sm" id="caadd" ${A.length >= 8 ? "disabled" : ""}>Add attribute</button></div>
    <p class="muted small">Note: up to 8 attributes. Each one appears as a drop-down on the user form (for example Blood group, Uniform size, Grade).</p>
    ${A.length ? `<table class="tbl"><thead><tr><th>Attribute</th><th>Values</th><th></th></tr></thead><tbody>${A.map((a, i) => `<tr><td><b>${esc(a.name)}</b></td><td>${a.values.map(esc).join(", ")}</td><td><button class="btn ghost sm" data-i="${i}">Edit</button> <button class="btn ghost sm" data-d="${i}">Delete</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted" style="text-align:center;padding:24px">No records found.</p>`}</div>`;
  const form = (a, i) => { const m = modal(`<h2>${i == null ? "Add" : "Edit"} attribute</h2><form id="caf"><label>Attribute name</label><input name="name" value="${esc(a.name)}" required maxlength="40">
      <label>Values (comma separated)</label><input name="values" value="${esc(a.values.join(", "))}" required placeholder="e.g. A+, B+, O+">
      <div class="row" style="margin-top:12px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
    $("#caf", m).onsubmit = ev => { ev.preventDefault(); API.requireAdmin(); const f = new FormData(ev.target);
      const o = { key: a.key || f.get("name").toLowerCase().replace(/\W+/g, "_").slice(0, 30) || uid(), name: f.get("name").trim(), values: f.get("values").split(",").map(s => s.trim()).filter(Boolean) };
      if (i == null) A.push(o); else A[i] = o; LocalServer.save(); m.remove(); route(); }; };
  $("#caadd").onclick = () => form({ name: "", values: [] });
  p.querySelectorAll("[data-i]").forEach(b => b.onclick = () => form(A[b.dataset.i], +b.dataset.i));
  p.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { if (confirm("Delete this attribute? Values already saved on users are kept but hidden.")) { A.splice(+b.dataset.d, 1); LocalServer.save(); route(); } });
}

/* ---------- menu ---------- */
NAV.find(n => Array.isArray(n[2]) && n[2].some(x => x[0] === "reports"))[2].splice(1, 0, ["regs", "Regularisation"]);
NAV.splice(NAV.findIndex(n => n[0] === "usergroups") + 1, 0, ["roles", "Role management", "users"], ["attrs", "Custom attributes", "users"]);
Object.assign(TITLES, { regs: "Attendance regularisation", roles: "Role management", attrs: "Custom attributes" });
Object.assign(ADMIN_PAGES, { regs: adRegs, roles: adRoles, attrs: adAttrs });

/* ---------- Admin: regularize a day / mark leave straight from the Detailed View ---------- */
function adminRegForm(e, d, done) {
  const sh = shiftFor(e, d), s = sh && sh !== "OFF" ? sh : null, r = dayRows(d).find(x => x.e.id === e.id);
  const hhmm = ts => ts ? `${pad(new Date(ts).getHours())}:${pad(new Date(ts).getMinutes())}` : "";
  const m = modal(`<h2>Regularize Attendance</h2><p><b>Name:</b> <span style="color:#1a56db">${esc(e.name)}</span></p>
    <p><b>${s ? `${esc(s.name)} [${s.start} – ${s.end}] (${esc(s.id)})` : "Week off"}</b></p><form id="arf">
    <label>For date</label><input value="${rptDate(d)}" disabled>
    <div class="grid2"><div><label>Start time</label><input type="time" name="inT" min="00:01" max="23:59" value="${hhmm(r?.s.firstIn) || s?.start || ""}"></div><div><label>End time</label><input type="time" name="outT" min="00:01" max="23:59" value="${hhmm(r?.s.lastOut && dayKey(r.s.lastOut) === d ? r.s.lastOut : 0)}"></div></div>
    <p class="muted small" style="margin:4px 0 0">Same date only, 00:01 to 11:59 PM. End time must be after start time.</p>
    <label>Comment</label><textarea name="reason" rows="3" required></textarea><div id="are"></div>
    <div class="row" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn red">Regularize</button></div></form>`);
  $("#arf", m).onsubmit = ev => { ev.preventDefault(); try {
    API.requireAdmin(); const f = Object.fromEntries(new FormData(ev.target));
    if (!f.inT && !f.outT) throw new Error("Enter start time, end time, or both.");
    regCheck(e.id, d, f.inT, f.outT);
    const req = { id: uid(), empId: e.id, day: d, inT: f.inT, outT: f.outT, reason: f.reason.slice(0, 300), status: "Pending", ts: Date.now(), byAdmin: true };
    regs().push(req); regDecide(req.id, true); m.remove(); done();
  } catch (x) { $("#are", m).innerHTML = `<div class="err">${esc(x.message)}</div>`; } };
}
function markLeaveForm(e, d, done) {
  const T = (API.db.leaveTypes || []).length ? API.db.leaveTypes.map(t => [t.code, t.name]) : LEAVE_TYPES.map(t => [t[0], t[1]]);
  const m = modal(`<h2>Mark Leave</h2><p><b>Name:</b> ${esc(e.name)} · ${rptDate(d)}</p><form id="mlf">
    <div class="grid2"><div><label>Leave type</label><select name="type">${T.map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join("")}</select></div>
    <div><label>Till date</label><input type="date" name="to" value="${d}" min="${d}"></div></div>
    <label>Reason</label><input name="reason" required maxlength="300"><div id="mle"></div>
    <div class="row" style="margin-top:12px"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn red">Mark leave</button></div></form>`);
  $("#mlf", m).onsubmit = ev => { ev.preventDefault(); try {
    API.requireAdmin(); const f = Object.fromEntries(new FormData(ev.target));
    if (API.db.leaves.some(l => l.empId === e.id && lvActive(l) && !(f.to < l.from || d > l.to))) throw new Error("A leave already covers these dates.");
    API.db.leaves.push({ id: uid(), empId: e.id, type: f.type, from: d, to: f.to, days: daysBetween(d, f.to).length, reason: f.reason, status: "Approved", ts: Date.now(), by: API.me().id, byAdmin: true });
    LocalServer.audit(API.me().id, "leave-mark", e.id + " " + d); LocalServer.save(); m.remove(); done();
  } catch (x) { $("#mle", m).innerHTML = `<div class="err">${esc(x.message)}</div>`; } };
}
