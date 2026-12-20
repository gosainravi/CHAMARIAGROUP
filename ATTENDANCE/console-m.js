/* My Console: one mobile-friendly home with Admin | Manager | User tabs, each showing only that role's pages.
   Manager pages are limited to the people who report to the signed-in manager. Bottom bar on phones. */
document.head.insertAdjacentHTML("beforeend", `<style>
.mc-prof{display:flex;gap:12px;align-items:center}.mc-prof .av{width:56px;height:56px;border-radius:50%;background:#fde2e4;display:grid;place-items:center;font-weight:700;color:var(--red-d);overflow:hidden}
.mc-prof .av img{width:100%;height:100%;object-fit:cover}.mc-tabs{display:flex;border-bottom:1px solid #e5e7eb}.mc-tabs a{flex:1;text-align:center;padding:10px 4px;color:#6b7280;text-decoration:none;font-weight:600}
.mc-tabs a.on{color:var(--red-d);border-bottom:3px solid var(--red-d)}.mc-list a{display:flex;align-items:center;gap:12px;padding:14px 6px;border-bottom:1px solid #f1f1f1;color:inherit;text-decoration:none}
.mc-list a:last-child{border:0}.mc-list .ic{width:34px;height:34px;border-radius:50%;background:#f3f4f6;display:grid;place-items:center}.mc-list .go{margin-left:auto;color:#9ca3af}
.mc-crumb{font-size:12px;color:#6b7280}.mc-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.mc-stats div{border:1px solid #e5e7eb;border-radius:12px;padding:10px;text-align:center}
.mc-stats b{display:block;font-size:26px}.mc-row{display:flex;align-items:center;gap:10px;padding:10px 4px;border-bottom:1px solid #f1f1f1}.mc-row .nm{flex:1;min-width:0}
.mc-row .nm small{display:block;color:#6b7280}.mc-bar{display:none}
@media (max-width:760px){body.mc-on{padding-bottom:64px}.mc-bar{display:flex;position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #e5e7eb;z-index:50}
.mc-bar{padding-bottom:env(safe-area-inset-bottom)}.mc-bar a{flex:1;min-width:0;white-space:nowrap;text-align:center;padding:8px 0 10px;font-size:12px;color:#6b7280;text-decoration:none}.mc-bar a b{display:block;font-size:20px;line-height:1.2}.mc-bar a.on{color:var(--red-d)}}
</style>`);

const mcTeam = me => API.db.employees.filter(e => e.manager === me.id && e.id !== me.id);
const mcRoles = me => [isAdminRole(me.role) && "admin", (isAdminRole(me.role) || mcTeam(me).length) && "manager", "user"].filter(Boolean);
const mcRoleLabel = me => mcRoles(me).map(r => ({ admin: "Admin", manager: "Manager", user: "User" })[r]).join(" / ");
const mcStatus = e => e.status && e.status !== "Active" ? ["Deactivated", "#dc2626"] : e.device ? ["Active", "#16a34a"] : ["Pending sign-up", "#d97706"];
const mcAvatar = e => { const ph = API.db.events.filter(x => x.empId === e.id && x.photo).sort((a, b) => b.ts - a.ts)[0]?.photo; return ph ? `<img src="${ph}" alt="">` : esc((e.name || "?").split(/\s+/).map(w => w[0]).slice(0, 2).join("").toUpperCase()); };
const mcHead = (crumb, title) => `<div class="mc-crumb">${crumb} ›</div><h1 style="margin:0 0 12px">${title}</h1>`;
let MC_ROLE = null;
// 19 Dec 2026: pending OD / STL / FGTP count on the Admin console, so approvals are not missed on the phone
const mcBadge = h => { if (h !== "#/admin/outduty") return ""; const n = (API.db.outduty || []).filter(o => o.status === "Pending").length + (typeof odLeavePend === "function" && API.me() ? odLeavePend(API.me()).length : 0);   // 20 Dec 2026: + leave waiting for approval
  return n ? `<span style="margin-left:auto;background:#E2382B;color:#fff;border-radius:999px;padding:2px 9px;font-size:12px;font-weight:800">${n} pending</span>` : ""; };

