/* Chamaria Group – Geo attendance: Access Management.
   Access history, Access points, Door schedules, Card management, Analytics (headcount & footfall), Access groups, Access time logs.
   Access points: every site has a "GPS geo-fence" point; biometric machines / doors can be added as more points.
   Door schedules limit when a point accepts punches. Access groups give their members the sites of the group's points. */
"use strict";

/* ---------- data ---------- */
(function initAccess() {
  const D = API.db; let ch = false;
  if (!D.doorSchedules) { D.doorSchedules = [{ id: "DS1", name: "Default Door Schedule", days: [1, 2, 3, 4, 5, 6], from: "07:00", to: "21:00" }]; ch = true; }
  if (!D.accessPoints) { D.accessPoints = []; ch = true; }
  if (!D.cards) { D.cards = []; ch = true; }
  if (!D.accessGroups) { D.accessGroups = []; ch = true; }
  D.offices.forEach(o => { if (!D.accessPoints.some(p => p.type === "gps" && p.site === o.id)) { D.accessPoints.push({ id: "AP-" + o.id, name: o.name + " – GPS geo-fence", type: "gps", site: o.id, isDefault: true, sensor: false, sharing: "Unshared", schedule: "" }); ch = true; } });
  if (ch) LocalServer.save();
})();
const AP_TYPES = [["gps", "GPS geo-fence (mobile)"], ["clockin", "Clock-in (biometric machine)"], ["door", "Door"], ["ble", "Bluetooth reader"]];
const apName = id => API.db.accessPoints.find(p => p.id === id)?.name || "";
const siteName = id => API.db.offices.find(o => o.id === id)?.name || id || "";
window.groupSitesOf = e => (API.db.accessGroups || []).filter(g => (g.members || []).includes(e?.id)).flatMap(g => (g.points || []).map(pid => API.db.accessPoints.find(p => p.id === pid)?.site)).filter(Boolean);
const doorOf = ev => ev.source === "biometric" ? (ev.device || "Biometric machine") : (API.db.accessPoints.find(p => p.type === "gps" && p.site === ev.office)?.name || siteName(ev.office) + " – GPS");
const inSchedule = (s, ts) => { const d = new Date(ts), t = `${pad(d.getHours())}:${pad(d.getMinutes())}`; return s.days.includes(d.getDay()) && t >= s.from && t <= s.to; };
const csvOf = rows => "﻿" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
const live = (fn, ms = 30000) => { const t = setInterval(fn, ms); cleanup.push(() => clearInterval(t)); };

/* door schedule enforcement for phone punches */
const _punchA = API.punch;
API.punch = function (type, o) {
  const me = API.me(), off = me && API.officeOf(me);
  const ap = off && API.db.accessPoints.find(p => p.type === "gps" && p.site === off.id);
  const s = ap?.schedule && API.db.doorSchedules.find(x => x.id === ap.schedule);
  if (s && !inSchedule(s, Date.now())) throw new Error(`${ap.name} accepts attendance only ${s.from}–${s.to} on ${s.days.map(d => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]).join(", ")} (${s.name}).`);
  return _punchA.call(API, type, o);
};

