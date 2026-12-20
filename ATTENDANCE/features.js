/* Chamaria Group – Geo attendance: workforce features
 * shifts + roster, overtime policy, leave types/policies + year-end carry forward, report views
 * (daily / weekly-monthly / calendar), dashboard panels, activity-log tabs, settings, employee type,
 * access expiry, manager team view. Loaded last (after admin.js). */
"use strict";

/* ================= Data defaults ================= */
(() => {
  const db = API.db, st = db.settings, ho = db.offices[0];
  db.shifts ||= [{ id: "GS", name: "General Shift", start: ho?.start || "10:00", end: ho?.end || "19:00", grace: 10 }];
  db.roster ||= {};            // roster[empId][day] = shiftId | "OFF"
  db.remarks ||= {};           // remarks[empId|day] = text
  db.leaveTypes ||= LEAVE_TYPES.map(([code, name, quota]) => ({ code, name, quota, carry: code === "EL", maxCarry: code === "EL" ? 30 : 0 }));
  db.ot ||= { name: "Standard overtime", short: "OT", type: "hours", minMinutes: 30, hoursPerLeave: 8, active: true };
  st.empTypes ||= ["Permanent – Sitting User", "Permanent – Mobile/Field User", "Contractual", "Intern", "Consultant"];
  st.customFields ||= [];
  st.retention ||= { photoDays: 365, sampleDays: 90 };
  st.dateFmt ||= "DD-MM-YYYY";
  st.weekOff ||= [0];          // Sunday
  st.graceIn ??= CFG.lateGraceMin; st.graceOut ??= CFG.earlyGraceMin;
  CFG.lateGraceMin = st.graceIn; CFG.earlyGraceMin = st.graceOut;
  syncLeaveTypes();
  runRetention();
  LocalServer.save();
})();
// display order (11 Dec 2026, user's choice): Earned leave last, the rest as they are. Applied after every load,
// because the server keeps leave types by short name (A–Z).
function orderLeaveTypes(arr) { return (arr || []).sort((a, b) => (a.code === "EL") - (b.code === "EL")); }
function syncLeaveTypes() {
  orderLeaveTypes(API.db.leaveTypes);
  const lt = API.db.leaveTypes.map(t => [t.code, t.name, +t.quota]);
  if (API.db.ot.active && API.db.ot.type === "leave" && !lt.some(t => t[0] === "CO")) lt.push(["CO", "Comp-off (overtime)", 0]);
  LEAVE_TYPES.splice(0, LEAVE_TYPES.length, ...lt);
}
function runRetention() {
  const r = API.db.settings.retention, now = Date.now();
  let n = 0;
  API.db.events.forEach(e => { if (e.photo && now - e.ts > r.photoDays * 864e5) { e.photo = null; e.photoPurged = true; n++; } });
  const before = API.db.samples.length;
  API.db.samples = API.db.samples.filter(s => now - s.ts <= r.sampleDays * 864e5);
  return n + before - API.db.samples.length;
}

/* ================= Formatting ================= */
const fmtDay = d => { const [y, m, dd] = d.split("-"); return API.db.settings.dateFmt === "MM/DD/YYYY" ? `${m}/${dd}/${y}` : API.db.settings.dateFmt === "YYYY-MM-DD" ? d : `${dd}-${m}-${y}`; };

/* ================= Shifts ================= */
const shiftById = id => API.db.shifts.find(s => s.id === id);
function shiftFor(emp, day) {
  const r = API.db.roster[emp.id]?.[day];
  if (r === "OFF") return "OFF";
  if (r && shiftById(r)) return shiftById(r);
  if (API.db.settings.weekOff.includes(new Date(day + "T12:00").getDay()) && !r) return "OFF";
  return shiftById(emp.shift) || API.db.shifts[0] || null;
}
const shiftMs = sh => sh && sh !== "OFF" ? ((toMin(sh.end) - toMin(sh.start) + 1440) % 1440) * 60000 : 0;
function otMinutes(r) {
  const o = API.db.ot; if (!o.active || !r.s.firstIn || r.e?.otAllowed !== "1") return 0;   // OT only for users marked "OT allowed"
  const sh = r.shift; const extra = (r.s.span - (sh === "OFF" ? 0 : shiftMs(sh))) / 60000;
  return extra >= o.minMinutes ? Math.round(extra) : 0;
}
// every row now carries its shift; reports and late/early rules use the shift times
const _dayRows = dayRows;
dayRows = function (day) {
  return _dayRows(day).map(r => {
    const sh = shiftFor(r.e, day); r.shift = sh;
    if (r.office && sh && sh !== "OFF") r.office = { ...r.office, start: sh.start, end: sh.end };
    return r;
  });
};
const _dayStatus = API.dayStatus;
API.dayStatus = function (emp, day) {
  const s = _dayStatus.call(API, emp, day);
  if ((s === "Absent" || s === "Not yet") && shiftFor(emp, day) === "OFF") return "Week Off";
  if (s === "Week Off" && shiftFor(emp, day) !== "OFF") return day === dayKey(Date.now()) ? "Not yet" : "Absent";
  return s;
};
// comp-off leave earned from overtime + carry forward from last cycle
const _quota = API.quota;
API.quota = function (emp, t) {
  const cyc = cycleOf(dayKey(Date.now()));
  if (t === "CO") {
    const mins = daysBetween(cyc.from, dayKey(Date.now())).reduce((s, d) => { const r = dayRows(d).find(x => x.e.id === emp.id); return s + (r ? otMinutes(r) : 0); }, 0);
    return Math.floor(mins / 60 / (API.db.ot.hoursPerLeave || 8));
  }
  const lt = API.db.leaveTypes.find(x => x.code === t);
  const base = emp[t + "Q"] === "" || emp[t + "Q"] == null ? (lt ? +lt.quota : _quota.call(API, emp, t)) : +emp[t + "Q"];
  return base + (+(emp.carry?.[t + ":" + cyc.from]) || 0);
};

/* ================= Access expiry ================= */
const expired = e => e?.accessExpiry && dayKey(Date.now()) > e.accessExpiry;
const _verify = API.verifyOtp.bind(API);
API.verifyOtp = function (m, c) {
  const e = API.db.employees.find(x => x.mobile === String(m).replace(/\D/g, "").slice(-10));
  if (expired(e)) throw new Error("Your access expired on " + fmtDay(e.accessExpiry) + ". Contact Admin.");
  const r = _verify(m, c); syncTeamTab(); return r;
};
const _punch = API.punch.bind(API);
API.punch = function (type, o) { if (expired(API.me())) throw new Error("Your access has expired. Contact Admin."); return _punch(type, o); };

