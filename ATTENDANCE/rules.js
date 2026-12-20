/* Late coming rules + company-wise user groups (Dec 2026).
 * A late coming rule applies ONLY to the users and user groups it is assigned to.
 * Stored as att/main/lateRules/{id} and att/main/userGroups/{id} (Admin only). */
const lateRules = () => (API.db.lateRules ||= []);
const userGroups = () => (API.db.userGroups ||= []);
const groupsOfEmp = e => userGroups().filter(g => (g.members || []).includes(e?.id));
// the rule for one user: assigned to the user directly first, otherwise through one of the user's groups
function lateRuleOf(e) {
  const on = lateRules().filter(r => r.active !== false);
  return on.find(r => (r.users || []).includes(e?.id))
    || on.find(r => (r.groups || []).some(gid => groupsOfEmp(e).some(g => g.id === gid))) || null;
}
const LATE_RULE_DEFAULT = { name: "Late coming rule", allowMin: 150, step: 5, streakDays: 5, penalty: 0.5, users: [], groups: [], active: true };

NAV.splice(NAV.findIndex(n => n[0] === "employees") + 1, 0, ["usergroups", "User groups", "users"]);
NAV.find(n => Array.isArray(n[2]) && n[2].some(x => x[0] === "reports"))[2].push(["laterules", "Late coming rules"]);
Object.assign(TITLES, { usergroups: "User groups", laterules: "Late coming rules" });
Object.assign(ADMIN_PAGES, { usergroups: adUserGroups, laterules: adLateRules });

const empName = id => API.db.employees.find(e => e.id === id)?.name || id;
const pickUsers = (sel, name) => `<input class="pq" placeholder="Search users"><div class="pick">${API.db.employees.filter(e => e.status === "Active" || sel.includes(e.id)).map(e => `<label class="rad"><input type="checkbox" name="${name}" value="${esc(e.id)}" ${sel.includes(e.id) ? "checked" : ""}> ${esc(e.name)} <small class="muted">${esc(e.id)}</small></label>`).join("")}</div>`;
const wireSearch = m => m.querySelectorAll(".pq").forEach(q => q.oninput = () => q.nextElementSibling.querySelectorAll("label").forEach(l => l.hidden = !l.textContent.toLowerCase().includes(q.value.toLowerCase())));

