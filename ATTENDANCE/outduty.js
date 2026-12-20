/* Out duty: any user reports official work outside the office (date, time from–to, location, purpose).
 * Admin/HR authorises it; the "Out duty report" lists every request with who authorised it.
 * Stored in att/<co>/attOutDuty/{id} (empId, day, fromT, toT, location, purpose, status, by, byName, at). */
"use strict";

const ods = () => (API.db.outduty ||= []);
// 19 Dec 2026: FGTP = forgot to punch – the user gives the day's in and out time; Admin approves and they become the check-in / check-out
const OD_TYPES = { OD: "Out duty", STL: "Short leave", FGTP: "Forgot to punch" }, odType = o => o.kind === "STL" || o.kind === "FGTP" ? o.kind : "OD";
const odPill = s => `<span class="pill ${s === "Cancelled" ? "grey" : s === "Rejected" ? "bad" : s === "Pending" ? "warn" : "ok"}">${s}</span>`;
const odAuth = o => o.authBy || (o.status === "Approved" ? o.byName : "") || "";

API.applyOutDuty = function ({ kind, day, fromT, toT, location, purpose, authBy, remarks }) {
  kind = kind === "STL" || kind === "FGTP" ? kind : "OD";
  if (kind === "FGTP") return applyFgtp({ day, fromT, toT, purpose, remarks });
  const me = API.me(); if (!me) throw new Error("Sign in first.");
  if (!day) throw new Error("Choose the date.");
  if (!fromT || !toT || toT <= fromT) throw new Error("Give a valid time from and time to.");
  if (kind === "OD" && !String(location || "").trim()) throw new Error("Write the location.");
  if (!String(purpose || "").trim()) throw new Error(kind === "OD" ? "Write the purpose." : "Write the reason.");
  if (!String(authBy || "").trim()) throw new Error("Write the name of the person who authorised it.");
  if (ods().some(o => o.empId === me.id && o.day === day && odType(o) !== "FGTP" && !["Rejected", "Cancelled"].includes(o.status) && !(toT <= o.fromT || fromT >= o.toT)))
    throw new Error("You already have an OD / short leave for this time.");
  ods().push({ id: uid(), empId: me.id, kind, day, fromT, toT, location: String(location || "").trim().slice(0, 200), purpose: String(purpose).trim().slice(0, 300), authBy: String(authBy).trim().slice(0, 80), status: "Pending", ts: Date.now() });
  LocalServer.notify("OUTDUTY", me.id, `${me.name} applied ${OD_TYPES[kind]} on ${day} ${fromT}–${toT}`); LocalServer.save();
};
API.decideOutDuty = function (id, status) {
  const o = ods().find(x => x.id === id), me = API.me(); if (!o || o.status !== "Pending") return;
  if (status === "Cancelled") { if (o.empId !== me.id) throw new Error("Only your own request can be cancelled."); }
  else API.requireAdmin();
  o.status = status; o.by = me.id; o.byName = me.name; o.at = Date.now();
  if (status === "Approved" && odType(o) === "OD") odToPunch(o);
  if (status === "Approved" && odType(o) === "FGTP") fgtpToPunch(o);
  LocalServer.audit(me.id, "outduty-" + status, o.empId + " " + o.day); LocalServer.save();
};
/* 18 Dec 2026: approved OD → its "time to" becomes the day's out time (only when later than the check-out, or no check-out);
   no check-in that day → its "time from" becomes the in time. Same kind of record as an approved regularisation. */
function odToPunch(o) {
  const e = API.db.employees.find(x => x.id === o.empId), at = t => { const [h, m] = t.split(":").map(Number); const d = new Date(o.day + "T00:00"); d.setHours(h, m, 0, 0); return d.getTime(); };
  const evs = API.db.events.filter(x => x.empId === o.empId && x.day === o.day), ins = evs.filter(x => x.kind === "IN"), outs = evs.filter(x => x.kind === "OUT");
  const add = (k, t) => API.db.events.push({ id: "OD-" + o.id + "-" + k, empId: o.empId, day: o.day, kind: k, type: k, ts: at(t), source: "outduty", od: true, office: e?.office || "", note: "Out duty: " + String(o.purpose || "").slice(0, 120) });
  if (!ins.length) add("IN", o.fromT);
  const lastOut = outs.length ? Math.max(...outs.map(x => x.ts)) : 0;
  if (at(o.toT) > lastOut) add("OUT", o.toT);
  API.db.events.sort((a, b) => a.ts - b.ts);
}

/* 19 Dec 2026: forgot to punch – date, time from (in), time to (out), reason, remarks; any past date or today, not the future */
function applyFgtp({ day, fromT, toT, purpose, remarks }) {
  const me = API.me(); if (!me) throw new Error("Sign in first.");
  if (!day) throw new Error("Choose the date.");
  if (day > dayKey(Date.now())) throw new Error("Forgot to punch can only be for today or an earlier date.");
  if (!fromT || !toT || toT <= fromT) throw new Error("Give a valid time from (check-in) and time to (check-out).");
  if (!String(purpose || "").trim()) throw new Error("Write the reason of forgot to punch.");
  if (ods().some(o => o.empId === me.id && o.day === day && odType(o) === "FGTP" && !["Rejected", "Cancelled"].includes(o.status)))
    throw new Error("You already have a forgot to punch request for this date.");
  ods().push({ id: uid(), empId: me.id, kind: "FGTP", day, fromT, toT, location: "", purpose: String(purpose).trim().slice(0, 300), remarks: String(remarks || "").trim().slice(0, 300), authBy: "", status: "Pending", ts: Date.now() });
  LocalServer.notify("OUTDUTY", me.id, `${me.name} applied Forgot to punch on ${day} ${fromT}–${toT}`); LocalServer.save();
}
/* approved FGTP → "time from" is a check-in and "time to" a check-out, marked FGTP. Attendance still uses the day's
   first check-in and last check-out, so each is added only when it is earlier / later than what the day already has. */