const MC_MENU = {
  admin: [["▦", "Dashboard", "#/admin/dash"], ["⟲", "Access history", "#/admin/logs"], ["👥", "User management", "#/admin/employees"], ["🗓", "Attendance management", "#/admin/today"],
    ["✉", "Leave management", "#/admin/leaves"], ["✎", "Regularisation", "#/admin/regs"], ["🚗", "OD / STL / FGTP / Leave approvals", "#/admin/outduty"], ["📊", "Reports", "#/admin/reports"], ["📱", "Device management", "#/admin/biometric"]],
  manager: [["▦", "Dashboard", "#/mc/dash"], ["⟲", "Access history", "#/mc/hist"], ["👥", "User management", "#/mc/users"], ["🗓", "Attendance management", "#/mc/att"], ["✉", "Leave management", "#/mc/leaves"]],
  user: [["📍", "Check in / Check out", "#/"], ["⟲", "Access history", "#/hist"], ["🗓", "My attendance", "#/att"], ["✉", "My leaves", "#/leaves"], ["🚗", "OD / STL / FGTP", "#/outduty"], ["🎉", "My holidays", "#/holidays"], ["👤", "My profile", "#/profile"]]
};

function viewConsole() {
  const me = API.me(), roles = mcRoles(me);
  if (!roles.includes(MC_ROLE)) MC_ROLE = roles[0];
  app.innerHTML = `<div class="narrow"><h1 style="margin:4px 0 12px">My console</h1>
    <div class="card mc-prof"><div class="av">${mcAvatar(me)}</div><div><div class="mc-crumb">${esc(API.db.settings.company || "Chamaria Group")}</div><b style="font-size:18px">${esc(me.name)}</b><div class="muted small">${mcRoleLabel(me)}</div></div></div>
    <div class="card" style="padding:0">${roles.length > 1 ? `<nav class="mc-tabs">${roles.map(r => `<a href="javascript:void 0" data-r="${r}" class="${r === MC_ROLE ? "on" : ""}">${{ admin: "Admin", manager: "Manager", user: "User" }[r]}</a>`).join("")}</nav>` : ""}
      <div class="mc-list" style="padding:0 12px">${MC_MENU[MC_ROLE].map(([i, l, h]) => `<a href="${h}"><span class="ic">${i}</span><span>${l}</span>${mcBadge(h)}<span class="go">›</span></a>`).join("")}</div></div></div>`;
  app.querySelectorAll("[data-r]").forEach(a => a.onclick = () => { MC_ROLE = a.dataset.r; viewConsole(); });
}