/* ---------- 1. Access history ---------- */
const AH = { site: "", f: {} };
function accessRows() {
  const D = API.db, emp = id => D.employees.find(e => e.id === id) || {};
  const ok = D.events.filter(e => ["IN", "OUT", "ENTRY", "EXIT"].includes(e.kind)).map(e => ({ ts: e.ts, empId: e.empId, name: emp(e.empId).name || e.empId, access: "Authorised Access", event: e.source === "biometric" ? (e.method || "Biometric") : "Mobile GPS", dir: e.kind === "IN" || e.kind === "ENTRY" ? "Entry" : "Exit", door: doorOf(e), site: e.office, photo: e.photo, type: emp(e.empId).empType || "" }));
  // a repeat tap within a minute is just a double tap, not an access attempt: not listed
  const bad = D.audit.filter(a => (/^punch-/.test(a.action) && /^rejected/.test(a.detail || "") && !/Duplicate punch/i.test(a.detail || "")) || a.action === "face-mismatch" || a.action === "login-blocked").map(a => ({ ts: a.ts, empId: a.actor, name: emp(a.actor).name || a.actor, access: "Unauthorised Access", event: a.action === "login-blocked" ? "Other phone" : a.action === "face-mismatch" ? "Face mismatch" : String(a.detail).replace(/^rejected:\s*/, "").slice(0, 60), dir: /OUT/.test(a.action) ? "Exit" : "Entry", door: siteName(emp(a.actor).office) + " – GPS", site: emp(a.actor).office, type: emp(a.actor).empType || "" }));
  return ok.concat(bad).sort((a, b) => b.ts - a.ts);
}
function adAccessHistory(p) {
  const cols = [["name", "Name"], ["date", "Date"], ["empId", "ID"], ["access", "Access type"], ["event", "Event type"], ["dir", "Direction"], ["door", "Door"], ["photo", "Photos"], ["type", "Employee type"]];
  p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="row"><select id="ahs" style="width:auto"><option value="">All sites</option>${API.db.offices.map(o => `<option value="${o.id}" ${o.id === AH.site ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select><span class="pill ok">● Live</span></div><button class="btn ghost sm" id="ahref" title="Reload the latest entries">⟳ Refresh</button> <button class="btn ghost sm" id="ahcsv">Download</button></div>
    <div class="card scroll"><table class="tbl utbl"><thead><tr>${cols.map(c => `<th>${c[1]}</th>`).join("")}</tr><tr class="flt">${cols.map(([k, l]) => k === "photo" ? "<th></th>" : `<th><input data-f="${k}" placeholder="${l}" value="${esc(AH.f[k] || "")}"></th>`).join("")}</tr></thead><tbody id="ahb"></tbody></table><p class="muted small" id="ahn"></p></div>`;
  const list = () => accessRows().map(r => ({ ...r, date: new Date(r.ts).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "medium" }) }))
    .filter(r => (!AH.site || r.site === AH.site) && cols.every(([k]) => !AH.f[k] || String(r[k] || "").toLowerCase().includes(AH.f[k].toLowerCase())));
  const draw = () => {
    const L = list();
    $("#ahb").innerHTML = L.slice(0, 500).map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${esc(r.date)}</td><td>${esc(r.empId)}</td><td><span class="pill ${r.access[0] === "A" ? "ok" : "bad"}">${r.access}</span></td><td>${esc(r.event)}</td><td>• ${r.dir}</td><td>${esc(r.door)}</td><td>${r.photo ? `<img src="${r.photo}" alt="" style="width:34px;height:34px;border-radius:50%;object-fit:cover">` : "-"}</td><td>${esc(r.type) || "-"}</td></tr>`).join("") || `<tr><td colspan="9" class="muted">No access records.</td></tr>`;
    $("#ahn").textContent = `${L.length} records${L.length > 500 ? " (showing latest 500; use Download for all)" : ""}`;
  };
  draw(); live(() => document.activeElement?.dataset?.f || draw());
  $("#ahs").onchange = e => { AH.site = e.target.value; draw(); };
  p.querySelectorAll("[data-f]").forEach(i => i.oninput = () => { AH.f[i.dataset.f] = i.value; draw(); });
  $("#ahref").onclick = () => { const b = $("#ahref"); b.disabled = true; b.textContent = "Refreshing…"; setTimeout(() => adAccessHistory(p), 400); };
  $("#ahcsv").onclick = () => download(`Access history ${dayKey(Date.now())}.csv`, csvOf([cols.filter(c => c[0] !== "photo").map(c => c[1]), ...list().map(r => cols.filter(c => c[0] !== "photo").map(([k]) => r[k]))]), "text/csv");
}

/* ---------- 2. Access points ---------- */
function adAccessPoints(p) {
  const D = API.db;
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Access points (${D.accessPoints.length})</h2><button class="btn red sm" id="apadd">Add access point</button></div>
    <p class="muted small">Every site has a GPS geo-fence point for phone attendance. Add a point for each biometric machine, door or Bluetooth reader.</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Access point</th><th>Type</th><th>Site</th><th>Default door</th><th>Door sensor</th><th>Sharing</th><th>Door schedule</th><th></th></tr></thead><tbody>
    ${D.accessPoints.map((a, i) => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(AP_TYPES.find(t => t[0] === a.type)?.[1] || a.type)}</td><td>${esc(siteName(a.site))}</td><td>${a.isDefault ? "true" : "false"}</td><td>${a.sensor ? "Yes" : "-"}</td><td>${esc(a.sharing || "Unshared")}</td><td>${esc(D.doorSchedules.find(s => s.id === a.schedule)?.name || "-")}</td><td><button class="btn ghost sm" data-i="${i}">Edit</button></td></tr>`).join("")}</tbody></table></div></div>`;
  $("#apadd").onclick = () => apForm({ type: "clockin", site: D.offices[0]?.id, sharing: "Unshared" }, true);
  p.querySelector("tbody").onclick = e => { const b = e.target.closest("[data-i]"); if (b) apForm({ ...D.accessPoints[b.dataset.i] }, false); };
}
function apForm(a, isNew) {
  const D = API.db;
  const m = modal(`<h2>${isNew ? "Add" : "Edit"} access point</h2><form id="apf"><div class="grid2">
    <div><label>Name</label><input name="name" value="${esc(a.name || "")}" required placeholder="e.g. Plant gate – face machine"></div>
    <div><label>Type</label><select name="type">${AP_TYPES.map(([k, l]) => `<option value="${k}" ${k === a.type ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div><label>Site</label><select name="site">${D.offices.map(o => `<option value="${o.id}" ${o.id === a.site ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select></div>
    <div><label>Door schedule</label><select name="schedule"><option value="">None (always open)</option>${D.doorSchedules.map(s => `<option value="${s.id}" ${s.id === a.schedule ? "selected" : ""}>${esc(s.name)}</option>`).join("")}</select></div>
    <div><label>Sharing</label><select name="sharing">${["Unshared", "Shared"].map(x => `<option ${x === a.sharing ? "selected" : ""}>${x}</option>`).join("")}</select></div>
    <div><label class="rad" style="margin-top:28px"><input type="checkbox" name="isDefault" ${a.isDefault ? "checked" : ""}> Default door of the site</label> <label class="rad"><input type="checkbox" name="sensor" ${a.sensor ? "checked" : ""}> Door sensor</label></div></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button>${isNew ? "" : `<button type="button" class="btn ghost" id="apdel">Delete</button>`}<button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#apf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin();
    const d = Object.fromEntries(new FormData(e.target)); d.isDefault = !!d.isDefault; d.sensor = !!d.sensor;
    if (isNew) { d.id = "AP" + uid().slice(-6).toUpperCase(); D.accessPoints.push(d); } else Object.assign(D.accessPoints.find(x => x.id === a.id), d);
    LocalServer.audit(API.me().id, "access-point-save", d.name); LocalServer.save(); m.remove(); route();
  };
  $("#apdel", m)?.addEventListener("click", () => {
    if (a.type === "gps" && D.accessPoints.filter(x => x.type === "gps" && x.site === a.site).length < 2) return alert("Each site keeps its GPS geo-fence point. Remove the site in Sites & geo-fences instead.");
    if (!confirm("Delete this access point?")) return;
    D.accessPoints = D.accessPoints.filter(x => x.id !== a.id); D.accessGroups.forEach(g => g.points = (g.points || []).filter(x => x !== a.id)); LocalServer.save(); m.remove(); route();
  });
}

/* ---------- 3. Door schedules ---------- */
const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
function adDoorSchedules(p) {
  const D = API.db, used = id => D.accessPoints.filter(a => a.schedule === id);
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Door schedules</h2><button class="btn red sm" id="dsadd">Create door schedule</button></div>
    <p class="muted small">An access point with a schedule accepts punches only on these days and times. Outside it, phone check-in is refused.</p>
    <table class="tbl"><thead><tr><th>Door schedule name</th><th>Days</th><th>Time</th><th>Doors assigned</th><th>Actions</th></tr></thead><tbody>
    ${D.doorSchedules.map((s, i) => `<tr><td><b>${esc(s.name)}</b></td><td>${s.days.map(d => WD[d]).join(", ")}</td><td>${s.from} – ${s.to}</td><td>${used(s.id).length}</td><td><button class="btn ghost sm" data-v="${i}">View doors</button> <button class="btn ghost sm" data-i="${i}">Edit</button></td></tr>`).join("")}</tbody></table></div>`;
  $("#dsadd").onclick = () => dsForm({ name: "", days: [1, 2, 3, 4, 5, 6], from: "08:00", to: "20:00" }, true);
  p.querySelector("tbody").onclick = e => {
    const v = e.target.closest("[data-v]"), b = e.target.closest("[data-i]");
    if (v) { const s = D.doorSchedules[v.dataset.v]; modal(`<h2>${esc(s.name)}</h2><ul>${used(s.id).map(a => `<li>${esc(a.name)} <small class="muted">(${esc(siteName(a.site))})</small></li>`).join("") || "<li class='muted'>No doors use this schedule. Pick it in Access points → Edit.</li>"}</ul><button class="btn ghost" data-close>Close</button>`); }
    if (b) dsForm({ ...D.doorSchedules[b.dataset.i] }, false);
  };
}
function dsForm(s, isNew) {
  const D = API.db;
  const m = modal(`<h2>${isNew ? "Create" : "Edit"} door schedule</h2><form id="dsf"><label>Name</label><input name="name" value="${esc(s.name)}" required>
    <label>Days</label><div class="row" style="gap:12px">${WD.map((d, i) => `<label class="rad"><input type="checkbox" name="d" value="${i}" ${s.days.includes(i) ? "checked" : ""}> ${d}</label>`).join("")}</div>
    <div class="grid2"><div><label>From</label><input type="time" name="from" value="${s.from}" required></div><div><label>To</label><input type="time" name="to" value="${s.to}" required></div></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button>${isNew ? "" : `<button type="button" class="btn ghost" id="dsdel">Delete</button>`}<button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#dsf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const f = new FormData(e.target);
    const d = { name: f.get("name"), days: f.getAll("d").map(Number), from: f.get("from"), to: f.get("to") };
    if (!d.days.length) return alert("Pick at least one day.");
    if (isNew) D.doorSchedules.push({ id: "DS" + uid().slice(-5).toUpperCase(), ...d }); else Object.assign(D.doorSchedules.find(x => x.id === s.id), d);
    LocalServer.save(); m.remove(); route();
  };
  $("#dsdel", m)?.addEventListener("click", () => { if (!confirm("Delete this schedule? Doors using it become always open.")) return; D.doorSchedules = D.doorSchedules.filter(x => x.id !== s.id); D.accessPoints.forEach(a => { if (a.schedule === s.id) a.schedule = ""; }); LocalServer.save(); m.remove(); route(); });
}

