/* Chamaria Group – Geo attendance: admin console layout (sidebar + dashboard + activity logs).
 * Loaded last; replaces the tab strip with a sidebar and reuses the existing admin pages. */
"use strict";

const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICONS = {
  dash: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  logs: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/>',
  att: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4M8 14h2M14 14h2M8 17h2"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5c2 .8 3 2.6 3 5.5"/>',
  sites: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  device: '<rect x="3" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h5M9.5 14v4"/><rect x="17" y="8" width="4" height="12" rx="1"/>',
  bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9Z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'
};
const NAV = [
  ["dash", "Dashboard", "dash"],
  ["logs", "Activity logs", "logs"],
  ["Attendance", "att", [["today", "Daily attendance"], ["reports", "Reports"], ["leaves", "Leaves"], ["holidays", "Holidays"]]],
  ["employees", "User management", "users"],
  ["offices", "Sites & geo-fences", "sites"],
  ["biometric", "Device management", "device"],
  ["alerts", "Alerts", "bell"]
];
const ADMIN_PAGES = {};
const TITLES = { dash: "Dashboard", logs: "Activity logs", today: "Daily attendance", reports: "Reports", leaves: "Leaves", holidays: "Holidays", employees: "User management", offices: "Sites & geo-fences", biometric: "Device management", alerts: "Alerts" };
const pageFns = () => ({ dash: adDash, logs: adLogs, today: adToday, employees: adEmployees, offices: adOffices, reports: adReports, alerts: adAlerts, biometric: adBio, leaves: adLeaves, holidays: adHolidays });

viewAdmin = function (tab) {
  if (!TITLES[tab]) tab = "dash";
  const me = API.me(), unread = API.db.notes.filter(n => !n.read).length;
  const link = (k, label, icon) => `<a href="#/admin/${k}" class="${k === tab ? "on" : ""}">${icon ? ic(ICONS[icon]) : "<span class='sub'></span>"}<span>${label}</span>${k === "alerts" && unread ? `<em>${unread}</em>` : ""}</a>`;
  document.body.classList.add("admin-mode");
  document.title = "Geo Attendance – " + coName();   // each company sees its own name (20 Dec 2026)
  app.innerHTML = `<div class="adm">
    <aside class="side">
      <div class="brand"><div class="logo">${esc(coInitials())}</div><div>${(w => `<b>${esc(w[0] || "")}</b> ${esc(w.slice(1).join(" "))}`)(coName().toUpperCase().split(/\s+/))}<small>Geo Attendance</small></div></div>
      <nav>${NAV.map(n => Array.isArray(n[2]) ? `<details ${n[2].some(x => x[0] === tab) ? "open" : ""}><summary>${ic(ICONS[n[1]])}<span>${n[0]}</span></summary>${n[2].map(([k, l]) => link(k, l)).join("")}</details>` : link(...n)).join("")}</nav>
      <div class="me">${ic(ICONS.user)}<div><b>${esc(me.name)}</b><small>${esc(roleName(me.role))}</small></div></div>
    </aside>
    <section class="main"><header class="mh"><h1>${TITLES[tab]}</h1><a class="btn ghost sm" href="#/">My attendance</a></header><div id="pane"></div></section></div>`;
  (ADMIN_PAGES[tab] || pageFns()[tab])($("#pane"));
};
addEventListener("hashchange", () => { if (!location.hash.startsWith("#/admin")) document.body.classList.remove("admin-mode"); });

