/* Weekly off policy: which days are week off (WO) for whom.
 * Company default = Settings › Weekly off days (+ which Saturdays). Extra policies apply to chosen departments / user groups
 * (e.g. Sundays + 2nd and 4th Saturday). A roster entry for a day always wins over the policy.
 * Stored in settings.woPolicies = [{ id, name, days:[0..6], sats:[1..5], depts:[], groups:[] }], settings.satWeeks = [1..5]. */
"use strict";

const WO_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], WO_NTH = ["1st", "2nd", "3rd", "4th", "5th"];
const woPolicies = () => (API.db.settings.woPolicies ||= []);
function woPolicyOf(emp) {
  const gids = typeof groupsOfEmp === "function" ? groupsOfEmp(emp).map(g => g.id) : [];
  return woPolicies().find(p => (p.depts || []).includes(emp?.dept) || (p.groups || []).some(g => gids.includes(g)))
    || { id: "", name: "Company default", days: API.db.settings.weekOff || [0], sats: API.db.settings.satWeeks || [] };
}
function isWeekOffDay(emp, day) {
  const d = new Date(day + "T12:00"), dow = d.getDay(), p = woPolicyOf(emp);
  if ((p.days || []).includes(dow)) return true;
  return dow === 6 && (p.sats || []).includes(Math.ceil(d.getDate() / 7));   // nth Saturday of the month
}
const woText = p => [...(p.days || []).map(i => WO_DAYS[i] === "Sun" ? "All Sundays" : "All " + WO_DAYS[i] + "s"), ...((p.sats || []).length ? [(p.sats || []).map(n => WO_NTH[n - 1]).join(" & ") + " Saturday"] : [])].join(" + ") || "None";

// shifts: the policy decides week off (roster still wins)
shiftFor = function (emp, day) {
  const r = API.db.roster[emp.id]?.[day];
  if (r === "OFF") return "OFF";
  if (r && shiftById(r)) return shiftById(r);
  if (isWeekOffDay(emp, day)) return "OFF";
  return shiftById(emp.shift) || API.db.shifts[0] || null;
};

