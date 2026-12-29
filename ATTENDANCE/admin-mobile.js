/* Admin-only mobile "User details": Details / Privileges / Credentials (cards, fingerprints) / History.
   Fingerprints are enrolled on the biometric machine: Admin picks the finger and the machine here, the
   request is saved on the user, and the machine (once connected over ADMS) asks the person to place the finger. */
const FINGERS = ["Right thumb", "Right index", "Right middle", "Right ring", "Right little", "Left thumb", "Left index", "Left middle", "Left ring", "Left little"];
const UD_TAB = {};
function viewUserDetail(id, tab) {
  const me = API.me(); if (!me || !isAdminRole(me.role)) { location.hash = "#/console"; return; }
  const e = API.db.employees.find(x => x.id === id); if (!e) { location.hash = "#/mc/users"; return; }
  tab = tab || UD_TAB[id] || "details"; UD_TAB[id] = tab;
  const [st, c] = mcStatus(e), save = () => { LocalServer.audit(me.id, "user-credential", e.id); LocalServer.save(); viewUserDetail(id, tab); };
  const kv = (k, v) => `<label>${k}</label><input value="${esc(v || "—")}" disabled>`;
  const machines = (API.db.accessPoints || []).filter(p => p.type === "clockin" || p.type === "door");
  const site = o => API.db.offices.find(x => x.id === o)?.name || o || "—";
  let body = "";
  if (tab === "details") {
    const mgr = API.db.employees.find(x => x.id === e.manager)?.name;
    body = kv("Email address", e.email) + kv("Phone", e.mobile ? "+91 " + e.mobile : e.mobileLast4 ? "•••••• " + e.mobileLast4 : "") + kv("Employee code", e.id)
      + kv("Department", e.dept) + kv("Designation", e.designation) + kv("Home site", site(e.office)) + kv("Joining date", e.joining || e.doj) + kv("Reporting to", mgr)
      + `<a class="btn ghost block" style="margin-top:12px" href="#/admin/employees" data-um>${me.role === "admin" ? "Edit, password, delete" : "Edit in User management"}</a>`;
  }
  if (tab === "priv") {
    const groups = (API.db.accessGroups || []).filter(g => (g.members || []).includes(e.id));
    const pts = [...new Set(groups.flatMap(g => g.points || []))].map(pid => API.db.accessPoints.find(p => p.id === pid)).filter(Boolean);
    const gps = API.db.accessPoints.find(p => p.type === "gps" && p.site === e.office);
    body = `<div class="card"><h3 style="margin-top:0">Assigned access points</h3>${[gps, ...pts].filter(Boolean).map(p => `<div class="mc-row"><div class="nm"><b>${esc(p.name)}</b><small>${esc(site(p.site))}</small></div></div>`).join("") || '<p class="muted">None</p>'}
      <a class="btn ghost sm" href="#/admin/groups" style="margin-top:8px">Edit access groups</a></div>
      <div class="card"><h3 style="margin-top:0">App permission</h3><p><b>${esc(e.role || "User")}</b></p><p class="muted small">Change the role in User management.</p></div>`;
  }
  if (tab === "cred") {
    const sub = UD_TAB[id + ":c"] || "fp";
    const fps = e.fingers || [];
    const free = (API.db.cards || []).map(x => x.id).filter(cid => !API.db.employees.some(y => y.cardNo === cid));
    body = `<div class="seg" style="display:flex;gap:6px;margin-bottom:10px"><button class="btn ${sub === "card" ? "red" : "ghost"} sm" data-cs="card" style="flex:1">NFC / RFID card</button><button class="btn ${sub === "fp" ? "red" : "ghost"} sm" data-cs="fp" style="flex:1">Fingerprints</button></div>`
      + (sub === "card" ? `<div class="card"><h3 style="margin-top:0">Assigned card</h3>
          ${e.cardNo ? `<div class="mc-row"><div class="nm"><b>${esc(e.cardNo)}</b><small>Card</small></div><button class="btn ghost sm" id="cun" style="color:#c62828">🗑 Remove</button></div>` : '<p class="muted">No card assigned.</p>'}
          <label>Enter card number</label><input id="cno" list="cfree" placeholder="e.g. 1094401"><datalist id="cfree">${free.map(x => `<option value="${esc(x)}">`).join("")}</datalist>
          <button class="btn red block" id="cas" style="margin-top:10px">Assign</button>
          <p class="muted small" style="margin-top:10px">Or tap the card on the machine; once the machine is connected its number appears in Access history and can be assigned here.</p></div>`
        : `<div class="card"><h3 style="margin-top:0">Registered fingerprints</h3>
          ${fps.map((f, i) => `<div class="mc-row"><div class="nm"><b>${esc(f.finger)}</b><small>${esc(API.db.accessPoints.find(p => p.id === f.ap)?.name || "Machine")} · ${f.status === "Done" ? "Registered" : "Waiting for the machine"}</small></div>
            <span class="pill ${f.status === "Done" ? "ok" : "warn"}">${f.status === "Done" ? "Active" : "Pending"}</span><button class="btn ghost sm" data-fd="${i}" style="color:#c62828">🗑</button></div>`).join("") || '<p class="muted">No fingerprint registered.</p>'}
          <button class="btn red block" id="fadd" style="margin-top:10px">+ Add fingerprint</button></div>`);
  }
  if (tab === "hist") {
    const ev = dayPunches(API.db.events.filter(x => x.empId === e.id && ["IN", "OUT"].includes(x.kind))).sort((a, b) => b.ts - a.ts).slice(0, 100);
    body = `<div class="card">${ev.map(x => { const exit = x.kind === "OUT" || x.kind === "EXIT"; return `<div class="mc-row"><div class="nm"><b>${esc(x.source === "biometric" ? (x.device || "Biometric machine") : punchSrc(x, "GPS access"))}</b><small>${new Date(x.ts).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })} · ${tm(x.ts)}</small></div>
      <span style="text-align:right;font-weight:700;font-size:.8rem;color:${exit ? "#c62828" : "#16a34a"}">${exit ? "EXIT" : "ENTRY"}<br><span style="font-size:1.2rem">${x.source === "biometric" ? "☝" : "📍"}</span></span></div>`; }).join("") || '<p class="muted">No access yet.</p>'}</div>`;
  }
  const T = [["details", "Details"], ["priv", "Privileges"], ["cred", "Credentials"], ["hist", "History"]];
  app.innerHTML = `<div class="narrow"><a href="#/mc/users" class="btn ghost sm" style="margin-bottom:10px">‹ User management</a>${mcHead("Admin console", "User details")}
    <div class="card" style="display:flex;gap:14px;align-items:center"><div style="width:64px;height:64px;border-radius:50%;background:#fde2e4;display:grid;place-items:center;overflow:hidden;font-weight:700;flex:none">${mcAvatar(e)}</div>
      <div><div class="small" style="color:${c};font-weight:600">${st}</div><b style="font-size:1.2rem">${esc(e.name)}</b><div class="muted small">${esc(e.role || "User")}</div></div></div>
    <nav class="tabs ud-tabs">${T.map(([k, l]) => `<a href="javascript:void 0" data-t="${k}" class="${k === tab ? "on" : ""}">${l}</a>`).join("")}</nav><div style="margin-top:10px">${body}</div></div>`;
  app.querySelectorAll("[data-t]").forEach(a => a.onclick = () => viewUserDetail(id, a.dataset.t));
  app.querySelectorAll("[data-cs]").forEach(b => b.onclick = () => { UD_TAB[id + ":c"] = b.dataset.cs; viewUserDetail(id, "cred"); });
  const q = s => app.querySelector(s);
  if (q("[data-um]")) q("[data-um]").onclick = () => { window.UM_OPEN = e.id; };   // opens this user in User management on the phone
  if (q("#cas")) q("#cas").onclick = () => {
    const v = q("#cno").value.trim(); if (!v) return alert("Enter the card number.");
    const other = API.db.employees.find(y => y.id !== e.id && y.cardNo === v); if (other) return alert(`This card is already assigned to ${other.name}.`);
    e.cardNo = v; if (!(API.db.cards ||= []).some(x => x.id === v)) API.db.cards.push({ id: v }); save();
  };
  if (q("#cun")) q("#cun").onclick = () => { if (confirm("Remove this card from " + e.name + "?")) { e.cardNo = ""; save(); } };
  app.querySelectorAll("[data-fd]").forEach(b => b.onclick = () => { if (confirm("Delete this fingerprint?")) { (e.fingers ||= []).splice(+b.dataset.fd, 1); save(); } });
  if (q("#fadd")) q("#fadd").onclick = () => {
    const used = new Set((e.fingers || []).map(f => f.finger));
    const m = modal(`<h2 style="text-align:center;margin-top:0">Register fingerprint</h2><div style="text-align:center;font-size:56px">☝</div>
      <label>Finger</label><select id="ffn">${FINGERS.filter(f => !used.has(f)).map(f => `<option>${f}</option>`).join("")}</select>
      <label>Machine</label><select id="fap">${machines.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("") || '<option value="">No machine added yet</option>'}</select>
      <p class="muted small">After you tap Start, ask ${esc(e.name)} to place this finger on the machine 3 times. ${machines.length ? "" : "Add the machine first in Admin › Devices (Access points)."}</p>
      <div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="fgo" style="flex:1" ${machines.length ? "" : "disabled"}>Start</button></div>`);
    m.querySelector("#fgo").onclick = () => { (e.fingers ||= []).push({ finger: m.querySelector("#ffn").value, ap: m.querySelector("#fap").value, status: "Pending", at: Date.now(), by: me.id }); m.remove(); save(); };
  };
}
(function () {
  const base = viewMc;
  viewMc = function (page) {
    const me = API.me(), r = base(page);
    if (page === "users" && me && isAdminRole(me.role)) {
      // make each user row open the details page (rows are rendered in the same order as the filtered list)
      const hook = () => { const T = mcScope(me), q = (document.querySelector("#mcq")?.value || "").toLowerCase(), list = T.filter(e => !q || (e.name + e.id).toLowerCase().includes(q));
        document.querySelectorAll("#mcu .mc-row").forEach((row, i) => { const e = list[i]; if (!e) return; row.style.cursor = "pointer"; if (!row.querySelector(".chev")) row.insertAdjacentHTML("beforeend", '<span class="chev" style="margin-left:6px;color:#9ca3af">›</span>'); row.onclick = () => { location.hash = "#/mc/user/" + encodeURIComponent(e.id); }; }); };
      hook(); const s = document.querySelector("#mcq"); if (s) s.addEventListener("input", () => setTimeout(hook));
    }
    return r;
  };
  const r0 = route;
  route = function () {
    const h = location.hash || "";
    if (h.startsWith("#/mc/user/") && API.me()) { cleanup.forEach(f => f()); cleanup = []; return viewUserDetail(decodeURIComponent(h.slice(10))); }
    return r0();
  };
  removeEventListener("hashchange", r0); addEventListener("hashchange", route);
})();
try { route(); } catch (e) {}