/* ---------- User groups, company-wise ---------- */
function adUserGroups(p) {
  if (syncCompanyGroups()) LocalServer.save();
  const G = userGroups(), companies = [...new Set(G.map(g => g.company || "—"))].sort();
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">User groups</h2><button class="btn red sm" id="ugadd">Create user group</button></div>
    <p class="muted small">Every company named on a user gets its own group automatically ("All … users"). You can also make extra groups by hand. Rules such as the late coming rule can be set on a whole group.</p>
    ${G.length ? companies.map(c => `<h3 style="margin:18px 0 6px">${esc(c)}</h3><table class="tbl"><thead><tr><th>Group</th><th>Members</th><th>Late coming rule</th><th></th></tr></thead><tbody>
      ${G.filter(g => (g.company || "—") === c).map(g => `<tr><td><b>${esc(g.name)}</b></td><td>${(g.members || []).length} <small class="muted">${(g.members || []).slice(0, 4).map(empName).map(esc).join(", ")}${(g.members || []).length > 4 ? "…" : ""}</small></td>
        <td>${esc(lateRules().filter(r => (r.groups || []).includes(g.id)).map(r => r.name).join(", ") || "—")}</td><td>${g.auto ? `<span class="pill grey">Automatic</span>` : `<button class="btn ghost sm" data-g="${esc(g.id)}">Edit</button>`}</td></tr>`).join("")}</tbody></table>`).join("")
      : `<p class="muted" style="text-align:center;padding:24px">No user groups yet.</p>`}</div>`;
  $("#ugadd").onclick = () => ugForm({ name: "", company: coName(), members: [] }, true);
  p.querySelectorAll("[data-g]").forEach(b => b.onclick = () => ugForm(JSON.parse(JSON.stringify(G.find(g => g.id === b.dataset.g))), false));
}
function ugForm(g, isNew) {
  const companies = [...new Set([coName(), ...userGroups().map(x => x.company).filter(Boolean)])];
  const m = modal(`<h2>${isNew ? "Create" : "Edit"} user group</h2><form id="ugf">
    <div class="grid2"><div><label>Company</label><input name="company" list="ugc" value="${esc(g.company || "")}" required placeholder="e.g. Evolvepack"><datalist id="ugc">${companies.map(c => `<option value="${esc(c)}">`).join("")}</datalist></div>
    <div><label>Group name</label><input name="name" value="${esc(g.name)}" required placeholder="e.g. Plant staff"></div></div>
    <label>Members</label>${pickUsers(g.members || [], "m")}
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button>${isNew ? "" : `<button type="button" class="btn ghost" id="ugdel">Delete</button>`}<button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  wireSearch(m);
  $("#ugf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const f = new FormData(e.target);
    const d = { company: f.get("company").trim(), name: f.get("name").trim(), members: f.getAll("m") };
    if (isNew) userGroups().push({ id: "UG" + uid().slice(-6).toUpperCase(), ...d }); else Object.assign(userGroups().find(x => x.id === g.id), d);
    LocalServer.audit(API.me().id, "user-group-save", d.company + " / " + d.name); LocalServer.save(); m.remove(); route();
  };
  $("#ugdel", m)?.addEventListener("click", () => {
    if (!confirm("Delete this user group? Rules set on it will stop applying to its members.")) return;
    API.db.userGroups = userGroups().filter(x => x.id !== g.id); lateRules().forEach(r => r.groups = (r.groups || []).filter(x => x !== g.id));
    LocalServer.save(); m.remove(); route();
  });
}