/* ---------- Admin: Leaves › Holiday setup › Weekly off policy ---------- */
function woCard() {
  const D = API.db, def = { name: "Company default", days: D.settings.weekOff || [0], sats: D.settings.satWeeks || [] };
  const gName = id => { const g = (D.userGroups || []).find(x => x.id === id); return g ? `${g.company || ""} / ${g.name}` : id; };
  return `<div class="card" id="wocard"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Weekly off policy</h2><button class="btn red sm" id="woadd">+ Add policy</button></div>
    <p class="muted small">Week off days are not counted as absent; they show <b>WO</b> in reports. A policy applies to the departments / user groups you choose; everyone else follows the company default.</p>
    <div class="scroll"><table class="tbl"><thead><tr><th>Policy</th><th>Week off</th><th>Applies to</th><th></th></tr></thead><tbody>
    <tr><td><b>Company default</b></td><td>${woText(def)}</td><td class="small">Everyone not in a policy below</td><td><button class="btn ghost sm" data-wo="">Edit</button></td></tr>
    ${woPolicies().map((p, i) => `<tr><td><b>${esc(p.name)}</b></td><td>${woText(p)}</td><td class="small">${[...(p.depts || []).map(d => "Dept: " + esc(d)), ...(p.groups || []).map(g => "Group: " + esc(gName(g)))].join("<br>") || "—"}</td>
      <td><button class="btn ghost sm" data-wo="${i}">Edit</button> <button class="btn ghost sm" data-wod="${i}">Delete</button></td></tr>`).join("")}</tbody></table></div></div>`;
}
function woForm(i) {
  const D = API.db, isDef = i === "", isNew = i == null, p = isDef ? { name: "Company default", days: D.settings.weekOff || [0], sats: D.settings.satWeeks || [] } : isNew ? { name: "", days: [0], sats: [2, 4], depts: [], groups: [] } : woPolicies()[+i];
  const depts = [...new Set(D.employees.map(e => e.dept).filter(Boolean))].sort(), groups = D.userGroups || [];
  const cb = (cls, v, on, label) => `<label class="opt" style="margin:0 10px 6px 0;display:inline-flex"><input type="checkbox" class="${cls}" value="${esc(v)}" ${on ? "checked" : ""}> <span>${esc(label)}</span></label>`;
  const m = modal(`<h2 style="margin-top:0">${isDef ? "Company default week off" : isNew ? "Add weekly off policy" : "Edit weekly off policy"}</h2>
    ${isDef ? "" : `<label>Policy name</label><input id="won" value="${esc(p.name)}" placeholder="e.g. Office staff – 2nd & 4th Saturday off">`}
    <label>Every week off on</label><div>${WO_DAYS.map((d, k) => cb("wod", k, (p.days || []).includes(k), d)).join("")}</div>
    <label>Saturday off (of the month)</label><div>${WO_NTH.map((n, k) => cb("wos", k + 1, (p.sats || []).includes(k + 1), n + " Sat")).join("")}</div>
    ${isDef ? "" : `<label>Departments</label><div>${depts.map(d => cb("wodp", d, (p.depts || []).includes(d), d)).join("") || '<span class="muted small">No departments on users yet.</span>'}</div>
    <label>User groups</label><div>${groups.map(g => cb("wog", g.id, (p.groups || []).includes(g.id), `${g.company || ""} / ${g.name}`)).join("") || '<span class="muted small">No user groups yet.</span>'}</div>`}
    <div id="woe"></div><div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="wogo" style="flex:1">Save</button></div>`);
  const vals = c => [...m.querySelectorAll("." + c + ":checked")].map(x => x.value);
  m.querySelector("#wogo").onclick = () => {
    API.requireAdmin();
    const days = vals("wod").map(Number), sats = vals("wos").map(Number);
    if (days.includes(6) && sats.length) return m.querySelector("#woe").innerHTML = '<div class="err">Saturday is already off every week – untick it to choose only some Saturdays.</div>';
    if (isDef) { D.settings.weekOff = days; D.settings.satWeeks = sats; }
    else {
      const o = { id: p.id || "WO" + uid().slice(-6).toUpperCase(), name: m.querySelector("#won").value.trim(), days, sats, depts: vals("wodp"), groups: vals("wog") };
      if (!o.name) return m.querySelector("#woe").innerHTML = '<div class="err">Give the policy a name.</div>';
      if (!o.depts.length && !o.groups.length) return m.querySelector("#woe").innerHTML = '<div class="err">Choose at least one department or user group.</div>';
      if (isNew) woPolicies().push(o); else woPolicies()[+i] = o;
    }
    LocalServer.audit(API.me().id, "weekoff-policy", isDef ? "default" : p.name || "new"); LocalServer.save(); m.remove(); route();
  };
}
const _adHolidaysWO = adHolidays;
adHolidays = function (p) {
  _adHolidaysWO(p);
  p.insertAdjacentHTML("afterbegin", woCard());
  // a visible Remove button on every holiday (the row click already removes it after a confirm)
  p.querySelectorAll("[data-h]").forEach(el => { el.style.cursor = "default"; el.insertAdjacentHTML("beforeend", '<button class="btn ghost sm" style="color:#b91c1c;border-color:#fecaca">🗑 Remove</button>'); });
  p.querySelectorAll(".card p.muted.small").forEach(x => { if (/Tap a holiday/.test(x.textContent)) x.textContent = "Use Remove to delete a holiday. Please check the festival dates; they move every year."; });
  p.querySelector("#woadd").onclick = () => woForm(null);
  p.querySelectorAll("[data-wo]").forEach(b => b.onclick = () => woForm(b.dataset.wo));
  p.querySelectorAll("[data-wod]").forEach(b => b.onclick = () => { if (!confirm("Delete this weekly off policy?")) return; API.requireAdmin(); woPolicies().splice(+b.dataset.wod, 1); LocalServer.save(); route(); });
};
