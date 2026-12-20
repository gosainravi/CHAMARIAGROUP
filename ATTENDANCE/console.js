/* Chamaria Group – Geo attendance: employee console (attendance calendar, access history, leaves, holidays, profile)
 * and the admin screens behind it (leave approvals, holiday list). Loaded after core.js and app.js. */
"use strict";

const LEAVE_TYPES = [["SL", "Sick leave", 6], ["CL", "Casual leave", 9], ["EL", "Earned leave", 21]];
const DEFAULT_HOLIDAYS = [
  ["2026-08-15", "Independence Day"], ["2026-08-28", "Raksha Bandhan (Rakhi)"], ["2026-09-04", "Janmashtami"],
  ["2026-10-02", "Mahatma Gandhi Jayanti"], ["2027-01-26", "Republic Day"]
].map(([date, name]) => ({ date, name, type: "Compulsory" }));

/* ---------- Data (extends API; same rule: production runs these on the server) ---------- */
(() => {
  const db = API.db;
  db.leaves ||= [];
  if (!db.holidays) { db.holidays = DEFAULT_HOLIDAYS.map(h => ({ ...h })); LocalServer.save(); }
})();
const cycleOf = day => { const y = +day.slice(0, 4), m = +day.slice(5, 7); const s = m >= 4 ? y : y - 1; return { from: `${s}-04-01`, to: `${s + 1}-03-31`, label: `Apr ${s} – Mar ${s + 1}` }; };
const daysBetween = (a, b) => { const out = []; for (let d = new Date(a + "T12:00"); dayKey(d) <= b && out.length < 400; d.setDate(d.getDate() + 1)) out.push(dayKey(d)); return out; };
Object.assign(API, {
  quota(emp, t) { const v = emp[t + "Q"]; return v === "" || v == null ? LEAVE_TYPES.find(x => x[0] === t)[2] : +v; },
  leaveUsed(empId, t, cyc) { return API.db.leaves.filter(l => l.empId === empId && l.type === t && lvActive(l) && l.from >= cyc.from && l.from <= cyc.to).reduce((s, l) => s + l.days, 0); },
  applyLeave({ type, from, to, reason, half, cover, contact }) {
    const me = API.me(); if (!me) throw new Error("Sign in first.");
    // 20 Dec 2026: purpose, who looks after the duty, and a mobile number that stays on during the leave
    reason = String(reason || "").trim(); cover = String(cover || "").trim().slice(0, 80);
    const mob = String(contact || "").replace(/\D/g, "").slice(-10);
    if (!reason) throw new Error("Write the purpose of the leave.");
    if (!cover) throw new Error("Write who will take care of your duty during the leave.");
    if (!/^[6-9]\d{9}$/.test(mob)) throw new Error("Give a valid 10-digit mobile number that will stay on during the leave.");
    half = half === "1" || half === "2" ? half : "";
    if (half) to = from;
    if (!from || !to || to < from) throw new Error("Choose a valid from and to date.");
    // 20 Dec 2026: leave may be applied for today, a future date, or back-dated up to 1 month (was: only before the leave day).
    // A leave applied on or after its first day (late) is not auto-approved – Admin / reporting senior approves it.
    const today = dayKey(Date.now()), minDay = leaveMinDay();
    if (from < minDay) throw new Error(`Back-dated leave can be applied only up to 1 month back (from ${fmtDay(minDay)}). For older dates ask Admin.`);
    const late = from <= today;
    let days; if (half) { const s1 = halfLeaveDay(me, from); days = s1.days; } else { const sp = leaveSpan(me, from, to); from = sp.from; to = sp.to; days = sp.days; var spNote = sp.note; }
    const sp = { note: spNote || "" };
    const cyc = cycleOf(from), left = API.quota(me, type) - API.leaveUsed(me.id, type, cyc);
    if (days > left) throw new Error(`Only ${left} day(s) of this leave left.`);
    if (API.db.leaves.some(l => l.empId === me.id && lvActive(l) && !(to < l.from || from > l.to))) throw new Error("You already have leave on these dates.");
    API.db.leaves.push({ id: uid(), empId: me.id, type, from, to, days, ...(half ? { half } : {}), reason: String(reason || "").slice(0, 300) + (sp.note || ""), cover, contact: mob, ...(late ? { late: true } : {}), status: "Pending", ts: Date.now(), mgr: me.manager || "" });
    LocalServer.notify("LEAVE", me.id, `${me.name} applied for ${days} day(s) ${type} from ${from}${half ? " (" + lvHalfName(half) + ")" : ""}`); LocalServer.save();
  },
  setLeave(id, status) {
    const l = API.db.leaves.find(x => x.id === id), me = API.me(); if (!l) return;
    if (status === "Cancelled") { if (l.empId !== me.id || l.status !== "Pending") throw new Error("Only your own pending leave can be cancelled."); }
    else API.requireAdmin();
    l.status = status; l.by = me.id; l.at = Date.now(); LocalServer.audit(me.id, "leave-" + status, id); LocalServer.save();
  },
  holiday(day) { return API.db.holidays.find(h => h.date === day) || null; },
  // 20 Dec 2026: a leave counts in attendance only after Admin / reporting senior approves it (balance is held from apply)
  leaveOn(empId, day) { return API.db.leaves.find(l => l.empId === empId && lvStatus(l) === "Approved" && day >= l.from && day <= l.to) || null; },
  dayStatus(emp, day) {
    const today = dayKey(Date.now());
    if (day > today) return null;
    // worked on a leave day (10 Dec 2026): it stays a leave day until the employee asks and Admin removes that day
    const lv = API.leaveOn(emp.id, day);
    // half-day leave (12 Dec 2026): worked the other half → Present (the report shows P:L / L:P)
    if (lv && !API.holiday(day)) return lv.half && API.events(emp.id, day).some(e => e.kind === "IN") ? "Present" : "Leave";
    if (API.events(emp.id, day).some(e => e.kind === "IN")) return "Present";
    if (API.holiday(day)) return "Holiday";
    if (new Date(day + "T12:00").getDay() === 0) return "Week Off";
    const start = emp.joined || API.db.events.filter(e => e.empId === emp.id).map(e => e.day).sort()[0] || today;
    if (day < start) return null;
    if (day === today) return "Not yet";
    return "Absent";
  }
});
const ST_COL = { Present: "#16A34A", Absent: "#E5373F", Holiday: "#E19A00", Leave: "#6D5DF5", "Week Off": "#1F2328", "Not yet": "#9AA0A6" };