/* ---------- Dashboard ---------- */
function adDash(p, day = dayKey(Date.now()), site = "") {
  const D = API.db, emps = D.employees.filter(e => !site || e.office === site);
  const active = emps.filter(e => e.status === "Active");
  const rows = dayRows(day).filter(r => r.e.status === "Active" && (!site || r.e.office === site));
  const present = rows.filter(r => r.s.firstIn), inside = rows.filter(r => r.s.status.endsWith("inside"));
  const offices = D.offices.filter(o => !site || o.id === site);
  // hourly entries / exits for the chosen day
  const ids = new Set(emps.map(e => e.id)), ins = Array(24).fill(0), outs = Array(24).fill(0);
  D.events.filter(e => e.day === day && ids.has(e.empId)).forEach(e => {
    const h = new Date(e.ts).getHours();
    if (e.kind === "IN" || e.kind === "ENTRY") ins[h]++; else if (e.kind === "OUT" || e.kind === "EXIT") outs[h]++;
  });
  const max = Math.max(4, ...ins, ...outs), top = Math.ceil(max / 2) * 2;
  const W = 960, H = 320, L = 40, B = 40, cw = (W - L - 10) / 24;
  const y = v => H - B - (v / top) * (H - B - 14);
  const grid = Array.from({ length: 5 }, (_, i) => { const v = top * i / 4; return `<line x1="${L}" x2="${W - 10}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${Math.round(v)}</text>`; }).join("");
  const hr = h => `${h % 12 || 12}${h < 12 ? "a" : "p"}`;
  const bars = ins.map((v, h) => { const x = L + h * cw; return `<g><title>${hr(h)}: ${v} entry, ${outs[h]} exit</title>
      ${v ? `<rect x="${x + cw * .14}" y="${y(v)}" width="${cw * .34}" height="${y(0) - y(v)}" rx="3" class="b-in"/>` : ""}
      ${outs[h] ? `<rect x="${x + cw * .52}" y="${y(outs[h])}" width="${cw * .34}" height="${y(0) - y(outs[h])}" rx="3" class="b-out"/>` : ""}
      <text x="${x + cw / 2}" y="${H - B + 18}" text-anchor="middle" class="${h % 2 ? "odd" : ""}">${hr(h)}</text></g>`; }).join("");
  const mv = k => { const d = new Date(day + "T12:00"); d.setDate(d.getDate() + k); return dayKey(d); };
  const card = (icon, title, big, sub, href) => `<a class="scard" href="${href}">${ic(ICONS[icon])}<div><span>${title}</span><b>${big}</b>${sub ? `<small>${sub}</small>` : ""}</div><i>→</i></a>`;
  p.innerHTML = `<div class="dash">
    <div class="chart card">
      <div class="row" style="justify-content:space-between;gap:10px">
        <h2 style="margin:0">Access analytics</h2>
        <div class="row"><span class="lg"><i class="b-in"></i>Entry</span><span class="lg"><i class="b-out"></i>Exit</span>
          <select id="site" style="width:auto"><option value="">All sites</option>${D.offices.map(o => `<option value="${o.id}" ${o.id === site ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div></div>
      <div class="row" style="margin:12px 0 4px"><button class="btn ghost sm" id="dp">‹</button><input type="date" id="dd" value="${day}" max="${dayKey(Date.now())}" style="width:auto"><button class="btn ghost sm" id="dn" ${day >= dayKey(Date.now()) ? "disabled" : ""}>›</button></div>
      <svg viewBox="0 0 ${W} ${H}" class="bars" role="img" aria-label="Entries and exits per hour">${grid}${bars}<text x="${W / 2}" y="${H - 2}" text-anchor="middle" class="ax">Time</text></svg>
      <p class="muted small" style="margin:4px 0 0">Entry = check-in or re-entering the office. Exit = check-out or leaving the office.</p>
    </div>
    <div class="cards">
      ${card("users", "Total users", emps.length, `Active users <b>${active.length}</b>`, "#/admin/employees")}
      ${card("att", "Present today", present.length, `Not checked in <b>${active.length - present.length}</b>`, "#/admin/today")}
      ${card("sites", "Inside office now", inside.length, `Checked out <b>${rows.filter(r => r.s.status === "Checked out").length}</b>`, "#/admin/today")}
      ${card("dash", "Sites (geo-fences)", offices.length, `Active <b>${offices.filter(o => o.active).length}</b>`, "#/admin/offices")}
      ${card("device", "Biometric devices", D.devices.length, "Phase 2", "#/admin/biometric")}
      ${card("bell", "Pending leaves", D.leaves.filter(l => l.status === "Pending").length, `Unread alerts <b>${D.notes.filter(n => !n.read).length}</b>`, "#/admin/leaves")}
    </div></div>`;
  $("#site").onchange = e => adDash(p, day, e.target.value);
  $("#dd").onchange = e => adDash(p, e.target.value, site);
  $("#dp").onclick = () => adDash(p, mv(-1), site); $("#dn").onclick = () => adDash(p, mv(1), site);
}

/* ---------- Activity logs ---------- */
function adLogs(p, day = dayKey(Date.now()), q = "", kind = "") {
  // 18 Dec 2026: check-in / check-out only; leaving and re-entering the office is on its own page (Office exit / re-entry)
  const D = API.db, L = { IN: ["Check-in", "ENTRY"], OUT: ["Check-out", "EXIT"] };
  const name = id => D.employees.find(e => e.id === id)?.name || id;
  const evs = dayPunches(D.events.filter(e => e.day === day && L[e.kind])).filter(e => (!kind || L[e.kind][1] === kind) && (!q || (name(e.empId) + e.empId).toLowerCase().includes(q.toLowerCase()))).sort((a, b) => b.ts - a.ts);
  const audit = D.audit.filter(a => dayKey(a.ts) === day).slice(-100).reverse();
  p.innerHTML = `<div class="card"><div class="filters" style="margin:0"><div><label>Date</label><input type="date" id="ld" value="${day}" max="${dayKey(Date.now())}"></div>
      <div><label>Employee</label><input id="lq" value="${esc(q)}" placeholder="Name or ID"></div>
      <div><label>Entry / exit</label><select id="lk"><option value="">Entry | Exit</option><option ${kind === "ENTRY" ? "selected" : ""}>ENTRY</option><option ${kind === "EXIT" ? "selected" : ""}>EXIT</option></select></div></div></div>
    <div class="card" style="padding:6px 20px">${evs.map(e => { const [what, dir] = L[e.kind]; return `<div class="acc">
      <span class="aic">${e.source === "biometric" ? "☝" : "📍"}</span>
      <div style="flex:1"><b>${esc(name(e.empId))}</b> <span class="muted small">${esc(e.empId)}</span><div class="muted small">${esc(e.source === "biometric" ? (e.device || "Biometric") : punchSrc(e))} · ${what} · ${new Date(e.ts).toLocaleTimeString("en-IN")}${e.dist != null ? ` · ${e.dist} m` : ""}${e.faceScore != null && e.kind !== "EXIT" && e.kind !== "ENTRY" ? ` · face ${e.faceEnrolled ? "registered" : "match " + e.faceScore}` : ""}
        ${e.lat != null ? ` · <a target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=19/${e.lat}/${e.lng}">location</a>` : ""}</div></div>
      <b style="color:${dir === "ENTRY" ? "var(--ok)" : "var(--bad)"}">${dir}</b></div>`; }).join("") || `<p class="muted">No entries on this day.</p>`}</div>
    <div class="card"><h2>System log</h2><div class="scroll" style="max-height:320px"><table class="tbl"><thead><tr><th>Time</th><th>By</th><th>Action</th><th>Detail</th></tr></thead><tbody>
      ${audit.map(a => `<tr><td>${new Date(a.ts).toLocaleTimeString("en-IN")}</td><td>${esc(name(a.actor))}</td><td>${esc(a.action)}</td><td>${esc(a.detail)}</td></tr>`).join("") || "<tr><td colspan=4 class=muted>Nothing logged.</td></tr>"}</tbody></table></div></div>`;
  const go = () => adLogs(p, $("#ld").value, $("#lq").value, $("#lk").value);
  $("#ld").onchange = go; $("#lk").onchange = go; $("#lq").onchange = go;
}
