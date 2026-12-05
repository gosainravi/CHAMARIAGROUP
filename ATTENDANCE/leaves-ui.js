/* Leaves and holidays: one page with tabs (Leave setup, Holiday setup, Leave requests, Leave reports, End-of-cycle) */
(function () {
  const att = NAV.find(n => Array.isArray(n[2]) && n[2].some(x => x[0] === "reports"));
  if (att) {
    att[2] = att[2].filter(x => !["holidays", "leavepolicy"].includes(x[0]));
    const l = att[2].find(x => x[0] === "leaves"); if (l) l[1] = "Leaves and holidays";
  }
  TITLES.leaves = "Leave and holiday management";
})();
let LV_TAB = "setup", LV_SUB = "types";
const _adLeaveRequests = adLeaves;
adLeaves = function (p) {
  const tabs = [["setup", "Leave setup"], ["holidays", "Holiday setup"], ["requests", "Leave requests"], ["reports", "Leave reports"], ["eoc", "End-of-cycle process"]];
  const pend = API.db.leaves.filter(l => l.status === "Pending").length;
  p.innerHTML = `<div class="card lvbox" style="padding:0;overflow:hidden"><nav class="tabs" style="margin:0;padding:0 14px">${tabs.map(([k, l]) => `<a href="javascript:void 0" data-lv="${k}" class="${k === LV_TAB ? "on" : ""}">${l}${k === "requests" && pend ? ` <span class="pill warn">${pend}</span>` : ""}</a>`).join("")}</nav><div id="lvb" style="padding:16px"></div></div>`;
  p.querySelectorAll("[data-lv]").forEach(a => a.onclick = () => { LV_TAB = a.dataset.lv; adLeaves(p); });
  const b = $("#lvb", p);
  if (LV_TAB === "holidays") return adHolidays(b);
  if (LV_TAB === "requests") {
    b.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:10px"><b>Leave requests</b><button class="btn red sm" id="lvadd">Add leave for employee</button></div><div id="lvr"></div>`;
    _adLeaveRequests($("#lvr", b));
    $("#lvadd", b).onclick = () => {
      const m = modal(`<h2>Add leave for employee</h2><label>Employee</label><select id="lve">${API.db.employees.map(e => `<option value="${e.id}">${esc(e.name)} (${e.id})</option>`).join("")}</select><label>From</label><input type="date" id="lvd" value="${dayKey(Date.now())}"><div class="row" style="margin-top:14px"><button class="btn red" id="lvn">Next</button><button class="btn ghost" data-close>Cancel</button></div>`);
      $("#lvn", m).onclick = () => { const e = API.db.employees.find(x => x.id === $("#lve", m).value), d = $("#lvd", m).value; m.remove(); markLeaveForm(e, d, () => route()); };
    };
    return;
  }
  const tmp = document.createElement("div"); tmp.hidden = true; b.append(tmp); adLeavePolicy(tmp); tmp.remove(); const cards = tmp.querySelectorAll(":scope > .card");
  if (LV_TAB === "reports") { b.append(cards[2]); return; }
  if (LV_TAB === "eoc") { b.append(cards[1]); return; }
  b.innerHTML = `<div style="display:flex;gap:16px;flex-wrap:wrap"><div style="width:200px;display:flex;flex-direction:column;gap:6px">
    ${[["types", "Leave types"], ["cycle", "Leave cycle & policies"]].map(([k, l]) => `<button class="btn ${k === LV_SUB ? "" : "ghost"}" style="justify-content:flex-start" data-sub="${k}">${l}</button>`).join("")}</div><div id="lvs" style="flex:1;min-width:280px"></div></div>`;
  b.querySelectorAll("[data-sub]").forEach(x => x.onclick = () => { LV_SUB = x.dataset.sub; adLeaves(p); });
  const s = $("#lvs", b);
  if (LV_SUB === "types") {
    const c = cards[0]; c.style.boxShadow = "none"; c.style.margin = "0"; s.append(c);
    c.querySelectorAll("[data-t]").forEach(btn => { const del = document.createElement("button"); del.className = "btn ghost sm"; del.textContent = "Delete"; del.style.marginLeft = "6px";
      del.onclick = () => { const t = API.db.leaveTypes[btn.dataset.t]; if (API.db.leaves.some(l => l.type === t.code)) return alert("This leave type is used in leave records and cannot be deleted.");
        if (confirm(`Delete leave type ${t.name}?`)) { API.requireAdmin(); API.db.leaveTypes.splice(+btn.dataset.t, 1); syncLeaveTypes(); LocalServer.save(); route(); } };
      btn.after(del); });
  } else {
    const st = API.db.settings || {}, cyc = cycleOf(dayKey(Date.now()));
    s.innerHTML = `<h3 style="margin-top:0">Leave cycle & policies</h3><table class="tbl"><tbody>
      <tr><td>Leave cycle</td><td><b>April to March</b> (current: ${cyc.label})</td></tr>
      <tr><td>Who approves</td><td>Admin / HR, and the employee's reporting manager</td></tr>
      <tr><td>Apply for past dates</td><td>Allowed; admin can also add leave from Leave requests or the Weekly | Monthly view</td></tr>
      <tr><td>Holidays & week-offs inside a leave</td><td>Counted as leave days</td></tr>
      <tr><td>Carry forward</td><td>Set per leave type; applied by the End-of-cycle process</td></tr></tbody></table>
      <p class="muted small">Per-employee quotas: User management → Edit.</p>`;
  }
};
Object.assign(ADMIN_PAGES, { holidays: p => { LV_TAB = "holidays"; adLeaves(p); }, leavepolicy: p => { LV_TAB = "setup"; adLeaves(p); } });
if (/#\/admin/.test(location.hash)) try { route(); } catch (e) {}