/* ---------- Employee nav ---------- */
const EMP_TABS = [["", "Check in"], ["att", "My attendance"], ["hist", "Access history"], ["leaves", "My leaves"], ["holidays", "Holidays"], ["profile", "My profile"]];
const empNav = cur => `<nav class="tabs">${EMP_TABS.map(([k, l]) => `<a href="#/${k}" class="${k === cur ? "on" : ""}">${l}</a>`).join("")}</nav>`;

/* ---------- My attendance: month calendar + day report ---------- */
function viewMyAttendance(month, sel) {
  const me = API.me(), office = API.officeOf(me), today = dayKey(Date.now());
  month ||= today.slice(0, 7); sel ||= month === today.slice(0, 7) ? today : month + "-01";
  const first = new Date(month + "-01T12:00"), lead = first.getDay(), n = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: n }, (_, i) => `${month}-${pad(i + 1)}`);
  const counts = { Present: 0, Absent: 0, Holiday: 0, Leave: 0, "Week Off": 0 };
  days.forEach(d => { const s = API.dayStatus(me, d); if (s in counts) counts[s]++; });
  const shift = dayRows(sel).find(r => r.e.id === me.id);
  const s = shift.s, st = API.dayStatus(me, sel) || "—";
  const shiftMs = office ? (toMin(office.end) - toMin(office.start)) * 60000 : 0;
  const mv = k => { const d = new Date(month + "-01T12:00"); d.setMonth(d.getMonth() + k); return dayKey(d).slice(0, 7); };
  app.innerHTML = `<div class="narrow">${empNav("att")}
    <div class="card"><div class="legend">${Object.entries(counts).map(([k, v]) => `<span><i style="background:${ST_COL[k]}"></i>${k} <b>${v}</b></span>`).join("")}</div>
      <div class="row" style="justify-content:space-between;margin:14px 0 8px"><button class="btn ghost sm" id="pm">‹</button><b style="font-size:1.15rem">${first.toLocaleDateString("en-IN", { month: "long", year: "numeric" })}</b><button class="btn ghost sm" id="nm" ${month >= today.slice(0, 7) ? "disabled" : ""}>›</button></div>
      <div class="cal">${["S", "M", "T", "W", "T", "F", "S"].map(d => `<b>${d}</b>`).join("")}${"<span></span>".repeat(lead)}
      ${days.map(d => { const x = API.dayStatus(me, d); return `<button class="${d === sel ? "sel" : ""} ${d > today ? "fut" : ""}" data-d="${d}">${+d.slice(8)}${x && x !== "Not yet" ? `<i style="background:${ST_COL[x]}"></i>` : ""}</button>`; }).join("")}</div></div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Report</h2><span class="pill" style="background:${ST_COL[st] || "#9AA0A6"}22;color:${ST_COL[st] || "#62646C"}">● ${st}</span></div>
      <div class="row muted small" style="justify-content:space-between;margin:6px 0 12px"><span>${new Date(sel + "T12:00").toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" })}</span><span>${office ? `General shift [${office.start} – ${office.end}]` : ""}</span></div>
      ${API.holiday(sel) ? `<div class="note" style="margin-bottom:10px">Holiday: ${esc(API.holiday(sel).name)}</div>` : ""}
      <div class="grid2"><div class="kv"><span>First check-in</span><b>${ioTm(me.id, sel, s.firstIn)}</b></div><div class="kv"><span>Last check-out</span><b>${ioTm(me.id, sel, s.lastOut)}</b></div>
        <div class="kv"><span>Total (in → out)</span><b>${dur(s.span)}</b></div><div class="kv"><span>Out of office (for information)</span><b>${dur(s.outside)}</b></div></div>
      <h3 style="margin-top:14px">Activity</h3>${timeline(shift.evs, true)}</div></div>`;
  $("#pm").onclick = () => viewMyAttendance(mv(-1)); $("#nm").onclick = () => viewMyAttendance(mv(1));
  $(".cal").onclick = e => { const b = e.target.closest("[data-d]"); if (b && b.dataset.d <= today) viewMyAttendance(month, b.dataset.d); };
}

