/* Chamaria "pro" theme: own look (brand red + graphite), segmented tabs, softer cards, KPI strips. Loaded last. */
document.head.insertAdjacentHTML("beforeend", `<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style id="theme-pro">
:root{--ink:#1B1D23;--muted:#6A6F7B;--line:#E7E8EC;--bg:#F3F4F7;--r:16px;--sh:0 1px 2px rgba(16,24,40,.04),0 8px 24px -8px rgba(16,24,40,.08);--graph:#2A2E37}
body{font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;letter-spacing:-.005em}
.top{background:linear-gradient(100deg,#8E0B16 0%,#C8102E 45%,#E8283A 100%);box-shadow:0 2px 12px rgba(142,11,22,.25)}
.card{border-color:#ECEDF1;border-radius:var(--r);box-shadow:var(--sh)}
h1{font-weight:800;letter-spacing:-.02em}h2{font-weight:700;letter-spacing:-.01em}
/* segmented tabs instead of pills/underlines */
.tabs{display:inline-flex;gap:2px;background:#E9EAEF;padding:4px;border-radius:12px;max-width:100%}
.tabs a{background:transparent;border:0;border-radius:9px;color:var(--muted);padding:8px 14px;font-weight:600}
.tabs a.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(16,24,40,.12)}
.btn{border-radius:10px;font-weight:600}.btn.ghost{border-color:#DADCE2}.btn.ghost:hover{background:#F7F7F9}
.btn.red{background:linear-gradient(180deg,#E01828,#C21222);box-shadow:0 1px 2px rgba(179,15,28,.3)}
.pill{border-radius:6px;font-weight:600;letter-spacing:.01em}
/* tables */
.tbl th{background:#F8F9FB;color:#7A7F8B;font-weight:600}.tbl tbody tr:nth-child(even) td{background:#FCFCFD}.tbl tbody tr:hover td{background:#FFF5F6}
.scroll{border-color:#ECEDF1;border-radius:14px}
/* tiles */
.tile{border-radius:14px;border-color:#ECEDF1;box-shadow:var(--sh);position:relative;overflow:hidden}
.tile::before{content:"";position:absolute;left:0;top:0;bottom:0;width:4px;background:#E7E8EC}
.tile.hero{background:linear-gradient(135deg,#2A2E37,#3B404B);border-color:#2A2E37}.tile.hero::before{background:var(--red)}
/* holidays: own style (graphite month strip, brand date chip) */
.mhead{background:none;text-align:left;text-transform:uppercase;font-size:.78rem;letter-spacing:.08em;color:var(--muted);border-bottom:1px solid var(--line);border-radius:0;padding:14px 0 6px;margin:10px 0 2px}
.dbox{border:0;border-radius:12px;background:#F4F5F8;width:54px}.dbox span{background:var(--graph);font-size:.7rem;letter-spacing:.06em;text-transform:uppercase}.dbox b{font-size:1.15rem;color:var(--red-d)}
.aic{background:var(--red-s);color:var(--red-d);border-radius:12px}
.cal button.sel{background:var(--graph);color:#fff;box-shadow:0 0 0 3px #fff,0 0 0 5px var(--red)}
.lbar{height:6px}.lbar i{background:linear-gradient(90deg,#E01828,#FF6B6B)}
.modal{background:rgba(17,19,24,.55);backdrop-filter:blur(3px)}
/* KPI strip */
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:14px}
.kpi{background:#fff;border:1px solid #ECEDF1;border-radius:16px;padding:16px 18px;box-shadow:var(--sh);display:flex;gap:12px;align-items:center}
.kpi .ki{width:42px;height:42px;border-radius:12px;display:grid;place-items:center;font-size:1.15rem;flex:none}
.kpi b{display:block;font-size:1.5rem;font-weight:800;line-height:1.1}.kpi span{font-size:.8rem;color:var(--muted)}
/* console */
.cx-hero{background:radial-gradient(120% 140% at 100% 0%,#E8283A 0%,#B30F1C 40%,#2A2E37 100%);color:#fff;border-radius:20px;padding:22px;margin-bottom:14px;box-shadow:0 12px 30px -12px rgba(142,11,22,.55)}
.cx-hero .av{width:58px;height:58px;border-radius:16px;background:rgba(255,255,255,.16);display:grid;place-items:center;font-weight:800;font-size:1.2rem;overflow:hidden;border:2px solid rgba(255,255,255,.35)}
.cx-hero .av img{width:100%;height:100%;object-fit:cover}.cx-hero small{opacity:.8}
.cx-chip{display:inline-flex;gap:6px;align-items:center;background:rgba(255,255,255,.14);border-radius:99px;padding:5px 12px;font-size:.8rem;font-weight:600;margin-top:12px}
.cx-seg{display:flex;background:#E9EAEF;border-radius:12px;padding:4px;margin-bottom:14px}.cx-seg a{flex:1;text-align:center;padding:9px 0;border-radius:9px;font-weight:600;color:var(--muted);text-decoration:none;font-size:.92rem}
.cx-seg a.on{background:#fff;color:var(--ink);box-shadow:0 1px 3px rgba(16,24,40,.12)}
.cx-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.cx-tile{background:#fff;border:1px solid #ECEDF1;border-radius:16px;padding:16px;text-decoration:none;color:var(--ink);box-shadow:var(--sh);display:flex;flex-direction:column;gap:10px;transition:transform .12s,box-shadow .12s}
.cx-tile:hover{transform:translateY(-2px);box-shadow:0 12px 28px -12px rgba(16,24,40,.25)}
.cx-tile .ki{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:1.1rem}.cx-tile b{font-size:.98rem}.cx-tile span{font-size:.78rem;color:var(--muted);line-height:1.35}
.cx-tile .cnt{margin-left:auto;font-size:.75rem;font-weight:700;background:var(--red-s);color:var(--red-d);border-radius:99px;padding:2px 8px}
.mc-bar{box-shadow:0 -6px 20px rgba(16,24,40,.08)}.mc-bar a.on{color:var(--red-d);font-weight:700}
.mc-stats div{border-radius:14px;background:#fff;box-shadow:var(--sh);border-color:#ECEDF1}
</style>`);