/* ---------- 4. Card management ---------- */
const CM = { f: "" };
function adCards(p) {
  const D = API.db;
  const ids = [...new Set([...D.cards.map(c => c.id), ...D.employees.filter(e => e.cardNo).map(e => e.cardNo)])].sort();
  const holder = id => D.employees.find(e => e.cardNo === id);
  const list = ids.filter(id => !CM.f || (id + " " + (holder(id)?.name || "") + " " + (holder(id)?.id || "")).toLowerCase().includes(CM.f.toLowerCase()));
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><input id="cmq" placeholder="Search credential ID, name or code" value="${esc(CM.f)}" style="max-width:320px"><div class="row"><button class="btn ghost sm" id="cmcsv">Download</button><button class="btn red sm" id="cmadd">Add cards</button></div></div>
    <p class="muted small">${ids.length} cards · ${ids.filter(holder).length} assigned · ${ids.filter(i => !holder(i)).length} free</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Credential ID</th><th>Status</th><th>Assigned to</th><th>Employee code</th><th>Action</th></tr></thead><tbody>
    ${list.map(id => { const h = holder(id); return `<tr><td><b>${esc(id)}</b></td><td><span class="pill ${h ? "ok" : "grey"}">${h ? "Assigned" : "Not assigned"}</span></td><td>${h ? "User(" + esc(h.name) + ")" : "-"}</td><td>${h ? esc(h.id) : "-"}</td><td>${h ? `<button class="btn ghost sm" data-un="${esc(id)}">Unassign</button>` : `<button class="btn ghost sm" data-as="${esc(id)}">Assign</button>`}</td></tr>`; }).join("") || `<tr><td colspan="5" class="muted">No cards yet. Add the card numbers printed on your RFID cards.</td></tr>`}</tbody></table></div></div>`;
  const q = $("#cmq"); q.oninput = () => { CM.f = q.value; adCards(p); const n = $("#cmq"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
  $("#cmcsv").onclick = () => download("Cards.csv", csvOf([["Credential ID", "Status", "Assigned to", "Employee code"], ...ids.map(id => { const h = holder(id); return [id, h ? "Assigned" : "Not assigned", h?.name || "", h?.id || ""]; })]), "text/csv");
  $("#cmadd").onclick = () => {
    const m = modal(`<h2>Add cards</h2><label>Card numbers (one per line, or a range like 1094400-1094450)</label><textarea id="cmt" rows="6"></textarea><div id="cmm"></div><div class="row" style="margin-top:12px"><button class="btn red" id="cmok">Add</button><button class="btn ghost" data-close>Cancel</button></div>`);
    $("#cmok", m).onclick = () => {
      API.requireAdmin(); const add = [];
      $("#cmt", m).value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean).forEach(s => { const r = s.match(/^(\d+)\s*-\s*(\d+)$/); if (r && +r[2] >= +r[1] && +r[2] - +r[1] < 2000) for (let n = +r[1]; n <= +r[2]; n++) add.push(String(n)); else add.push(s); });
      let n = 0; add.forEach(id => { if (!D.cards.some(c => c.id === id)) { D.cards.push({ id }); n++; } });
      LocalServer.save(); m.remove(); route(); setTimeout(() => alert(`${n} card(s) added.`), 50);
    };
  };
  p.querySelector("tbody").onclick = e => {
    const un = e.target.closest("[data-un]"), as = e.target.closest("[data-as]");
    if (un && confirm("Unassign this card?")) { API.requireAdmin(); const h = holder(un.dataset.un); h.cardNo = ""; if (!D.cards.some(c => c.id === un.dataset.un)) D.cards.push({ id: un.dataset.un }); LocalServer.audit(API.me().id, "card-unassign", un.dataset.un + " " + h.id); LocalServer.save(); route(); }
    if (as) {
      const m = modal(`<h2>Assign card ${esc(as.dataset.as)}</h2><label>User</label><select id="cmu">${D.employees.filter(x => x.status === "Active").map(x => `<option value="${esc(x.id)}">${esc(x.name)} (${esc(x.id)})${x.cardNo ? " – has card " + esc(x.cardNo) : ""}</option>`).join("")}</select>
        <div class="row" style="margin-top:12px"><button class="btn red" id="cmok">Assign</button><button class="btn ghost" data-close>Cancel</button></div>`);
      $("#cmok", m).onclick = () => { API.requireAdmin(); const u = D.employees.find(x => x.id === $("#cmu", m).value); if (u.cardNo && !D.cards.some(c => c.id === u.cardNo)) D.cards.push({ id: u.cardNo }); u.cardNo = as.dataset.as; u.acc_card = "1"; LocalServer.audit(API.me().id, "card-assign", u.cardNo + " " + u.id); LocalServer.save(); m.remove(); route(); };
    }
  };
}

/* ---------- 5. Analytics and report: headcount & footfall ---------- */
const HC = { site: "", day: "" };
function adHeadcount(p) {
  const D = API.db, day = HC.day || dayKey(Date.now());
  const evs = D.events.filter(e => e.day === day && ["IN", "OUT", "ENTRY", "EXIT"].includes(e.kind) && (!HC.site || e.office === HC.site)).sort((a, b) => a.ts - b.ts);
  const entries = evs.filter(e => e.kind === "IN" || e.kind === "ENTRY"), exits = evs.filter(e => e.kind === "OUT" || e.kind === "EXIT");
  const last = {}; evs.forEach(e => last[e.empId] = e);
  const inside = Object.values(last).filter(e => e.kind === "IN" || e.kind === "ENTRY");
  const hours = Array.from({ length: 24 }, (_, h) => ({ h, i: entries.filter(e => new Date(e.ts).getHours() === h).length, o: exits.filter(e => new Date(e.ts).getHours() === h).length }));
  const max = Math.max(1, ...hours.map(x => Math.max(x.i, x.o)));
  const per = D.offices.map(o => { const l = {}; D.events.filter(e => e.day === day && e.office === o.id && ["IN", "OUT", "ENTRY", "EXIT"].includes(e.kind)).sort((a, b) => a.ts - b.ts).forEach(e => l[e.empId] = e); return [o, Object.values(l).filter(e => e.kind === "IN" || e.kind === "ENTRY").length]; });
  p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Headcount &amp; footfall dashboard <span class="pill ok">● Live</span></h2>
      <div class="row"><select id="hcs" style="width:auto"><option value="">All sites (zones)</option>${D.offices.map(o => `<option value="${o.id}" ${o.id === HC.site ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select><input type="date" id="hcd" value="${day}" style="width:auto"></div></div>
    <div class="dash"><div class="scard"><small>Total entries</small><b>${entries.length}</b></div><div class="scard"><small>Total exits</small><b>${exits.length}</b></div><div class="scard"><small>Current headcount</small><b>${inside.length}</b></div><div class="scard"><small>Unique people</small><b>${Object.keys(last).length}</b></div></div>
    <div class="card"><h3 style="margin-top:0">Footfall by hour</h3><div class="hbars">${hours.filter(x => x.h >= 6 && x.h <= 22).map(x => `<div title="${pad(x.h)}:00 – entries ${x.i}, exits ${x.o}"><span class="bi" style="height:${x.i / max * 100}%"></span><span class="bo" style="height:${x.o / max * 100}%"></span><small>${x.h}</small></div>`).join("")}</div>
      <p class="small"><span class="lg bi"></span> Entries <span class="lg bo"></span> Exits</p></div>
    <div class="card"><h3 style="margin-top:0">Current headcount by site</h3><table class="tbl"><thead><tr><th>Site (zone)</th><th>Inside now</th></tr></thead><tbody>${per.map(([o, n]) => `<tr><td>${esc(o.name)}</td><td><b>${n}</b></td></tr>`).join("")}</tbody></table></div>
    <div class="card"><h3 style="margin-top:0">People inside now</h3><table class="tbl"><thead><tr><th>Name</th><th>Since</th><th>Door</th></tr></thead><tbody>${inside.map(e => `<tr><td>${esc(D.employees.find(x => x.id === e.empId)?.name || e.empId)}</td><td>${tm(e.ts)}</td><td>${esc(doorOf(e))}</td></tr>`).join("") || `<tr><td colspan="3" class="muted">Nobody inside.</td></tr>`}</tbody></table></div>`;
  $("#hcs").onchange = e => { HC.site = e.target.value; adHeadcount(p); };
  $("#hcd").onchange = e => { HC.day = e.target.value; adHeadcount(p); };
  live(() => { if (!document.activeElement || document.activeElement.tagName !== "SELECT") adHeadcount(p); });
}

/* ---------- 6. Access groups ---------- */
function adAccessGroups(p) {
  const D = API.db;
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Access groups</h2><button class="btn red sm" id="agadd">Create access group</button></div>
    <p class="muted small">A group gives all its members access to the group's access points. Members can then punch at those sites, by phone and on machines.</p>
    ${D.accessGroups.length ? `<table class="tbl"><thead><tr><th>Group</th><th>Access points</th><th>Members</th><th></th></tr></thead><tbody>${D.accessGroups.map((g, i) => `<tr><td><b>${esc(g.name)}</b></td><td>${(g.points || []).map(apName).map(esc).join(", ") || "-"}</td><td>${(g.members || []).length}</td><td><button class="btn ghost sm" data-i="${i}">Edit</button></td></tr>`).join("")}</tbody></table>` : `<p class="muted" style="text-align:center;padding:24px">Looks like no access groups are created yet.</p>`}</div>`;
  $("#agadd").onclick = () => agForm({ name: "", points: [], members: [] }, true);
  p.querySelector("tbody")?.addEventListener("click", e => { const b = e.target.closest("[data-i]"); if (b) agForm(JSON.parse(JSON.stringify(D.accessGroups[b.dataset.i])), false); });
}
function agForm(g, isNew) {
  const D = API.db;
  const m = modal(`<h2>${isNew ? "Create" : "Edit"} access group</h2><form id="agf"><label>Group name</label><input name="name" value="${esc(g.name)}" required placeholder="e.g. Plant supervisors">
    <div class="grid2"><div><label>Access points</label><div class="pick">${D.accessPoints.map(a => `<label class="rad"><input type="checkbox" name="p" value="${a.id}" ${g.points.includes(a.id) ? "checked" : ""}> ${esc(a.name)}</label>`).join("")}</div></div>
    <div><label>Members</label><input id="agq" placeholder="Search users"><div class="pick" id="agm">${D.employees.filter(e => e.status === "Active").map(e => `<label class="rad"><input type="checkbox" name="m" value="${esc(e.id)}" ${g.members.includes(e.id) ? "checked" : ""}> ${esc(e.name)} <small class="muted">${esc(e.id)}</small></label>`).join("")}</div></div></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button>${isNew ? "" : `<button type="button" class="btn ghost" id="agdel">Delete</button>`}<button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#agq", m).oninput = e => m.querySelectorAll("#agm label").forEach(l => l.hidden = !l.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
  $("#agf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const f = new FormData(e.target);
    const d = { name: f.get("name"), points: f.getAll("p"), members: f.getAll("m") };
    if (isNew) D.accessGroups.push({ id: "AG" + uid().slice(-5).toUpperCase(), ...d }); else Object.assign(D.accessGroups.find(x => x.id === g.id), d);
    LocalServer.audit(API.me().id, "access-group-save", d.name); LocalServer.save(); m.remove(); route();
  };
  $("#agdel", m)?.addEventListener("click", () => { if (confirm("Delete this access group?")) { D.accessGroups = D.accessGroups.filter(x => x.id !== g.id); LocalServer.save(); m.remove(); route(); } });
}

/* ---------- 7. Access time logs ---------- */
const TL = { day: "", f: {} };
function adTimeLogs(p) {
  const D = API.db, day = TL.day || dayKey(Date.now());
  const cols = [["date", "Date"], ["id", "ID"], ["name", "Name"], ["first", "First check-in"], ["last", "Last check-out"], ["total", "Total hours"], ["type", "Employee type"]];
  const rows = () => D.employees.map(e => {
    const evs = D.events.filter(x => x.empId === e.id && x.day === day && ["IN", "OUT", "ENTRY", "EXIT"].includes(x.kind)).sort((a, b) => a.ts - b.ts);
    if (!evs.length) return null;
    const f = evs.find(x => x.kind === "IN" || x.kind === "ENTRY"), l = [...evs].reverse().find(x => x.kind === "OUT" || x.kind === "EXIT");
    return { date: fmtDay(day), id: e.id, name: e.name, first: f ? tm(f.ts) : "-", last: l ? tm(l.ts) : "-", total: f && l && l.ts > f.ts ? dur(l.ts - f.ts) : "-", type: e.empType || "" };
  }).filter(Boolean).filter(r => cols.every(([k]) => !TL.f[k] || String(r[k]).toLowerCase().includes(TL.f[k].toLowerCase())));
  p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px"><div class="row"><input type="date" id="tld" value="${day}" style="width:auto"><span class="pill ok">● Live</span></div><button class="btn ghost sm" id="tlcsv">Download</button></div>
    <div class="card scroll"><table class="tbl utbl"><thead><tr>${cols.map(c => `<th>${c[1]}</th>`).join("")}</tr><tr class="flt">${cols.map(([k, l]) => `<th><input data-f="${k}" placeholder="${l}" value="${esc(TL.f[k] || "")}"></th>`).join("")}</tr></thead><tbody id="tlb"></tbody></table></div>`;
  const draw = () => { $("#tlb").innerHTML = rows().map(r => `<tr>${cols.map(([k]) => `<td>${k === "name" ? `<b>${esc(r[k])}</b>` : esc(r[k]) || "-"}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="7" class="muted">No access on this day.</td></tr>`; };
  draw(); live(() => document.activeElement?.dataset?.f || draw());
  $("#tld").onchange = e => { TL.day = e.target.value; adTimeLogs(p); };
  p.querySelectorAll("[data-f]").forEach(i => i.oninput = () => { TL.f[i.dataset.f] = i.value; draw(); });
  $("#tlcsv").onclick = () => download(`Access time logs ${day}.csv`, csvOf([cols.map(c => c[1]), ...rows().map(r => cols.map(([k]) => r[k]))]), "text/csv");
}

/* ---------- sidebar ---------- */
ICONS.access = '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.5 18.5c1.2-2.2 3.2-3.5 5.5-3.5s4.3 1.3 5.5 3.5"/>';
NAV.splice(2, 0, ["Access Management", "access", [["ahistory", "Access history"], ["apoints", "Access points"], ["dschedules", "Door schedules"], ["cards", "Card management"], ["headcount", "Analytics and report"], ["agroups", "Access groups"], ["timelogs", "Access time logs"]]]);
Object.assign(TITLES, { ahistory: "Access history", apoints: "Access points", dschedules: "Door schedules", cards: "Card management", headcount: "Analytics and report", agroups: "Access groups", timelogs: "Access time logs" });
Object.assign(ADMIN_PAGES, { ahistory: adAccessHistory, apoints: adAccessPoints, dschedules: adDoorSchedules, cards: adCards, headcount: adHeadcount, agroups: adAccessGroups, timelogs: adTimeLogs });
// new sites get their GPS access point
const _saveOfficeA = API.saveOffice.bind(API);
API.saveOffice = function (o) { const r = _saveOfficeA(o); const D = API.db; D.offices.forEach(x => { if (!D.accessPoints.some(p => p.type === "gps" && p.site === x.id)) D.accessPoints.push({ id: "AP-" + x.id, name: x.name + " – GPS geo-fence", type: "gps", site: x.id, isDefault: true, sensor: false, sharing: "Unshared", schedule: "" }); }); LocalServer.save(); return r; };
route();