/* ---------- Access history ---------- */
function viewAccess(month) {
  const me = API.me(), today = dayKey(Date.now()); month ||= today.slice(0, 7);
  const L = { IN: ["Check-in", "ENTRY"], OUT: ["Check-out", "EXIT"] };   // left / re-entered office is for Admin only (10 Dec 2026)
  const evs = dayPunches(API.db.events.filter(e => e.empId === me.id && L[e.kind] && e.day.startsWith(month))).sort((a, b) => b.ts - a.ts);
  app.innerHTML = `<div class="narrow">${empNav("hist")}
    <div class="card"><div class="filters" style="margin:0"><div><label>Month</label><input type="month" id="mo" value="${month}" max="${today.slice(0, 7)}"></div></div></div>
    <div class="card" style="padding:6px 18px">${evs.map(e => { const [what, dir] = L[e.kind]; return `<div class="acc">
      <span class="aic">${e.source === "biometric" ? "☝" : "📍"}</span>
      <div style="flex:1">${e.lat != null ? `<a class="small" target="_blank" rel="noopener" href="https://www.openstreetmap.org/?mlat=${e.lat}&mlon=${e.lng}#map=19/${e.lat}/${e.lng}">View captured location</a><br>` : ""}
        <b>${esc(e.source === "biometric" ? (e.device || "Biometric") : punchSrc(e))} · ${what}</b><div class="muted small">${new Date(e.ts).toLocaleString("en-IN", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })} IST${e.dist != null ? ` · ${e.dist} m from office` : ""}</div></div>
      <b style="color:${dir === "ENTRY" ? "var(--ok)" : "var(--bad)"}">${dir}</b></div>`; }).join("") || `<p class="muted">No entries this month.</p>`}</div></div>`;
  $("#mo").onchange = e => viewAccess(e.target.value);
}

/* ---------- Leaves ---------- */
function viewLeaves() {
  const me = API.me(), cyc = cycleOf(dayKey(Date.now()));
  const mine = API.db.leaves.filter(l => l.empId === me.id).sort((a, b) => b.ts - a.ts);
  app.innerHTML = `<div class="narrow">${empNav("leaves")}
    <div class="card"><h2>Leave cycle ${cyc.label}</h2>${LEAVE_TYPES.map(([t, name]) => { const q = API.quota(me, t), left = q - API.leaveUsed(me.id, t, cyc); return `<div class="kv" style="margin-bottom:8px;display:flex;justify-content:space-between;align-items:center"><div><b>${name}</b><span>${left} / ${q} days left${lvSplitTxt(me, t) ? " · " + lvSplitTxt(me, t) : ""}</span></div><div class="lbar"><i style="width:${q ? left / q * 100 : 0}%"></i></div></div>`; }).join("")}</div>
    <div class="card"><h2>Apply for leave</h2><form id="lf"><div class="grid2">
      <div><label>Leave type</label><select name="type">${LEAVE_TYPES.map(([t, n]) => `<option value="${t}">${n}</option>`).join("")}</select></div><div><label>Day</label><select name="half" id="lfhalf"><option value="">Full day</option><option value="1">Half day – first half</option><option value="2">Half day – second half</option></select></div>
      <div><label id="lffl">From</label><input type="date" name="from" id="lffrom" min="${leaveMinDay()}" required></div><div id="lftow"><label>To</label><input type="date" name="to" id="lfto2" min="${leaveMinDay()}" required></div></div>
      <p class="muted small" style="margin:6px 0 0" id="lfnote">Today, future, or back date up to 1 month. Back-dated leave needs approval. Week off between leave days is counted as leave.</p>
      <label>Purpose</label><input name="reason" maxlength="300" required>
      <label>In absence, who will take care of the duty</label><input name="cover" maxlength="80" placeholder="Name of colleague" required>
      <label>Mobile number active during leave</label><input name="contact" type="tel" inputmode="numeric" maxlength="13" value="${esc(me.mobile || "")}" required><div id="lm"></div><button class="btn red" style="margin-top:12px">Apply</button></form></div>
    <div class="card"><h2>Applied leaves</h2>${mine.map(l => `<div class="acc"><div style="flex:1"><b>${LEAVE_TYPES.find(x => x[0] === l.type)[1]} · ${l.days} day(s)${l.half ? " · " + lvHalfName(l.half) : ""}</b><div class="muted small">${l.from}${l.to !== l.from ? " to " + l.to : ""}${l.reason ? " · " + esc(l.reason) : ""}${lvExtra(l) ? " · " + esc(lvExtra(l)) : ""}</div></div>
      <span class="pill ${lvStatus(l) === "Approved" ? "ok" : lvStatus(l) === "Pending" ? "warn" : "grey"}">${lvStatus(l)}</span>${wdWorkedDay(l) ? ` <span class="pill warn">Removal asked for ${wdWorkedDay(l)}</span>` : wdDaysOf(l) ? ` <span class="pill warn">Withdrawal asked: ${wdDaysOf(l).join(", ")}</span>` : l.wdReq ? ` <span class="pill warn">Withdrawal asked</span>` : lvActive(l) ? (leaveFutureDays(l).length ? ` <button class="btn ghost sm" data-c="${l.id}">Withdraw</button>` : "") + workedLeaveDays(l).map(d => ` <button class="btn ghost sm" data-wk="${l.id}" data-d="${d}">Worked on ${d} · remove leave</button>`).join("") : ""}${l.removed ? `<div class="muted small">Removed (worked): ${l.removed.join(", ")}</div>` : ""}</div>`).join("") || `<p class="muted">No leave applied.</p>`}</div></div>`;
  // half day: one date only, 0.5 day; second half can also be applied today before the middle of the shift
  $("#lfhalf").onchange = () => { const h = $("#lfhalf").value, f = $("#lffrom"), t = $("#lfto2"), tmr = (d => { d.setDate(d.getDate() + 1); return dayKey(d.getTime()); })(new Date());
    $("#lftow").hidden = !!h; t.required = !h; $("#lffl").textContent = h ? "Date" : "From"; f.min = leaveMinDay();
    $("#lfnote").textContent = h ? `Half day = 0.5 day of leave. ${h === "1" ? "Come in by the middle of your shift." : "You may leave after the middle of your shift."}` : "Today, future, or back date up to 1 month. Back-dated leave needs approval. Week off between leave days is counted as leave."; };
  $("#lf").onsubmit = e => { e.preventDefault(); try { API.applyLeave(Object.fromEntries(new FormData(e.target))); viewLeaves(); } catch (err) { $("#lm").innerHTML = `<div class="err">${esc(err.message)}</div>`; } };
  app.querySelectorAll("[data-wk]").forEach(b => b.onclick = () => { if (!confirm(`You worked on ${b.dataset.d}. Ask Admin to remove the leave for that day?`)) return; try { API.requestWithdraw(b.dataset.wk, b.dataset.d); viewLeaves(); } catch (err) { alert(err.message); } });
  app.querySelectorAll("[data-c]").forEach(b => b.onclick = () => {
    const l = API.db.leaves.find(x => x.id === b.dataset.c), fut = leaveFutureDays(l), whole = dayKey(Date.now()) < l.from;
    if (whole && fut.length <= 1) { if (!confirm("Ask Admin / your reporting manager to withdraw this leave?")) return; try { API.requestWithdraw(l.id); viewLeaves(); } catch (err) { alert(err.message); } return; }
    // choose the days to withdraw (only days still to come)
    const m = modal(`<h2>Withdraw leave</h2><p class="muted small">Tick the days you will come to work. Week off between leave days stops counting as leave when the leave next to it is withdrawn.</p>
      ${fut.map(d => `<label class="row" style="gap:8px;align-items:center;margin:6px 0"><input type="checkbox" value="${d}" checked> ${rptDate(d)} (${new Date(d + "T12:00").toLocaleDateString("en-IN", { weekday: "long" })})</label>`).join("")}
      <div id="wde"></div><div class="row" style="margin-top:12px"><button class="btn red" id="wdgo">Ask to withdraw</button><button class="btn ghost" data-close>Cancel</button></div>`);
    m.querySelector("#wdgo").onclick = () => { const days = [...m.querySelectorAll("input:checked")].map(x => x.value);
      try { if (!days.length) throw new Error("Tick at least one day."); if (whole && days.length === fut.length) API.requestWithdraw(l.id); else API.requestWithdraw(l.id, days); m.remove(); viewLeaves(); }
      catch (err) { m.querySelector("#wde").innerHTML = `<div class="err">${esc(err.message)}</div>`; } };
  });
}