function fgtpToPunch(o) {
  const e = API.db.employees.find(x => x.id === o.empId), at = t => { const [h, m] = t.split(":").map(Number); const d = new Date(o.day + "T00:00"); d.setHours(h, m, 0, 0); return d.getTime(); };
  const evs = API.db.events.filter(x => x.empId === o.empId && x.day === o.day), ins = evs.filter(x => x.kind === "IN").map(x => x.ts), outs = evs.filter(x => x.kind === "OUT").map(x => x.ts);
  const add = (k, t) => API.db.events.push({ id: "FG-" + o.id + "-" + k, empId: o.empId, day: o.day, kind: k, type: k, ts: at(t), source: "fgtp", fgtp: true, office: e?.office || "", note: "Forgot to punch: " + String(o.purpose || "").slice(0, 120) });
  if (!ins.length || at(o.fromT) < Math.min(...ins)) add("IN", o.fromT);
  if (!outs.length || at(o.toT) > Math.max(...outs)) add("OUT", o.toT);
  API.db.events.sort((a, b) => a.ts - b.ts);
}

/* 19 Dec 2026: an Admin sees every user's pending OD / STL / FGTP on top of this page too, with Approve / Reject,
   so approvals are found from the bottom-bar "OD / STL" button on the phone as well */
// pending leave this person may approve: Admin / HR – everyone; reporting senior – own team (20 Dec 2026)
function odLeavePend(me) {
  const adm = isAdminRole(me.role), mgrOf = id => API.db.employees.find(e => e.id === id)?.manager;
  return (API.db.leaves || []).filter(l => l.status === "Pending" && !leaveAutoDue(l) && (adm || (l.empId !== me.id && (l.mgr === me.id || mgrOf(l.empId) === me.id))))
    .sort((a, b) => a.from.localeCompare(b.from) || a.ts - b.ts);
}
function odAdminBlock(me) {
  const adm = isAdminRole(me.role), LV = odLeavePend(me);
  if (!adm && !LV.length) return "";
  const nm = id => API.db.employees.find(e => e.id === id)?.name || id, P = adm ? ods().filter(o => o.status === "Pending").sort((a, b) => a.day.localeCompare(b.day) || a.ts - b.ts) : [];
  const hrs = o => { const m = toMin(o.toT) - toMin(o.fromT); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; }, n = P.length + LV.length;
  const left = l => { const e = API.db.employees.find(x => x.id === l.empId); return e ? API.quota(e, l.type) - API.leaveUsed(e.id, l.type, cycleOf(l.from)) : null; };
  const btns = (a, r, id) => `<div class="row" style="gap:8px;margin-top:10px;flex-wrap:nowrap"><button class="btn sm" style="flex:1;min-height:44px" ${a}="${id}">✓ Approve</button><button class="btn ghost sm" style="flex:1;min-height:44px" ${r}="${id}">✕ Reject</button></div>`;
  return `<div class="card" id="odadm"><div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">${adm ? "Approvals – all users" : "Approvals – my team"}</h2>${adm ? `<a href="#/admin/outduty" class="small">Full report ›</a>` : ""}</div>
    <p class="muted small" style="margin:4px 0 10px">${n ? `${n} pending${P.length ? ` · ${P.length} OD / STL / FGTP` : ""}${LV.length ? ` · ${LV.length} leave` : ""}` : "Nothing pending right now."}</p>
    ${n > 1 ? `<button class="btn sm" id="odaall" style="width:100%;min-height:44px;margin-bottom:10px">✓ Approve all pending (${n})</button>` : ""}
    ${P.map(o => `<div class="od-card"><div class="row" style="gap:8px;align-items:flex-start;flex-wrap:nowrap"><div style="flex:1;min-width:0"><b>${esc(nm(o.empId))}</b> <span class="odk ${odType(o)}">${odType(o)}</span>
        <div class="muted small">${fmtDay(o.day)} · ${o.fromT}–${o.toT} · ${hrs(o)}</div>
        <div class="small" style="margin-top:4px">${o.location ? "📍 " + esc(o.location) + " · " : ""}${esc(o.purpose)}${o.remarks ? ` · <span class="muted">${esc(o.remarks)}</span>` : ""}${odAuth(o) ? `<div class="muted small">Authorised by ${esc(odAuth(o))}</div>` : ""}</div></div>
        <div style="flex:none">${odPill(o.status)}</div></div>${btns("data-aa", "data-ar", o.id)}</div>`).join("")}
    ${LV.map(l => { const lf = left(l); return `<div class="od-card"><div class="row" style="gap:8px;align-items:flex-start;flex-wrap:nowrap"><div style="flex:1;min-width:0"><b>${esc(nm(l.empId))}</b> <span class="odk LV">Leave</span>
        <div class="muted small">${esc(lvName(l.type))} · ${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""} · <b>${l.days} day(s)</b>${l.half ? " · " + lvHalfName(l.half) : ""}</div>
        <div class="small" style="margin-top:4px">${esc(l.reason || "")}${lvExtra(l) ? `<div class="muted small">${esc(lvExtra(l))}</div>` : ""}${lf != null ? `<div class="muted small">${esc(l.type)} in hand (incl. this): ${lf}</div>` : ""}</div></div>
        <div style="flex:none"><span class="pill warn">Pending</span></div></div>${btns("data-la", "data-lr", l.id)}</div>`; }).join("")}</div>`;
}
function odAdminBind(redraw) {
  const nm = id => API.db.employees.find(e => e.id === id)?.name || id;
  const ok = o => odType(o) === "OD" ? confirm(`Approve this out duty? ${o.toT} will be ${nm(o.empId)}'s out time on ${fmtDay(o.day)} (if later than the check-out).`)
    : odType(o) === "FGTP" ? confirm(`Approve this forgot to punch? ${nm(o.empId)} on ${fmtDay(o.day)}: check-in ${o.fromT} (FGTP) and check-out ${o.toT} (FGTP).`) : confirm(`Approve this short leave of ${nm(o.empId)} on ${fmtDay(o.day)}?`);
  app.querySelectorAll("[data-aa]").forEach(b => b.onclick = () => { const o = ods().find(x => x.id === b.dataset.aa); if (!o || !ok(o)) return; try { API.decideOutDuty(o.id, "Approved"); } catch (e) { return alert(e.message); } redraw(); });
  app.querySelectorAll("[data-ar]").forEach(b => b.onclick = () => { if (!confirm("Reject this request?")) return; try { API.decideOutDuty(b.dataset.ar, "Rejected"); } catch (e) { return alert(e.message); } redraw(); });
  app.querySelectorAll("[data-la]").forEach(b => b.onclick = () => { const l = API.db.leaves.find(x => x.id === b.dataset.la); if (!l) return;
    if (!confirm(`Approve ${l.days} day(s) ${lvName(l.type)} of ${nm(l.empId)} (${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""})? Attendance will show "Leave applied" on these days.`)) return;
    try { API.setLeave(l.id, "Approved"); } catch (e) { return alert(e.message); } redraw(); });
  app.querySelectorAll("[data-lr]").forEach(b => b.onclick = () => { if (!confirm("Reject this leave?")) return; try { API.setLeave(b.dataset.lr, "Rejected"); } catch (e) { return alert(e.message); } redraw(); });
  const all = app.querySelector("#odaall"); if (all) all.onclick = () => { const me = API.me(), P = isAdminRole(me.role) ? ods().filter(o => o.status === "Pending") : [], LV = odLeavePend(me);
    if (!confirm(`Approve all ${P.length + LV.length} pending request(s)? OD "time to" becomes the out time; FGTP times become check-in / check-out; leave shows as "Leave applied" in attendance.`)) return;
    let n = 0; const bad = []; for (const o of P) { try { API.decideOutDuty(o.id, "Approved"); n++; } catch (e) { bad.push(e.message); } }
    for (const l of LV) { try { API.setLeave(l.id, "Approved"); n++; } catch (e) { bad.push(e.message); } }
    if (bad.length) alert(`${n} approved, ${bad.length} not: ${bad[0]}`); redraw(); };
}

