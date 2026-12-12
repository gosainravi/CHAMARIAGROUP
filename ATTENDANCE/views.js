/* Weekly | Monthly view and Calendar view (Dec 2026).
 * Weekly | Monthly: one summary row per user, "View" opens the day-by-day Detailed View.
 * Calendar: every user in one month grid with coloured P / AB / WO / CH / L cells and totals. */
const CAL_COL = { P: "#cdeccf", AB: "#f6c3c0", "A:P": "#fde3b5", "P:A": "#fde3b5", WO: "#c9c8f5", CH: "#d6e4fb", "WO-P": "#cdeccf", "CH-P": "#cdeccf", L: "#eceff1", "P:L": "#dcefe0", "L:P": "#dcefe0", "A:L": "#f3d9dc", "L:A": "#f3d9dc" };
const calCode = st => st === "A" ? "AB" : st === "--" ? "-" : st;
const periodOf = (mode, ref) => {
  if (mode === "week") { const d = new Date(ref + "T12:00"); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); const f = dayKey(d); d.setDate(d.getDate() + 6); return [f, dayKey(d)]; }
  return [ref.slice(0, 7) + "-01", ref.slice(0, 7) + "-" + pad(new Date(+ref.slice(0, 4), +ref.slice(5, 7), 0).getDate())];
};
const avgClock = list => { if (!list.length) return "-"; const m = Math.round(list.reduce((s, t) => s + minOf(t), 0) / list.length); const h = Math.floor(m / 60), ap = h >= 12 ? "PM" : "AM"; return `${pad(h % 12 || 12)}:${pad(m % 60)} ${ap}`; };
const hrMin = m => m > 0 ? `${pad(Math.floor(m / 60))} hr ${pad(Math.round(m % 60))} min` : "-";