/* ---------- Manager console (team only; admins see everyone) ---------- */
const mcScope = me => isAdminRole(me.role) && !mcTeam(me).length ? API.db.employees : mcTeam(me);
function viewMc(page) {
  const me = API.me(); if (!mcRoles(me).includes("manager")) { location.hash = "#/console"; return; }
  const T = mcScope(me), ids = new Set(T.map(e => e.id)), today = dayKey(Date.now()), back = `<a href="#/console" class="btn ghost sm" style="margin-bottom:10px">‹ My console</a>`;
  const wrap = h => { app.innerHTML = `<div class="narrow">${back}${h}</div>`; };
  if (page === "dash") {
    const shifts = API.db.shifts || [];
    const draw = (sid, day) => {
      const rows = dayRows(day).filter(r => ids.has(r.e.id) && r.e.status === "Active" && (!sid || (r.shift && r.shift.id === sid)));
      let on = 0, late = 0, out = 0;
      rows.forEach(r => { if (API.dayStatus(r.e, day) === "Leave") return out++; if (!r.s.firstIn) return out++; const sh = r.shift && r.shift !== "OFF" ? r.shift : null; if (sh && minOf(r.s.firstIn) > toMin(sh.start) + graceOf(sh)) late++; else on++; });
      const sh = shifts.find(s => s.id === sid);
      $("#mcd").innerHTML = `${sh ? `<p class="muted small" style="text-align:center">${sh.start} – ${sh.end}</p>` : ""}<div class="card" style="display:flex;justify-content:space-between;align-items:center"><span>Total employees</span><b style="font-size:26px">${rows.length}</b></div>
        <div class="mc-stats"><div><span class="muted small">On time</span><b style="color:#16a34a">${on}</b></div><div><span class="muted small">Late</span><b style="color:#d97706">${late}</b></div><div><span class="muted small">Not in</span><b style="color:#dc2626">${out}</b></div></div>
        <div class="card" style="margin-top:10px">${rows.map(r => `<div class="mc-row"><div class="nm"><b>${esc(r.e.name)}</b><small>${r.s.firstIn ? "In " + tm(r.s.firstIn) + (r.s.lastOut ? " · Out " + tm(r.s.lastOut) : "") : esc(API.dayStatus(r.e, day) || "Not in")}</small></div></div>`).join("") || '<p class="muted">Nobody in this view.</p>'}</div>`;
    };
    wrap(`${mcHead("Manager console", "Dashboard")}<div class="mc-stats" style="grid-template-columns:1fr 1fr;margin-bottom:10px"><div><span class="muted small">Total users</span><b>${T.length}</b></div><div><span class="muted small">Sites</span><b>${new Set(T.map(e => e.office)).size}</b></div></div>
      <label>Shift</label><select id="mcs"><option value="">All shifts</option>${shifts.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</select>
      <label>Day</label><input type="date" id="mcday" value="${today}" max="${today}"><div id="mcd" style="margin-top:10px"></div>`);
    const go = () => draw($("#mcs").value, $("#mcday").value || today); $("#mcs").onchange = go; $("#mcday").onchange = go; go();
  }
  if (page === "hist") {
    const ev = dayPunches(API.db.events.filter(x => ids.has(x.empId) && (x.kind === "IN" || x.kind === "OUT"))).sort((a, b) => b.ts - a.ts).slice(0, 300);
    const name = id => API.db.employees.find(e => e.id === id)?.name || id;
    wrap(`${mcHead("Manager console", "Access history")}<input id="mcq" placeholder="Search name"><div class="card" id="mch" style="margin-top:10px"></div>`);
    const draw = q => { $("#mch").innerHTML = ev.filter(x => !q || name(x.empId).toLowerCase().includes(q)).map(x => `<div class="mc-row"><div class="nm"><b>${esc(name(x.empId))}</b><small>${esc(API.db.offices.find(o => o.id === x.office)?.name || (x.lat ? "GPS access" : ""))} · ${new Date(x.ts).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} ${tm(x.ts)}</small></div><b style="color:${x.kind === "IN" ? "#16a34a" : "#dc2626"}">${x.kind === "IN" ? "ENTRY" : "EXIT"}</b></div>`).join("") || '<p class="muted">No records.</p>'; };
    draw(""); $("#mcq").oninput = e => draw(e.target.value.toLowerCase());
  }
  if (page === "users") {
    wrap(`${mcHead("Manager console", "User management")}<input id="mcq" placeholder="Search"><div class="card" id="mcu" style="margin-top:10px"></div>`);
    const draw = q => { $("#mcu").innerHTML = T.filter(e => !q || (e.name + e.id).toLowerCase().includes(q)).map(e => { const [st, c] = mcStatus(e); return `<div class="mc-row"><div class="av" style="width:40px;height:40px;border-radius:50%;background:#fde2e4;display:grid;place-items:center;overflow:hidden;font-weight:700">${mcAvatar(e)}</div><div class="nm"><b>${esc(e.name)}</b><small>${esc(e.designation || e.dept || e.id)}</small></div><span class="small" style="color:${c};font-weight:600">${st}</span></div>`; }).join("") || '<p class="muted">No team members.</p>'; };
    draw(""); $("#mcq").oninput = e => draw(e.target.value.toLowerCase());
  }
  if (page === "att") {
    wrap(`${mcHead("Manager console", "Attendance management")}<input id="mcq" placeholder="Search"><div class="card" id="mca" style="margin-top:10px"></div>`);
    const rows = dayRows(today).filter(r => ids.has(r.e.id));
    const draw = q => { $("#mca").innerHTML = rows.filter(r => !q || r.e.name.toLowerCase().includes(q)).map(r => `<a href="javascript:void 0" class="mc-row" data-e="${r.e.id}" style="color:inherit;text-decoration:none"><div class="nm"><b>${esc(r.e.name)}</b><small>Today: ${esc(API.dayStatus(r.e, today) || (r.s.firstIn ? "Present" : "Not in"))}${r.s.firstIn ? " · In " + tm(r.s.firstIn) : ""}</small></div><span class="muted">›</span></a>`).join("") || '<p class="muted">No team members.</p>';
      $("#mca").querySelectorAll("[data-e]").forEach(a => a.onclick = () => { const r = rows.find(x => x.e.id === a.dataset.e); detailView(r, today.slice(0, 8) + "01", today); }); };
    draw(""); $("#mcq").oninput = e => draw(e.target.value.toLowerCase());
  }
  if (page === "leaves") {
    const L = API.db.leaves.filter(l => ids.has(l.empId)).sort((a, b) => (a.status === "Pending" ? 0 : 1) - (b.status === "Pending" ? 0 : 1) || b.ts - a.ts);
    const name = id => API.db.employees.find(e => e.id === id)?.name || id;
    wrap(`${mcHead("Manager console", "Leave management")}<div class="card">${L.map(l => `<div class="mc-row"><div class="nm"><b>${esc(name(l.empId))} · ${l.type} · ${l.days} day(s)</b><small>${l.from}${l.to !== l.from ? " to " + l.to : ""}${l.reason ? " · " + esc(l.reason) : ""}${lvExtra(l) ? " · " + esc(lvExtra(l)) : ""}</small></div>
      ${l.status === "Pending" ? `<button class="btn sm" data-a="Approved" data-id="${l.id}">Approve</button><button class="btn ghost sm" data-a="Rejected" data-id="${l.id}">Reject</button>${wdButtons(l)}` : `${wdButtons(l)}<span class="pill ${l.status === "Approved" ? "ok" : "grey"}">${l.status}</span>`}</div>`).join("") || '<p class="muted">No leave requests from your team.</p>'}</div>`);
    app.querySelectorAll("[data-a]").forEach(b => b.onclick = () => { try { API.setLeave(b.dataset.id, b.dataset.a); } catch (e) { return alert(e.message); } viewMc("leaves"); });
    app.querySelectorAll("[data-w]").forEach(b => b.onclick = e => wdClick(e, () => viewMc("leaves")));
  }
}