/* ---------- user: leave in the OD / STL / FGTP window (20 Dec 2026) ---------- */
let OD_KIND = "OD";
const lvName = t => LEAVE_TYPES.find(x => x[0] === t)?.[1] || t;
function lvBox(me) {
  const cyc = cycleOf(dayKey(Date.now())), tmr = (d => { d.setDate(d.getDate() + 1); return dayKey(d.getTime()); })(new Date());
  const B = LEAVE_TYPES.map(([t, name]) => { const q = API.quota(me, t), u = API.leaveUsed(me.id, t, cyc); return { t, name, q, u, left: q - u }; });
  const sum = k => B.reduce((s, b) => s + (+b[k] || 0), 0);
  const mine = API.db.leaves.filter(l => l.empId === me.id).sort((a, b) => b.ts - a.ts).slice(0, 10);
  return `<div id="lvbox" hidden>
    <div class="lvbal"><div class="row" style="justify-content:space-between;align-items:center"><b>My leave balance</b><span class="muted small">Cycle ${cyc.label}</span></div>
      <table class="tbl"><thead><tr><th>Leave type</th><th>Total</th><th>Taken</th><th>In hand</th></tr></thead><tbody>
      ${B.map(b => `<tr><td>${esc(b.name)} <span class="muted small">(${esc(b.t)})</span></td><td>${b.q}</td><td>${b.u}</td><td><b>${b.left}</b></td></tr>${(sp => sp.show ? `<tr class="lvsub"><td>↳ ${esc(b.name)} (encashable)</td><td>${sp.encTotal}</td><td>${sp.encTaken}</td><td>${sp.encash}</td></tr><tr class="lvsub"><td>↳ ${esc(b.name)} (compulsory to be taken)</td><td>${sp.must}</td><td>${sp.mustTaken}</td><td>${sp.mustLeft}</td></tr>` : "")(lvSplit(me, b.t))}`).join("")}
      <tr class="lvtot"><td><b>All leave</b></td><td><b>${sum("q")}</b></td><td><b>${sum("u")}</b></td><td><b>${sum("left")}</b></td></tr></tbody></table>
      <p class="muted small" style="margin:4px 0 0">Taken includes leave waiting for approval.</p></div>
    <form id="lvf"><div class="grid2"><div><label>Leave type</label><select name="type" id="lvtype">${B.map(b => `<option value="${b.t}">${esc(b.name)} – ${b.left} in hand</option>`).join("")}</select></div>
      <div><label>Day</label><select name="half" id="lvhalf"><option value="">Full day</option><option value="1">Half day – first half</option><option value="2">Half day – second half</option></select></div></div>
      <div class="grid2"><div><label id="lvfl">From date</label><input type="date" name="from" id="lvfrom" min="${leaveMinDay()}" required></div><div id="lvtow"><label>To date</label><input type="date" name="to" id="lvto" min="${leaveMinDay()}" required></div></div>
      <div class="lvdays" id="lvdays">Total days: –</div>
      <label>Purpose</label><input name="reason" maxlength="300" placeholder="Reason for the leave" required>
      <label>In absence, who will take care of the duty</label><input name="cover" maxlength="80" placeholder="Name of colleague" required>
      <label>Mobile number active during leave</label><input name="contact" type="tel" inputmode="numeric" maxlength="13" value="${esc(me.mobile || "")}" placeholder="10-digit mobile" required>
      <p class="muted small" style="margin:6px 0 0">Today, future, or back date up to 1 month. Week off between leave days is counted as leave. Admin or your reporting senior approves it (back-dated leave counts in attendance only after approval).</p>
      <div id="lvm"></div><button class="btn red" style="margin-top:12px">Submit leave application</button></form>
    <div class="row" style="justify-content:space-between;align-items:center;margin-top:18px"><h3 style="margin:0">My leave applications</h3><a href="#/leaves" class="small">Withdraw / all ›</a></div>
    ${mine.map(l => `<div class="acc"><div style="flex:1"><b><span class="odk LV">${esc(l.type)}</span> ${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""} · ${l.days} day(s)${l.half ? " · " + lvHalfName(l.half) : ""}</b>
      <div class="muted small">${esc(l.reason || "")}${lvExtra(l) ? " · " + esc(lvExtra(l)) : ""}</div></div>
      <span class="pill ${lvStatus(l) === "Approved" ? "ok" : lvStatus(l) === "Pending" ? "warn" : "grey"}">${lvStatus(l)}</span></div>`).join("") || `<p class="muted">No leave applied.</p>`}</div>`;
}
function lvBind(me) {
  const f = $("#lvf"); if (!f) return;
  const calc = () => {
    const h = f.half.value, from = f.from.value, to = h ? from : f.to.value, out = $("#lvdays");
    $("#lvtow").hidden = !!h; f.to.required = !h; $("#lvfl").textContent = h ? "Date" : "From date";
    f.from.min = leaveMinDay();
    if (from && f.to.value && f.to.value < from) f.to.value = from;
    if (from) f.to.min = from;
    if (!from || !to) { out.innerHTML = "Total days: –"; return; }
    try {
      const sp = h ? { days: halfLeaveDay(me, from).days, note: "" } : leaveSpan(me, from, to);
      const left = API.quota(me, f.type.value) - API.leaveUsed(me.id, f.type.value, cycleOf(sp.from || from));
      out.innerHTML = `Total days: <b>${sp.days}</b>${sp.note ? ` <span class="muted small">(week off between counted)</span>` : ""} · <span style="color:${sp.days > left ? "#c62828" : "inherit"}">in hand ${left}${sp.days > left ? " – not enough" : ""}</span>`;
    } catch (e) { out.innerHTML = `<span style="color:#c62828">${esc(e.message)}</span>`; }
  };
  ["change", "input"].forEach(ev => [f.type, f.half, f.from, f.to].forEach(x => x.addEventListener(ev, calc)));
  calc();
  f.onsubmit = e => { e.preventDefault(); try { API.applyLeave(Object.fromEntries(new FormData(f))); OD_KIND = "LV"; viewOutDuty(); } catch (err) { $("#lvm").innerHTML = `<div class="err">${esc(err.message)}</div>`; } };
}