/* ---------- Holidays ---------- */
function holidayList() {
  const cyc = cycleOf(dayKey(Date.now()));
  const hs = API.db.holidays.filter(h => h.date >= cyc.from && h.date <= cyc.to).sort((a, b) => a.date.localeCompare(b.date));
  let last = "";
  return { cyc, html: hs.map(h => { const d = new Date(h.date + "T12:00"), m = d.toLocaleDateString("en-IN", { month: "long", year: "numeric" }); const head = m !== last ? `<div class="mhead">${m}</div>` : ""; last = m;
    return `${head}<div class="acc" data-h="${h.date}"><div class="dbox"><span>${d.toLocaleDateString("en-IN", { month: "short" })}</span><b>${pad(d.getDate())}</b></div><div style="flex:1"><b>${esc(h.name)}</b><div class="small" style="color:#2C7BE5">${esc(h.type)}</div></div></div>`; }).join("") || `<p class="muted">No holidays in this cycle.</p>` };
}
function viewHolidays() {
  const { cyc, html } = holidayList();
  app.innerHTML = `<div class="narrow">${empNav("holidays")}<div class="card"><h2>Holiday list ${cyc.label}</h2>${html}</div></div>`;
}

/* ---------- Profile ---------- */
function viewProfile() {
  const me = API.me(), mgr = API.db.employees.find(e => e.id === me.manager), photo = API.db.events.filter(e => e.empId === me.id && e.photo).sort((a, b) => b.ts - a.ts)[0]?.photo;
  const F = [["Employee ID", me.id], ["Department", me.dept], ["Designation", me.designation], ["Reporting manager", mgr ? mgr.name : me.manager], ["Gmail ID", me.email], ["Mobile number", "+91 " + me.mobile], ["Home site", API.officeOf(me)?.name], ["Employment status", me.status]];
  app.innerHTML = `<div class="narrow">${empNav("profile")}<div class="card"><div class="row" style="gap:18px;margin-bottom:10px">
    ${photo ? `<img src="${photo}" alt="" style="width:92px;height:92px;border-radius:50%;object-fit:cover">` : `<div style="width:92px;height:92px;border-radius:50%;background:var(--red-s);display:grid;place-items:center;font-size:2rem;font-weight:800;color:var(--red)">${esc(me.name[0])}</div>`}
    <div><h1 style="margin:0">${esc(me.name)}</h1><div class="muted">${esc(me.role === "admin" ? "Admin / User" : "User")}</div></div></div>
    ${F.map(([k, v]) => `<div class="acc"><span style="flex:1">${k}</span><b style="text-align:right">${esc(v || "—")}</b></div>`).join("")}
    <p class="muted small">Photo is your latest check-in photo. Ask Admin to correct any details.</p></div></div>`;
}