/* ---------- Late coming rules ---------- */
function adLateRules(p) {
  if (syncCompanyGroups()) LocalServer.save();
  const R = lateRules();
  p.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Late coming rules</h2><button class="btn red sm" id="lradd">Create rule</button></div>
    <p class="muted small">A rule applies only to the users and user groups it is set on. Users without a rule get no late allowance or penalty in reports.</p>
    ${R.length ? `<table class="tbl"><thead><tr><th>Rule</th><th>Free late / month</th><th>Penalty</th><th>Applies to</th><th>Status</th><th></th></tr></thead><tbody>
      ${R.map(r => `<tr><td><b>${esc(r.name)}</b></td><td>${r.allowMin} min</td><td class="small">After free minutes: every late = ${r.penalty} day<br>Within free minutes: ${r.streakDays} days in a row late &gt; ${r.step} min = ${r.penalty} day</td>
        <td class="small">${[...(r.groups || []).map(id => { const g = userGroups().find(x => x.id === id); return g ? `Group: ${g.company} / ${g.name}` : ""; }), ...(r.users || []).map(empName)].filter(Boolean).map(esc).join("<br>") || "<span class='muted'>Nobody</span>"}</td>
        <td><span class="pill ${r.active !== false ? "ok" : "grey"}">${r.active !== false ? "Active" : "Off"}</span></td><td><button class="btn ghost sm" data-r="${esc(r.id)}">Edit</button></td></tr>`).join("")}</tbody></table>`
      : `<p class="muted" style="text-align:center;padding:24px">No late coming rule yet.</p>`}</div>`;
  $("#lradd").onclick = () => lrForm({ ...LATE_RULE_DEFAULT }, true);
  p.querySelectorAll("[data-r]").forEach(b => b.onclick = () => lrForm(JSON.parse(JSON.stringify(R.find(r => r.id === b.dataset.r))), false));
}
function lrForm(r, isNew) {
  const G = userGroups();
  const m = modal(`<h2>${isNew ? "Create" : "Edit"} late coming rule</h2><form id="lrf">
    <label>Rule name</label><input name="name" value="${esc(r.name)}" required>
    <div class="grid2"><div><label>Free late coming per month (minutes)</label><input type="number" name="allowMin" min="0" value="${r.allowMin}"></div>
    <div><label>Penalty (days)</label><input type="number" name="penalty" min="0" step="0.5" value="${r.penalty}"></div>
    <div><label>Within free minutes: days in a row</label><input type="number" name="streakDays" min="1" value="${r.streakDays}"></div>
    <div><label>… late by more than (minutes)</label><input type="number" name="step" min="0" value="${r.step}"></div></div>
    <p class="muted small">After the free minutes of a month are used up, every late coming is charged the penalty. Late is counted from the shift start.</p>
    <label class="opt"><input type="checkbox" name="active" ${r.active !== false ? "checked" : ""}> <span>Rule is active</span></label>
    <div class="grid2"><div><label>Apply to user groups</label><div class="pick">${G.length ? G.map(g => `<label class="rad"><input type="checkbox" name="g" value="${esc(g.id)}" ${(r.groups || []).includes(g.id) ? "checked" : ""}> ${esc(g.company)} / ${esc(g.name)} <small class="muted">(${(g.members || []).length})</small></label>`).join("") : `<span class="muted small">No user groups yet.</span>`}</div></div>
    <div><label>Apply to users</label>${pickUsers(r.users || [], "u")}</div></div>
    <div class="row" style="margin-top:14px"><button class="btn red">Save</button>${isNew ? "" : `<button type="button" class="btn ghost" id="lrdel">Delete</button>`}<button type="button" class="btn ghost" data-close>Cancel</button></div></form>`);
  wireSearch(m);
  $("#lrf", m).onsubmit = e => {
    e.preventDefault(); API.requireAdmin(); const f = new FormData(e.target);
    const d = { name: f.get("name").trim(), allowMin: +f.get("allowMin") || 0, penalty: +f.get("penalty") || 0, streakDays: Math.max(1, +f.get("streakDays") || 5), step: +f.get("step") || 0, active: !!f.get("active"), groups: f.getAll("g"), users: f.getAll("u") };
    if (isNew) lateRules().push({ id: "LR" + uid().slice(-6).toUpperCase(), ...d }); else Object.assign(lateRules().find(x => x.id === r.id), d);
    LocalServer.audit(API.me().id, "late-rule-save", d.name); LocalServer.save(); m.remove(); route();
  };
  $("#lrdel", m)?.addEventListener("click", () => { if (confirm("Delete this rule?")) { API.db.lateRules = lateRules().filter(x => x.id !== r.id); LocalServer.save(); m.remove(); route(); } });
}

/* company-wise groups are automatic: every company named on a user gets a group with all its users */
// Chamaria Group's own companies apply only to its data root ("main"); another customer's users default to its own name (20 Dec 2026)
window.companyOf = e => (e?.company || "").trim() || (!isMainCo() ? coName() : e?.office === "EVP" ? "EVOLVEPACK PVT LTD - PLANT" : "CHAMARIAGROUP - HO");
const COMPANIES = ["CHAMARIAGROUP - HO", "EVOLVEPACK PVT LTD-HO", "EVOLVEPACK PVT LTD - PLANT"];
window.companyList = () => [...new Set([...(isMainCo() ? COMPANIES : [coName()]), ...API.db.employees.map(e => e.company).filter(Boolean).filter(c => isMainCo() || !COMPANIES.includes(c))])];
const coGroupId = c => "UG-" + c.replace(/\W/g, "").toUpperCase();
/* 20 Dec 2026, once per customer: the first Admin sign-in of a new customer gave its users Chamaria Group's company names
   ("CHAMARIAGROUP - HO" …), Chamaria's groups and a late rule on those groups. Move them to the customer's own name and group,
   and point the late rules at that group, so the rule keeps working. Never runs on Chamaria Group ("main"). */
const COFIX = "coOwnName1";
window.fixCustomerCompany = (db = API.db) => {
  if (isMainCo() || db.settings?.[COFIX]) return false;
  const name = coOwnSet() || (API.db?.company?.name || "").trim(); if (!name) return false;   // name not loaded yet: try next time
  const bad = new Set(["", "Chamaria Group", "Evolvepack", ...COMPANIES, String(API.company?.() || "").toUpperCase()]), oldIds = new Set([...COMPANIES, "Chamaria Group", "Evolvepack", String(API.company?.() || "").toUpperCase()].map(coGroupId)); oldIds.delete(coGroupId(name));
  db.employees.forEach(e => { if (bad.has((e.company || "").trim())) e.company = name; });
  db.userGroups = (db.userGroups || []).filter(g => !(g.auto && oldIds.has(g.id)));
  syncCompanyGroups(db, true);
  const newId = coGroupId(name);
  (db.lateRules || []).forEach(r => { const g = r.groups || []; if (g.some(x => oldIds.has(x))) r.groups = [...new Set([...g.filter(x => !oldIds.has(x)), newId])]; });
  (db.settings ||= {})[COFIX] = true;
  return true;
};
window.syncCompanyGroups = (db = API.db, inFix) => {
  const fixed = !inFix && fixCustomerCompany(db);
  const groups = (db.userGroups ||= []), cos = {};
  db.employees.filter(e => e.status === "Active").forEach(e => { const c = companyOf(e); (cos[c] ||= []).push(e.id); });
  let ch = false;
  for (const [c, ids] of Object.entries(cos)) {
    let g = groups.find(x => x.id === coGroupId(c));
    if (!g) { groups.push(g = { id: coGroupId(c), company: c, name: "All " + c + " users", members: [], auto: true }); ch = true; }
    if (!g.auto) { g.auto = true; ch = true; }
    if (g.company !== c || g.name !== "All " + c + " users") { g.company = c; g.name = "All " + c + " users"; ch = true; }
    if (JSON.stringify([...g.members].sort()) !== JSON.stringify([...ids].sort())) { g.members = ids; ch = true; }
  }
  const before = groups.length;
  db.userGroups = groups.filter(g => !g.auto || cos[g.company]);
  return fixed || ch || db.userGroups.length !== before;
};
/* one-time setup (Dec 2026): company on every user, company groups, and the standard late rule on all of them */
window.seedLateRules = db => {
  if (db.settings.lateSeed2) return;
  const OLD = ["", "Chamaria Group", "Evolvepack"];
  const main = isMainCo();
  if (main) db.employees.forEach(e => { if (OLD.includes((e.company || "").trim())) e.company = e.office === "EVP" ? "EVOLVEPACK PVT LTD - PLANT" : "CHAMARIAGROUP - HO"; });
  db.userGroups = (db.userGroups || []).filter(g => !["UG-CHAMARIAGROUP", "UG-EVOLVEPACK"].includes(g.id));
  syncCompanyGroups(db);
  const rules = (db.lateRules ||= []), ids = main ? COMPANIES.map(coGroupId) : (db.userGroups || []).filter(g => g.auto).map(g => g.id);
  const std = rules.find(r => r.id === "LR-STD");
  if (std) std.groups = [...new Set([...(std.groups || []).filter(g => !["UG-CHAMARIAGROUP", "UG-EVOLVEPACK"].includes(g)), ...ids])];
  else rules.push({ id: "LR-STD", ...LATE_RULE_DEFAULT, name: "Standard late coming rule", groups: ids, users: [] });
  db.settings.lateSeed = db.settings.lateSeed2 = true;
};
if (!API.db.settings.lateSeed2 && !CLOUD) { seedLateRules(API.db); LocalServer.save(); }
// a user saved with a company joins that company's group straight away
{ const _save = API.saveEmployee; API.saveEmployee = function (...a) { const r = _save.apply(this, a); if (syncCompanyGroups()) LocalServer.save(); return r; }; }