const CX_TINT = ["#FDE8EA:#B30F1C", "#E8F1FF:#1D4ED8", "#E7F7EF:#0F7B45", "#FFF3DC:#9A5B00", "#F1EAFE:#6D28D9", "#E6F7F8:#0E7490", "#F3F4F6:#374151", "#FCE7F3:#BE185D"];
const CX_DESC = {
  "Dashboard": "Today's on-time, late and not-in", "Access history": "Every check-in and check-out", "User management": "People, status and devices",
  "Attendance management": "Daily, weekly and calendar views", "Leave management": "Requests, balances and policies", "Regularisation": "Correction requests to review", "OD / STL / FGTP / Leave approvals": "Approve out duty, short leave, forgot to punch, leave",
  "Reports": "Excel and detailed reports", "Device management": "Biometric devices and phones", "Check in / Check out": "Mark attendance at your site",
  "My attendance": "Your month at a glance", "My leaves": "Balance and applied leaves", "My holidays": "This cycle's holiday list", "My profile": "Your details and photo"
};
viewConsole = function () {
  const me = API.me(), roles = mcRoles(me), today = dayKey(Date.now());
  if (!roles.includes(MC_ROLE)) MC_ROLE = roles[0];
  const r = dayRows(today).find(x => x.e.id === me.id), hr = new Date().getHours();
  const greet = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
  const chip = r?.s.firstIn ? `● In since ${tm(r.s.firstIn)}${r.s.lastOut && r.s.lastOut > r.s.firstIn ? " · out " + tm(r.s.lastOut) : ""}` : `○ Not checked in today`;
  const pendL = API.db.leaves.filter(l => l.status === "Pending" && (MC_ROLE === "admin" || mcTeam(me).some(t => t.id === l.empId))).length;
  const pendR = (API.db.regs || []).filter(x => x.status === "Pending").length;
  const pendO = (API.db.outduty || []).filter(x => x.status === "Pending").length + (typeof odLeavePend === "function" && API.me() ? odLeavePend(API.me()).length : 0);   // OD / STL / FGTP (19 Dec) + leave (20 Dec 2026) waiting for Admin
  const cnt = l => l === "Leave management" && pendL ? pendL : l === "Regularisation" && pendR ? pendR : l === "OD / STL / FGTP / Leave approvals" && pendO ? pendO : 0;
  app.innerHTML = `<div class="narrow"><div class="cx-hero"><div style="display:flex;gap:14px;align-items:center"><div class="av">${mcAvatar(me)}</div>
      <div><small>${greet},</small><div style="font-size:1.35rem;font-weight:800;line-height:1.2">${esc(me.name)}</div><small>${esc(API.db.settings.company || "Chamaria Group")} · ${mcRoleLabel(me)}</small></div></div>
      <span class="cx-chip">${chip}</span></div>
    ${roles.length > 1 ? `<div class="cx-seg">${roles.map(x => `<a href="javascript:void 0" data-r="${x}" class="${x === MC_ROLE ? "on" : ""}">${{ admin: "Admin", manager: "Team", user: "Me" }[x]}</a>`).join("")}</div>` : ""}
    <div class="cx-grid">${MC_MENU[MC_ROLE].map(([i, l, h], k) => { const [bg, fg] = CX_TINT[k % CX_TINT.length].split(":"), c = cnt(l);
      return `<a class="cx-tile" href="${h}"><div style="display:flex;align-items:center"><span class="ki" style="background:${bg};color:${fg}">${i}</span>${c ? `<span class="cnt">${c}</span>` : ""}</div><b>${l}</b><span>${CX_DESC[l] || ""}</span></a>`; }).join("")}</div></div>`;
  app.querySelectorAll("[data-r]").forEach(a => a.onclick = () => { MC_ROLE = a.dataset.r; viewConsole(); });
};

