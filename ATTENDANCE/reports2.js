/* Admin › Reports, redone:
   - filters: Site (all / one), Department (all / one), Employee type (all / one), Employee (all / by name)
   - Detailed Excel report first (visible on phones), plus .xlsx, CSV and PDF of the on-screen report
   - "Create leave" for an employee (Admin), and every leave application opens a ready e-mail to the reporting manager */
const RF = {};
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => String(x).localeCompare(String(y)));
function rptEmps(site, dep, typ, one) {
  return API.db.employees.filter(e => (!one || e.id === one) && (!dep || e.dept === dep) && (!typ || (e.empType || "") === typ)
    && (!site || e.office === site || String(e.otherSites || "").split(",").includes(site)));
}
adReports = function (p) {
  const t = dayKey(Date.now()), D = API.db;
  Object.assign(RF, { rt: RF.rt || "daily", rf: RF.rf || t.slice(0, 8) + "01", rto: RF.rto || t });
  const opt = (v, l, cur) => `<option value="${esc(v)}" ${v === cur ? "selected" : ""}>${esc(l)}</option>`;
  const emps = rptEmps(RF.site, RF.dep, RF.typ).sort((a, b) => a.name.localeCompare(b.name));
  p.innerHTML = `<div class="card"><div class="filters">
      <div><label>Report</label><select id="rt">${REPORTS.map(([k, l]) => opt(k, l, RF.rt)).join("")}</select></div>
      <div><label>From</label><input type="date" id="rf" value="${RF.rf}"></div><div><label>To</label><input type="date" id="rto" value="${RF.rto}" max="${t}"></div>
      <div><label>Site</label><select id="rs"><option value="">All sites</option>${D.offices.map(o => opt(o.id, o.name, RF.site)).join("")}</select></div>
      <div><label>Department</label><select id="rd"><option value="">All departments</option>${uniq(D.employees.map(e => e.dept)).map(d => opt(d, d, RF.dep)).join("")}</select></div>
      <div><label>Employee type</label><select id="ry"><option value="">All types</option>${uniq(D.employees.map(e => e.empType)).map(d => opt(d, d, RF.typ)).join("")}</select></div>
      <div><label>Employee</label><select id="re"><option value="">All employees (${emps.length})</option>${emps.map(e => opt(e.id, `${e.name} (${e.id})`, RF.emp)).join("")}</select></div></div>
    <div class="row noprint" style="gap:8px;flex-wrap:wrap;margin-top:10px">
      <button class="btn red" id="xlsd">📊 Detailed Excel report</button><button class="btn red" id="run">Show report</button>
      <button class="btn ghost" id="xlsx">Excel (.xlsx)</button><button class="btn ghost" id="csv">CSV</button><button class="btn ghost" id="pdf">PDF / Print</button>
      <button class="btn ghost" id="lvnew">+ Create leave</button></div></div>
    <h2 id="rh"></h2><div class="scroll" id="rout"></div>`;
  const read = () => Object.assign(RF, { rt: $("#rt").value, rf: $("#rf").value, rto: $("#rto").value, site: $("#rs").value, dep: $("#rd").value, typ: $("#ry").value, emp: $("#re").value });
  let cur = null;
  const run = () => {
    read();
    const ids = new Set(rptEmps(RF.site, RF.dep, RF.typ, RF.emp).map(e => e.id));
    const r = buildReport(RF.rt, RF.rf, RF.rto, "", "");
    // keep rows of the chosen people; summary reports are keyed by Emp ID in column 0 or 1
    const idCol = r.head.indexOf("Emp ID");
    if (idCol >= 0) r.rows = r.rows.filter(x => ids.has(x[idCol]));
    else if (RF.rt === "department") { const keep = new Set(rptEmps(RF.site, RF.dep, RF.typ, RF.emp).map(e => e.dept || "—")); r.rows = r.rows.filter(x => keep.has(x[0])); }
    cur = r; $("#rh").textContent = r.title + (RF.site ? " · " + (D.offices.find(o => o.id === RF.site)?.name || "") : "") + (RF.typ ? " · " + RF.typ : "");
    $("#rout").innerHTML = tableHtml(r);
  };
  ["rs", "rd", "ry"].forEach(id => $("#" + id).onchange = () => { read(); RF.emp = ""; adReports(p); });
  ["rt", "rf", "rto", "re"].forEach(id => $("#" + id).onchange = run);
  $("#run").onclick = run; run();
  const fname = () => cur.title.replace(/[^\w .-]/g, "_");
  $("#csv").onclick = () => download(fname() + ".csv", "﻿" + [cur.head, ...cur.rows].map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
  $("#xlsx").onclick = () => {
    const rows = [{ cells: [{ v: cur.title, s: 1 }] }, {}, { cells: cur.head.map(h => ({ v: h, s: 3 })) }, ...cur.rows.map(r => ({ cells: r.map(c => ({ v: c, s: 2 })) }))];
    const blob = XL.book("Report", rows, cur.head.map(h => Math.max(12, Math.min(40, String(h).length + 6))), [], 3);
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fname() + ".xlsx"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#pdf").onclick = () => print();
  $("#xlsd").onclick = () => {
    read();
    if (!RF.rf || !RF.rto || RF.rf > RF.rto) return alert("Choose a valid From and To date.");
    if (daysBetween(RF.rf, RF.rto).length > 62) return alert("Choose at most 62 days for the detailed report.");
    const list = rptEmps(RF.site, RF.dep, RF.typ, RF.emp).filter(e => RF.emp || e.status === "Active" || D.events.some(x => x.empId === e.id && x.day >= RF.rf && x.day <= RF.rto))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return alert("No employees match these filters.");
    const r = detailedReport(RF.rf, RF.rto, list), a = document.createElement("a");
    a.href = URL.createObjectURL(r.blob); a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  $("#lvnew").onclick = () => adminLeaveForm(() => adReports(p));
};
ADMIN_PAGES.reports = adReports;

/* ---------- leave: Admin creates one; e-mail to the reporting manager ---------- */
function leaveMail(l, emp) {
  const mgr = API.db.employees.find(x => x.id === emp.manager), to = mgr?.email || "";
  const lt = API.db.leaveTypes.find(x => x.code === l.type)?.name || l.type;
  const body = `Dear ${mgr?.name || "Sir/Madam"},\n\nLeave application\n\nName: ${emp.name}\nEmployee ID: ${emp.id}\nDepartment: ${emp.dept || "-"}\nLeave type: ${lt}\nFrom: ${fmtDay(l.from)}\nTo: ${fmtDay(l.to)}\nNumber of days: ${l.days}${l.half ? " (" + lvHalfName(l.half) + ")" : ""}\nReason: ${l.reason || "-"}${l.cover ? "\nDuty taken care by: " + l.cover : ""}${l.contact ? "\nMobile during leave: " + l.contact : ""}\n\nKindly approve it in CG Attendance: ${location.origin + location.pathname}#/admin/leaves\n\nRegards,\n${emp.name}`;
  return { to, subject: `Leave application – ${emp.name} – ${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""}`, body };
}
function openLeaveMail(l, emp) {
  const m = leaveMail(l, emp);
  if (!m.to) return alert("Leave saved. No reporting manager e-mail is set for this employee, so no e-mail was prepared.");
  location.href = `mailto:${m.to}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;
}
function adminLeaveForm(done) {
  const D = API.db, emps = D.employees.filter(e => e.status === "Active").sort((a, b) => a.name.localeCompare(b.name)), t = dayKey(Date.now());
  const m = modal(`<h2 style="margin-top:0">Create leave</h2>
    <label>Employee</label><select id="lfe">${emps.map(e => `<option value="${e.id}">${esc(e.name)} (${esc(e.id)})</option>`).join("")}</select>
    <label>Leave type</label><select id="lft">${D.leaveTypes.map(x => `<option value="${x.code}">${esc(x.name)}</option>`).join("")}</select>
    <label>Day</label><select id="lfh"><option value="">Full day</option><option value="1">Half day – first half</option><option value="2">Half day – second half</option></select>
    <div class="row" style="gap:8px"><div style="flex:1"><label id="lffl">From</label><input type="date" id="lff" value="${t}"></div><div style="flex:1" id="lftw"><label>To</label><input type="date" id="lfto" value="${t}"></div></div>
    <label>Reason</label><input id="lfr" maxlength="300">
    <label>Status</label><select id="lfs"><option>Approved</option><option>Pending</option></select>
    <label style="display:flex;gap:8px;align-items:center;margin-top:8px"><input type="checkbox" id="lfm" checked style="width:auto"> E-mail the reporting manager</label>
    <div class="err" id="lferr" hidden></div>
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="lfgo" style="flex:1">Save leave</button></div>`);
  m.querySelector("#lfh").onchange = () => { const h = m.querySelector("#lfh").value; m.querySelector("#lftw").hidden = !!h; m.querySelector("#lffl").textContent = h ? "Date" : "From"; };
  m.querySelector("#lfgo").onclick = () => {
    const q = s => m.querySelector(s).value, emp = D.employees.find(e => e.id === q("#lfe")), half = q("#lfh"); let from = q("#lff"), to = half ? q("#lff") : q("#lfto");
    const err = x => { const b = m.querySelector("#lferr"); b.hidden = false; b.textContent = x; };
    try {
      API.requireAdmin();
      if (!from || !to || to < from) return err("Choose a valid From and To date.");
      let sp; try { sp = half ? halfLeaveDay(emp, from) : leaveSpan(emp, from, to); } catch (x) { return err(x.message); }
      if (half) sp = { ...sp, from, to: from };
      const days = sp.days; from = sp.from; to = sp.to;   // same day count as the employee's own leave (week off between leave days = leave)
      if (D.leaves.some(l => l.empId === emp.id && lvActive(l) && !(to < l.from || from > l.to))) return err("This employee already has leave on these dates.");
      const l = { id: uid(), empId: emp.id, type: q("#lft"), from, to, days, ...(half ? { half } : {}), reason: q("#lfr").slice(0, 300), status: q("#lfs"), ts: Date.now(), by: API.me().id };
      D.leaves.push(l); LocalServer.audit(API.me().id, "leave-create", `${emp.id} ${from}..${to}`); LocalServer.save();
      m.remove(); if (m.querySelector("#lfm").checked) openLeaveMail(l, emp); done && done();
    } catch (e) { err(e.message); }
  };
}
const LEAVE_MAIL_ON = false;   // set true to offer the leave e-mail again
// employee applies for leave → offer the ready e-mail to the reporting manager
(function () {
  const _apply = API.applyLeave;
  API.applyLeave = function (x) {
    const r = _apply.apply(this, arguments), me = API.me(), l = [...API.db.leaves].reverse().find(y => y.empId === me.id);
    // 20 Dec 2026: e-mail popup after applying leave switched off (user's choice) – to be added to the leave application later
    if (LEAVE_MAIL_ON) setTimeout(() => { if (l && confirm("Leave applied. Send the leave application e-mail to your reporting manager now?")) openLeaveMail(l, me); }, 200);
    return r;
  };
})();
try { route(); } catch (e) {}