/* ---------- Leave flow (10 Dec 2026) ----------
   A leave counts as soon as it is applied (Pending or Approved); approval by Admin or the reporting manager is optional.
   Withdrawal: the employee asks before the leave starts; Admin or the reporting manager allows it, then the leave is removed. */
// leave: who looks after the duty + mobile during leave (20 Dec 2026)
const lvExtra = l => [l.cover ? "Duty: " + l.cover : "", l.contact ? "Mobile: " + l.contact : ""].filter(Boolean).join(" · ");
// approved leave (incl. auto-approved) shows "Leave applied" in check-in / check-out when there is no punch (20 Dec 2026)
function leaveIO(empId, day) { const l = API.leaveOn(empId, day); return l && lvStatus(l) === "Approved" && !API.holiday(day) ? (l.half ? "Half leave applied" : "Leave applied") : ""; }
const ioTm = (empId, day, ts) => ts ? tm(ts) : leaveIO(empId, day) || tm(ts);
/* compulsory leave (20 Dec 2026, e.g. Earned leave 21 = 14 encashable + 7 compulsory): the leave type's "Compulsory days"
   must be taken in the cycle. Leave taken in the cycle counts toward them first. What is not taken lapses at the end of
   the cycle – not carried forward, not encashable. Only for a type whose compulsory days are less than its days per cycle. */
function lvSplit(emp, code, cyc = cycleOf(dayKey(Date.now()))) {
  const lt = (API.db.leaveTypes || []).find(x => x.code === code), must = +lt?.mustTake || 0, used = API.leaveUsed(emp.id, code, cyc);
  const left = API.quota(emp, code) - used, mustLeft = Math.max(0, Math.min(left, must - used));
  const q = API.quota(emp, code), mustTaken = Math.min(used, must);
  return { must, mustLeft, mustTaken, left, encash: Math.max(0, left - mustLeft), encTotal: Math.max(0, q - must), encTaken: Math.max(0, used - must), show: must > 0 && must < (+lt?.quota || 0) };
}
// shown as two parts of the same leave, e.g. Earned leave 21 = 14 earned leave (encashable) + 7 earned leave (compulsory to be taken)
const lvSplitTxt = (emp, code) => { const s = lvSplit(emp, code); return s.show ? `${s.encTotal} encashable (${s.encash} left) + ${s.must} compulsory to be taken (${s.mustLeft} left)` : ""; };
function lvActive(l) { return l.status === "Approved" || l.status === "Pending"; }
/* auto approval (10 Dec 2026, standard method): a leave still Pending one day before the leave day is approved
   by itself. The change is saved the next time Admin (any leave) or the reporting manager (team leave) opens the app;
   until then every screen already shows it as Approved. */
const LEAVE_AUTO_APPROVE = false;   // 20 Dec 2026: off (was: Pending leave approved by itself 1 day before the leave day)
// earliest date a leave can be applied for: 1 month back (20 Dec 2026)
function leaveMinDay() { const d = new Date(); d.setHours(12, 0, 0, 0); d.setMonth(d.getMonth() - 1); return dayKey(d.getTime()); }
function leaveAutoDue(l, today = dayKey(Date.now())) {
  // 20 Dec 2026: auto approval switched off – a leave is approved only when Admin / reporting senior approves it
  if (!LEAVE_AUTO_APPROVE) return false;
  if (l?.status !== "Pending" || l.late) return false;   // back-dated leave waits for Admin / reporting senior
  const d = new Date(l.from + "T12:00"); d.setDate(d.getDate() - 1); return today >= dayKey(d.getTime());
}
const lvStatus = l => leaveAutoDue(l) ? "Approved" : l.status;
function leaveAutoApprove() {
  const me = API.me(); if (!me || !API.db?.leaves) return;
  const admin = isAdminRole(me.role); let n = 0;
  for (const l of API.db.leaves) if (leaveAutoDue(l) && (admin || API.db.employees.find(e => e.id === l.empId)?.manager === me.id)) { l.status = "Approved"; l.by = "auto"; l.at = Date.now(); n++; }
  if (n) { LocalServer.audit(me.id, "leave-auto-approve", n + " leave(s), 1 day before the leave day"); LocalServer.save(); }
}
/* leave days (10 Dec 2026): week off days at the start or end of the range are not leave; week off days
   between leave days are leave ("sandwich") – also when the leave on the other side was applied separately
   (Fri leave + Mon leave with Sat/Sun off = Sat and Sun are leave too). A Saturday that is a working day is
   simply a leave day. Holidays are never counted as leave. */