/* Leaves and holidays: KPI strip on top, sub-sections as inline segmented control */
(function () {
  const base = adLeaves;
  adLeaves = function (p) {
    base(p);
    const D = API.db, cyc = cycleOf(dayKey(Date.now())), y = dayKey(Date.now()).slice(0, 4);
    const k = (ic, bg, fg, v, l) => `<div class="kpi"><span class="ki" style="background:${bg};color:${fg}">${ic}</span><div><b>${v}</b><span>${l}</span></div></div>`;
    const up = D.holidays.filter(h => h.date >= dayKey(Date.now())).sort((a, b) => a.date < b.date ? -1 : 1)[0];
    p.insertAdjacentHTML("afterbegin", `<div class="kpis">${k("⏳", "#FFF3DC", "#9A5B00", D.leaves.filter(l => l.status === "Pending").length, "Pending requests")}
      ${k("✔", "#E7F7EF", "#0F7B45", D.leaves.filter(l => l.status === "Approved" && l.from >= cyc.from && l.from <= cyc.to).reduce((s, l) => s + (+l.days || 0), 0), "Leave days approved (cycle)")}
      ${k("🗂", "#E8F1FF", "#1D4ED8", D.leaveTypes.length + " · " + (typeof LP !== "undefined" ? LP.policies().length : 0), "Leave types · policies")}
      ${k("🎉", "#FDE8EA", "#B30F1C", D.holidays.filter(h => h.date.startsWith(y)).length, up ? `Holidays ${y} · next ${esc(up.name)}` : `Holidays ${y}`)}</div>`);
    const box = p.querySelector(".lvbox"); if (box) { box.style.padding = "16px"; const nav = box.querySelector("nav.tabs"); if (nav) { nav.style.margin = "0 0 6px"; nav.style.padding = "4px"; } const b = box.querySelector("#lvb"); if (b) b.style.padding = "12px 2px 2px"; }
    const subs = p.querySelectorAll("[data-sub]");
    if (subs.length) {
      const col = subs[0].parentElement, wrapEl = col.parentElement;
      const seg = document.createElement("nav"); seg.className = "tabs"; seg.style.marginBottom = "12px";
      subs.forEach(s => { const a = document.createElement("a"); a.href = "javascript:void 0"; a.textContent = s.textContent; if (!s.classList.contains("ghost")) a.className = "on"; a.onclick = () => s.click(); seg.append(a); });
      col.style.display = "none"; wrapEl.style.display = "block"; wrapEl.before(seg);
    }
  };
  if (/#\/(admin\/leaves|console)/.test(location.hash)) try { route(); } catch (e) {}
})();

/* Brand theme from the group's identity: coral red + near-black + white, rotated-square (diamond) motif */
(function () {
  const dia = (fill1, fill2) => "url(\"data:image/svg+xml," + encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='260' height='120' viewBox='0 0 260 120'><g transform='rotate(45 130 60)'><rect x='150' y='-40' width='46' height='46' fill='${fill1}'/><rect x='205' y='10' width='30' height='30' fill='${fill2}'/><rect x='120' y='40' width='22' height='22' fill='${fill2}'/><rect x='175' y='60' width='38' height='38' fill='${fill1}'/><rect x='240' y='-20' width='18' height='18' fill='${fill1}'/></g></svg>`) + "\")";
  document.head.insertAdjacentHTML("beforeend", `<style id="theme-brand">
:root{--red:#E2382B;--red-d:#C02A1F;--red-s:#FDECEA;--ink:#1A1A1A;--graph:#1A1A1A}
.top{background:#1A1A1A ${dia("#E2382B", "#3A3A3A")} 62% center/auto 100% no-repeat;box-shadow:0 2px 0 #E2382B}
@media (max-width:760px){.top{background-image:none}}
.btn.red{background:#E2382B;box-shadow:none}.btn.red:hover{background:#C02A1F}
.btn:not(.ghost):not(.red){background:#1A1A1A}
.tabs a.on{box-shadow:inset 0 -2px 0 #E2382B,0 1px 3px rgba(0,0,0,.12)}
.cx-hero{background:#1A1A1A ${dia("#E2382B", "#333")} right -30px center/auto 130% no-repeat;border-radius:18px;box-shadow:0 14px 30px -14px rgba(0,0,0,.6)}
.cx-hero .av{border-radius:12px;background:#E2382B;border:0}
.cx-chip{background:rgba(226,56,43,.22);color:#fff}
.cx-tile .ki,.kpi .ki{border-radius:9px;transform:rotate(45deg)}.cx-tile .ki>*,.kpi .ki>*{transform:rotate(-45deg)}
.cx-tile{border-top:3px solid transparent}.cx-tile:hover{border-top-color:#E2382B}
.tile::before{background:#1A1A1A}.tile.hero{background:#1A1A1A}.tile.hero::before{background:#E2382B}
.dbox span{background:#1A1A1A}.dbox b{color:#E2382B}
.cal button.sel{background:#1A1A1A;box-shadow:0 0 0 3px #fff,0 0 0 5px #E2382B}
.lbar i{background:#E2382B}
.mc-bar a.on{color:#E2382B}
.mhead::before{content:"";display:inline-block;width:8px;height:8px;background:#E2382B;transform:rotate(45deg);margin-right:8px;vertical-align:middle}
</style>`);
  // icons inside rotated tiles need a wrapper so the emoji stays upright
  const fix = () => document.querySelectorAll(".cx-tile .ki,.kpi .ki").forEach(k => { if (!k.firstElementChild) k.innerHTML = `<i style="font-style:normal">${k.innerHTML}</i>`; });
  new MutationObserver(fix).observe(document.getElementById("app") || document.body, { childList: true, subtree: true }); fix();
})();

/* Mobile: bottom bar always pinned (created as soon as someone is signed in), compact type and spacing */
(function () {
  document.head.insertAdjacentHTML("beforeend", `<style id="theme-mobile">
@media (max-width:760px){
 html,body{font-size:15.5px}body{line-height:1.45}
 html,body{overflow-x:clip;max-width:100%} .card{min-width:0;max-width:100%;box-sizing:border-box;overflow-x:auto} .adm .main,.adm .main>*{min-width:0;max-width:100%} .setgrid{grid-template-columns:minmax(0,1fr)!important}
 .tbl{display:block;max-width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch}.scroll .tbl{display:table;max-width:none;overflow:visible}
 img,video,canvas,iframe{max-width:100%}
 body.mc-on{padding-bottom:calc(68px + env(safe-area-inset-bottom))}
 .mc-bar{position:fixed!important;left:0;right:0;bottom:0;top:auto;transform:translateZ(0);-webkit-transform:translateZ(0);will-change:transform;
   padding-bottom:env(safe-area-inset-bottom);background:#fff;z-index:1000;display:flex!important}
 .mc-bar a{padding:9px 0 8px;font-size:11.5px}.mc-bar a b{font-size:19px}
 .top{padding:10px 14px;padding-top:max(10px,env(safe-area-inset-top))}.top b{font-size:1.15rem}.top .who{font-size:.8rem;line-height:1.35}
 .wrap{padding:10px}.card{padding:16px;margin-bottom:10px;border-radius:14px}
 h1{font-size:1.45rem}h2{font-size:1.15rem}
 .big{font-size:1.25rem;padding:18px}.btn{padding:12px 16px}
 .kv{padding:8px 10px}.kv b{font-size:.98rem;word-break:break-word}
 .grid2{gap:8px}.stat{font-size:1.8rem}
 input,select{padding:12px 13px}
 .cx-hero{padding:16px}.cx-grid{gap:8px}.cx-tile{padding:13px}.kpis{grid-template-columns:1fr 1fr}
 .tabs{display:flex;overflow-x:auto;scrollbar-width:none}.tabs::-webkit-scrollbar{display:none}
}</style>`);
  const ensure = () => {
    const me = API.me && API.me(); document.body.classList.toggle("mc-on", !!me);
    let bar = document.querySelector(".mc-bar");
    if (!me) { if (bar) bar.hidden = true; return; }
    if (!bar) { bar = document.createElement("nav"); bar.className = "mc-bar"; document.body.append(bar); }
    bar.hidden = false;
    const h = location.hash || "#/", on = k => (k === "c" ? /^#\/(console|mc|admin)/.test(h) : k === "p" ? h === "#/profile" : k === "o" ? h === "#/outduty" : !/^#\/(console|mc|admin|profile|outduty)/.test(h)) ? "on" : "";
    const html = `<a href="#/" class="${on("h")}"><b>📍</b>Check in</a><a href="#/console" class="${on("c")}"><b>☰</b>Consoles</a><a href="#/outduty" class="${on("o")}"><b>🚗</b>OD/STL/Leave</a><a href="#/profile" class="${on("p")}"><b>👤</b>Profile</a>${typeof appIconLink === "function" ? appIconLink() : ""}`;
    if (bar.innerHTML !== html) bar.innerHTML = html;
  };
  addEventListener("hashchange", ensure); addEventListener("load", ensure); addEventListener("pageshow", ensure);
  setInterval(ensure, 1500); ensure();
})();

/* Mobile admin: sidebar replaced by one compact page picker */
(function () {
  document.head.insertAdjacentHTML("beforeend", `<style>@media (max-width:820px){.adm .side{display:none!important}.adm-pick{display:flex!important}}
.adm-pick{display:none;gap:8px;align-items:center;padding:10px;background:#fff;border-bottom:1px solid var(--line);position:sticky;top:0;z-index:30}
.adm-pick select{flex:1;padding:10px 12px;font-weight:600}.adm-pick a{white-space:nowrap}</style>`);
  const add = () => {
    const adm = document.querySelector(".adm"), side = adm?.querySelector(".side"); if (!side || adm.previousElementSibling?.classList.contains("adm-pick")) return;
    document.querySelectorAll(".adm-pick").forEach(x => x.remove());
    const links = [...side.querySelectorAll('a[href^="#/admin"]')].filter(a => a.textContent.trim());
    const cur = location.hash.split("?")[0];
    const pick = document.createElement("div"); pick.className = "adm-pick";
    pick.innerHTML = `<a class="btn ghost sm" href="#/console">☰</a><select>${links.map(a => `<option value="${a.getAttribute("href")}" ${a.getAttribute("href") === cur ? "selected" : ""}>${esc(a.textContent.trim())}</option>`).join("")}</select>`;
    pick.querySelector("select").onchange = e => { location.hash = e.target.value; };
    adm.before(pick);
  };
  new MutationObserver(add).observe(document.getElementById("app") || document.body, { childList: true, subtree: true }); add();
})();
