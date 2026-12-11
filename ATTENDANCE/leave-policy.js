/* Leave cycles and leave policies (5-step wizard), policy-based quotas and approval rules, 24-hour time setting */
const LP = {
  S: () => API.db.settings,
  cycles() { const S = this.S(); if (!Array.isArray(S.leaveCycles) || !S.leaveCycles.length) { const c = cycleOf(dayKey(Date.now())); S.leaveCycles = [{ id: "LC" + c.from.slice(0, 4), name: `${c.from.slice(0, 4)}-${c.to.slice(2, 4)}`, from: c.from, to: c.to }]; } return S.leaveCycles; },
  policies() { const S = this.S(); if (!Array.isArray(S.leavePolicies)) S.leavePolicies = []; return S.leavePolicies; },
  cycleFor(day) { return this.cycles().find(c => day >= c.from && day <= c.to) || null; },
  covers(p, e) { return (p.users || []).includes(e.id) || (p.roles || []).includes(e.role || "employee") || (p.companies || []).includes(typeof companyOf === "function" ? companyOf(e) : ""); },
  policyOf(e, day = dayKey(Date.now())) { const c = this.cycleFor(day); return c ? this.policies().find(p => p.cycleId === c.id && this.covers(p, e)) || null : null; },
  save() { if (API.saveSettings) API.saveSettings(this.S()); else LocalServer.save(); }
};
/* quota: per-employee value > policy limit (with monthly / 15-day accrual) > default */
const _lpQuota = API.quota.bind(API);
API.quota = function (emp, t) {
  const v = emp[t + "Q"]; if (!(v === "" || v == null)) return +v;
  const today = dayKey(Date.now()), p = LP.policyOf(emp, today);
  if (!p) return _lpQuota(emp, t);
  const r = (p.leaves || []).find(x => x.code === t); if (!r) return 0;
  const c = LP.cycleFor(today), days = Math.max(0, (new Date(today) - new Date(c.from)) / 864e5);
  let q = +r.limit || Infinity;
  if (+r.monthly) q = Math.min(q, Math.floor(days / 30.44 + 1) * +r.monthly);
  else if (+r.every15) q = Math.min(q, Math.floor(days / 15 + 1) * +r.every15);
  return q === Infinity ? 0 : q;
};
/* Encashed leave (11 Dec 2026): Admin removes days from an employee's balance as on date (e.g. EL paid out).
 * Stored on the employee: leaveAdj = [{ id, code, days, cyc: cycle start, note, by, at }]. Lowers this cycle's balance
 * everywhere (user screen, reports) and what is carried forward at end of cycle. Admin can undo an entry. */
function leaveDeducted(emp, code, cycFrom) { return (emp?.leaveAdj || []).filter(a => a.code === code && a.cyc === cycFrom).reduce((s, a) => s + (+a.days || 0), 0); }
const _adjQuota = API.quota.bind(API);
API.quota = function (emp, t) { return _adjQuota(emp, t) - leaveDeducted(emp, t, cycleOf(dayKey(Date.now())).from); };

/* approval rule: manager | either | both */
const _lpSetLeave = API.setLeave;
API.setLeave = function (id, status) {
  const l = API.db.leaves.find(x => x.id === id), me = API.me();
  if (!l || status === "Cancelled") return _lpSetLeave.call(API, id, status);
  const emp = API.db.employees.find(e => e.id === l.empId), p = emp && LP.policyOf(emp, l.from), rule = p?.approval || "either";
  const isMgr = emp?.manager === me.id && !isAdminRole(me.role), hasMgr = !!API.db.employees.find(e => e.id === emp?.manager);
  if (status === "Approved" && rule === "both" && hasMgr) {
    if (isMgr) l.mgrOk = me.id; else { API.requireAdmin(); l.admOk = me.id; }
    if (!(l.mgrOk && l.admOk)) { l.reason = String(l.reason || "").replace(/ \[(Manager|Admin) approved.*\]$/, "") + (l.mgrOk ? " [Manager approved, waiting for admin]" : " [Admin approved, waiting for manager]"); LocalServer.audit(me.id, "leave-partial", id); LocalServer.save(); return; }
    l.reason = String(l.reason || "").replace(/ \[(Manager|Admin) approved.*\]$/, "");
  }
  if (rule === "manager" && hasMgr && !isMgr && !isAdminRole(me.role)) throw new Error("Only the reporting manager can approve this leave.");
  return _lpSetLeave.call(API, id, status);
};