/* ---------- user: report out duty ---------- */
function viewOutDuty() {
  const me = API.me(), today = dayKey(Date.now());
  const mine = ods().filter(o => o.empId === me.id).sort((a, b) => b.day.localeCompare(a.day) || b.ts - a.ts).slice(0, 30);
  app.innerHTML = `<div class="narrow">${empNav("outduty")}${odAdminBlock(me)}
    <div class="card"><h2>Out duty / Short leave / Forgot to punch / Leave application</h2><p class="muted small">OD = official work outside the office · STL = short personal leave for a few hours · FGTP = forgot to punch: give your in and out time for that day · Leave application = SL / CL / EL for full or half days.</p>
      <form id="odf"><label>Type</label><select name="kind" id="odkind"><option value="OD">🚗 Out duty (OD)</option><option value="STL">⏱ Short leave (STL)</option><option value="FGTP">📝 Forgot to punch (FGTP)</option><option value="LV">🌴 Leave application</option></select>
      <div id="odfields"><label>Date</label><input type="date" name="day" id="odday" value="${today}" required>
      <div class="grid2"><div><label>Time from</label><input type="time" name="fromT" required></div><div><label>Time to</label><input type="time" name="toT" required></div></div>
      <div id="odloc"><label>Location</label><input name="location" maxlength="200" placeholder="Client / site / place"></div>
      <label id="odpl">Purpose</label><input name="purpose" maxlength="300" placeholder="Meeting, delivery, site visit…" required>
      <div id="odrem" hidden><label>Remarks</label><input name="remarks" maxlength="300" placeholder="Anything else Admin should know (optional)"></div>
      <div id="odau"><label>Authorised by</label><input name="authBy" id="odauth" maxlength="80" placeholder="Name of the person who allowed it" required></div>
      <div id="odm"></div><button class="btn red" style="margin-top:12px">Submit</button></div></form>${lvBox(me)}</div>
    <div class="card"><h2>My OD / short leave</h2>${mine.map(o => `<div class="acc"><div style="flex:1"><b><span class="odk ${odType(o)}">${odType(o)}</span> ${fmtDay(o.day)} · ${o.fromT}–${o.toT}</b>
      <div class="muted small">${o.location ? "📍 " + esc(o.location) + " · " : ""}${esc(o.purpose)}${o.remarks ? " · " + esc(o.remarks) : ""}${odAuth(o) ? ` · authorised by ${esc(odAuth(o))}` : ""}</div></div>
      ${odPill(o.status)}${o.status === "Pending" ? ` <button class="btn ghost sm" data-c="${o.id}">Cancel</button>` : ""}</div>`).join("") || `<p class="muted">Nothing reported yet.</p>`}</div></div>`;
  const kSync = () => { const k = $("#odf").kind.value, fg = k === "FGTP", lv = k === "LV"; OD_KIND = k;
    $("#odfields").hidden = lv; $("#lvbox").hidden = !lv; $("#odf").querySelectorAll("#odfields [required], #odfields [data-req]").forEach(x => { if (lv) { if (x.required) { x.dataset.req = 1; x.required = false; } } else if (x.dataset.req) { x.required = true; delete x.dataset.req; } });
    if (lv) return;
    $("#odloc").hidden = k !== "OD"; $("#odrem").hidden = !fg; $("#odau").hidden = fg; $("#odauth").required = !fg;
    $("#odpl").textContent = fg ? "Reason of forgot to punch" : k === "STL" ? "Reason" : "Purpose";
    $("#odf").purpose.placeholder = fg ? "e.g. phone battery dead, location was off…" : k === "STL" ? "Personal work…" : "Meeting, delivery, site visit…";
    $("#odf").fromT.title = fg ? "Check-in time" : ""; $("#odf").toT.title = fg ? "Check-out time" : "";
    if (fg) $("#odday").max = today; else $("#odday").removeAttribute("max"); };
  $("#odkind").value = OD_KIND; $("#odkind").onchange = kSync; kSync(); lvBind(me);
  $("#odf").onsubmit = e => { e.preventDefault(); if ($("#odf").kind.value === "LV") return; try { API.applyOutDuty(Object.fromEntries(new FormData(e.target))); viewOutDuty(); } catch (err) { $("#odm").innerHTML = `<div class="err">${esc(err.message)}</div>`; } };
  app.querySelectorAll("[data-c]").forEach(b => b.onclick = () => { try { API.decideOutDuty(b.dataset.c, "Cancelled"); } catch (e) { return alert(e.message); } viewOutDuty(); });
  odAdminBind(viewOutDuty);
}