/* ---------- routing + bottom bar ---------- */
(function () {
  const base = route;
  route = function () {
    const h = location.hash || "#/", me = API.me();
    document.body.classList.toggle("mc-on", !!me);
    let bar = $(".mc-bar");
    if (me && !bar) { document.body.insertAdjacentHTML("beforeend", `<nav class="mc-bar"></nav>`); bar = $(".mc-bar"); }
    if (bar) { bar.hidden = !me; if (me) { const on = k => (k === "c" ? /^#\/(console|mc|admin)/.test(h) : k === "p" ? h === "#/profile" : k === "o" ? h === "#/outduty" : !/^#\/(console|mc|admin|profile|outduty)/.test(h)) ? "on" : "";
      bar.innerHTML = `<a href="#/" class="${on("h")}"><b>📍</b>Check in</a><a href="#/console" class="${on("c")}"><b>☰</b>Consoles</a><a href="#/outduty" class="${on("o")}"><b>🚗</b>OD/STL/Leave</a><a href="#/profile" class="${on("p")}"><b>👤</b>Profile</a>${typeof appIconLink === "function" ? appIconLink() : ""}`; } }
    if (me && h === "#/console") { cleanup.forEach(f => f()); cleanup = []; ensureGeo(); return viewConsole(); }
    if (me && h.startsWith("#/mc/")) { cleanup.forEach(f => f()); cleanup = []; ensureGeo(); return viewMc(h.split("/")[2] || "dash"); }
    return base();
  };
  removeEventListener("hashchange", base); addEventListener("hashchange", route);
  if (!EMP_TABS.some(t => t[0] === "console")) EMP_TABS.push(["console", "My console"]);
  if (API.me()) route();
})();