/* ================= Employee form extras ================= */
/* user types (Dec 2026): Permanent is split into Sitting and Mobile/Field; a person's old value stays until Admin picks a new one */
var EMP_TYPES = ["Permanent – Sitting User", "Permanent – Mobile/Field User", "Contractual", "Intern", "Consultant"];
function migrateEmpTypes() {   // the old default list becomes the new one, once
  const st = API.db.settings;
  if (!st.empTypes2 && JSON.stringify(st.empTypes) === JSON.stringify(["Permanent", "Contract", "Intern", "Consultant"])) { st.empTypes = EMP_TYPES.slice(); st.empTypes2 = true; if (isAdminRole(API.me()?.role)) LocalServer.save(); }
}
function empTypeOptions(cur) {
  migrateEmpTypes();
  const L = API.db.settings.empTypes || EMP_TYPES, perm = L.filter(t => /^Permanent\b/.test(t)), rest = L.filter(t => !/^Permanent\b/.test(t));
  const o = t => `<option value="${esc(t)}" ${t === cur ? "selected" : ""}>${esc(t.replace(/^Permanent\s*[–-]\s*/, ""))}</option>`;
  return (cur && !L.includes(cur) ? `<option value="${esc(cur)}" selected>${esc(cur)} (old – please choose)</option>` : !cur ? `<option value="" selected>— choose —</option>` : "")
    + (perm.length ? `<optgroup label="Permanent">${perm.map(o).join("")}</optgroup>` : "") + rest.map(t => `<option value="${esc(t)}" ${t === cur ? "selected" : ""}>${esc(t)}</option>`).join("");
}
window.empExtraFields = emp => {
  const S = API.db.settings;
  return `<div><label>Employee type</label><select name="empType">${empTypeOptions(emp.empType)}</select></div>
    <div><label>Default shift</label><select name="shift">${API.db.shifts.map(s => `<option value="${s.id}" ${s.id === emp.shift ? "selected" : ""}>${esc(s.name)} (${s.start}–${s.end})</option>`).join("")}</select></div>
    <div><label>Access expiry (blank = never)</label><input type="date" name="accessExpiry" value="${esc(emp.accessExpiry || "")}"></div>
    ${S.customFields.map(f => `<div><label>${esc(f)}</label><input name="cf_${esc(f)}" value="${esc(emp["cf_" + f] || "")}"></div>`).join("")}`;
};

/* ================= Admin navigation ================= */
NAV[2][2].push(["shifts", "Shifts & roster"], ["overtime", "Overtime policy"], ["leavepolicy", "Leave types & policies"]);
NAV.push(["settings", "Settings", "dash"]);
Object.assign(TITLES, { shifts: "Shift management", overtime: "Overtime policy", leavepolicy: "Leave types & policies", settings: "Settings", today: "Attendance" });
Object.assign(ADMIN_PAGES, { shifts: adShifts, overtime: adOvertime, leavepolicy: adLeavePolicy, settings: adSettings, today: p => adAttendance(p) });
ICONS.dash = ICONS.dash; // settings reuses the grid icon