/* ---------- admin: out duty report + authorise ---------- */
let OD_F = null;
/* admin portal: leave applications waiting for approval, on the OD / STL / FGTP report page (20 Dec 2026) */
function odLeaveCard(me) {
  const LV = odLeavePend(me), nm = id => API.db.employees.find(e => e.id === id)?.name || id;
  const left = l => { const e = API.db.employees.find(x => x.id === l.empId); return e ? API.quota(e, l.type) - API.leaveUsed(e.id, l.type, cycleOf(l.from)) : "—"; };
  return `<div class="card" id="lvcard"><div class="row" style="justify-content:space-between;align-items:center"><h2 style="margin:0">Leave applications – pending approval${LV.length ? ` (${LV.length})` : ""}</h2><a href="#/admin/leaves" class="small">All leave requests ›</a></div>
    ${LV.length ? `${LV.length > 1 ? `<button class="btn sm" id="lcall" style="margin:10px 0">✓ Approve all leave (${LV.length})</button>` : ""}
    <div class="scroll" style="margin-top:8px"><table class="tbl"><thead><tr><th>User</th><th>Leave type</th><th>From</th><th>To</th><th>Days</th><th>Purpose</th><th>Duty / mobile during leave</th><th>In hand (incl. this)</th><th></th></tr></thead><tbody>
    ${LV.map(l => `<tr><td><b>${esc(nm(l.empId))}</b><div class="muted small">${esc(l.empId)}</div></td><td>${esc(lvName(l.type))}${l.half ? `<div class="muted small">${lvHalfName(l.half)}</div>` : ""}</td><td>${fmtDay(l.from)}</td><td>${fmtDay(l.to)}</td><td><b>${l.days}</b></td>
      <td>${esc(l.reason || "")}</td><td class="small">${esc(lvExtra(l)) || "—"}</td><td>${left(l)}</td>
      <td style="white-space:nowrap"><button class="btn sm" data-lca="${l.id}">✓ Approve</button> <button class="btn ghost sm" data-lcr="${l.id}">✕ Reject</button></td></tr>`).join("")}</tbody></table></div>`
    : `<p class="muted small" style="margin:6px 0 0">No leave waiting for approval.</p>`}</div>`;
}
function odLeaveBind(root, redraw) {
  const nm = id => API.db.employees.find(e => e.id === id)?.name || id;
  root.querySelectorAll("[data-lca]").forEach(b => b.onclick = () => { const l = API.db.leaves.find(x => x.id === b.dataset.lca); if (!l) return;
    if (!confirm(`Approve ${l.days} day(s) ${lvName(l.type)} of ${nm(l.empId)} (${fmtDay(l.from)}${l.to !== l.from ? " to " + fmtDay(l.to) : ""})? Attendance will show "Leave applied" on these days.`)) return;
    try { API.setLeave(l.id, "Approved"); } catch (e) { return alert(e.message); } redraw(); });
  root.querySelectorAll("[data-lcr]").forEach(b => b.onclick = () => { if (!confirm("Reject this leave?")) return; try { API.setLeave(b.dataset.lcr, "Rejected"); } catch (e) { return alert(e.message); } redraw(); });
  const all = root.querySelector("#lcall"); if (all) all.onclick = () => { const LV = odLeavePend(API.me()); if (!confirm(`Approve all ${LV.length} leave application(s)?`)) return;
    let n = 0; const bad = []; for (const l of LV) { try { API.setLeave(l.id, "Approved"); n++; } catch (e) { bad.push(e.message); } } if (bad.length) alert(`${n} approved, ${bad.length} not: ${bad[0]}`); redraw(); };
}
function adOutDuty(p) {
  const t = dayKey(Date.now());
  // 19 Dec 2026: on a phone it opens on Pending; the dates reach back to the oldest pending request so none is missed
  if (!OD_F) { const pd = ods().filter(o => o.status === "Pending").map(o => o.day).sort(), ms = t.slice(0, 8) + "01";
    OD_F = { from: pd[0] && pd[0] < ms ? pd[0] : ms, to: pd.length && pd[pd.length - 1] > t ? pd[pd.length - 1] : t, emp: "", st: matchMedia("(max-width:760px)").matches && pd.length ? "Pending" : "", k: "" }; }
  const emps = API.db.employees.slice().sort((a, b) => String(a.name).localeCompare(b.name)), nm = id => API.db.employees.find(e => e.id === id)?.name || id;
  const L = ods().filter(o => o.day >= OD_F.from && o.day <= OD_F.to && (!OD_F.emp || o.empId === OD_F.emp) && (!OD_F.st || o.status === OD_F.st) && (!OD_F.k || odType(o) === OD_F.k))
    .sort((a, b) => b.day.localeCompare(a.day) || a.fromT.localeCompare(b.fromT));
  const PEND = L.filter(o => o.status === "Pending");
  const hrs = o => { const m = toMin(o.toT) - toMin(o.fromT); return `${Math.floor(m / 60)}h ${pad(m % 60)}m`; };
  p.innerHTML = `${odLeaveCard(API.me())}<div class="card"><h2 style="margin-top:0">OD / Short leave / Forgot to punch report</h2>
    <div class="filters"><div><label>From</label><input type="date" id="odfr" value="${OD_F.from}"></div><div><label>To</label><input type="date" id="odto" value="${OD_F.to}"></div>
      <div><label>User</label><select id="odem"><option value="">All users</option>${emps.map(e => `<option value="${esc(e.id)}" ${e.id === OD_F.emp ? "selected" : ""}>${esc(e.name)}</option>`).join("")}</select></div>
      <div><label>Type</label><select id="odk"><option value="">All types</option><option value="OD" ${OD_F.k === "OD" ? "selected" : ""}>Out duty (OD)</option><option value="STL" ${OD_F.k === "STL" ? "selected" : ""}>Short leave (STL)</option><option value="FGTP" ${OD_F.k === "FGTP" ? "selected" : ""}>Forgot to punch (FGTP)</option></select></div>
      <div><label>Status</label><select id="odst">${["", "Pending", "Approved", "Rejected", "Cancelled"].map(s => `<option value="${s}" ${s === OD_F.st ? "selected" : ""}>${s || "All"}</option>`).join("")}</select></div>
      <div style="flex:0"><button class="btn ghost" id="odcsv">⬇ Excel (CSV)</button></div></div>
    <p class="muted small">${L.filter(o => odType(o) === "OD").length} OD · ${L.filter(o => odType(o) === "STL").length} STL · ${L.filter(o => odType(o) === "FGTP").length} FGTP · ${L.length} record(s)${PEND.length ? ` · <b>${PEND.length} pending</b>` : ""}</p>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn sm" id="odsel" disabled>Approve selected (0)</button><button class="btn ghost sm" id="odall" ${PEND.length ? "" : "disabled"}>Approve all pending (${PEND.length})</button>${PEND.length ? "" : `<span class="muted small">Nothing pending – tick boxes appear on pending requests</span>`}</div>
    ${L.length ? `<div class="od-cards">${PEND.length ? `<label class="od-all"><input type="checkbox" id="odck2" style="width:auto"> Select all pending (${PEND.length})</label>` : ""}${L.map(o => `<div class="od-card">
      <div class="row" style="gap:8px;align-items:flex-start;flex-wrap:nowrap">${o.status === "Pending" ? `<input type="checkbox" class="odc" data-id="${o.id}" style="width:22px;height:22px;margin-top:2px;flex:none">` : ""}
        <div style="flex:1;min-width:0"><b>${esc(nm(o.empId))}</b> <span class="odk ${odType(o)}">${odType(o)}</span>
          <div class="muted small">${fmtDay(o.day)} · ${o.fromT}–${o.toT} · ${hrs(o)}</div>
          <div class="small" style="margin-top:4px">${o.location ? "📍 " + esc(o.location) + " · " : ""}${esc(o.purpose)}${o.remarks ? ` · <span class="muted">${esc(o.remarks)}</span>` : ""}${odAuth(o) ? `<div class="muted small">Authorised by ${esc(odAuth(o))}</div>` : ""}</div></div>
        <div style="flex:none">${odPill(o.status)}</div></div>
      ${o.status === "Pending" ? `<div class="row" style="gap:8px;margin-top:10px;flex-wrap:nowrap"><button class="btn sm" style="flex:1" data-oa="${o.id}">✓ Approve</button><button class="btn ghost sm" style="flex:1" data-or="${o.id}">✕ Reject</button></div>` : ""}</div>`).join("")}</div>
    <div class="scroll od-wide"><table class="tbl"><thead><tr><th style="width:34px">${PEND.length ? `<input type="checkbox" id="odck" title="Select all pending" style="width:auto">` : ""}</th><th>User name</th><th>Type</th><th>Date</th><th>Time from</th><th>Time to</th><th>Hours</th><th>Location</th><th>Purpose / reason</th><th>Status</th><th>Authorised by</th></tr></thead><tbody>
    ${L.map(o => `<tr><td>${o.status === "Pending" ? `<input type="checkbox" class="odc" data-id="${o.id}" style="width:auto">` : ""}</td><td><b>${esc(nm(o.empId))}</b></td><td><span class="odk ${odType(o)}">${odType(o)}</span></td><td>${fmtDay(o.day)}</td><td>${o.fromT}</td><td>${o.toT}</td><td>${hrs(o)}</td><td>${esc(o.location || "—")}</td><td>${esc(o.purpose)}${o.remarks ? `<div class="muted small">Remarks: ${esc(o.remarks)}</div>` : ""}</td><td>${odPill(o.status)}${o.status === "Pending" ? `<div class="row" style="gap:6px;margin-top:6px;flex-wrap:nowrap"><button class="btn sm" data-oa="${o.id}">Approve</button><button class="btn ghost sm" data-or="${o.id}">Reject</button></div>` : ""}</td>
      <td>${esc(odAuth(o) || "—")}</td>
</tr>`).join("")}</tbody></table></div>`
    : `<p class="muted" style="text-align:center;padding:24px">No OD / short leave / forgot to punch in this period.</p>`}</div>`;
  const re = () => { OD_F = { from: $("#odfr").value, to: $("#odto").value, emp: $("#odem").value, st: $("#odst").value, k: $("#odk").value }; adOutDuty(p); };
  ["#odfr", "#odto", "#odem", "#odst", "#odk"].forEach(s => $(s).onchange = re);
  const act = (id, st) => { const o = ods().find(x => x.id === id);
    if (st === "Approved" && o && odType(o) === "OD" && !confirm(`Approve this out duty? ${o.toT} will be ${nm(o.empId)}'s out time on ${fmtDay(o.day)} (if later than the check-out).`)) return;
    if (st === "Approved" && o && odType(o) === "FGTP" && !confirm(`Approve this forgot to punch? ${nm(o.empId)} on ${fmtDay(o.day)}: check-in ${o.fromT} (FGTP) and check-out ${o.toT} (FGTP). Attendance still shows the day's first check-in and last check-out.`)) return;
    try { API.decideOutDuty(id, st); } catch (e) { return alert(e.message); } adOutDuty(p); };
  p.querySelectorAll("[data-oa]").forEach(b => b.onclick = () => act(b.dataset.oa, "Approved"));
  p.querySelectorAll("[data-or]").forEach(b => b.onclick = () => act(b.dataset.or, "Rejected"));
  // 18 Dec 2026: select and approve many at once; approving an OD also sets its out time, same as one by one
  const picked = () => [...new Set([...p.querySelectorAll(".odc:checked")].map(c => c.dataset.id))];
  const sync = () => { const n = picked().length, b = $("#odsel"); if (b) { b.disabled = !n; b.textContent = `Approve selected (${n})`; } [$("#odck"), $("#odck2")].forEach(all => { if (all) all.checked = n && n === PEND.length; }); };
  p.querySelectorAll(".odc").forEach(c => c.onchange = sync);
  if ($("#odck")) $("#odck").onchange = e => { p.querySelectorAll(".od-wide .odc").forEach(c => c.checked = e.target.checked); sync(); };
  if ($("#odck2")) $("#odck2").onchange = e => { p.querySelectorAll(".od-cards .odc").forEach(c => c.checked = e.target.checked); sync(); };
  const many = ids => { if (!ids.length) return; const n = ids.filter(id => odType(ods().find(o => o.id === id) || {}) === "OD").length, f = ids.filter(id => odType(ods().find(o => o.id === id) || {}) === "FGTP").length;
    if (!confirm(`Approve ${ids.length} request(s)?${n ? ` For ${n} out duty, the "time to" becomes that day's out time (if later than the check-out).` : ""}${f ? ` For ${f} forgot to punch, the times become check-in / check-out (FGTP).` : ""}`)) return;
    let ok = 0; const bad = []; for (const id of ids) { try { API.decideOutDuty(id, "Approved"); ok++; } catch (e) { bad.push(e.message); } }
    if (bad.length) alert(`${ok} approved, ${bad.length} not: ${bad[0]}`); adOutDuty(p); };
  if ($("#odsel")) $("#odsel").onclick = () => many(picked());
  if ($("#odall")) $("#odall").onclick = () => many(PEND.map(o => o.id));
  $("#odcsv").onclick = () => {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["User name", "Type", "Date", "Time from", "Time to", "Hours", "Location", "Purpose / reason", "Remarks", "Status", "Authorised by"]]
      .concat(L.map(o => [nm(o.empId), OD_TYPES[odType(o)], o.day, o.fromT, o.toT, hrs(o), o.location, o.purpose, o.remarks || "", o.status, odAuth(o)]));
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + rows.map(r => r.map(q).join(",")).join("\r\n")], { type: "text/csv" }));
    a.download = `od-stl-fgtp-${OD_F.from}-to-${OD_F.to}.csv`; a.click();
  };
  odLeaveBind(p, () => adOutDuty(p));
}