/* half-day leave (12 Dec 2026): one working day, 0.5 day; middle of the shift splits the halves */
function shiftMid(sh) { const s = toMin(sh.start), len = ((toMin(sh.end) - s + 1440) % 1440) || 1440, m = (s + Math.round(len / 2)) % 1440; return pad(Math.floor(m / 60)) + ":" + pad(m % 60); }
const lvHalfName = h => h === "1" ? "First half" : h === "2" ? "Second half" : "";
function halfLeaveDay(emp, day) {
  const wo = typeof shiftFor === "function" ? shiftFor(emp, day) === "OFF" : new Date(day + "T12:00").getDay() === 0;
  if (wo || API.holiday(day)) throw new Error("That day is a week off or holiday.");
  return { days: 0.5 };
}
function leaveSpan(emp, from, to) {
  const step = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return dayKey(x.getTime()); };
  const wo = d => typeof shiftFor === "function" ? shiftFor(emp, d) === "OFF" : new Date(d + "T12:00").getDay() === 0;
  const off = d => wo(d) || !!API.holiday(d);
  while (from <= to && off(from)) from = step(from, 1);
  while (to >= from && off(to)) to = step(to, -1);
  if (from > to) throw new Error("Those dates are all week off or holidays.");
  const mine = API.db.leaves.filter(l => l.empId === emp.id && lvActive(l)), onLeave = d => mine.some(l => d >= l.from && d <= l.to);
  let note = "";
  // week off between this leave and a leave just before / just after it
  let p = step(from, -1), gap = []; for (let i = 0; i < 10 && off(p); i++) { gap.unshift(p); p = step(p, -1); }
  if (gap.some(wo) && onLeave(p) && !gap.some(onLeave)) { from = gap[0]; note = " [incl. week off between leaves]"; }
  let n = step(to, 1); gap = []; for (let i = 0; i < 10 && off(n); i++) { gap.push(n); n = step(n, 1); }
  if (gap.some(wo) && onLeave(n) && !gap.some(onLeave)) { to = gap[gap.length - 1]; note = " [incl. week off between leaves]"; }
  return { from, to, days: daysBetween(from, to).filter(d => !API.holiday(d)).length, note };
}
function lvCanDecide(l, me = API.me()) { return !!me && (isAdminRole(me.role) || API.db.employees.find(e => e.id === l.empId)?.manager === me.id); }
/* worked on a leave day (10 Dec 2026): the employee asks to remove that one day from the leave; Admin approves,
   the day is taken out of the leave (balance comes back) and Admin regularises the day's time.
   The request is kept in wdReq as "worked:<date>" (the only field an employee may change on a leave). */
const wdWorkedDay = l => typeof l?.wdReq === "string" && l.wdReq.startsWith("worked:") ? l.wdReq.slice(7) : null;
const wdDaysOf = l => typeof l?.wdReq === "string" && l.wdReq.startsWith("days:") ? l.wdReq.slice(5).split(",").filter(Boolean) : null;
// working days of a leave that can still be withdrawn (after today; not week off / holiday)
function leaveFutureDays(l) {
  const emp = API.db.employees.find(e => e.id === l.empId), today = dayKey(Date.now());
  return daysBetween(l.from, l.to).filter(d => d > today && !API.holiday(d) && !(typeof shiftFor === "function" ? shiftFor(emp, d) === "OFF" : new Date(d + "T12:00").getDay() === 0));
}
/* B2 (10 Dec 2026): week off counts as leave only while it sits between two leave days. When a leave stops
   (withdrawn, rejected, cancelled, or a day taken out), the leaves next to it are counted again, so that week off
   goes back to being week off: Fri + Mon leave, Fri withdrawn → Mon leave is 1 day, Sat / Sun are week off. */