attGrid = function (p, { mode = "week", ref = dayKey(Date.now()), q = "", type = "" } = {}) {
  const [from, to] = periodOf(mode, ref), today = dayKey(Date.now());
  const days = daysBetween(from, to).filter(d => d <= today);
  const types = [...new Set(API.db.employees.map(e => e.empType).filter(Boolean))];
  const emps = API.db.employees.filter(e => (e.status === "Active" || API.db.events.some(x => x.empId === e.id && x.day >= from && x.day <= to))
    && (!q || (e.name + " " + e.id).toLowerCase().includes(q.toLowerCase())) && (!type || e.empType === type));
  const rows = emps.map(e => {
    const per = days.map(d => ({ d, x: detailedDay(e, d), r: dayRows(d).find(r => r.e.id === e.id) }));
    const ins = per.filter(o => o.r?.s.firstIn).map(o => o.r.s.firstIn), outs = per.filter(o => o.r?.s.lastOut).map(o => o.r.s.lastOut);
    return { e, per, early: per.filter(o => o.x.earlyM > 0).length, late: per.filter(o => o.x.lateM > 0).length,
      P: per.reduce((s, o) => s + o.x.P, 0), A: per.reduce((s, o) => s + o.x.A, 0), avgIn: avgClock(ins), avgOut: avgClock(outs),
      ot: per.reduce((s, o) => s + (o.r ? otMinutes(o.r) : 0), 0) };
  });
  const shiftRef = k => { const d = new Date(ref + "T12:00"); if (mode === "week") d.setDate(d.getDate() + 7 * k); else d.setMonth(d.getMonth() + k, 1); return dayKey(d); };
  const n = v => v ? (Number.isInteger(v) ? v : v.toFixed(1)) : "-";
  p.innerHTML = `<div class="filters"><div><label>Name or ID</label><input id="gq" value="${esc(q)}" placeholder="Search"></div>
    <div><label>Employee type</label><select id="gt"><option value="">All</option>${types.map(t => `<option ${t === type ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></div>
    <div><label>View</label><select id="gm"><option value="week" ${mode === "week" ? "selected" : ""}>Weekly</option><option value="month" ${mode === "month" ? "selected" : ""}>Monthly</option></select></div>
    <div style="flex:2"><label>Period</label><div class="row"><button class="btn ghost sm" id="gp">←</button><b>${rptDate(from)} – ${rptDate(to)}</b><button class="btn ghost sm" id="gn">→</button></div></div>
    <div style="flex:0"><button class="btn ghost" id="gcsv">CSV</button></div></div>
  <div class="scroll"><table class="tbl"><thead><tr><th>Name</th><th>ID</th><th>Early exits</th><th>Late entries</th><th>Present</th><th>Absent</th><th>Regularized</th><th>Avg. time in</th><th>Avg. time out</th><th>Total overtime</th><th>Employee type</th><th></th></tr></thead><tbody>
  ${rows.map((r, i) => `<tr><td><b>${esc(r.e.name)}</b>${r.e.status !== "Active" ? ' <span class="pill bad">Deactivated</span>' : ""}</td><td>${esc(r.e.id)}</td><td>${n(r.early)}</td><td>${n(r.late)}</td><td>${n(r.P)}</td><td>${n(r.A)}</td><td>-</td><td>${r.avgIn}</td><td>${r.avgOut}</td><td>${hrMin(r.ot)}</td><td>${esc(r.e.empType || "-")}</td>
    <td><button class="btn ghost sm" data-i="${i}">View ›</button></td></tr>`).join("") || `<tr><td colspan="12" class="muted">No users.</td></tr>`}</tbody></table></div>`;
  const re = o => attGrid(p, { mode: $("#gm").value, ref, q: $("#gq").value, type: $("#gt").value, ...o });
  $("#gm").onchange = () => re(); $("#gt").onchange = () => re(); $("#gq").onchange = () => re();
  $("#gp").onclick = () => re({ ref: shiftRef(-1) }); $("#gn").onclick = () => re({ ref: shiftRef(1) });
  p.querySelectorAll("[data-i]").forEach(b => b.onclick = () => detailView(rows[b.dataset.i], from, to));
  $("#gcsv").onclick = () => download(`Attendance ${from} to ${to}.csv`, "﻿" + [["Name", "ID", "Early exits", "Late entries", "Present", "Absent", "Regularized", "Avg. time in", "Avg. time out", "Total overtime", "Employee type"],
    ...rows.map(r => [r.e.name, r.e.id, r.early, r.late, r.P, r.A, 0, r.avgIn, r.avgOut, hrMin(r.ot), r.e.empType || ""])].map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
};
function detailView(row, from, to) {
  const tdC = (v, red) => `<td style="${red ? "color:#c62828;font-weight:600" : ""}">${v}</td>`;
  const stCol = s => s === "P" || s.endsWith("-P") || s === "P:L" || s === "L:P" ? "#1e7d32" : s === "WO" || s === "CH" ? "#6b6bd6" : s === "--" ? "#9aa0a6" : "#c62828";
  const m = modal(`<div class="row" style="justify-content:space-between"><h2 style="margin:0">Detailed View</h2><button class="btn ghost sm" data-close>✕</button></div>
    <p class="muted">User – ${esc(row.e.name)} · ${rptDate(from)} – ${rptDate(to)}</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Date</th><th>First entry</th><th>Last exit</th><th>Shift</th><th>Hours in</th><th>Hours out</th><th>Overtime</th><th>Status</th><th>Remark</th><th></th></tr></thead><tbody>
    ${row.per.map(({ d, x, r }) => { const sh = shiftFor(row.e, d), rem = !r?.s.firstIn ? "-" : !r.s.lastOut && d !== dayKey(Date.now()) ? "Not Checked-out" : x.status === "A:P" || x.status === "P:A" ? "Hours not met" : "-";
      return `<tr><td>${rptDate(d)}</td>${tdC(x.inT === "--" ? "-" : x.inT, x.lateM > 0)}${tdC(x.outT === "--" ? "-" : x.outT, x.earlyM > 0)}<td>${sh === "OFF" ? "Week off" : esc(sh?.name || "-")}</td>
        <td>${x.mins ? hrMin(x.mins) : "-"}</td><td>${r?.s.outDuty ? hrMin(r.s.outDuty / 60000) : "-"}</td><td>${r && otMinutes(r) ? hrMin(otMinutes(r)) : "-"}</td>
        <td><b style="color:${stCol(x.status)}">${x.status === "--" ? "-" : calCode(x.status)}</b></td><td style="color:${rem === "-" ? "" : "#c62828"}">${rem}</td><td style="position:relative"><button class="btn ghost sm" data-dm="${d}" title="Actions">⋮</button></td></tr>`; }).join("")}</tbody></table></div>`);
  m.querySelector(".card, div")?.style.setProperty("max-width", "1100px");
  // ⋮ on each day: Regularize Attendance / Mark Leave / View Report
  m.querySelectorAll("[data-dm]").forEach(btn => btn.onclick = ev => {
    ev.stopPropagation(); m.querySelector(".dmenu")?.remove(); const d = btn.dataset.dm;
    btn.parentElement.insertAdjacentHTML("beforeend", `<div class="dmenu card" style="position:absolute;right:40px;top:0;z-index:5;padding:6px;min-width:190px;margin:0">
      ${[["reg", "Regularize Attendance"], ["leave", "Mark Leave"], ["view", "View Report"]].map(([k, l]) => `<button class="btn ghost sm" data-k="${k}" style="display:block;width:100%;text-align:left;margin:2px 0">${l}</button>`).join("")}</div>`);
    btn.parentElement.querySelectorAll(".dmenu [data-k]").forEach(b => b.onclick = () => {
      m.querySelector(".dmenu")?.remove();
      if (b.dataset.k === "reg") adminRegForm(row.e, d, () => { m.remove(); route(); });
      else if (b.dataset.k === "leave") markLeaveForm(row.e, d, () => { m.remove(); route(); });
      else { const r = dayRows(d).find(x => x.e.id === row.e.id); if (r) showDetail(r); }
    });
  });
  m.addEventListener("click", () => m.querySelector(".dmenu")?.remove());
}

attCal = function (p, { month = dayKey(Date.now()).slice(0, 7), q = "" } = {}) {
  const n = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate(), days = Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`), today = dayKey(Date.now());
  const emps = API.db.employees.filter(e => e.status === "Active" && (!q || (e.name + " " + e.id).toLowerCase().includes(q.toLowerCase())));
  const mv = k => { const d = new Date(month + "-01T12:00"); d.setMonth(d.getMonth() + k); return dayKey(d).slice(0, 7); };
  const rows = emps.map(e => { const t = { P: 0, AB: 0, H: 0, WO: 0, L: 0, R: 0 };
    const cells = days.map(d => { if (d > today) return "-"; const x = detailedDay(e, d), c = calCode(x.status);
      t.P += x.P; t.AB += x.A; t.L += x.L; if (c === "WO") t.WO++; if (c === "CH") t.H++; return c; });
    return { e, cells, t }; });
  const legend = [["P", "Present (P)"], ["AB", "Absent (AB)"], ["A:P", "Half day (A:P / P:A)"], ["CH", "Holiday (CH)"], ["WO", "Week off (WO)"], ["L", "Leave (L)"], ["P:L", "Half-day leave (P:L / L:P)"]];
  const fmtN = v => Number.isInteger(v) ? v : v.toFixed(1);
  p.innerHTML = `<div class="card" style="margin-bottom:12px"><b>Legends</b><div class="row" style="gap:16px;flex-wrap:wrap;margin-top:8px">${legend.map(([k, l]) => `<span><i style="display:inline-block;width:12px;height:12px;border-radius:3px;background:${CAL_COL[k]};vertical-align:middle"></i> ${l}</span>`).join("")}</div></div>
  <div class="filters"><div><label>Name</label><input id="cq" value="${esc(q)}" placeholder="Search"></div>
    <div style="flex:2"><label>Month</label><div class="row"><button class="btn ghost sm" id="cp">←</button><b>${new Date(month + "-01T12:00").toLocaleDateString("en-IN", { month: "long", year: "numeric" }).toUpperCase()}</b><button class="btn ghost sm" id="cn">→</button></div></div>
    <div style="flex:0"><button class="btn ghost" id="ccsv">CSV</button></div></div>
  <div class="scroll"><table class="tbl" style="font-size:12px"><thead><tr><th>Users</th>${days.map(d => `<th style="text-align:center;padding:4px">${+d.slice(8)}<br><small>${new Date(d + "T12:00").toLocaleDateString("en-IN", { weekday: "short" })}</small></th>`).join("")}
    ${["P", "AB", "H", "WO", "L", "R"].map(k => `<th style="text-align:center;background:${CAL_COL[k === "H" ? "CH" : k] || "#eee"}">${k}</th>`).join("")}</tr></thead><tbody>
  ${rows.map(r => `<tr><td><b>${esc(r.e.name)}</b></td>${r.cells.map(c => `<td style="text-align:center;padding:4px;background:${CAL_COL[c] || ""}">${c}</td>`).join("")}${["P", "AB", "H", "WO", "L", "R"].map(k => `<td style="text-align:center"><b>${fmtN(r.t[k])}</b></td>`).join("")}</tr>`).join("") || `<tr><td colspan="40" class="muted">No users.</td></tr>`}</tbody></table></div>`;
  const re = o => attCal(p, { month, q: $("#cq").value, ...o });
  $("#cq").onchange = () => re(); $("#cp").onclick = () => re({ month: mv(-1) }); $("#cn").onclick = () => re({ month: mv(1) });
  $("#ccsv").onclick = () => download(`Calendar ${month}.csv`, "﻿" + [["User", ...days.map(d => +d.slice(8)), "P", "AB", "H", "WO", "L", "R"], ...rows.map(r => [r.e.name, ...r.cells, ...["P", "AB", "H", "WO", "L", "R"].map(k => r.t[k])])].map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
};