const fmtD = d => new Date(d + "T12:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
function renderLeaveCycles(s) {
  const C = LP.cycles(), P = LP.policies();
  s.innerHTML = `<div class="row" style="justify-content:space-between"><h3 style="margin:0">Leave cycles</h3><button class="btn red sm" id="lcnew">Create leave cycle</button></div>
    <table class="tbl" style="margin-top:10px"><thead><tr><th>Leave cycle name</th><th>Leave cycle</th><th>Total leave policies</th><th></th><th></th></tr></thead><tbody>
    ${C.map((c, i) => { const n = P.filter(p => p.cycleId === c.id).length; return `<tr><td>${esc(c.name)}</td><td>${fmtD(c.from)} to ${fmtD(c.to)}</td><td>${n} <button class="btn ghost sm" data-cv="${i}">View</button></td>
      <td><button class="btn sm" data-ca="${i}">Add leave policy</button></td><td><button class="btn ghost sm" data-ce="${i}">Edit</button> <button class="btn ghost sm" data-cd="${i}">Delete</button></td></tr>`; }).join("")}</tbody></table>
    <p class="muted small">A leave policy sets each leave type's limit, accrual, carry forward and encashment, who gets the leave e-mail and how leave is approved. Users not in any policy use the leave type defaults.</p>`;
  $("#lcnew", s).onclick = () => cycleForm(null);
  s.querySelectorAll("[data-ce]").forEach(b => b.onclick = () => cycleForm(+b.dataset.ce));
  s.querySelectorAll("[data-cd]").forEach(b => b.onclick = () => { const c = C[b.dataset.cd]; if (P.some(p => p.cycleId === c.id)) return alert("Delete this cycle's leave policies first."); if (confirm(`Delete leave cycle ${c.name}?`)) { API.requireAdmin(); C.splice(+b.dataset.cd, 1); LP.save(); route(); } });
  s.querySelectorAll("[data-ca]").forEach(b => b.onclick = () => policyWizard({ cycleId: C[b.dataset.ca].id }));
  s.querySelectorAll("[data-cv]").forEach(b => b.onclick = () => policyList(C[b.dataset.cv]));
}
function cycleForm(i) {
  const C = LP.cycles(), c = i == null ? { name: "", from: "", to: "" } : C[i];
  const m = modal(`<h2>${i == null ? "Create" : "Edit"} leave cycle</h2><form id="cyf"><label>Leave cycle name</label><input name="name" value="${esc(c.name)}" placeholder="e.g. 2027-28" required>
    <div class="grid2"><div><label>From</label><input type="date" name="from" value="${c.from}" required></div><div><label>To</label><input type="date" name="to" value="${c.to}" required></div></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button><button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  $("#cyf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const d = Object.fromEntries(new FormData(e.target));
    if (d.to <= d.from) return alert("'To' must be after 'From'.");
    if (C.some((x, j) => j !== i && !(d.to < x.from || d.from > x.to))) return alert("This cycle overlaps another leave cycle.");
    if (i == null) C.push({ id: "LC" + uid(), ...d }); else Object.assign(C[i], d);
    LP.save(); m.remove(); route();
  };
}
function policyList(c) {
  const P = LP.policies(), list = P.filter(p => p.cycleId === c.id);
  const cnt = p => API.db.employees.filter(e => LP.covers(p, e)).length;
  const m = modal(`<h2>Total leave policies for leave cycle – ${esc(c.name)}</h2><table class="tbl"><thead><tr><th>Leave policy name</th><th>Assigned users</th><th></th></tr></thead><tbody>
    ${list.map(p => `<tr><td>${esc(p.name)}</td><td>${cnt(p)}</td><td><button class="btn ghost sm" data-pe="${p.id}">Edit</button> <button class="btn ghost sm" data-pa="${p.id}">Assign users</button> <button class="btn ghost sm" data-pd="${p.id}">Delete</button></td></tr>`).join("") || `<tr><td colspan=3 class=muted>No leave policy yet.</td></tr>`}</tbody></table>
    <div class="row" style="margin-top:14px"><button class="btn ghost" data-close>Close</button></div>`);
  m.querySelectorAll("[data-pe],[data-pa]").forEach(b => b.onclick = () => { m.remove(); policyWizard(JSON.parse(JSON.stringify(P.find(p => p.id === (b.dataset.pe || b.dataset.pa)))), b.dataset.pa ? 5 : 1); });
  m.querySelectorAll("[data-pd]").forEach(b => b.onclick = () => { if (!confirm("Delete this leave policy?")) return; API.requireAdmin(); P.splice(P.findIndex(p => p.id === b.dataset.pd), 1); LP.save(); m.remove(); route(); });
}
function policyWizard(p, start = 1) {
  const D = API.db, P = LP.policies(), isNew = !p.id;
  p = { name: "", payOT: false, compOff: false, leaves: D.leaveTypes.map(t => ({ code: t.code, limit: +t.quota || 0, monthly: "", every15: "", carry: t.carry ? +t.maxCarry || 0 : "", encash: "" })),
    notifyAdmins: D.employees.filter(e => e.role === "admin").map(e => e.id), notifyUser: false, approval: "either", users: [], roles: [], companies: [], ...p };
  let step = start;
  const m = modal(`<div id="pw" style="min-width:min(900px,90vw)"></div>`);
  const steps = ["Basic details", "OT usage and compensatory off", "Select leaves", "Leave application settings", "Assign leave policy"];
  const ltName = c => D.leaveTypes.find(t => t.code === c)?.name || c;
  const admins = D.employees.filter(e => isAdminRole(e.role));
  const collect = () => {
    const w = $("#pw", m), msg = t => { $("#pwm", w).innerHTML = `<div class="err">${t}</div>`; return false; };
    if (step === 1) {
      p.name = $("#pn", w).value.trim(); if (!p.name) return msg("Enter the leave policy name.");
      if (P.some(x => x.id !== p.id && x.cycleId === p.cycleId && x.name.toLowerCase() === p.name.toLowerCase())) return msg("A policy with this name already exists in this cycle.");
      if ($("#pinh", w)?.checked) { const src = P.find(x => x.id === $("#pinhs", w).value); if (src) Object.assign(p, JSON.parse(JSON.stringify({ payOT: src.payOT, compOff: src.compOff, leaves: src.leaves, notifyAdmins: src.notifyAdmins, notifyUser: src.notifyUser, approval: src.approval }))); }
    }
    if (step === 2) { p.payOT = $("#pot", w).checked; p.compOff = $("#pco", w).checked; }
    if (step === 3 && !p.leaves.length) return msg("Add at least one leave.");
    if (step === 4) { p.notifyAdmins = $("#pna", w).checked ? [...w.querySelectorAll(".pad:checked")].map(x => x.value) : []; p.notifyUser = $("#pnu", w).checked; p.approval = w.querySelector("[name=pap]:checked")?.value || "either"; }
    return true;
  };
  const saveP = () => {
    API.requireAdmin();
    const clash = D.employees.filter(e => LP.covers(p, e) && P.some(x => x.id !== p.id && x.cycleId === p.cycleId && LP.covers(x, e)));
    if (clash.length && !confirm(`${clash.length} user(s) are already in another policy of this cycle (${clash.slice(0, 3).map(e => e.name).join(", ")}${clash.length > 3 ? "…" : ""}). The first policy in the list will apply to them. Save anyway?`)) return;
    if (!p.id) { p.id = "LP" + uid(); P.push(p); } else P[P.findIndex(x => x.id === p.id)] = p;
    LocalServer.audit(API.me().id, "leave-policy", p.name); LP.save(); m.remove(); route();
  };
  const draw = () => {
    const w = $("#pw", m);
    const bar = `<div class="row" style="gap:6px;margin:6px 0 14px;flex-wrap:wrap">${steps.map((t, i) => `<span class="pill ${i + 1 < step ? "ok" : i + 1 === step ? "warn" : "grey"}">${i + 1}. ${t}</span>`).join("")}</div>`;
    let body = "";
    if (step === 1) body = `<label>Leave policy name</label><input id="pn" value="${esc(p.name)}">
      ${P.filter(x => x.id !== p.id).length ? `<label class="opt"><input type="checkbox" id="pinh"> <span>Inherit leave policy</span></label><select id="pinhs" hidden>${P.filter(x => x.id !== p.id).map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join("")}</select>` : ""}`;
    if (step === 2) body = `<h3>OT settings</h3><label class="opt"><input type="checkbox" id="pot" ${p.payOT ? "checked" : ""}> <span>Pay for OT hours</span></label><p class="muted small">The OT report can be downloaded from the attendance reports to calculate the payment.</p>
      <label class="opt"><input type="checkbox" id="pco" ${p.compOff ? "checked" : ""}> <span>Convert OT hours into compensatory off</span></label>`;
    if (step === 3) {
      const free = D.leaveTypes.filter(t => !p.leaves.some(r => r.code === t.code));
      body = `<div class="scroll"><table class="tbl"><thead><tr><th>Leave name</th><th>Cycle limit</th><th>Monthly assigned leaves</th><th>Leaves assigned every 15 days</th><th>Carry forward limit</th><th>Encashment limit</th><th></th></tr></thead><tbody>
      ${p.leaves.map((r, i) => `<tr><td>${esc(ltName(r.code))}</td>${["limit", "monthly", "every15", "carry", "encash"].map(k => `<td><input type="number" min="0" step="0.5" style="width:90px" data-r="${i}" data-k="${k}" value="${r[k] ?? ""}" placeholder="N/A"></td>`).join("")}<td><button type="button" class="btn ghost sm" data-rd="${i}">Remove</button></td></tr>`).join("")}
      </tbody></table></div>${free.length ? `<div class="row" style="margin-top:8px"><select id="padd">${free.map(t => `<option value="${t.code}">${esc(t.name)}</option>`).join("")}</select><button type="button" class="btn sm" id="paddb">Add</button></div>` : ""}
      <p class="muted small">Monthly / 15-day accrual: leave becomes available step by step during the cycle, up to the cycle limit. Leave a box empty for N/A.</p>`;
    }
    if (step === 4) body = `<h3>Leave application e-mail sent to</h3><label class="opt"><input type="checkbox" checked disabled> <span>Reporting manager (compulsory)</span></label>
      <label class="opt"><input type="checkbox" id="pna" ${p.notifyAdmins.length ? "checked" : ""}> <span>Admin</span></label><div style="margin-left:24px">${admins.map(a => `<label class="opt"><input type="checkbox" class="pad" value="${a.id}" ${p.notifyAdmins.includes(a.id) ? "checked" : ""}> <span>${esc(a.name)}</span></label>`).join("")}</div>
      <label class="opt"><input type="checkbox" id="pnu" ${p.notifyUser ? "checked" : ""}> <span>User</span></label>
      <h3>Leave approval rules</h3>${[["manager", "Leaves to be approved by only the reporting manager"], ["either", "Leaves to be approved by either the reporting manager or admin"], ["both", "Leaves to be approved by the reporting manager and admin"]].map(([v, l]) => `<label class="opt"><input type="radio" name="pap" value="${v}" ${p.approval === v ? "checked" : ""}> <span>${l}</span></label>`).join("")}`;
    if (step === 5) {
      const roles = typeof ROLE_LIST !== "undefined" ? ROLE_LIST : [["admin", "Admin"], ["hr", "HR"], ["manager", "Manager"], ["employee", "Employee"]];
      const comps = typeof companyList === "function" ? companyList() : [];
      const assigned = D.employees.filter(e => LP.covers(p, e));
      body = `<div style="display:flex;gap:16px;flex-wrap:wrap"><div style="flex:1;min-width:260px"><h3>Assign by</h3>
        <label>Users</label><input id="pus" placeholder="Search name or ID"><div id="pul" style="max-height:180px;overflow:auto;border:1px solid #e5e7eb;border-radius:8px;padding:6px"></div>
        <label>Roles</label><div>${roles.map(r => `<label class="opt"><input type="checkbox" class="prl" value="${r[0]}" ${p.roles.includes(r[0]) ? "checked" : ""}> <span>${r[1]}</span></label>`).join("")}</div>
        ${comps.length ? `<label>Attribute: company</label><div>${comps.map(c => `<label class="opt"><input type="checkbox" class="pcm" value="${esc(c)}" ${p.companies.includes(c) ? "checked" : ""}> <span>${esc(c)}</span></label>`).join("")}</div>` : ""}</div>
        <div style="flex:1;min-width:260px"><div class="row" style="justify-content:space-between"><h3>Assigned users (${assigned.length})</h3><button type="button" class="btn ghost sm" id="pclr">Clear all</button></div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">${assigned.map(e => `<span class="pill grey">${esc(e.name)}${p.users.includes(e.id) ? ` <a href="javascript:void 0" data-pu="${e.id}">✕</a>` : ""}</span>`).join("") || '<span class="muted">Nobody yet.</span>'}</div>
        <p class="muted small">Users added by role or company have no ✕; untick that role or company to remove them.</p></div></div>`;
    }
    w.innerHTML = `<h2>${isNew ? "Add" : "Edit"} leave policy</h2>${bar}<h3>${step}. ${steps[step - 1]}</h3>${body}<div id="pwm"></div>
      <div class="row" style="margin-top:16px;justify-content:flex-end"><button type="button" class="btn ghost" data-close>Cancel</button>${step > 1 ? '<button type="button" class="btn ghost" id="pwb">Back</button>' : ""}<button type="button" class="btn red" id="pwn">${step === 5 ? "Save" : "Next"}</button></div>`;
    w.querySelector("[data-close]").onclick = () => m.remove();
    if (step === 1 && $("#pinh", w)) $("#pinh", w).onchange = e => { $("#pinhs", w).hidden = !e.target.checked; };
    if (step === 3) {
      w.querySelectorAll("[data-r]").forEach(i => i.oninput = () => { p.leaves[i.dataset.r][i.dataset.k] = i.value === "" ? "" : +i.value; });
      w.querySelectorAll("[data-rd]").forEach(b => b.onclick = () => { p.leaves.splice(+b.dataset.rd, 1); draw(); });
      if ($("#paddb", w)) $("#paddb", w).onclick = () => { p.leaves.push({ code: $("#padd", w).value, limit: 0, monthly: "", every15: "", carry: "", encash: "" }); draw(); };
    }
    if (step === 5) {
      const keep = () => { const q = $("#pus", w).value; draw(); const w2 = $("#pw", m); $("#pus", w2).value = q; list(w2, q); };
      const list = (w, q) => {
        $("#pul", w).innerHTML = D.employees.filter(e => !q || (e.name + " " + e.id).toLowerCase().includes(q.toLowerCase())).map(e => `<label class="opt" style="margin:2px 0"><input type="checkbox" class="pue" value="${e.id}" ${p.users.includes(e.id) ? "checked" : ""}> <span>${esc(e.name)} <span class="muted small">${e.id}</span></span></label>`).join("");
        w.querySelectorAll(".pue").forEach(c => c.onchange = () => { p.users = c.checked ? [...new Set([...p.users, c.value])] : p.users.filter(x => x !== c.value); keep(); });
      };
      list(w, ""); $("#pus", w).oninput = e => list(w, e.target.value);
      w.querySelectorAll(".prl").forEach(c => c.onchange = () => { p.roles = [...w.querySelectorAll(".prl:checked")].map(x => x.value); keep(); });
      w.querySelectorAll(".pcm").forEach(c => c.onchange = () => { p.companies = [...w.querySelectorAll(".pcm:checked")].map(x => x.value); keep(); });
      w.querySelectorAll("[data-pu]").forEach(a => a.onclick = () => { p.users = p.users.filter(x => x !== a.dataset.pu); keep(); });
      $("#pclr", w).onclick = () => { p.users = []; p.roles = []; p.companies = []; keep(); };
    }
    if ($("#pwb", w)) $("#pwb", w).onclick = () => { collect(); step--; draw(); };
    $("#pwn", w).onclick = () => { if (!collect()) return; if (step < 5) { step++; draw(); } else saveP(); };
  };
  draw();
}

/* 24-hour time format (Settings › General) */
(function () {
  const base = adSettings;
  adSettings = function (p) {
    base(p);
    const S = API.db.settings, card = p.querySelector(".card");
    if (card) card.insertAdjacentHTML("beforeend", `<label class="opt"><input type="checkbox" id="t24" ${S.time24 ? "checked" : ""}> <span>Use 24-hour time format</span></label>`);
    const t = $("#t24"); if (t) t.onchange = e => { API.requireAdmin(); S.time24 = e.target.checked; LP.save(); };
  };
  if (ADMIN_PAGES.settings) ADMIN_PAGES.settings = p => adSettings(p);
})();
if (/#\/admin/.test(location.hash)) try { route(); } catch (e) {}