function leaveRecount(empId, from, to) {
  const emp = API.db.employees.find(e => e.id === empId); if (!emp) return;
  const step = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return dayKey(x.getTime()); };
  const lo = step(from, -12), hi = step(to, 12);
  for (const l of API.db.leaves.filter(x => x.empId === empId && lvActive(x) && x.to >= lo && x.from <= hi)) {
    const was = l.status; l.status = "Withdrawn"; let sp = null;
    try { sp = leaveSpan(emp, l.from, l.to); } catch (e) { /* nothing but week off left: keep as it is */ }
    l.status = was;
    if (sp && (sp.from !== l.from || sp.to !== l.to || sp.days !== l.days)) {
      Object.assign(l, { from: sp.from, to: sp.to, days: sp.days, reason: String(l.reason || "").replace(" [incl. week off between leaves]", "") + (sp.note || "") });
      LocalServer.audit(API.me()?.id, "leave-recount", `${l.id} ${sp.from}..${sp.to} = ${sp.days}`);
    }
  }
}
function workedLeaveDays(l) {
  const today = dayKey(Date.now()), to = l.to < today ? l.to : today;
  return l.from > to ? [] : daysBetween(l.from, to).filter(d => API.events(l.empId, d).some(e => e.kind === "IN"));
}
API.requestWithdraw = function (id, day) {
  const l = API.db.leaves.find(x => x.id === id), me = API.me();
  if (!l || l.empId !== me?.id) throw new Error("Only your own leave can be withdrawn.");
  if (!lvActive(l)) throw new Error("This leave is not active.");
  if (Array.isArray(day)) {   // withdraw only some days of the leave (before each of those days)
    const today = dayKey(Date.now()), days = [...new Set(day)].sort();
    if (l.wdReq) throw new Error("A request for this leave is already pending.");
    if (!days.length || days.some(d => d < l.from || d > l.to || d <= today)) throw new Error("A day can be withdrawn only before that day.");
    l.wdReq = "days:" + days.join(",");
    LocalServer.notify("LEAVE", me.id, `${me.name} asked to withdraw ${l.type} leave on ${days.join(", ")}`); return LocalServer.save();
  }
  if (day) {
    if (l.wdReq) throw new Error("A request for this leave is already pending.");
    if (!workedLeaveDays(l).includes(day)) throw new Error("There is no check-in on that leave day.");
    l.wdReq = "worked:" + day;
    LocalServer.notify("LEAVE", me.id, `${me.name} worked on ${day} (leave day) and asked to remove the leave for that day`); return LocalServer.save();
  }
  if (dayKey(Date.now()) >= l.from) throw new Error("A leave can be withdrawn only before the leave day.");
  l.wdReq = Date.now();
  LocalServer.notify("LEAVE", me.id, `${me.name} asked to withdraw ${l.type} leave from ${l.from}`); LocalServer.save();
};
API.decideWithdraw = function (id, ok) {
  const l = API.db.leaves.find(x => x.id === id), me = API.me(), wd = wdWorkedDay(l);
  if (wd) {
    if (!isAdminRole(me?.role)) throw new Error("Only Admin can remove a worked day from a leave.");
    l.wdReq = null; l.wdBy = me.id; l.wdAt = Date.now();
    if (ok) leaveDropDay(l, wd);
    LocalServer.audit(me.id, ok ? "leave-day-removed" : "leave-day-refused", `${l.empId} ${wd}`); LocalServer.save();
    return ok ? { empId: l.empId, day: wd } : null;
  }
  const wdd = wdDaysOf(l);
  if (wdd) {
    if (!lvCanDecide(l, me)) throw new Error("Only Admin or the reporting manager can withdraw a leave.");
    const today = dayKey(Date.now());
    if (ok && wdd.some(d => d <= today)) throw new Error("A day can be withdrawn only before that day.");
    l.wdReq = null; l.wdBy = me.id; l.wdAt = Date.now();
    if (ok) for (const d of wdd) { const cur = API.db.leaves.find(x => x.empId === l.empId && lvActive(x) && d >= x.from && d <= x.to); if (cur) leaveDropDay(cur, d, "withdrawn"); }
    LocalServer.audit(me.id, ok ? "leave-days-withdrawn" : "leave-withdraw-refused", `${l.empId} ${wdd.join(",")}`); LocalServer.save();
    return null;
  }
  if (!l || !lvCanDecide(l, me)) throw new Error("Only Admin or the reporting manager can withdraw a leave.");
  if (ok && dayKey(Date.now()) >= l.from) throw new Error("The leave day has started, so it can't be withdrawn.");
  if (ok) { l.status = "Withdrawn"; leaveRecount(l.empId, l.from, l.to); }
  l.wdReq = null; l.wdBy = me.id; l.wdAt = Date.now();
  LocalServer.audit(me.id, ok ? "leave-withdrawn" : "leave-withdraw-refused", id); LocalServer.save();
};
// buttons for Admin / manager lists: answer a withdrawal request, or withdraw a future leave directly
// take one day out of a leave: the rest is split in two and counted again (week off at the new ends drops off)
function leaveDropDay(l, day, why = "worked") {
  const emp = API.db.employees.find(e => e.id === l.empId), was = l.status, step = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return dayKey(x.getTime()); };
  const parts = [[l.from, step(day, -1)], [step(day, 1), l.to]].filter(([a, b]) => a <= b);
  l.status = "Withdrawn";   // so the recount below does not see this leave itself
  const keep = []; for (const [a, b] of parts) { try { keep.push(leaveSpan(emp, a, b)); } catch (x) { /* only week off / holidays left */ } }
  const note = ` [${day} removed: ${why}]`, span0 = [l.from, l.to];
  l.daysWas = l.daysWas ?? l.days; l.removed = [...(l.removed || []), day];
  if (!keep.length) { l.reason = (l.reason || "") + note; leaveRecount(l.empId, span0[0], span0[1]); return; }
  Object.assign(l, { status: was, from: keep[0].from, to: keep[0].to, days: keep[0].days, reason: (l.reason || "") + note });
  if (keep[1]) API.db.leaves.push({ ...l, id: uid(), from: keep[1].from, to: keep[1].to, days: keep[1].days, splitOf: l.id, ts: Date.now() });
  leaveRecount(l.empId, span0[0], span0[1]);
}
function wdButtons(l) {
  const wd = wdWorkedDay(l);
  if (wd) return lvActive(l) && isAdminRole(API.me()?.role) ? `<span class="pill warn">Worked on ${wd}</span> <button class="btn sm" data-w="1" data-id="${l.id}">Remove leave day &amp; regularise</button> <button class="btn ghost sm" data-w="0" data-id="${l.id}">Refuse</button>` : `<span class="pill warn">Worked on ${wd} · Admin to decide</span>`;
  const wdd = wdDaysOf(l);
  if (wdd) return lvCanDecide(l) && lvActive(l) ? `<span class="pill warn">Withdraw ${wdd.join(", ")}</span> <button class="btn sm" data-w="1" data-id="${l.id}">Allow withdrawal</button> <button class="btn ghost sm" data-w="0" data-id="${l.id}">Refuse</button>` : "";
  if (!lvCanDecide(l) || !lvActive(l) || dayKey(Date.now()) >= l.from) return "";
  return l.wdReq ? `<span class="pill warn">Withdrawal asked</span> <button class="btn sm" data-w="1" data-id="${l.id}">Allow withdrawal</button> <button class="btn ghost sm" data-w="0" data-id="${l.id}">Refuse</button>`
    : `<button class="btn ghost sm" data-w="1" data-id="${l.id}">Withdraw</button>`;
}
function wdClick(e, redraw) {
  const b = e.target.closest("[data-w]"); if (!b) return;
  const wd = wdWorkedDay(API.db.leaves.find(x => x.id === b.dataset.id));
  if (b.dataset.w === "1" && !confirm(wd ? `Remove the leave for ${wd} (the person worked)? The leave balance comes back, then check the day's time.` : "Withdraw this leave? It will be removed from attendance.")) return;
  try {
    const r = API.decideWithdraw(b.dataset.id, b.dataset.w === "1"); redraw();
    // then regularise that day's time (prefilled from the punches; Admin can correct and save)
    if (r && typeof adminRegForm === "function") { const e = API.db.employees.find(x => x.id === r.empId); if (e) adminRegForm(e, r.day, redraw); }
  } catch (err) { alert(err.message); }
}