/* ---------- wiring ---------- */
if (!EMP_TABS.some(t => t[0] === "outduty")) EMP_TABS.splice(EMP_TABS.findIndex(t => t[0] === "leaves") + 1, 0, ["outduty", "OD / STL / FGTP"]);
{ const att = NAV.find(n => Array.isArray(n[2]) && n[2].some(x => x[0] === "reports")); if (att && !att[2].some(x => x[0] === "outduty")) att[2].splice(att[2].findIndex(x => x[0] === "reports") + 1, 0, ["outduty", "OD / STL / FGTP"]); }
Object.assign(TITLES, { outduty: "OD / STL / FGTP / Leave approvals" });
Object.assign(ADMIN_PAGES, { outduty: adOutDuty });
document.head.insertAdjacentHTML("beforeend", `<style>
#odf input,#odf select{font-size:16px;min-height:44px}
.odseg{display:flex;gap:8px;margin-bottom:6px}.odseg label{flex:1;margin:0}.odseg input{position:absolute;opacity:0;pointer-events:none}
.odseg span{display:block;text-align:center;padding:11px 6px;border:1.5px solid #e5e7eb;border-radius:12px;font-weight:700;cursor:pointer}
.odseg input:checked+span{border-color:#E2382B;background:#fff1f0;color:#b91c1c}
.odk{display:inline-block;font-size:11px;font-weight:800;padding:2px 7px;border-radius:6px;background:#dbeafe;color:#1d4ed8}.odk.STL{background:#fef3c7;color:#92400e}.odk.LV{background:#dcfce7;color:#166534}.lvbal{border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;margin:14px 0 6px;background:#f9fafb}.lvbal .tbl td,.lvbal .tbl th{padding:6px 8px}.lvtot td{border-top:2px solid #e5e7eb}.lvsub td{font-size:12px;color:#4b5563;padding-top:2px!important;padding-bottom:2px!important}.lvsub td:first-child{padding-left:14px!important}.lvdays{margin-top:10px;padding:8px 12px;border-radius:10px;background:#eef2ff;font-size:.95rem}.odk.FGTP{background:#ede9fe;color:#5b21b6}
.od-cards{display:none}#odadm .od-card{margin-bottom:10px}.od-card{border:1px solid #e5e7eb;border-radius:14px;padding:12px;margin-bottom:10px;background:#fff}.od-all{display:flex;gap:8px;align-items:center;font-weight:600;margin:4px 2px 10px}
.lvbal .tbl{width:100%;font-size:13px}.lvbal .tbl th{font-size:11px}#lvf input[type=date]{min-width:0;width:100%}
@media (max-width:520px){#lvf .grid2{grid-template-columns:1fr}.lvbal .tbl td,.lvbal .tbl th{padding:5px 4px}}
@media (max-width:760px){.od-wide{display:none}.od-cards{display:block}#odsel,#odall{flex:1;min-height:44px}.od-card .btn{min-height:44px}}
@media (max-width:760px){#odf .grid2{grid-template-columns:1fr 1fr;gap:10px}#odf .btn{width:100%;min-height:48px}
.narrow .tabs{overflow-x:auto;white-space:nowrap;flex-wrap:nowrap;-webkit-overflow-scrolling:touch;scrollbar-width:none}.narrow .tabs::-webkit-scrollbar{display:none}
.acc .pill{flex:none}}</style>`);
