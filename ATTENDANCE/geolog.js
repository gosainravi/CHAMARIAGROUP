/* Office exit / re-entry log (18 Dec 2026): when a live-tracked user left the office geo-fence and came back.
 * Admin record only. The user never sees it, and it has no effect on attendance (check-in / check-out stay as punched).
 * Reads the EXIT / ENTRY records that live tracking already keeps in att/<co>/attEvents. */
"use strict";

let GEO_F = null;
function geoTrips(evs) {
  // pair each "left office" with the next "back in office" of the same user and day
  const out = [], byKey = {};
  for (const e of evs) (byKey[e.empId + "|" + e.day] ||= []).push(e);
  for (const list of Object.values(byKey)) {
    list.sort((a, b) => a.ts - b.ts);
    let open = null;
    for (const e of list) {
      if (e.kind === "EXIT") { if (open) out.push({ ...open, back: null }); open = { empId: e.empId, day: e.day, left: e, back: null }; }
      else if (e.kind === "ENTRY") { if (open) { out.push({ ...open, back: e }); open = null; } else out.push({ empId: e.empId, day: e.day, left: null, back: e }); }
    }
    if (open) out.push(open);
  }
  return out.sort((a, b) => b.day.localeCompare(a.day) || ((b.left || b.back).ts - (a.left || a.back).ts));
}
function adGeoLog(p) {
  const t = dayKey(Date.now());
  GEO_F ||= { from: t, to: t, emp: "" };
  const emps = API.db.employees.slice().sort((a, b) => String(a.name).localeCompare(b.name)), nm = id => API.db.employees.find(e => e.id === id)?.name || id;
  const evs = API.db.events.filter(e => (e.kind === "EXIT" || e.kind === "ENTRY") && e.day >= GEO_F.from && e.day <= GEO_F.to && (!GEO_F.emp || e.empId === GEO_F.emp));
  const L = geoTrips(evs);
  const mins = r => r.left && r.back ? Math.round((r.back.ts - r.left.ts) / 60000) : null;
  const hm = m => m == null ? "—" : m >= 60 ? `${Math.floor(m / 60)}h ${pad(m % 60)}m` : `${m} min`;
  const note = r => !r.left ? "Left time not recorded (GPS gap / app closed)" : !r.back ? (r.day === t ? "Still outside" : "No return recorded") : "";
  const tot = L.reduce((s, r) => s + (mins(r) || 0), 0);
  p.innerHTML = `<div class="card"><h2 style="margin-top:0">Office exit / re-entry</h2>
    <p class="muted small" style="margin-top:-6px">Times a live-tracked user left the office geo-fence and came back. For Admin records only – the user does not see this, and it does not change check-in, check-out or attendance.</p>
    <div class="filters"><div><label>From</label><input type="date" id="gfr" value="${GEO_F.from}"></div><div><label>To</label><input type="date" id="gto" value="${GEO_F.to}"></div>
      <div><label>User</label><select id="gem"><option value="">All users</option>${emps.map(e => `<option value="${esc(e.id)}" ${e.id === GEO_F.emp ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></div>
      <div style="flex:0"><button class="btn ghost" id="gcsv">⬇ Excel (CSV)</button></div></div>
    <p class="muted small">${L.length} time(s) out · total outside ${hm(tot)}</p>
    ${L.length ? `<div class="scroll"><table class="tbl"><thead><tr><th>User name</th><th>ID</th><th>Date</th><th>Left office</th><th>Back in office</th><th>Time outside</th><th>Note</th></tr></thead><tbody>
    ${L.map(r => `<tr><td><b>${esc(nm(r.empId))}</b></td><td>${esc(r.empId)}</td><td>${fmtDay(r.day)}</td><td>${r.left ? tm(r.left.ts) + (r.left.dist != null ? ` <span class="muted small">${r.left.dist} m</span>` : "") : "—"}</td>
      <td>${r.back ? tm(r.back.ts) + (r.back.dist != null ? ` <span class="muted small">${r.back.dist} m</span>` : "") : "—"}</td><td>${hm(mins(r))}</td><td class="muted small">${note(r)}</td></tr>`).join("")}</tbody></table></div>`
    : `<p class="muted" style="text-align:center;padding:24px">No one left the office in this period.</p>`}</div>`;
  const re = () => { GEO_F = { from: $("#gfr").value, to: $("#gto").value, emp: $("#gem").value }; adGeoLog(p); };
  ["#gfr", "#gto", "#gem"].forEach(s => $(s).onchange = re);
  $("#gcsv").onclick = () => {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["User name", "ID", "Date", "Left office", "Back in office", "Time outside", "Note"]]
      .concat(L.map(r => [nm(r.empId), r.empId, r.day, r.left ? tm(r.left.ts) : "", r.back ? tm(r.back.ts) : "", hm(mins(r)), note(r)]));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }));
    a.download = `office-exit-reentry-${GEO_F.from}-to-${GEO_F.to}.csv`; a.click();
  };
}

/* ---------- wiring: Admin › Attendance › Office exit / re-entry (after OD / Short leave) ---------- */
{ const att = NAV.find(n => Array.isArray(n[2]) && n[2].some(x => x[0] === "reports"));
  if (att && !att[2].some(x => x[0] === "geolog")) { const i = att[2].findIndex(x => x[0] === "outduty"); att[2].splice(i >= 0 ? i + 1 : att[2].length, 0, ["geolog", "Office exit / re-entry"]); } }
Object.assign(TITLES, { geolog: "Office exit / re-entry" });
Object.assign(ADMIN_PAGES, { geolog: adGeoLog });