/* ---------- Admin: leave approvals + holiday list ---------- */
TABS.splice(4, 0, ["leaves", "Leaves"], ["holidays", "Holidays"]);
function adLeaves(p) {
  const L = [...API.db.leaves].sort((a, b) => (a.status === "Pending" ? 0 : 1) - (b.status === "Pending" ? 0 : 1) || b.ts - a.ts);
  p.innerHTML = `<div class="scroll"><table class="tbl"><thead><tr><th>Employee</th><th>Type</th><th>From</th><th>To</th><th>Days</th><th>Reason</th><th>Status</th><th></th></tr></thead><tbody>
    ${L.map(l => { const e = API.db.employees.find(x => x.id === l.empId); return `<tr><td>${esc(e?.name || l.empId)}</td><td>${l.type}</td><td>${l.from}</td><td>${l.to}</td><td>${l.days}</td><td>${esc(l.reason)}${lvExtra(l) ? `<div class="muted small">${esc(lvExtra(l))}</div>` : ""}</td><td><span class="pill ${l.status === "Approved" ? "ok" : l.status === "Pending" ? "warn" : "grey"}">${l.status}</span></td>
      <td>${l.status === "Pending" ? `<button class="btn sm" data-a="Approved" data-id="${l.id}">Approve</button> <button class="btn ghost sm" data-a="Rejected" data-id="${l.id}">Reject</button> ` : ""}${wdButtons(l)}</td></tr>`; }).join("") || "<tr><td colspan=8 class=muted>No leave requests.</td></tr>"}</tbody></table></div>
    <p class="muted small">Yearly quotas default to Sick 6 · Casual 9 · Earned 21. Change them per employee in Employees → Edit.</p>`;
  p.querySelector("tbody").onclick = e => { const b = e.target.closest("[data-a]"); if (b) { API.setLeave(b.dataset.id, b.dataset.a); route(); } wdClick(e, route); };
}
function adHolidays(p) {
  const { cyc, html } = holidayList();
  p.innerHTML = `<div class="card"><h2>Add holiday</h2><form id="hf" class="filters" style="margin:0"><div><label>Date</label><input type="date" name="date" required></div><div><label>Name</label><input name="name" required></div>
    <div><label>Type</label><select name="type"><option>Compulsory</option><option>Optional</option></select></div><div style="flex:0"><button class="btn red">Add</button></div></form></div>
    <div class="card"><h2>Holiday list ${cyc.label}</h2><p class="muted small">Tap a holiday to remove it. Please check the festival dates; they move every year.</p>${html}</div>`;
  $("#hf").onsubmit = e => { e.preventDefault(); API.requireAdmin(); const h = Object.fromEntries(new FormData(e.target)); API.db.holidays = API.db.holidays.filter(x => x.date !== h.date).concat(h); LocalServer.save(); route(); };
  p.querySelectorAll("[data-h]").forEach(el => el.onclick = () => { if (confirm("Remove this holiday?")) { API.requireAdmin(); API.db.holidays = API.db.holidays.filter(x => x.date !== el.dataset.h); LocalServer.save(); route(); } });
}
EF.push(["SLQ", "Sick leave / year"], ["CLQ", "Casual leave / year"], ["ELQ", "Earned leave / year"], ["joined", "Joining date (YYYY-MM-DD)"]);

/* ---------- Install as an app (PWA) ---------- */
let installEvt = null;
addEventListener("beforeinstallprompt", e => { installEvt = e; showInstall(); });
function showInstall() {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone || $("#inst")) return;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  if (!installEvt && !ios) return;
  const b = document.createElement("button"); b.id = "inst"; b.className = "btn ghost sm"; b.textContent = "Install app";
  b.style.cssText = "background:#fff;color:var(--red-d);border:0";
  b.onclick = async () => {
    if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; b.remove(); }
    else alert("To install on iPhone: tap the Share button in Safari, then 'Add to Home Screen'.");
  };
  $(".top .sp").after(b);
}
addEventListener("appinstalled", () => $("#inst")?.remove());
showInstall();