/* ================= Shift management: shifts, roster grid, bulk assign ================= */
function adShifts(p, month = dayKey(Date.now()).slice(0, 7)) {
  const D = API.db, emps = D.employees.filter(e => e.status === "Active");
  const n = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate(), days = Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
  const code = (e, d) => { const s = shiftFor(e, d); return s === "OFF" ? "WO" : s ? s.name.split(/\s+/).map(w => w[0]).join("").slice(0, 3).toUpperCase() : "—"; };
  const holi = d => API.holiday(d);
  const mv = k => { const d = new Date(month + "-01T12:00"); d.setMonth(d.getMonth() + k); return dayKey(d).slice(0, 7); };
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Shifts</h2><button class="btn red sm" id="ns">Create shift</button></div>
    <table class="tbl" style="margin-top:10px"><thead><tr><th>Name</th><th>Code</th><th>Timing</th><th>Grace (min)</th><th>Length</th><th>Employees (default)</th><th></th></tr></thead><tbody>
    ${D.shifts.map((s, i) => `<tr><td>${esc(s.name)}</td><td>${esc(s.name.split(/\s+/).map(w => w[0]).join("").slice(0, 3).toUpperCase())}</td><td>${s.start} – ${s.end}</td><td>${s.grace}</td><td>${dur(shiftMs(s))}</td><td>${emps.filter(e => (e.shift || D.shifts[0].id) === s.id).length}</td><td><button class="btn ghost sm" data-s="${i}">Edit</button></td></tr>`).join("")}</tbody></table></div>
  <div class="card"><div class="row" style="justify-content:space-between;gap:8px"><h2 style="margin:0">Roster</h2>
    <div class="row"><button class="btn ghost sm" id="pm">‹</button><b>${new Date(month + "-01T12:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b><button class="btn ghost sm" id="nm">›</button><button class="btn sm" id="bulk">Bulk assign</button></div></div>
    <p class="muted small">Click a cell to cycle through shifts and week off (WO). Weekly off days: ${API.db.settings.weekOff.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ")} (change in Settings).</p>
    <div class="scroll"><table class="tbl roster"><thead><tr><th>Users</th>${days.map(d => `<th class="${holi(d) ? "hol" : ""}" title="${esc(holi(d)?.name || "")}">${+d.slice(8)}<br><small>${new Date(d + "T12:00").toLocaleDateString("en-IN", { weekday: "short" })}</small></th>`).join("")}</tr></thead><tbody>
    ${emps.map(e => `<tr><td><b>${esc(e.name)}</b><br><small class="muted">${esc(e.id)}</small></td>${days.map(d => { const c = code(e, d); return `<td class="rc ${c === "WO" ? "wo" : ""} ${API.db.roster[e.id]?.[d] ? "set" : ""}" data-e="${e.id}" data-d="${d}">${c}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>
    <p class="muted small">Bold cells are set on the roster; others follow the employee's default shift and weekly off.</p></div>`;
  $("#ns").onclick = () => shiftForm({ name: "", start: "10:00", end: "19:00", grace: 10 });
  p.querySelectorAll("[data-s]").forEach(b => b.onclick = () => shiftForm({ ...D.shifts[b.dataset.s] }));
  $("#pm").onclick = () => adShifts(p, mv(-1)); $("#nm").onclick = () => adShifts(p, mv(1));
  p.querySelector(".roster tbody").onclick = e => {
    const td = e.target.closest("[data-e]"); if (!td) return;
    const opts = [...D.shifts.map(s => s.id), "OFF", ""], cur = D.roster[td.dataset.e]?.[td.dataset.d] || "";
    const next = opts[(opts.indexOf(cur) + 1) % opts.length];
    D.roster[td.dataset.e] ||= {};
    if (next) D.roster[td.dataset.e][td.dataset.d] = next; else delete D.roster[td.dataset.e][td.dataset.d];
    LocalServer.save(); adShifts(p, month);
  };
  $("#bulk").onclick = () => {
    const m = modal(`<h2>Bulk assign shift</h2><form id="bf"><label>Employees</label><select name="emps" multiple size="6">${emps.map(e => `<option value="${e.id}" selected>${esc(e.name)} (${esc(e.dept)})</option>`).join("")}</select>
      <div class="grid2"><div><label>From</label><input type="date" name="from" value="${month}-01" required></div><div><label>To</label><input type="date" name="to" value="${month}-${pad(n)}" required></div></div>
      <label>Shift</label><select name="shift">${D.shifts.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}<option value="OFF">Week off</option><option value="">Clear (use default)</option></select>
      <label style="font-weight:500;display:flex;gap:8px;align-items:center"><input type="checkbox" name="skipOff" checked style="width:auto"> Keep weekly off days</label>
      <div class="row" style="margin-top:14px"><button class="btn red">Assign</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
    $("#bf", m).onsubmit = ev => {
      ev.preventDefault(); const f = ev.target, ids = [...f.emps.selectedOptions].map(o => o.value);
      daysBetween(f.from.value, f.to.value).forEach(d => ids.forEach(id => {
        if (f.skipOff.checked && D.settings.weekOff.includes(new Date(d + "T12:00").getDay()) && f.shift.value !== "OFF") return;
        D.roster[id] ||= {}; if (f.shift.value) D.roster[id][d] = f.shift.value; else delete D.roster[id][d];
      }));
      LocalServer.audit(API.me().id, "roster-bulk", `${ids.length} employees ${f.from.value}–${f.to.value}`); LocalServer.save(); m.remove(); adShifts(p, month);
    };
  };
}
function shiftForm(s) {
  const m = modal(`<h2>${s.id ? "Edit" : "Create"} shift</h2><form id="sf"><label>Shift name</label><input name="name" value="${esc(s.name)}" required>
    <div class="grid2"><div><label>Start</label><input type="time" name="start" value="${s.start}" required></div><div><label>End</label><input type="time" name="end" value="${s.end}" required></div></div>
    <label>Late grace (minutes)</label><input type="number" name="grace" min="0" max="120" value="${s.grace}">
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button>${s.id && API.db.shifts.length > 1 ? '<button type="button" class="btn ghost" id="del" style="margin-left:auto">Delete</button>' : ""}</div></form>`);
  $("#sf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const d = Object.fromEntries(new FormData(e.target));
    const o = { ...s, ...d, grace: +d.grace || 0 }; if (!o.id) { o.id = "SH" + uid().slice(-5).toUpperCase(); API.db.shifts.push(o); } else API.db.shifts[API.db.shifts.findIndex(x => x.id === o.id)] = o;
    LocalServer.audit(API.me().id, "shift-save", o.name); LocalServer.save(); m.remove(); route();
  };
  $("#del", m)?.addEventListener("click", () => { if (confirm("Delete this shift? Employees on it move to the first shift.")) { API.db.shifts = API.db.shifts.filter(x => x.id !== s.id); API.db.employees.forEach(e => { if (e.shift === s.id) delete e.shift; }); LocalServer.save(); m.remove(); route(); } });
}

/* ================= Overtime policy ================= */
function adOvertime(p) {
  const o = API.db.ot;
  p.innerHTML = `<div class="card narrow" style="margin:0;max-width:720px"><h2>Overtime policy</h2><form id="of">
    <div class="grid2"><div><label>Overtime name *</label><input name="name" value="${esc(o.name)}" required></div><div><label>Short name *</label><input name="short" value="${esc(o.short)}" required></div></div>
    <label>Compensation type</label>
    <label class="opt"><input type="radio" name="type" value="hours" ${o.type === "hours" ? "checked" : ""}> <span><b>Hours compensation</b><br><small class="muted">Extra hours are counted and shown in reports (for payroll).</small></span></label>
    <label class="opt"><input type="radio" name="type" value="leave" ${o.type === "leave" ? "checked" : ""}> <span><b>Leave compensation</b><br><small class="muted">Overtime hours add up to comp-off leave days.</small></span></label>
    <div class="grid2"><div><label>Count overtime after (minutes beyond shift)</label><input type="number" name="minMinutes" min="0" value="${o.minMinutes}"></div>
      <div><label>Overtime hours per comp-off day</label><input type="number" name="hoursPerLeave" min="1" value="${o.hoursPerLeave}"></div></div>
    <label class="opt"><input type="checkbox" name="active" ${o.active ? "checked" : ""}> <span>Policy active</span></label>
    <div id="om"></div><button class="btn red" style="margin-top:12px">Save policy</button></form>
    <p class="muted small">Overtime = time from first check-in to last check-out minus the shift length. On a week off, all worked time counts.</p></div>`;
  $("#of").onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const d = Object.fromEntries(new FormData(e.target));
    API.db.ot = { name: d.name, short: d.short, type: d.type, minMinutes: +d.minMinutes || 0, hoursPerLeave: +d.hoursPerLeave || 8, active: !!d.active };
    syncLeaveTypes(); LocalServer.audit(API.me().id, "overtime-policy", d.type); LocalServer.save(); $("#om").innerHTML = '<div class="okm">Saved.</div>';
  };
}

/* ================= Leave types, cycle policies, year-end (EoC), leave report ================= */
function adLeavePolicy(p) {
  const D = API.db, cyc = cycleOf(dayKey(Date.now())), prev = cycleOf(dayKey(new Date(cyc.from + "T12:00").getTime() - 864e5));
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Leave types</h2><button class="btn red sm" id="nl">Create leave</button></div>
    <table class="tbl" style="margin-top:10px"><thead><tr><th>Leave name</th><th>Short name</th><th>Days / cycle</th><th>Carry forward</th><th>Max carry</th><th>Compulsory</th><th>Use within</th><th></th></tr></thead><tbody>
    ${D.leaveTypes.map((t, i) => `<tr><td>${esc(t.name)}</td><td>${esc(t.code)}</td><td>${t.quota}</td><td>${t.carry ? "Yes" : "No"}</td><td>${t.carry ? t.maxCarry : "—"}</td><td>${+t.mustTake ? t.mustTake + " day" + (t.mustTake > 1 ? "s" : "") : "—"}</td><td>${t.useWithin ? t.useWithin + (t.useWithin > 1 ? " years" : " year") : "N/A"}</td><td><button class="btn ghost sm" data-t="${i}">Edit</button></td></tr>`).join("")}
    ${D.ot.active && D.ot.type === "leave" ? `<tr><td>Comp-off (overtime)</td><td>CO</td><td colspan="5" class="muted">Earned from overtime (${D.ot.hoursPerLeave} h = 1 day)</td><td></td></tr>` : ""}</tbody></table>
    <p class="muted small">Leave cycle: April to March. Per-employee quotas can be changed in User management → Edit.</p></div>
  <div class="card"><h2>End-of-cycle process</h2><p>Carry forward unused leave from <b>${prev.label}</b> into <b>${cyc.label}</b> for leave types with carry forward on. Compulsory days not taken lapse (not carried).</p>
    <button class="btn" id="eoc">Run end-of-cycle for ${prev.label}</button><div id="em"></div></div>
  <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Leave report ${cyc.label}</h2><button class="btn ghost sm" id="lcsv">CSV</button></div>
    <div class="scroll" style="margin-top:10px"><table class="tbl"><thead><tr><th>Employee</th><th>Department</th>${LEAVE_TYPES.map(t => `<th>${t[0]} used / left</th>`).join("")}<th>Pending</th></tr></thead><tbody>
    ${D.employees.map(e => `<tr><td>${esc(e.name)}</td><td>${esc(e.dept)}</td>${LEAVE_TYPES.map(([t]) => { const q = API.quota(e, t), u = API.leaveUsed(e.id, t, cyc); return `<td>${u} / ${q - u}</td>`; }).join("")}<td>${D.leaves.filter(l => l.empId === e.id && l.status === "Pending").length}</td></tr>`).join("")}</tbody></table></div></div>`;
  $("#nl").onclick = () => leaveTypeForm({ code: "", name: "", quota: 0, carry: false, maxCarry: 0 });
  p.querySelectorAll("[data-t]").forEach(b => b.onclick = () => leaveTypeForm({ ...D.leaveTypes[b.dataset.t] }, +b.dataset.t));
  $("#eoc").onclick = () => {
    if (!confirm(`Carry forward unused leave from ${prev.label}? Running it again recalculates the same values.`)) return;
    let n = 0;
    D.employees.forEach(e => D.leaveTypes.filter(t => t.carry).forEach(t => {
      const left = Math.max(0, (e[t.code + "Q"] === "" || e[t.code + "Q"] == null ? +t.quota : +e[t.code + "Q"]) + (+(e.carry?.[t.code + ":" + prev.from]) || 0) - API.leaveUsed(e.id, t.code, prev)
        - (typeof leaveDeducted === "function" ? leaveDeducted(e, t.code, prev.from) : 0));   // days Admin removed (encashed) are not carried
      // compulsory days not taken in that cycle lapse – never carried (20 Dec 2026)
      const must = +t.mustTake && +t.mustTake < +t.quota ? Math.max(0, +t.mustTake - API.leaveUsed(e.id, t.code, prev)) : 0;
      e.carry ||= {}; e.carry[t.code + ":" + cyc.from] = Math.min(Math.max(0, left - must), +t.maxCarry || 0); n++;
    }));
    LocalServer.audit(API.me().id, "leave-eoc", prev.label); LocalServer.save(); $("#em").innerHTML = `<div class="okm">Carried forward ${n} balances into ${cyc.label}.</div>`;
  };
  $("#lcsv").onclick = () => download(`Leave report ${cyc.label}.csv`, "﻿" + [["Employee", "Department", ...LEAVE_TYPES.flatMap(t => [t[0] + " used", t[0] + " left"])], ...D.employees.map(e => [e.name, e.dept, ...LEAVE_TYPES.flatMap(([t]) => { const q = API.quota(e, t), u = API.leaveUsed(e.id, t, cyc); return [u, q - u]; })])].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
}
function leaveTypeForm(t, idx) {
  const m = modal(`<h2>${idx == null ? "Create" : "Edit"} leave type</h2><form id="tf"><div class="grid2"><div><label>Leave name</label><input name="name" value="${esc(t.name)}" required></div>
    <div><label>Short name</label><input name="code" value="${esc(t.code)}" maxlength="4" required ${idx != null ? "readonly" : ""}></div>
    <div><label>Days per cycle</label><input type="number" name="quota" min="0" value="${t.quota}"></div><div><label>Max days carried forward</label><input type="number" name="maxCarry" min="0" value="${t.maxCarry}"></div></div>
    <label class="opt"><input type="checkbox" name="carry" ${t.carry ? "checked" : ""}> <span>Carry unused days forward at end of cycle</span></label>
    <div class="grid2"><div><label>Compulsory days to take</label><input type="number" name="mustTake" min="0" step="0.5" value="${+t.mustTake || 0}"></div><div><label>Use within (compulsory)</label><select name="useWithin">${[["", "Not applicable"], ["1", "1 year"], ["2", "2 years"], ["3", "3 years"]].map(([v, l]) => `<option value="${v}" ${String(t.useWithin || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select></div></div>
    <p class="muted small" style="margin-top:4px">Compulsory days = how many of the days per cycle must be taken (e.g. Earned leave 21 = 14 encashable + 7 compulsory). Leave taken counts toward them first; compulsory days not taken lapse at the end of the cycle – not carried forward and not encashable.</p>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#tf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const d = Object.fromEntries(new FormData(e.target));
    // keep any other settings of the type; useWithin (11 Dec 2026) = "" | 1 | 2 | 3 years, stored only
    const o = { ...(idx == null ? {} : API.db.leaveTypes[idx]), code: d.code.toUpperCase(), name: d.name, quota: +d.quota || 0, carry: !!d.carry, maxCarry: +d.maxCarry || 0, useWithin: +d.useWithin || 0 };
    o.mustTake = +d.mustTake || 0;   // compulsory days to take out of the days per cycle (11 Dec 2026), stored only
    if (o.mustTake > o.quota) return alert("Compulsory days can't be more than the days per cycle.");
    if (idx == null && API.db.leaveTypes.some(x => x.code === o.code)) return alert("That short name already exists.");
    if (idx == null) API.db.leaveTypes.push(o); else API.db.leaveTypes[idx] = o;
    syncLeaveTypes(); LocalServer.save(); m.remove(); route();
  };
}

/* ================= Attendance: Daily | Weekly-Monthly | Calendar ================= */
const ST_SHORT = { Present: "P", Absent: "A", Holiday: "H", Leave: "L", "Week Off": "WO", "Not yet": "–" };
function adAttendance(p, view = "daily", opt = {}) {
  const views = [["daily", "Daily view"], ["grid", "Weekly | Monthly view"], ["cal", "Calendar view"]];
  p.innerHTML = `<nav class="tabs">${views.map(([k, l]) => `<a href="javascript:void 0" data-v="${k}" class="${k === view ? "on" : ""}">${l}</a>`).join("")}</nav><div id="av"></div>`;
  p.querySelector(".tabs").onclick = e => { const a = e.target.closest("[data-v]"); if (a) adAttendance(p, a.dataset.v); };
  ({ daily: attDaily, grid: attGrid, cal: attCal })[view]($("#av"), opt);
}
function attDaily(p, { day = dayKey(Date.now()), dep = "", q = "" } = {}) {
  const rows = dayRows(day).filter(r => r.e.status === "Active");
  const depts = [...new Set(API.db.employees.map(e => e.dept).filter(Boolean))];
  // P / A with an automatic remark; late in-time and early out-time shown in red
  const isToday = day === dayKey(Date.now());
  const shOf = r => r.shift && r.shift !== "OFF" ? r.shift : null;
  const lateOf = r => { const sh = shOf(r); return !!(sh && r.s.firstIn && minOf(r.s.firstIn) > toMin(sh.start) + graceOf(sh)); };
  const earlyOf = () => false;   // early exit is not calculated in daily attendance (Dec 2026)
  const statusOf = r => {
    const s = API.dayStatus(r.e, day);
    if (!r.s.firstIn && !s) return isToday ? ["–", ""] : ["A", ""];
    if (s !== "Present") return [ST_SHORT[s] || s || "—", ""];
    if (!r.s.lastOut) return isToday ? ["P", ""] : ["A", "Not Checked-out"];
    const full = shiftMs(shOf(r)); if (full && r.s.span < full / 2) return ["A", "Hours not met"];
    return ["P", ""];
  };
  const list = rows.filter(r => (!dep || r.e.dept === dep) && (!q || (r.e.name + r.e.id).toLowerCase().includes(q.toLowerCase())));
  const data = list.map(r => { const [st, auto] = statusOf(r); return { r, st, auto, late: lateOf(r), early: earlyOf(r), ot: otMinutes(r), rem: API.db.remarks[r.e.id + "|" + day] || "" }; });
  p.innerHTML = `<div class="filters"><div><label>Date</label><input type="date" id="fd" value="${day}" max="${dayKey(Date.now())}"></div>
    <div><label>Department</label><select id="fdep"><option value="">All</option>${depts.map(d => `<option ${d === dep ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></div>
    <div><label>Employee</label><input id="fq" value="${esc(q)}" placeholder="Name or ID"></div><div style="flex:0"><button class="btn ghost" id="csv">CSV</button></div></div>
  <div class="scroll"><table class="tbl"><thead><tr><th>Name</th><th>ID</th><th>First entry</th><th>Last exit</th><th>Shift</th><th>Hours in</th><th>Hours out</th><th>GPS off</th><th>Total hours</th><th>Status</th><th>Overtime (min)</th><th>Remark</th><th>Employee type</th><th></th></tr></thead><tbody>
  ${data.map(({ r, st, auto, late, early, ot, rem }, i) => { return `<tr><td><b>${esc(r.e.name)}</b></td><td>${esc(r.e.id)}</td><td style="${late ? "color:#c62828;font-weight:600" : ""}">${ioTm(r.e.id, day, r.s.firstIn)}</td><td style="${early ? "color:#c62828;font-weight:600" : ""}">${ioTm(r.e.id, day, r.s.lastOut)}</td>
    <td>${r.shift === "OFF" ? "Week off" : esc(r.shift ? `${r.shift.name} [${r.shift.start}–${r.shift.end}]` : "—")}</td><td>${dur(r.s.span)}</td><td>${dur(r.s.outside)}</td><td>${r.s.gpsOff ? `<b style="color:#c62828">${dur(r.s.gpsOff)}</b>` : "—"}</td><td>${dur(r.s.span)}</td>
    <td><span class="pill ${st === "P" ? "ok" : st === "A" ? "bad" : st === "L" || st === "H" ? "warn" : "grey"}">${st}</span></td><td>${ot || "—"}</td>
    <td>${auto ? `<div style="color:#c62828;font-weight:600;margin-bottom:4px">${auto}</div>` : ""}<input class="rem" data-k="${r.e.id}|${day}" value="${esc(rem)}" placeholder="Add remark" style="padding:6px 8px;min-width:140px"></td><td>${esc(r.e.empType || "—")}</td><td><button class="btn ghost sm" data-i="${i}">View</button></td></tr>`; }).join("") || `<tr><td colspan="15" class="muted">No employees.</td></tr>`}</tbody></table></div>`;
  const re = () => attDaily(p, { day: $("#fd").value, dep: $("#fdep").value, q: $("#fq").value });
  $("#fd").onchange = re; $("#fdep").onchange = re; $("#fq").onchange = re;
  p.querySelectorAll(".rem").forEach(inp => inp.onchange = () => { API.db.remarks[inp.dataset.k] = inp.value.slice(0, 200); LocalServer.audit(API.me().id, "remark", inp.dataset.k); LocalServer.save(); });
  p.querySelectorAll("[data-i]").forEach(b => b.onclick = () => showDetail(data[b.dataset.i].r));
  $("#csv").onclick = () => download(`Attendance ${day}.csv`, "﻿" + [["Name", "ID", "Date", "First entry", "Last exit", "Shift", "Hours in", "Hours out", "GPS off", "Total hours", "Status", "Overtime (min)", "Remark", "Employee type"],
    ...data.map(({ r, st, auto, ot, rem }) => [r.e.name, r.e.id, fmtDay(day), ioTm(r.e.id, day, r.s.firstIn), ioTm(r.e.id, day, r.s.lastOut), r.shift === "OFF" ? "Week off" : r.shift?.name || "", dur(r.s.inside), dur(r.s.outside), dur(r.s.gpsOff), dur(r.s.span), st, ot, [auto, rem].filter(Boolean).join(" · "), r.e.empType || ""])]
    .map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
}
function attGrid(p, { mode = "month", ref = dayKey(Date.now()), dep = "" } = {}) {
  let from, to;
  if (mode === "week") { const d = new Date(ref + "T12:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); from = dayKey(d); d.setDate(d.getDate() + 6); to = dayKey(d); }
  else { from = ref.slice(0, 7) + "-01"; to = ref.slice(0, 7) + "-" + pad(new Date(+ref.slice(0, 4), +ref.slice(5, 7), 0).getDate()); }
  const days = daysBetween(from, to), emps = API.db.employees.filter(e => e.status === "Active" && (!dep || e.dept === dep));
  const byDay = Object.fromEntries(days.map(d => [d, dayRows(d)]));
  const shift = k => { const d = new Date(ref + "T12:00"); if (mode === "week") d.setDate(d.getDate() + 7 * k); else d.setMonth(d.getMonth() + k, 1); return dayKey(d); };
  const rows = emps.map(e => { const c = { P: 0, A: 0, L: 0, H: 0, WO: 0 }; let ins = 0, ot = 0;
    const cells = days.map(d => { const s = API.dayStatus(e, d), lvh = (s === "Present" || s === "Leave") && API.leaveOn(e.id, d)?.half; let k = ST_SHORT[s] || "";
      if (lvh) { c.L += 0.5; if (s === "Present") c.P += 0.5; else if (d < dayKey(Date.now())) c.A += 0.5; k = "L½"; } else if (k in c) c[k]++; const r = byDay[d].find(x => x.e.id === e.id); ins += r?.s.span || 0; ot += r ? otMinutes(r) : 0; return k; });
    return { e, cells, c, ins, ot }; });
  p.innerHTML = `<div class="filters"><div><label>View</label><select id="gm"><option value="week" ${mode === "week" ? "selected" : ""}>Weekly</option><option value="month" ${mode === "month" ? "selected" : ""}>Monthly</option></select></div>
    <div><label>Department</label><select id="gd"><option value="">All</option>${[...new Set(API.db.employees.map(e => e.dept).filter(Boolean))].map(d => `<option ${d === dep ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></div>
    <div style="flex:2"><label>Period</label><div class="row"><button class="btn ghost sm" id="gp">‹</button><b>${fmtDay(from)} – ${fmtDay(to)}</b><button class="btn ghost sm" id="gn">›</button></div></div><div style="flex:0"><button class="btn ghost" id="gcsv">CSV</button></div></div>
    <div class="legend" style="margin-bottom:8px">${Object.entries({ P: "Present", A: "Absent", L: "Leave", H: "Holiday", WO: "Week off" }).map(([k, l]) => `<span><b>${k}</b> ${l}</span>`).join("")}</div>
    <div class="scroll"><table class="tbl roster"><thead><tr><th>Employee</th>${days.map(d => `<th>${+d.slice(8)}<br><small>${new Date(d + "T12:00").toLocaleDateString("en-IN", { weekday: "short" })}</small></th>`).join("")}<th>P</th><th>A</th><th>L</th><th>H</th><th>WO</th><th>Total hours</th><th>OT (min)</th></tr></thead><tbody>
    ${rows.map(r => `<tr><td><b>${esc(r.e.name)}</b><br><small class="muted">${esc(r.e.id)}</small></td>${r.cells.map(k => `<td class="st-${k || "x"}">${k}</td>`).join("")}<td>${r.c.P}</td><td>${r.c.A}</td><td>${r.c.L}</td><td>${r.c.H}</td><td>${r.c.WO}</td><td>${dur(r.ins)}</td><td>${r.ot}</td></tr>`).join("")}</tbody></table></div>`;
  const re = o => attGrid(p, { mode: $("#gm").value, ref, dep: $("#gd").value, ...o });
  $("#gm").onchange = () => re(); $("#gd").onchange = () => re(); $("#gp").onclick = () => re({ ref: shift(-1) }); $("#gn").onclick = () => re({ ref: shift(1) });
  $("#gcsv").onclick = () => download(`Attendance ${from} to ${to}.csv`, "﻿" + [["Employee", "ID", ...days.map(fmtDay), "P", "A", "L", "H", "WO", "Total hours", "OT (min)"], ...rows.map(r => [r.e.name, r.e.id, ...r.cells, r.c.P, r.c.A, r.c.L, r.c.H, r.c.WO, dur(r.ins), r.ot])].map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
}
function attCal(p, { empId = API.db.employees.find(e => e.status === "Active")?.id, month = dayKey(Date.now()).slice(0, 7) } = {}) {
  const e = API.db.employees.find(x => x.id === empId); if (!e) { p.innerHTML = '<p class="muted">No employees.</p>'; return; }
  const first = new Date(month + "-01T12:00"), n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate(), days = Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
  const rows = Object.fromEntries(days.map(d => [d, dayRows(d).find(r => r.e.id === e.id)]));
  const mv = k => { const d = new Date(month + "-01T12:00"); d.setMonth(d.getMonth() + k); return dayKey(d).slice(0, 7); };
  p.innerHTML = `<div class="filters"><div><label>Employee</label><select id="ce">${API.db.employees.map(x => `<option value="${x.id}" ${x.id === e.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div>
    <div><label>Month</label><div class="row"><button class="btn ghost sm" id="cp">‹</button><b>${first.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b><button class="btn ghost sm" id="cn">›</button></div></div></div>
    <div class="bigcal">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => `<b>${d}</b>`).join("")}${"<span></span>".repeat(first.getDay())}
    ${days.map(d => { const s = API.dayStatus(e, d), r = rows[d]; return `<div class="bc" style="border-top:4px solid ${ST_COL[s] || "#E4E5EA"}"><div class="row" style="justify-content:space-between"><b>${+d.slice(8)}</b><small style="color:${ST_COL[s] || "#9AA0A6"}">${s || ""}</small></div>
      ${r?.s.firstIn ? `<small>${tm(r.s.firstIn)} → ${tm(r.s.lastOut)}</small><small>${dur(r.s.span)}</small>` : API.holiday(d) ? `<small>${esc(API.holiday(d).name)}</small>` : ""}</div>`; }).join("")}</div>`;
  $("#ce").onchange = ev => attCal(p, { empId: ev.target.value, month }); $("#cp").onclick = () => attCal(p, { empId, month: mv(-1) }); $("#cn").onclick = () => attCal(p, { empId, month: mv(1) });
}

/* ================= Dashboard: recent access + today's attendance by shift ================= */
const _adDash = adDash;
adDash = function (p, day, site) {
  _adDash(p, day, site);
  const D = API.db, today = dayKey(Date.now()), rows = dayRows(today).filter(r => r.e.status === "Active" && (!site || r.e.office === site));
  // 18 Dec 2026: only check-in / check-out here; leaving and re-entering the office is on its own page (Office exit / re-entry)
  const L = { IN: ["Check-in", "ENTRY"], OUT: ["Check-out", "EXIT"] };
  const recent = dayPunches(D.events.filter(e => L[e.kind])).sort((a, b) => b.ts - a.ts).slice(0, 12);
  const name = id => D.employees.find(e => e.id === id)?.name || id;
  const byShift = {};
  rows.forEach(r => { const k = r.shift === "OFF" ? "Week off" : r.shift?.name || "—"; const b = byShift[k] ||= { on: 0, late: 0, inside: 0, notIn: 0 };
    const st = API.dayStatus(r.e, today);
    if (r.s.firstIn) { (minOf(r.s.firstIn) > toMin(r.office?.start || "00:00") + (r.shift?.grace ?? 10) ? b.late++ : b.on++); if (r.s.status.endsWith("inside")) b.inside++; }
    else if (st !== "Week Off" && st !== "Holiday" && st !== "Leave") b.notIn++; });
  const wrap = document.createElement("div"); wrap.className = "dash"; wrap.style.marginTop = "16px";
  wrap.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Recent access history</h2><a href="#/admin/logs">View all →</a></div>
    <div class="scroll" style="margin-top:10px;max-height:420px"><table class="tbl"><thead><tr><th>Name</th><th>Date</th><th>Access type</th><th>Event type</th><th>Direction</th><th>Location</th><th>Photo</th></tr></thead><tbody>
    ${recent.map(e => `<tr><td>${esc(name(e.empId))}</td><td>${fmtDay(e.day)} ${tm(e.ts)}</td><td>${esc(punchSrc(e))}</td><td>${L[e.kind][0]}</td>
      <td><b style="color:${L[e.kind][1] === "ENTRY" ? "var(--ok)" : "var(--bad)"}">${L[e.kind][1]}</b></td><td>${e.lat != null ? `<a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=19/${e.lat}/${e.lng}">${e.dist} m</a>` : esc(e.device || "—")}</td>
      <td>${e.photo ? `<img src="${e.photo}" alt="" style="width:36px;height:36px;border-radius:50%;object-fit:cover">` : "—"}</td></tr>`).join("") || "<tr><td colspan=7 class=muted>No access yet.</td></tr>"}</tbody></table></div></div>
    <div class="card"><h2>Today's attendance</h2><table class="tbl"><thead><tr><th>Shift</th><th>On time</th><th>Late</th><th>Inside</th><th>Not in</th></tr></thead><tbody>
    ${Object.entries(byShift).map(([k, b]) => `<tr><td>${esc(k)}</td><td>${b.on}</td><td>${b.late}</td><td>${b.inside}</td><td>${b.notIn}</td></tr>`).join("") || "<tr><td colspan=5 class=muted>No employees.</td></tr>"}</tbody></table>
    <a class="btn ghost sm" style="margin-top:12px" href="#/admin/today">Open attendance →</a></div>`;
  p.append(wrap);
  // swap the "Biometric devices" card for total shifts, like the reference dashboard
  const c = [...p.querySelectorAll(".scard")].find(a => a.textContent.includes("Biometric")); if (c) { c.href = "#/admin/shifts"; c.querySelector("span").textContent = "Total shifts"; c.querySelector("b").textContent = D.shifts.length; c.querySelector("small").textContent = `Roster set for ${Object.keys(D.roster).length} employees`; }
};

/* ================= Activity logs: organisational vs user-related ================= */
const ORG_ACTIONS = /^(employee-|office-|device-reset|face-reset|shift-|roster-|overtime-|leave-eoc|bio-import|remark|settings|leave-Approved|leave-Rejected)/;
const _adLogs = adLogs;
adLogs = function (p, day, q, kind) {
  _adLogs(p, day, q, kind);
  const D = API.db, d = day || dayKey(Date.now()), name = id => D.employees.find(e => e.id === id)?.name || id;
  const items = D.audit.filter(a => dayKey(a.ts) === d).reverse();
  const card = p.lastElementChild, mk = list => list.map(a => `<tr><td>${fmtDay(dayKey(a.ts))} ${new Date(a.ts).toLocaleTimeString("en-IN")}</td><td>${esc(moduleOf(a.action))}</td><td>${esc(a.action)}</td><td>${esc(name(a.actor))}</td><td>${esc(a.detail)}</td></tr>`).join("") || "<tr><td colspan=5 class=muted>Nothing logged.</td></tr>";
  const draw = t => { card.innerHTML = `<nav class="tabs"><a href="javascript:void 0" data-t="org" class="${t === "org" ? "on" : ""}">Organisational changes</a><a href="javascript:void 0" data-t="user" class="${t === "user" ? "on" : ""}">User related changes</a></nav>
    <div class="scroll" style="max-height:360px"><table class="tbl"><thead><tr><th>Date</th><th>Module name</th><th>Transaction name</th><th>Performed by</th><th>Details</th></tr></thead><tbody>${mk(items.filter(a => ORG_ACTIONS.test(a.action) === (t === "org")))}</tbody></table></div>`;
    card.querySelector(".tabs").onclick = e => { const a = e.target.closest("[data-t]"); if (a) draw(a.dataset.t); }; };
  draw("org");
};
const moduleOf = a => /^punch|face-(mismatch|enrolled)/.test(a) ? "Attendance" : /^login|device/.test(a) ? "Sign-in" : /^leave/.test(a) ? "Leaves" : /^(shift|roster|overtime)/.test(a) ? "Shifts" : /^employee|face-reset/.test(a) ? "User management" : /^office/.test(a) ? "Sites" : "Settings";

/* ================= Settings ================= */
function adSettings(p) {
  migrateEmpTypes();
  const S = API.db.settings, OWN = !!API.session?.owner;   // retention: only the Geo Attendance owner may change it
  const sec = (t, body) => `<div class="card"><h2>${t}</h2>${body}</div>`;
  p.innerHTML = `<div class="setgrid">
    ${sec("General & date format", `<label>Company name</label><input id="cn" value="${esc(S.company || "Chamaria Group")}"><label>Date format</label><select id="df">${["DD-MM-YYYY", "MM/DD/YYYY", "YYYY-MM-DD"].map(f => `<option ${f === S.dateFmt ? "selected" : ""}>${f}</option>`).join("")}</select>`)}
    ${sec("Attendance settings", `<div class="grid2"><div><label>Late after (grace, minutes)</label><input type="number" id="gi" min="0" value="${S.graceIn}"></div><div><label>Early exit before (minutes)</label><input type="number" id="go" min="0" value="${S.graceOut}"></div></div>
      <label>Late grace in reports</label><select id="gm">
        <option value="off" ${(S.graceMode || "off") === "off" ? "selected" : ""}>Off – no grace (10:01 = 1 min late)</option>
        <option value="full" ${S.graceMode === "full" ? "selected" : ""}>On – late after grace, counted from shift start (10:12 = 12 min late)</option>
        <option value="after" ${S.graceMode === "after" ? "selected" : ""}>On – only minutes after grace are late (10:12 = 2 min late)</option></select>
      <p class="muted small">Grace minutes come from each shift (Shift setup) or the value above. Applies to Excel report, dashboards and the employee's Late coming card.</p>
      <label>Weekly off days</label><div class="row">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d, i) => `<label class="opt" style="margin:0"><input type="checkbox" class="wo" value="${i}" ${S.weekOff.includes(i) ? "checked" : ""}> ${d}</label>`).join("")}</div>
      <p class="muted small">Check-in rules: check-in and check-out alternate, any number of pairs per day; the day counts from the first check-in to the last check-out. Geo-fence is set per site.</p>`)}
    ${sec("Role management", `<table class="tbl"><thead><tr><th>Role</th><th>Can do</th><th>Users</th></tr></thead><tbody>
      <tr><td>Admin</td><td>Everything, including settings</td><td>${API.db.employees.filter(e => e.role === "admin").length}</td></tr>
      <tr><td>HR</td><td>All admin pages: users, attendance, leaves, shifts, reports</td><td>${API.db.employees.filter(e => e.role === "hr").length}</td></tr>
      <tr><td>Manager</td><td>Own attendance + "My team" tab: team status and leave approvals</td><td>${API.db.employees.filter(e => e.role === "manager").length}</td></tr>
      <tr><td>Employee</td><td>Own attendance, leaves, holidays, profile</td><td>${API.db.employees.filter(e => !e.role || e.role === "employee").length}</td></tr></tbody></table><p class="muted small">Set a person's role in User management → Edit.</p>`)}
    ${sec("User settings", `<label>Employee types (one per line)</label><textarea id="et" rows="4">${esc(S.empTypes.join("\n"))}</textarea>
      <label>Custom attributes (extra employee fields, one per line)</label><textarea id="cf" rows="3" placeholder="e.g. Blood group">${esc(S.customFields.join("\n"))}</textarea>`)}
    ${sec("Data retention", `${OWN ? "" : `<p class="small"><span class="pill grey">Set by Geo Attendance</span> Your plan keeps attendance data for <b>${typeof RETAIN !== "undefined" ? RETAIN.months() : 6} months</b>. Contact Geo Attendance to change it.</p>`}
      <div class="grid2"><div><label>Keep check-in photos (days)</label><input type="number" id="rp" min="30" value="${S.retention.photoDays}" ${OWN ? "" : "disabled"}></div><div><label>Keep location history (days)</label><input type="number" id="rs" min="7" value="${S.retention.sampleDays}" ${OWN ? "" : "disabled"}></div></div>
      <p class="muted small">Attendance times are kept for the plan period; photos and location trails are cleared after these periods.</p>${OWN ? `<button class="btn ghost sm" id="rn" type="button">Clean up now</button> <span id="rmsg" class="muted small"></span>` : ""}`)}
    ${sec("Mobile access", `<p>Phone login is set per user in User management (one phone, or up to 5 phones). Reset a phone there with the admin password.</p><p class="muted small">Install as an app: Android → Install app button; iPhone → Share → Add to Home Screen.</p>`)}
  </div><div class="row"><button class="btn red" id="save">Save settings</button><span id="smsg"></span></div>`;
  if ($("#rn")) $("#rn").onclick = () => { API.requireAdmin(); const n = runRetention(); LocalServer.save(); $("#rmsg").textContent = `Removed ${n} old photos/location points.`; };
  $("#save").onclick = () => {
    if (API.me().role !== "admin") return alert("Only Admin can change settings.");
    const lines = id => $(id).value.split("\n").map(s => s.trim()).filter(Boolean);
    Object.assign(S, { company: $("#cn").value, dateFmt: $("#df").value, graceIn: +$("#gi").value || 0, graceOut: +$("#go").value || 0, graceMode: $("#gm").value,
      weekOff: [...p.querySelectorAll(".wo:checked")].map(c => +c.value), empTypes: lines("#et").length ? lines("#et") : S.empTypes, customFields: lines("#cf"),
      ...(OWN ? { retention: { photoDays: Math.max(30, +$("#rp").value || 365), sampleDays: Math.max(7, +$("#rs").value || 90) } } : {}) });
    CFG.lateGraceMin = S.graceIn; CFG.earlyGraceMin = S.graceOut;
    LocalServer.audit(API.me().id, "settings", "saved"); API.saveSettings(S); $("#smsg").innerHTML = ' <span class="pill ok">Saved</span>';
  };
}

/* ================= Manager: My team ================= */
const team = me => API.db.employees.filter(e => e.manager === me.id && e.id !== me.id);
function syncTeamTab() {
  const me = API.me(), has = me && team(me).length > 0, i = EMP_TABS.findIndex(t => t[0] === "team");
  if (has && i < 0) EMP_TABS.splice(EMP_TABS.length - 1, 0, ["team", "My team"]);
  if (!has && i >= 0) EMP_TABS.splice(i, 1);
}
addEventListener("hashchange", syncTeamTab, true);
const _setLeave = API.setLeave.bind(API);
API.setLeave = function (id, status) {
  const l = API.db.leaves.find(x => x.id === id), me = API.me(), emp = API.db.employees.find(e => e.id === l?.empId);
  if (status !== "Cancelled" && me && !isAdminRole(me.role) && emp?.manager === me.id) { l.status = status; l.by = me.id; l.at = Date.now(); LocalServer.audit(me.id, "leave-" + status, id); LocalServer.save(); return; }
  return _setLeave(id, status);
};
function viewTeam() {
  const me = API.me(), T = team(me), today = dayKey(Date.now()), rows = dayRows(today).filter(r => T.some(t => t.id === r.e.id));
  const pend = API.db.leaves.filter(l => ((l.status === "Pending" && !leaveAutoDue(l)) || (l.wdReq && lvActive(l))) && T.some(t => t.id === l.empId));
  app.innerHTML = `<div class="narrow">${empNav("team")}
    <div class="card"><h2>Today · ${T.length} team members</h2>${rows.map(r => `<div class="acc"><div style="flex:1"><b>${esc(r.e.name)}</b><div class="muted small">${r.s.firstIn ? `In ${tm(r.s.firstIn)}${r.s.lastOut ? " · Out " + tm(r.s.lastOut) : ""}` : "Not checked in"}</div></div><span class="pill ${r.s.firstIn ? "ok" : "grey"}">${API.dayStatus(r.e, today) || "—"}</span></div>`).join("") || '<p class="muted">No team members.</p>'}</div>
    <div class="card"><h2>Leave requests</h2>${pend.map(l => `<div class="acc"><div style="flex:1"><b>${esc(API.db.employees.find(e => e.id === l.empId)?.name)}</b><div class="muted small">${l.type} · ${l.days} day(s)${l.half ? " (" + lvHalfName(l.half) + ")" : ""} · ${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""}${l.reason ? " · " + esc(l.reason) : ""}${lvExtra(l) ? " · " + esc(lvExtra(l)) : ""}</div></div>
      ${l.status === "Pending" ? `<button class="btn sm" data-a="Approved" data-id="${l.id}">Approve</button> <button class="btn ghost sm" data-a="Rejected" data-id="${l.id}">Reject</button>` : ""} ${wdButtons(l)}</div>`).join("") || '<p class="muted">No pending requests.</p>'}</div></div>`;
  app.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { API.setLeave(b.dataset.id, b.dataset.a); viewTeam(); });
  app.querySelectorAll("[data-w]").forEach(b => b.onclick = e => wdClick(e, viewTeam));
}

/* ================= My attendance report: use the shift for timing/overtime ================= */
const _vma = viewMyAttendance;
viewMyAttendance = function (month, sel) {
  _vma(month, sel);
  const me = API.me(), today = dayKey(Date.now()); sel ||= (month || today.slice(0, 7)) === today.slice(0, 7) ? today : (month || today.slice(0, 7)) + "-01";
  const sh = shiftFor(me, sel), el = [...app.querySelectorAll(".row.muted.small span")].find(s => s.textContent.startsWith("General shift"));
  if (el) el.textContent = sh === "OFF" ? "Week off" : sh ? `${sh.name} [${sh.start} – ${sh.end}]` : "";
};

syncTeamTab();
route();
