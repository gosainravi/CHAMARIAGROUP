/* Chhata plant network: diagram, lists, forms, Excel and print. Rules are in chhata-core.js.
   Without sign-in the page shows the public copy (chhata-public.json) and nothing can be changed.
   After sign-in it reads and saves the full records in the database. */
"use strict";
(() => {
  const URL_ = "https://bnaoylezumflyvfdmsnm.supabase.co";
  // Public key: it only identifies the project. The database gives nothing without the owner's sign-in.
  const PUB = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuYW95bGV6dW1mbHl2ZmRtc25tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU0OTk3NTIsImV4cCI6MjEwMTA3NTc1Mn0.MG8UmI7d7TrqWnwgAPp5dv3sEdTrNv5vuyV3lZDwYEI";
  const SUPA = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js", "sha384-GFr3yTh5lJznCbZfpTtXnwboFsxqtTQoeTZCRHhE0579KrRmlCzen5AA8ohaB5ug"];
  const XL = ["https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js", "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT"];
  const TABLE = "network_records", SITE = "chhata", KEY = "chhataNetAuth";
  // Test mode: localhost only, full sample file, nothing is saved.
  const DEMO = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("demo");
  const $ = id => document.getElementById(id), esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const COLOR = {"CCTV": "cctv", "ANPR camera": "cctv", "WiFi": "wifi", "LAN point": "data", "Access control": "lock", "Attendance": "att", "Printer": "data", "Other": "other"};
  const TABS = [["diagram", "Diagram", "Network diagram"], ["po", "PO items", "PO items"], ["vendor", "Vendor", "Vendor details"], ["cabs", "Cabinets", "Cabinets and ports"], ["cctv", "CCTV", "CCTV cameras"], ["wifi", "WiFi", "WiFi access points"], ["lan", "LAN points", "LAN points and printers"], ["access", "Access and attendance", "Access control and attendance"], ["panels", "Patch panels", "Patch panels"], ["switches", "Switches", "Switches"], ["liu", "LIU", "LIU (fibre boxes)"], ["fibre", "Fibre ring", "Fibre ring"], ["equip", "Equipment", "Firewall, recorders and IP-PBX"], ["ip", "IP and VLAN", "IP addresses, VLANs and internet"], ["docs", "Documents", "Documents"], ["ready", "Site readiness", "Site readiness"], ["check", "To check", "To check"]];
  const OPEN = ["diagram", "po", "cabs", "cctv", "wifi", "lan", "access", "panels", "switches", "liu", "fibre", "equip"]; // tabs without sign-in
  let sb = null, db = null, stamp = {}, tab = "diagram", q = "", fCab = "", fStatus = "", openCab = "", openPanel = "", openSw = "", graph = false, can = false, tenant = "", docs = [], docErr = "";
  const tabs = () => TABS.filter(x => can || OPEN.includes(x[0]));

  const load = ([src, integrity]) => new Promise((ok, no) => { const s = Object.assign(document.createElement("script"), {src, integrity, crossOrigin: "anonymous", onload: ok, onerror: () => { s.remove(); no(new Error("A needed file did not load. Check the internet connection and try again.")); }}); document.head.append(s); });
  let tt; const toast = m => { const e = $("toast"); e.textContent = m; e.hidden = false; clearTimeout(tt); tt = setTimeout(() => e.hidden = true, 4200); };
  const empty = () => Object.fromEntries(Plant.KINDS.map(k => [k, {}])), c = v => esc(v) || "–", list = (k, f) => Net.list(db, k).filter(f || (() => true));

  /* ---------- Sign-in and saving ---------- */
  const mode = on => { can = on; $("acts").hidden = false; for (const id of ["refresh", "import", "out"]) $(id).hidden = !on; $("in").hidden = on; if (!tabs().some(x => x[0] === tab)) tab = "diagram"; };
  async function client() { if (sb) return sb; if (!window.supabase) await load(SUPA); return sb = window.supabase.createClient(URL_, PUB, {auth: {storageKey: KEY, storage: sessionStorage, detectSessionInUrl: false}}); }
  async function openPublic() { const r = await fetch("chhata-public.json", {cache: "no-cache"}).catch(() => null); if (!r || !r.ok) throw new Error("The page data could not be loaded. Check the internet connection and open the page again."); db = {...empty(), ...await r.json()}; mode(false); render(); }
  function showLogin(msg = "", then) {
    sheet("Sign in to edit", `<form id="login"><p>Use your IT Asset portal account.</p><label class="f">Email<input type="email" id="em" autocomplete="username" required></label><label class="f">Password<input type="password" id="pw" autocomplete="current-password" required></label><p class="err" id="lerr" role="alert">${esc(msg)}</p></form>`, `<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" form="login" id="lgo">Sign in</button>`);
    $("login").onsubmit = async e => {
      e.preventDefault(); const b = $("lgo"); b.disabled = true; $("lerr").textContent = "";
      try { const {error} = await (await client()).auth.signInWithPassword({email: $("em").value.trim(), password: $("pw").value}); if (error) throw new Error(/invalid/i.test(error.message) ? "The email or password is not correct." : error.message); await enter(); dlg.close(); if (then) then(); }
      catch (x) { if ($("lerr")) $("lerr").textContent = x.message; b.disabled = false; }
    };
    $("em").focus();
  }
  async function enter() {
    const {data: {session}} = await (await client()).auth.getSession(); if (!session) throw new Error("Please sign in again.");
    const {data, error} = await sb.from("profiles").select("role,approved,tenant_id").eq("id", session.user.id).maybeSingle();
    if (error) throw new Error("The account could not be checked. Try again.");
    if (!data || !data.approved || data.role !== "owner") { await sb.auth.signOut({scope: "local"}); throw new Error("This account cannot edit this page."); }
    tenant = data.tenant_id; await reload(); mode(true); render();
  }

  /* ---------- Documents ---------- */
  // Private PDF files. They open only with the owner's sign-in and have no public address.
  const DOCS = "network-docs", DOCMAX = 10 * 1024 * 1024, folder = () => `${tenant}/${SITE}`, store = () => sb.storage.from(DOCS), docTitle = n => n.replace(/\.pdf$/i, "");
  async function loadDocs() {
    if (DEMO) return; docErr = "";
    const {data, error} = await store().list(folder(), {limit: 200, sortBy: {column: "name", order: "asc"}});
    if (error) { docs = []; docErr = "The documents could not be loaded. Use Refresh to try again."; return; }
    docs = data.filter(f => /\.pdf$/i.test(f.name)).map(f => ({name: f.name, size: (f.metadata || {}).size || 0, at: f.created_at}));
  }
  async function addDocs(files) {
    let n = 0; const bad = [];
    for (const f of files) {
      const name = docTitle(f.name).normalize("NFKD").replace(/[^\w !().,&+-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140) + ".pdf";
      if (!/\.pdf$/i.test(f.name) || name === ".pdf") { bad.push(`${f.name} is not a PDF.`); continue; }
      if (f.size > DOCMAX) { bad.push(`${f.name} is larger than 10 MB.`); continue; }
      if (docs.some(d => d.name.toLowerCase() === name.toLowerCase())) { bad.push(`${docTitle(name)} is already in the list. Remove the old one first.`); continue; }
      if (DEMO) docs.push({name, size: f.size, at: new Date().toISOString(), blob: f});
      else { const {error} = await store().upload(`${folder()}/${name}`, f, {contentType: "application/pdf"}); if (error) { bad.push(`${f.name} was not saved. Check the internet connection and try again.`); continue; } }
      n++;
    }
    if (n) await loadDocs(); render(); toast([n ? `${n} ${n > 1 ? "documents" : "document"} ${DEMO ? "added in test mode only" : "saved"}.` : "", ...bad].filter(Boolean).join(" "));
  }
  async function openDoc(name, asFile) {
    const w = asFile ? null : window.open("", "_blank"); // opened first, so the browser does not block it
    try {
      let blob = (docs.find(d => d.name === name) || {}).blob;
      if (!blob) { const {data, error} = await store().download(`${folder()}/${name}`); if (error) throw new Error("The document could not be opened. Try again."); blob = data; }
      const u = URL.createObjectURL(blob); if (w) w.location = u; else Object.assign(document.createElement("a"), {href: u, download: name}).click(); setTimeout(() => URL.revokeObjectURL(u), 6e5);
    } catch (x) { if (w) w.close(); throw x; }
  }
  function dropDoc(name) {
    sheet("Remove document", `<p>Remove <b>${esc(docTitle(name))}</b> from this page? It cannot be brought back.</p><p class="err" id="derr" role="alert"></p>`, `<button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" id="ddel">Remove</button>`);
    $("ddel").onclick = async e => { e.target.disabled = true; try { if (DEMO) docs = docs.filter(d => d.name !== name); else { const {data, error} = await store().remove([`${folder()}/${name}`]); if (error || !data.length) throw new Error("The document was not removed. Try again."); await loadDocs(); } dlg.close(); render(); toast("Document removed"); } catch (x) { $("derr").textContent = x.message; e.target.disabled = false; } };
  }
  async function reload() {
    if (DEMO) { if (!db) { const r = await fetch("../network-data/chhata-seed.json").catch(() => null); db = {...empty(), ...(r && r.ok ? await r.json() : {})}; } return; }
    const next = empty(), st = {};
    for (let from = 0; ; from += 1000) {
      const {data, error} = await sb.from(TABLE).select("kind,id,data,updated_at").eq("site", SITE).eq("deleted", false).order("kind").order("id").range(from, from + 999);
      if (error) throw new Error("The network data could not be loaded. Try again.");
      for (const r of data) { if (!next[r.kind]) continue; next[r.kind][r.id] = r.data; st[r.kind + "|" + r.id] = r.updated_at; }
      if (data.length < 1000) break;
    }
    db = next; stamp = st; await loadDocs();
  }
  async function save(kind, id, data, deleted = false) {
    if (!can) throw new Error("Sign in to make changes.");
    if (!DEMO) {
      const k = kind + "|" + id, old = stamp[k]; let r;
      if (old) r = await sb.from(TABLE).update({data, deleted}).match({site: SITE, kind, id}).eq("updated_at", old).select("updated_at");
      else { // A deleted record keeps its row, so adding it again brings that row back.
        r = await sb.from(TABLE).update({data, deleted}).match({site: SITE, kind, id, deleted: true}).select("updated_at");
        if (!r.error && !r.data.length) r = await sb.from(TABLE).insert({site: SITE, kind, id, data, deleted}).select("updated_at");
      }
      if (r.error) throw new Error(r.error.code === "23505" ? "This was added in another window. Press Refresh and try again." : "Not saved. Check the internet connection and try again.");
      if (!r.data.length) throw new Error("This was changed in another window. Press Refresh, then make the change again.");
      if (deleted) delete stamp[k]; else stamp[k] = r.data[0].updated_at;
    }
    if (deleted) delete db[kind][id]; else db[kind][id] = data;
  }

  // Several records in one request: either all of them are saved or none.
  async function saveAll(rows, kind, id, cur) {
    if (!can) throw new Error("Sign in to make changes.");
    if (DEMO) { for (const x of rows) db[x.kind][x.id] = x.data; return; }
    const {data, error} = await sb.from(TABLE).select("updated_at").match({site: SITE, kind, id, deleted: false}).maybeSingle(); if (error) throw new Error("Not saved. Check the internet connection and try again.");
    if (!data || data.updated_at !== stamp[kind + "|" + id]) throw new Error("This was changed in another window. Press Refresh, then make the change again.");
    const r = await sb.from(TABLE).upsert(rows.map(x => ({site: SITE, kind: x.kind, id: x.id, data: x.data, deleted: false})), {onConflict: "tenant_id,site,kind,id"}); if (r.error) throw new Error("Not saved. Check the internet connection and try again.");
    await reload();
  }

  /* ---------- Small parts ---------- */
  const link = (kind, id, text) => `<button type="button" class="lnk" data-edit="${kind}" data-id="${esc(id)}">${esc(text)}</button>`;
  const cabLink = no => no ? `<button type="button" class="lnk" data-cab="${esc(no)}">${esc(no)}</button>` : '<span class="missing">Not decided</span>';
  const same = (a, b) => String(a || "").toUpperCase() === String(b || "").toUpperCase(), two = n => String(n).padStart(2, "0");
  const goPanel = (no, text = no) => `<button type="button" class="lnk" data-panel="${esc(no)}">${esc(text)}</button>`, goSw = (name, text = name) => `<button type="button" class="lnk" data-sw="${esc(name)}">${esc(text)}</button>`;
  const panelLink = p => p.panel ? goPanel(p.panel, panelAt(p)) : "–", swLink = p => p.sw ? goSw(p.sw, p.sw + (p.swport ? " port " + p.swport : "")) : "–";
  const addBtn = (kind, text) => can ? `<button type="button" class="btn small" data-add="${kind}">${text}</button>` : "";
  const pill = s => !s ? "–" : `<span class="pill ${/^(Installed|Tested|Ready|Signed|Approved|Complete)$/.test(s) ? "ok" : /^(Not ready|Rejected)$/.test(s) ? "bad" : /^(Received|Part)/.test(s) ? "warn" : ""}">${esc(s)}</span>`;
  const table = (heads, rows, none) => `<div class="sx"><table class="t"><thead><tr>${heads.map(h => `<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${heads.length}">${none}</td></tr>`}</tbody></table></div>`;
  const box = (title, body, btn = "") => `<section class="box"><div class="box-h"><h2>${title}</h2>${btn}</div><div class="box-b">${body}</div></section>`;
  const facts = o => `<dl class="facts">${Object.entries(o).filter(([, v]) => can || v).map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '<span class="missing">Not filled</span>'}</dd></div>`).join("")}</dl>`;
  const panelAt = p => p.panel ? `${p.panel}${p.pport ? "-" + String(p.pport).padStart(2, "0") : ""}` : "", types = ps => Plant.TYPES.map(t => [t, ps.filter(p => p.type === t).length]).filter(x => x[1]);
  const many = {"CCTV": "CCTV cameras", "WiFi": "WiFi access points", "LAN point": "LAN points", "Access control": "Access readers", "Attendance": "Attendance machines", "Printer": "Printers", "Other": "Other points"};

  /* ---------- Drawings ---------- */
  const fit = (s, w, per = 7.2) => { const n = Math.floor(w / per); s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const ICON = {
    cctv: '<path d="M3 7.5l13-3 1.6 6-13 3zM17.4 8.4l3.4-.6M8.5 12.6V18H4M4 15.5v5"/>', wifi: '<path d="M2 8.5a14 14 0 0 1 20 0M5.5 12.2a9 9 0 0 1 13 0M9 15.8a4.2 4.2 0 0 1 6 0"/><circle cx="12" cy="19" r="1.3"/>',
    switch: '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 11v2M9.5 11v2M13 11v2M16.5 11v2"/>', firewall: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.3h18M3 14.6h18M9 4v5.3M15 9.3v5.3M9 14.6V20"/>',
    net: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', rack: '<rect x="5" y="2.5" width="14" height="19" rx="1.5"/><path d="M8 7h8M8 11h8M8 15h8M8 18.5h3"/>',
    data: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M9 20h6M12 16v4"/>', lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', att: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>'
  };
  const node = o => { const tx = o.x + (o.icon ? 42 : 12), tw = o.w - (o.icon ? 48 : 18), say = esc([o.title, o.sub].filter(Boolean).join(", ")); return `<g class="nd${o.off ? " empty" : ""}"${o.act ? ` tabindex="0" role="button" ${o.act}` : ""}${o.cab ? ` data-at="${esc(o.cab)}"` : ""} aria-label="${say}"><title>${say}</title><rect class="bx" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="9"/>${o.off ? "" : `<rect class="k" x="${o.x}" y="${o.y + 8}" width="4" height="${o.h - 16}" rx="2" style="fill:var(--t-${o.k || "other"})"/>`}${o.icon ? `<svg class="ic" x="${o.x + 13}" y="${o.y + o.h / 2 - 10}" width="20" height="20" viewBox="0 0 24 24" style="--k:var(--t-${o.k || "other"})">${ICON[o.icon]}</svg>` : ""}<text x="${tx}" y="${o.y + (o.sub ? o.h / 2 - 3 : o.h / 2 + 5)}">${esc(fit(o.title, tw))}</text>${o.sub ? `<text class="s" x="${tx}" y="${o.y + o.h / 2 + 13}">${esc(fit(o.sub, tw, 5.8))}</text>` : ""}</g>`; };
  const tag = (x, y, s, cls = "f") => { const w = String(s).length * 6.6 + 8; return `<g class="tag ${cls}"><rect x="${x - w / 2}" y="${y - 10}" width="${w}" height="20" rx="10"/><text x="${x}" y="${y + 4}" text-anchor="middle">${esc(s)}</text></g>`; };
  const fib = (d, l, a, b) => `<path class="fib" data-a="${esc(a)}" data-b="${esc(b)}" d="${d}"><title>${esc(`${l.label || "Fibre"}: ${a} to ${b}${l.len ? ", " + l.len + " m" : ""}`)}</title></path>`;
  const metres = l => l.len ? l.len + " m" : "? m";
  const ONE = {"CCTV": "camera", "WiFi": "WiFi AP", "Access control": "access reader", "Attendance": "attendance machine", "Printer": "printer", "Other": "other point"};
  const lius = d => d.equip.filter(e => e.type === "LIU").length;
  const chip = (no, t, n, x, y, w, h = 42) => node({x, y, w, h, title: `${n} ${ONE[t] || t}${n === 1 ? "" : "s"}`, k: COLOR[t], icon: {"CCTV": "cctv", "ANPR camera": "cctv", "WiFi": "wifi", "Access control": "lock", "Attendance": "att"}[t] || "data", act: `data-group="${esc(no + "|" + t)}"`, cab: no});

  /* Internet, firewall and the core cabinet on top; the other cabinets in the order of the fibre ring, with their devices below. */
  function plantDraw() {
    const W = 1400, R = Plant.ring(db); if (!R.core) return `<p>No cabinets yet.</p>`;
    const row = [...R.order.slice(1), ...R.alone], cab = no => list("cabinet", x => x.no === no)[0] || {no}, core = Plant.inCab(db, R.core), fw = core.equip.find(e => e.type === "Firewall"), lines = Plant.live(db, "line");
    let wires = "", boxes = "", tags = ""; const cx = W / 2, line = (d, known = true) => wires += `<path class="${known ? "" : "u"}" d="${d}"/>`;
    const L = lines.length ? lines : [null], lw = 210; L.forEach((l, i) => { const x = cx + (i - (L.length - 1) / 2) * (lw + 24) - lw / 2; boxes += node(l ? {x, y: 6, w: lw, h: 52, title: l.name, sub: [l.type, l.speed].filter(Boolean).join(", "), k: "wifi", icon: "net", act: `data-edit="line" data-id="${esc(l.id)}"`} : {x, y: 6, w: lw, h: 52, title: "Internet", sub: can ? "Line not added yet" : "", off: true, icon: "net", act: can ? 'data-tab="ip"' : ""}); line(`M${x + lw / 2} 58C${x + lw / 2} 80 ${cx} 76 ${cx} 98`, !!l); });
    boxes += node(fw ? {x: cx - 125, y: 98, w: 250, h: 56, title: [fw.brand, fw.model].filter(Boolean).join(" ") || fw.name, sub: ["Firewall", fw.status].filter(Boolean).join(", "), k: "cctv", icon: "firewall", act: `data-edit="equip" data-id="${esc(fw.id)}"`} : {x: cx - 125, y: 98, w: 250, h: 56, title: "Firewall", sub: "Not added yet", off: true, icon: "firewall"});
    const cy = 198, ch = 74, cw = 300, cc = cab(R.core); line(`M${cx} 154V${cy}`);
    boxes += node({x: cx - cw / 2, y: cy, w: cw, h: ch, title: R.core, sub: [cc.rack && cc.rack + " rack", core.switches.length + " switches", core.panels.length + " patch panels", lius(core) && lius(core) + " LIU"].filter(Boolean).join(", "), k: "fibre", icon: "rack", act: `data-cab="${esc(R.core)}"`, cab: R.core});
    const side = (items, left) => { if (!items.length) return 0; const w = 226, h = 44, g = 10, rows = Math.ceil(items.length / 2), y0 = cy + ch / 2 - (rows * (h + g) - g) / 2, near = left ? cx - cw / 2 - 30 : cx + cw / 2 + 30; line(`M${left ? cx - cw / 2 : cx + cw / 2} ${cy + ch / 2}H${near}`); line(`M${near} ${y0 + h / 2}V${y0 + (rows - 1) * (h + g) + h / 2}`); items.forEach((it, i) => { const col = Math.floor(i / rows), y = y0 + (i % rows) * (h + g), x = left ? near - 14 - w - col * (w + 12) : near + 14 + col * (w + 12); if (!col) line(`M${near} ${y + h / 2}H${left ? x + w : x}`); else line(`M${left ? x + w : x - 12} ${y + h / 2}h12`); boxes += it(x, y, w, h); }); return rows * 54; };
    const eq = {}; for (const e of core.equip) if (e !== fw && e.type !== "LIU") (eq[e.type] = eq[e.type] || []).push(e);
    side(Object.entries(eq).map(([t, es]) => (x, y, w, h) => node({x, y, w, h, title: `${es.length > 1 ? es.length + " x " : ""}${t === "NVR" ? "CCTV recorder (NVR)" : t}`, sub: [es[0].brand, es[0].model].filter(Boolean).join(", "), k: t === "NVR" ? "cctv" : "vc", icon: t === "NVR" ? "cctv" : "data", act: es.length > 1 ? 'data-tab="equip"' : `data-edit="equip" data-id="${esc(es[0].id)}"`, cab: R.core})), true);
    side(types(core.points).map(([t, n]) => (x, y, w, h) => chip(R.core, t, n, x, y, w, h)), false);
    const per = Math.max(row.length, 1), gap = 46, bw = Math.min(200, (W - 8 - gap * (per - 1)) / per), x0 = (W - (per * bw + (per - 1) * gap)) / 2, ry = 404, rh = 66, X = i => x0 + i * (bw + gap); let bottom = ry + rh;
    row.forEach((no, i) => {
      const d = Plant.inCab(db, no), k = cab(no), x = X(i), ring = i < R.order.length - 1; let y = ry + rh + 16;
      boxes += node({x, y: ry, w: bw, h: rh, title: no, sub: k.loc, k: "fibre", icon: "rack", off: !ring, act: `data-cab="${esc(no)}"`, cab: no});
      const items = [(y1) => node({x, y: y1, w: bw, h: 42, title: `${d.switches.length} switch${d.switches.length === 1 ? "" : "es"}`, sub: `${d.points.length} of ${d.switches.reduce((a, s) => a + Plant.poe(s), 0)} ports`, k: "data", icon: "switch", act: d.switches[0] ? `data-sw="${esc([...d.switches].sort((a, b) => Net.nat(a.name, b.name))[0].name)}"` : 'data-tab="switches"', cab: no}), y1 => node({x, y: y1, w: bw, h: 42, title: `${d.panels.length} patch panel${d.panels.length === 1 ? "" : "s"}`, sub: lius(d) ? `${lius(d)} LIU` : "", k: "fibre", icon: "switch", act: d.panels[0] ? `data-panel="${esc([...d.panels].sort((a, b) => Net.nat(a.no, b.no))[0].no)}"` : 'data-tab="panels"', cab: no}), ...types(d.points).map(([t, n]) => y1 => chip(no, t, n, x, y1, bw))];
      line(`M${x + bw / 2} ${ry + rh}V${y + (items.length - 1) * 52}`); for (const it of items) { boxes += it(y); y += 52; } bottom = Math.max(bottom, y - 10);
    });
    R.path.forEach((l, i) => { const a = R.order[i], b = R.order[i + 1]; if (!i) { wires += fib(`M${cx - 70} ${cy + ch}C${cx - 70} ${cy + ch + 90} ${X(0) + bw / 2} ${ry - 90} ${X(0) + bw / 2} ${ry}`, l, a, b); tags += tag(X(0) + bw / 2, ry - 26, metres(l)); } else { const x = X(i - 1) + bw; wires += fib(`M${x} ${ry + 33}h${gap}`, l, a, b); tags += tag(x + gap / 2, ry + 12, metres(l)); } });
    if (R.closed && R.order.length > 1) { const i = R.order.length - 2; wires += fib(`M${X(i) + bw / 2} ${ry}C${X(i) + bw / 2} ${ry - 90} ${cx + 70} ${cy + ch + 90} ${cx + 70} ${cy + ch}`, R.closed, R.order[i + 1], R.core); tags += tag(X(i) + bw / 2, ry - 26, metres(R.closed)); }
    return `<div class="dia"><svg viewBox="0 0 ${W} ${bottom + 8}" role="group" aria-label="Network diagram: internet, firewall, server room and the cabinets on the fibre ring">${wires}${boxes}${tags}</svg></div>
      <p class="legend"><span><i style="--k:var(--t-fibre)"></i>Fibre ring, ${R.total} m</span><span><i></i>Cable</span><span><i class="d"></i>Not recorded yet</span><span><span class="dot" style="--k:var(--t-cctv)"></span>CCTV and firewall</span><span><span class="dot" style="--k:var(--t-wifi)"></span>WiFi and internet</span><span><span class="dot" style="--k:var(--t-data)"></span>Switch and LAN</span></p>`;
  }
  /* Every point as a small box beside its cabinet. */
  function pointDraw(ps) {
    const cabs = [...list("cabinet").map(x => x.no).sort(Net.nat), ""], per = 10, w = 112, h = 44, g = 8; let y = 6, out = "", wires = "";
    for (const no of cabs) { const xs = ps.filter(p => (p.cab || "") === no); if (!xs.length) continue; const rows = Math.ceil(xs.length / per), H = rows * (h + g) - g, m = y + H / 2;
      out += node({x: 4, y: m - 22, w: 150, h: 44, title: no || "Not decided", sub: `${xs.length} point${xs.length > 1 ? "s" : ""}`, k: "fibre", icon: "rack", off: !no, act: no ? `data-cab="${esc(no)}"` : ""});
      wires += `<path class="${no ? "" : "u"}" d="M154 ${m}H176M176 ${y + h / 2}V${y + (rows - 1) * (h + g) + h / 2}"/>`;
      xs.forEach((p, i) => { const r = Math.floor(i / per), x = 196 + (i % per) * (w + g), yy = y + r * (h + g); if (!(i % per)) wires += `<path class="${no ? "" : "u"}" d="M176 ${yy + h / 2}H196"/>`; out += node({x, y: yy, w, h, title: p.tag, sub: [p.pport && "port " + p.pport, p.len && p.len + " m"].filter(Boolean).join(", ") || "Length ?", k: COLOR[p.type], act: `data-edit="point" data-id="${esc(p.id)}"`}); }); y += H + 22; }
    return y > 6 ? `<div class="dia wide"><svg viewBox="0 0 1400 ${y - 10}" role="group" aria-label="Points and the cabinet each one is connected to">${wires}${out}</svg></div>` : "";
  }
  /* The ports of one patch panel on the left, wired to the switch ports of the same cabinet on the right. */
  const portTip = (p, side) => p ? [side === "sw" ? p.panel && `panel ${panelAt(p)}` : p.sw && `${p.sw}${p.swport ? " port " + p.swport : ""}`, p.tag, p.loc].filter(Boolean).join(", ") : "free";
  const portAct = (x, pn) => `data-pp="${esc(pn.no + "|" + x.no)}"`;
  const panelPorts = pn => Array.from({length: Math.min(96, +pn.ports || 24)}, (_, i) => ({no: i + 1, p: list("point", x => same(x.panel, pn.no) && +x.pport === i + 1)[0], r: Plant.portRec(db, pn.no, i + 1)}));
  const swPorts = s => Array.from({length: Math.min(96, +s.ports || 24)}, (_, i) => ({no: i + 1, up: i >= Plant.poe(s), p: list("point", x => same(x.sw, s.name) && +x.swport === i + 1)[0], r: Plant.swRec(db, s.name, i + 1)}));
  const swAct = (s, x) => `data-sp="${esc(s.name + "|" + x.no)}"`, swText = x => x.p ? x.p.tag : x.r ? x.r.device || x.r.cable : "", swTip = x => x.p ? portTip(x.p, "sw") : x.r ? [x.r.device, x.r.cable && "cable " + x.r.cable].filter(Boolean).join(", ") : x.up ? "uplink port" : "free";
  function panelDraw(pn, ps) {
    const names = new Set(ps.filter(x => x.p && x.p.sw).map(x => x.p.sw.toUpperCase())), sws = list("switch", s => s.cab === pn.cab || names.has(s.name.toUpperCase())).sort((a, b) => Net.nat(a.name, b.name));
    const R = 32, top = 30, LW = 420, SX = 640, SW = 756, PH = 27, BUS = 16, TITLE = 20, BLOCK = TITLE + BUS * 2 + PH * 2 + 3, GAP = 18, at = {}, hl = ps.length * R, hr = sws.length * (BLOCK + GAP) - GAP, h = top + Math.max(hl, hr, 60), yl = top + Math.max(0, (hr - hl) / 2), yr = top + Math.max(0, (hl - hr) / 2);
    let left = "", right = "", wires = "", cells = ""; const key = (s, n) => String(s).toUpperCase() + "/" + +n;
    sws.forEach((s, i) => {
      const y = yr + i * (BLOCK + GAP), all = swPorts(s), cw = SW / Math.ceil(all.length / 2), y1 = y + TITLE + BUS, y2 = y1 + PH + 3;
      right += `<g class="nd" tabindex="0" role="button" data-sw="${esc(s.name)}"><title>Open ${esc(s.name)}</title><text x="${SX}" y="${y + 13}">${esc(s.name)}</text><text class="s" text-anchor="end" x="${SX + SW}" y="${y + 13}">${esc([s.brand, s.model].filter(Boolean).join(" "))}</text></g>`;
      for (const x of all) {
        const up = x.no % 2 === 1, px = SX + (Math.ceil(x.no / 2) - 1) * cw, py = up ? y1 : y2, mine = x.p && same(x.p.panel, pn.no), txt = x.p ? x.p.tag.replace(/^NC\d+-/, "") : x.r ? fit(swText(x), cw - 6, 6) : x.up ? "UP" : "", tip = `${s.name} port ${x.no}: ${swTip(x)}`;
        at[key(s.name, x.no)] = {x: px + cw / 2, y: up ? y1 : y2 + PH, bus: up ? y + TITLE + 2 : y2 + PH + BUS - 2, dir: up ? 1 : -1};
        cells += `<g class="nd pt${mine ? " on" : x.p || x.r ? "" : " empty"}"${mine ? ` data-w="${esc(x.p.id)}"` : ""} tabindex="0" role="button" ${swAct(s, x)} aria-label="${esc(tip)}"><title>${esc(tip)}</title><rect class="bx" x="${px + 1}" y="${py}" width="${cw - 2}" height="${PH}" rx="4"${x.p || x.up ? ` style="--k:var(--t-${x.p ? COLOR[x.p.type] || "other" : "fibre"})"` : ""}/><text class="n" text-anchor="middle" x="${px + cw / 2}" y="${py + (txt ? 11 : 17)}">${x.no}</text>${txt ? `<text class="n s" text-anchor="middle" x="${px + cw / 2}" y="${py + 22}">${esc(txt)}</text>` : ""}</g>`;
      }
    });
    const on = ps.filter(x => x.p && x.p.sw && at[key(x.p.sw, x.p.swport)]);
    ps.forEach((x, i) => {
      const y = yl + i * R, m = y + 13, j = on.indexOf(x), to = j >= 0 && at[key(x.p.sw, x.p.swport)], k = x.p ? COLOR[x.p.type] || "other" : "other", tip = `${pn.no} port ${x.no}: ${x.p ? portTip(x.p) : x.r ? [x.r.cable, x.r.loc].filter(Boolean).join(", ") : "free"}`, a = portAct(x, pn);
      if (to) { const v = SX - 14 - j * Math.min(7, 90 / on.length), b = to.bus + to.dir * (j % 5) * 2.4; wires += `<path data-w="${esc(x.p.id)}" style="--k:var(--t-${k})" d="M${4 + LW} ${m}C${4 + LW + 60} ${m} ${v - 50} ${b} ${v} ${b}H${to.x - 4}Q${to.x} ${b} ${to.x} ${b + to.dir * 4}V${to.y}"/>`; } else if (x.p) wires += `<path class="u" d="M${4 + LW} ${m}h34"/>`;
      left += `<g class="nd${x.p || x.r ? "" : " empty"}"${to ? ` data-w="${esc(x.p.id)}"` : ""}${a ? ` tabindex="0" role="button" ${a}` : ""} aria-label="${esc(tip)}"><title>${esc(tip)}</title><rect class="bx" x="4" y="${y}" width="${LW}" height="26" rx="6"/>${x.p ? `<rect class="k" x="4" y="${y + 5}" width="4" height="16" rx="2" style="fill:var(--t-${k})"/>` : ""}<text x="38" y="${y + 18}" text-anchor="end">${x.no}</text><text class="s" x="52" y="${y + 17}">${esc(x.p ? fit(x.p.cable || x.p.tag, 130, 6.2) : x.r ? fit(x.r.cable || "–", 130, 6.2) : "Free")}</text><text class="s" x="188" y="${y + 17}">${esc(x.p ? fit([x.p.cable && x.p.tag, x.p.type, x.p.loc].filter(Boolean).join(", "), 232, 6.1) : x.r ? fit(x.r.loc || "Device not chosen", 232, 6.1) : "")}</text></g>`;
    });
    return `<div class="dia wide pan"><svg viewBox="0 0 1400 ${h + 4}" role="group" aria-label="${esc(pn.no)} ports wired to switch ports"><text class="r" x="4" y="${yl - 12}">PATCH PANEL ${esc(pn.no)}</text><text class="r" x="${SX}" y="${yr - 16}">SWITCH PORTS</text>${wires}${left}${right}${cells}</svg></div><p class="legend"><span>${on.length} of ${ps.filter(x => x.p).length} used ports are linked to a switch port.</span><span>UP is an uplink port. Point at a port to follow its cable. Click the switch name to open it.</span></p>`;
  }
  function ringDraw() {
    const R = Plant.ring(db), n = R.order.length; if (n < 2) return ""; const cx = 700, cy = 215, rx = 520, ry = 165, at = i => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; }, mid = i => { const a = -Math.PI / 2 + (i + .5) * 2 * Math.PI / n; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; };
    let w = "", b = "", t = ""; const legs = [...R.path, ...(R.closed ? [R.closed] : [])];
    legs.forEach((l, i) => { const [x1, y1] = at(i), [x2, y2] = at(i + 1), [mx, my] = mid(i); w += fib(`M${x1} ${y1}A${rx} ${ry} 0 0 1 ${x2} ${y2}`, l, R.order[i], R.order[(i + 1) % n]); t += tag(mx, my, metres(l)); });
    R.order.forEach((no, i) => { const [x, y] = at(i), k = list("cabinet", z => z.no === no)[0] || {}; b += node({x: x - 85, y: y - 27, w: 170, h: 54, title: no, sub: k.loc, k: "fibre", icon: "rack", act: `data-cab="${esc(no)}"`}); });
    return `<div class="dia"><svg viewBox="0 0 1400 430" role="group" aria-label="Fibre ring"><text class="s" x="${cx}" y="${cy - 2}" text-anchor="middle">${R.closed ? "Closed ring" : "Ring is open"}, ${R.total} m</text>${w}${b}${t}</svg></div>`;
  }

  /* ---------- Tabs ---------- */
  const match = (x, all) => all || ((!fCab || x.cab === fCab || (fCab === "-" && !x.cab)) && (!fStatus || x.status === fStatus) && (!q || Object.values(x).join(" ").toLowerCase().includes(q.toLowerCase())));
  const opt = (v, cur, n = v) => `<option value="${esc(v)}"${v === cur ? " selected" : ""}>${esc(n)}</option>`;
  const bar = n => `<div class="bar"><input type="search" id="q" value="${esc(q)}" placeholder="Search" aria-label="Search"><select id="fc" aria-label="Cabinet"><option value="">All cabinets</option>${list("cabinet").map(x => x.no).sort(Net.nat).map(x => opt(x, fCab)).join("")}${opt("-", fCab, "Not decided")}</select><select id="fs" aria-label="Status"><option value="">Any status</option>${Plant.STATUS.map(x => opt(x, fStatus)).join("")}</select><span class="c">${n}</span></div>`;
  function pointTab(ts, draw = true) {
    return all => { const every = list("point", p => ts.includes(p.type)).sort((a, b) => Net.nat(a.cab || "~", b.cab || "~") || Net.nat(a.tag, b.tag)), rows = every.filter(p => match(p, all)), multi = ts.length > 1;
      return `${all ? "" : bar(`${rows.length} of ${every.length}`)}${draw ? box("Drawing", pointDraw(rows) || "<p>Nothing matches.</p>") : ""}${box("List", table(["Point", ...(multi ? ["Type"] : []), "Area", "Location", "Cabinet", "Panel port", "Switch port", "Cable number", ...(can ? ["IP address"] : []), "Cable (m)", "Make and model", "Status", ...(all ? [] : [""])], rows.map(p => `<tr><td>${link("point", p.id, p.tag)}${can && p.ask && !p.answer ? `<span class="ask">${esc(p.ask)}</span>` : ""}</td>${multi ? `<td>${c(p.type)}</td>` : ""}<td>${c(p.area)}</td><td>${c(p.loc)}</td><td>${cabLink(p.cab)}</td><td class="m">${panelLink(p)}</td><td class="m">${swLink(p)}</td><td class="m">${c(p.cable)}</td>${can ? `<td class="m">${c(p.ip)}</td>` : ""}<td class="num">${+p.len > Plant.LIMIT ? `<span class="pill bad">${esc(p.len)}</span>` : c(p.len)}</td><td>${c([p.brand, p.model].filter(Boolean).join(" "))}</td><td>${pill(p.status)}</td>${all ? "" : `<td class="ed"><button type="button" class="btn ghost small" data-quick="${esc(p.id)}" aria-label="Fill in details of ${esc(p.tag)}">${p.ip || p.cable ? "Edit" : "Fill in"}</button></td>`}</tr>`), "Nothing matches."), addBtn("point", "Add point"))}`; };
  }
  const view = {
    diagram: () => box("Network diagram", plantDraw()),
    po: all => {
      const po = list("po")[0], rows = list("order").sort((a, b) => Net.nat(a.sno, b.sno)).filter(o => all || !q || Object.values(o).join(" ").toLowerCase().includes(q.toLowerCase())); let sec = "";
      const state = o => !(+o.qty) ? "Nil" : +o.done >= +o.qty ? "Complete" : +o.done ? "Part installed" : +o.got >= +o.qty ? "Received" : +o.got ? "Part received" : "Ordered";
      return `${po ? box(`Purchase order ${esc(po.no)}`, facts({"Vendor": po.vendor, "PO date": po.date, ...(can ? {"Completion date": po.due, "Vendor contact": po.contact, "Phone number": po.phone, "Site contact": po.site, "Vendor document": po.pack} : {}), "Warranty": po.warranty}) + (po.remarks ? `<p class="note">${esc(po.remarks)}</p>` : ""), can ? `<button type="button" class="btn ghost small" data-edit="po" data-id="${esc(po.id)}">Edit</button>` : "") : ""}
        ${all ? "" : `<div class="bar"><input type="search" id="q" value="${esc(q)}" placeholder="Search item, make or model" aria-label="Search"><span class="c">${rows.length} items</span></div>`}
        ${box("Items", table(["S.No.", "Item", "Make", "Model", "Unit", "Quantity", "Phase 1", "Phase 2", "Received", "Installed", "Status"], rows.map(o => { const h = o.section !== sec ? `<tr class="secn"><td colspan="11">${esc(sec = o.section)}</td></tr>` : ""; return `${h}<tr${+o.qty ? "" : ' class="off"'}><td class="num">${c(o.sno)}</td><td>${link("order", o.id, o.item)}${can && o.ask && !o.answer ? `<span class="ask">${esc(o.ask)}</span>` : ""}</td><td>${c(o.make)}</td><td>${c(o.model)}</td><td>${c(o.unit)}</td><td class="num">${+o.qty ? (+o.qty).toLocaleString("en-IN") : "Nil"}</td><td class="num">${c(o.phase1)}</td><td class="num">${c(o.phase2)}</td><td class="num">${c(o.got)}</td><td class="num">${c(o.done)}</td><td>${pill(state(o))}</td></tr>`; }), "Nothing matches."), addBtn("order", "Add item"))}
        ${box("PO against this page", table(["Item", "In the PO", "On this page", "Difference"], Plant.compare(db).map(x => `<tr><td>${esc(x.what)}</td><td class="num">${x.po}</td><td class="num">${x.page}</td><td>${x.po === x.page ? pill("Complete").replace("Complete", "Same") : `<span class="pill warn">${x.page > x.po ? `${x.page - x.po} more on the page` : `${x.po - x.page} more in the PO`}</span>`}</td></tr>`), "Nothing to compare."))}`;
    },
    cabs: all => {
      const cabs = list("cabinet").sort((a, b) => Net.nat(a.no, b.no)); if (!cabs.length) return box("Cabinets", "<p>No cabinets yet.</p>", addBtn("cabinet", "Add cabinet")); if (!cabs.some(x => x.no === openCab)) openCab = cabs[0].no;
      const one = k => { const d = Plant.inCab(db, k.no), ps = [...d.panels].sort((a, b) => Net.nat(a.no, b.no)), at = {}; for (const p of d.points) if (p.panel && p.pport) (at[p.panel.toUpperCase() + "/" + +p.pport] = at[p.panel.toUpperCase() + "/" + +p.pport] || []).push(p); const free = d.points.filter(p => !p.panel || !p.pport || !ps.some(x => x.no.toUpperCase() === p.panel.toUpperCase()));
        const faces = ps.map(p => `<h3>${goPanel(p.no)}</h3><div class="face">${Array.from({length: Math.min(96, +p.ports || 24)}, (_, i) => { const x = at[p.no.toUpperCase() + "/" + (i + 1)] || []; return x.length ? `<button type="button" data-edit="point" data-id="${esc(x[0].id)}" style="--k:var(--t-${COLOR[x[0].type] || "other"})"><b>${i + 1}</b><span class="w">${esc(x.map(y => y.tag).join(", "))}</span><span>${esc(x[0].len ? x[0].len + " m" : x[0].type)}</span></button>` : `<button type="button" class="none"${can ? "" : " disabled"}${can ? ` data-pp="${esc([p.no, i + 1].join("|"))}"` : ""} aria-label="Port ${i + 1}, free"><b>${i + 1}</b><span>Free</span></button>`; }).join("")}</div>`).join("");
        return box(`${esc(k.no)}`, (can && k.ask && !k.answer ? `<p class="warn">${esc(k.ask)}</p>` : "") + facts({"Location": k.loc, "Rack size": k.rack, "Area": k.area, "Power": k.power, "Earthing": k.earth, "Number in the old drawing": k.old, "Survey": k.survey, "Status": k.status}) + `<p class="legend">${d.switches.sort((a, b) => Net.nat(a.name, b.name)).map(s => `<span>${goSw(s.name)}</span>`).join("")}${d.equip.map(e => `<span>${link("equip", e.id, e.name)}</span>`).join("")}</p>` + faces + (free.length ? `<h3>${free.length} points without a panel port</h3>` + table(["Point", "Type", "Location", "Cable (m)", "Status"], free.map(p => `<tr><td>${link("point", p.id, p.tag)}</td><td>${c(p.type)}</td><td>${c(p.loc)}</td><td class="num">${c(p.len)}</td><td>${pill(p.status)}</td></tr>`)) : ""), can ? `<button type="button" class="btn ghost small" data-edit="cabinet" data-id="${esc(k.id)}">Edit</button>` : ""); };
      const sum = box("All cabinets", table(["Cabinet", "Location", "Rack", "CCTV", "WiFi", "LAN", "Other", "Total", "Switches", "Panels", "Free switch ports", "Cable (m)", "Status"], cabs.map(k => { const d = Plant.inCab(db, k.no), n = (...t) => d.points.filter(p => t.includes(p.type)).length, a = n("CCTV", "ANPR camera"), w = n("WiFi"), l = n("LAN point"), cap = d.switches.reduce((x, s) => x + Plant.poe(s), 0) - d.points.length; return `<tr><td>${cabLink(k.no)}</td><td>${c(k.loc)}</td><td>${c(k.rack)}</td>${[a, w, l, d.points.length - a - w - l, d.points.length, d.switches.length, d.panels.length].map(v => `<td class="num">${v}</td>`).join("")}<td class="num">${cap > 0 ? cap : `<span class="pill ${cap < 0 ? "bad" : "warn"}">${cap}</span>`}</td><td class="num">${d.points.reduce((x, p) => x + (+p.len || 0), 0).toLocaleString("en-IN")}</td><td>${pill(k.status)}</td></tr>`; })), addBtn("cabinet", "Add cabinet"));
      return sum + (all ? cabs.map(one).join("") : `<div class="cabs">${cabs.map(k => `<button type="button" class="btn small${k.no === openCab ? "" : " ghost"}" data-cab="${esc(k.no)}" aria-pressed="${k.no === openCab}">${esc(k.no)}</button>`).join("")}</div>` + one(cabs.find(x => x.no === openCab)));
    },
    cctv: pointTab(["CCTV", "ANPR camera"]), wifi: pointTab(["WiFi"]), lan: pointTab(["LAN point", "Printer", "Other"]), access: pointTab(["Access control", "Attendance"]),
    panels: all => {
      const P = list("panel").sort((a, b) => Net.nat(a.cab || "~", b.cab || "~") || Net.nat(a.no, b.no)), used = p => panelPorts(p).filter(x => x.p || x.r).length; if (!P.some(p => p.no === openPanel)) openPanel = (P[0] || {}).no || "";
      const one = pn => { const ps = panelPorts(pn), k = list("cabinet", x => x.no === pn.cab)[0] || {}, kinds = [...new Set(ps.filter(x => x.p).map(x => x.p.type))];
        return box(`Patch panel ${esc(pn.no)}, ${esc(pn.cab || "cabinet not decided")}`, `${graph || all ? panelDraw(pn, ps) : ""}<div class="face" role="group" aria-label="Front view of ${esc(pn.no)}">${ps.map(x => `<button type="button" ${portAct(x, pn)} class="${x.p || x.r ? "" : "none"}${x.p && can && x.p.ask && !x.p.answer ? " ask" : ""}"${x.p ? ` style="--k:var(--t-${COLOR[x.p.type] || "other"})"` : ""} title="${esc(`Port ${x.no}: ${x.p ? portTip(x.p) : x.r ? [x.r.cable, x.r.loc].filter(Boolean).join(", ") : "free"}`)}"><b>${x.no}</b><span class="w">${esc(x.p ? x.p.cable || x.p.tag : x.r ? x.r.cable || "–" : "–")}</span><span>${esc(x.p ? [x.p.cable && x.p.tag, x.p.loc || x.p.type].filter(Boolean).join(", ") : x.r ? x.r.loc || "" : "")}</span></button>`).join("")}</div><p class="legend">${kinds.map(t => `<span><i class="dot" style="--k:var(--t-${COLOR[t] || "other"})"></i>${esc(t)}</span>`).join("")}${ps.some(x => x.p && can && x.p.ask && !x.p.answer) ? `<span>"?" means something is still to be checked.</span>` : ""}<span>Click a port to fill in its cable number.</span></p>${facts({"Location": k.loc, "Make": pn.brand, "Ports": pn.ports, "Used": String(used(pn)), "Free": String(ps.length - used(pn)), "Status": pn.status})}` +
          table(["Port", "Cable number", "Device", "Type", "Location", "Cable (m)", "Switch port", "Status", ...(all ? [] : [""])], ps.map(x => { const o = x.p || x.r || {}; return `<tr${x.p || x.r ? "" : ' class="off"'}><td class="m">${x.no}</td><td class="m">${c(o.cable)}</td><td>${x.p ? link("point", x.p.id, x.p.tag) : x.r ? "Not chosen" : "Free"}</td><td>${x.p ? c(x.p.type) : "–"}</td><td>${c(o.loc)}</td><td class="num">${x.p ? c(x.p.len) : "–"}</td><td class="m">${x.p ? swLink(x.p) : "–"}</td><td>${x.p ? pill(x.p.status) : "–"}</td>${all ? "" : `<td class="ed"><button type="button" class="btn ghost small" ${portAct(x, pn)} aria-label="Edit port ${x.no}">Edit</button></td>`}</tr>`; })), all ? "" : `<div class="bt"><button type="button" class="btn small" data-graph aria-expanded="${graph}">${graph ? "Hide graph" : "Show graph"}</button>${can ? `<button type="button" class="btn ghost small" data-edit="panel" data-id="${esc(pn.id)}">Edit panel</button>` : ""}</div>`); };
      const pick = `<div class="cabs">${P.map(p => `<button type="button" class="btn small${p.no === openPanel ? "" : " ghost"}" data-panel="${esc(p.no)}" aria-pressed="${p.no === openPanel}">${esc(p.no)}</button>`).join("")}${can ? `<button type="button" class="btn ghost small" data-add="panel">Add panel</button>` : ""}</div>`;
      const sum = box("All patch panels", table(["Panel", "Cabinet", "Make", "Ports", "Used", "Free", "Switch", "Status"], P.map(p => { const all = panelPorts(p).filter(x => x.p || x.r), u = all.filter(x => x.p); return `<tr><td>${goPanel(p.no)}</td><td>${cabLink(p.cab)}</td><td>${c(p.brand)}</td><td class="num">${c(p.ports)}</td><td class="num">${all.length}</td><td class="num">${(+p.ports || 24) - all.length}</td><td>${[...new Set(u.map(x => x.p.sw).filter(Boolean))].map(n => goSw(n)).join(", ") || "–"}</td><td>${pill(p.status)}</td></tr>`; }), "No patch panels yet."), addBtn("panel", "Add patch panel"));
      const no = list("point", p => !p.panel || !p.pport), rest = no.length ? `<p class="note">${no.length} points have no patch panel port yet: ${[...new Set(no.map(p => p.cab || "no cabinet"))].map(n => `${esc(n)} ${no.filter(p => (p.cab || "no cabinet") === n).length}`).join(", ")}.</p>` : "";
      return all ? sum + rest + P.filter(used).map(one).join("") : pick + P.filter(p => p.no === openPanel).map(one).join("") + rest + sum;
    },
    switches: all => {
      const S = list("switch").sort((a, b) => Net.nat(a.cab || "~", b.cab || "~") || Net.nat(a.name, b.name)); if (!S.some(x => x.name === openSw)) openSw = (S[0] || {}).name || "";
      const used = s => swPorts(s).filter(x => !x.up && (x.p || x.r)).length;
      const one = s => { const ps = swPorts(s), k = list("cabinet", x => x.no === s.cab)[0] || {};
        return box(`${esc(s.name)}, ${esc(s.cab || "cabinet not decided")}`, facts({"Location": k.loc, "Make and model": [s.brand, s.model].filter(Boolean).join(" "), "Ports": s.ports, "Used": String(used(s)), "Free": String(Plant.poe(s) - used(s)), ...(can ? {"Serial number": s.serial, "Management IP": s.ip, "VLAN": s.vlan} : {}), "Status": s.status}) +
          `<div class="face sw" role="group" aria-label="Front view of ${esc(s.name)}">${ps.map(x => `<button type="button" ${swAct(s, x)} class="${x.p || x.r || x.up ? "" : "none"}"${x.p || x.r || x.up ? ` style="--k:var(--t-${x.p ? COLOR[x.p.type] || "other" : x.up ? "fibre" : "other"})"` : ""} title="${esc(`Port ${x.no}: ${swTip(x)}`)}"><b>${x.no}</b><span class="w">${esc(swText(x) || "–")}</span><span>${esc(x.p ? x.p.cable || "" : x.up ? "Uplink" : x.r && x.r.device ? x.r.cable || "" : "")}</span></button>`).join("")}</div><p class="legend"><span>Ports 1 to ${Plant.poe(s)} are for devices. The last ports are for the uplink.</span><span>Click a port to fill in what is connected to it.</span></p>` +
          table(["Port", "Connected item", "Type", "Location", "Cable number", "Patch panel port", ...(can ? ["VLAN", "IP address"] : []), "Status", ...(all ? [] : [""])], ps.map(x => { const p = x.p || {}; return `<tr${x.p || x.r ? "" : ' class="off"'}><td class="m">${x.no}</td><td>${x.p ? link("point", p.id, p.tag) : x.r ? esc(x.r.device) || "Not chosen" : x.up ? "Uplink" : "Free"}</td><td>${x.r && x.up && !x.p ? "Uplink" : c(p.type)}</td><td>${c(p.loc)}</td><td class="m">${c(p.cable || (x.r || {}).cable)}</td><td class="m">${x.p ? panelLink(p) : "–"}</td>${can ? `<td>${c(p.vlan)}</td><td class="m">${c(p.ip)}</td>` : ""}<td>${x.p ? pill(p.status) : "–"}</td>${all ? "" : `<td class="ed"><button type="button" class="btn ghost small" ${swAct(s, x)} aria-label="Edit port ${x.no}">Edit</button></td>`}</tr>`; })), can && !all ? `<button type="button" class="btn ghost small" data-edit="switch" data-id="${esc(s.id)}">Edit switch</button>` : ""); };
      const pick = `<div class="cabs">${S.map(p => `<button type="button" class="btn small${p.name === openSw ? "" : " ghost"}" data-sw="${esc(p.name)}" aria-pressed="${p.name === openSw}">${esc(p.name)}</button>`).join("")}</div>`;
      const sum = box("All switches", table(["Switch", "Cabinet", "Make and model", "Ports", "Used", "Free", ...(can ? ["Serial number", "IP address"] : []), "Patch panel", "Status"], S.map(s => `<tr><td>${goSw(s.name)}</td><td>${cabLink(s.cab)}</td><td>${c([s.brand, s.model].filter(Boolean).join(" "))}</td><td class="num">${c(s.ports)}</td><td class="num">${used(s)}</td><td class="num">${Plant.poe(s) - used(s)}</td>${can ? `<td class="m">${c(s.serial)}</td><td class="m">${c(s.ip)}</td>` : ""}<td>${[...new Set(swPorts(s).map(x => x.p && x.p.panel).filter(Boolean))].map(n => goPanel(n)).join(", ") || "–"}</td><td>${pill(s.status)}</td></tr>`), "No switches yet."), addBtn("switch", "Add switch"));
      return all ? sum + S.filter(used).map(one).join("") : pick + S.filter(p => p.name === openSw).map(one).join("") + sum;
    },
    liu: () => {
      const L = list("equip", e => e.type === "LIU").sort((a, b) => !a.cab - !b.cab || Net.nat(a.cab || "", b.cab || "")), leg = (l, no) => l ? `${link("fibre", l.id, l.label || l.from + " to " + l.to)} (${esc(l.from === no ? l.to : l.from)})` : "–";
      return box("LIU (fibre boxes)", table(["LIU", "Cabinet", "Make", "Ports", "Ports 1 to 6, fibre from", "Ports 7 to 12, fibre to", "Status"], L.map(l => { const g = Plant.liuLegs(db, l.cab); return `<tr><td>${link("equip", l.id, l.name)}</td><td>${l.cab ? cabLink(l.cab) : "Spare"}</td><td>${c(l.brand)}</td><td class="num">${c(l.ports)}</td><td>${leg(g.before, l.cab)}</td><td>${leg(g.next, l.cab)}</td><td>${pill(l.status)}</td></tr>`; }), "No LIU added yet."), addBtn("equip", "Add LIU").replace("data-add", 'data-type="LIU" data-add'));
    },
    fibre: () => { const R = Plant.ring(db), legs = [...R.path, ...(R.closed ? [R.closed] : []), ...R.extra, ...list("fibre", f => f.status === "Not needed")]; return box("Ring", ringDraw() || "<p>No fibre added yet.</p>") + box("Fibre legs", table(["Cable label", "From", "To", "Length (m)", "Cable type", "Core use", ...(can ? ["Test result"] : []), "Status"], legs.map(l => `<tr><td>${link("fibre", l.id, l.label || `${l.from} to ${l.to}`)}</td><td>${cabLink(l.from)}</td><td>${cabLink(l.to)}</td><td class="num">${c(l.len)}</td><td>${c(l.media)}</td><td>${c(l.cores)}</td>${can ? `<td>${c(l.loss)}</td>` : ""}<td>${pill(l.status)}</td></tr>`), "No fibre added yet."), addBtn("fibre", "Add fibre leg")); },
    equip: () => { const T = (k, name) => list(k).sort((a, b) => Net.nat(a.cab, b.cab) || Net.nat(a[name], b[name])), sn = x => can ? `<td class="m">${c(x.serial)}</td><td class="m">${c(x.ip)}</td>` : "", hs = can ? ["Serial number", "IP address"] : [];
      return box("Firewall, recorders and IP-PBX", table(["Name", "Type", "Cabinet", "Make and model", ...hs, "Status"], T("equip", "name").filter(s => s.type !== "LIU").map(s => `<tr><td>${link("equip", s.id, s.name)}</td><td>${c(s.type)}</td><td>${cabLink(s.cab)}</td><td>${c([s.brand, s.model].filter(Boolean).join(" "))}</td>${sn(s)}<td>${pill(s.status)}</td></tr>`), "No equipment yet."), addBtn("equip", "Add equipment")); },
    ip: all => { const dev = [...list("equip", x => x.type !== "LIU").map(x => ({...x, k: "equip", n: x.name})), ...list("switch").map(x => ({...x, k: "switch", n: x.name, type: "Switch"})), ...list("point", p => p.type !== "LAN point").map(x => ({...x, k: "point", n: x.tag}))], rows = dev.filter(d => match(d, all)).sort((a, b) => (Net.ipRange(a.ip) || [1e12])[0] - (Net.ipRange(b.ip) || [1e12])[0]), have = dev.filter(d => d.ip).length;
      return `${all ? "" : bar(`${have} of ${dev.length} have an IP`)}${box("IP addresses", table(["IP address", "Device", "Type", "Cabinet", "VLAN", "MAC address", "Model"], rows.map(d => `<tr><td class="m">${d.ip ? esc(d.ip) : '<span class="missing">Not filled</span>'}</td><td>${link(d.k, d.id, d.n)}</td><td>${c(d.type)}</td><td>${cabLink(d.cab)}</td><td>${c(d.vlan)}</td><td class="m">${c(d.mac)}</td><td>${c(d.model)}</td></tr>`), "Nothing matches."))}${box("VLANs", table(["VLAN", "Name", "Subnet", "Gateway", "WiFi name", "Access", "Remarks"], list("vlan").sort((a, b) => Net.nat(a.no, b.no)).map(v => `<tr><td>${link("vlan", v.id, v.no)}</td><td>${c(v.name)}</td><td class="m">${c(v.subnet)}</td><td class="m">${c(v.gateway)}</td><td>${c(v.ssid)}</td><td>${c(v.access)}</td><td>${c(v.remarks)}</td></tr>`), "The VLAN plan is not added yet."), addBtn("vlan", "Add VLAN"))}${box("Internet", table(["Line", "Type", "Speed", "Public IP", "Firewall port", "Support", "Status"], list("line").map(l => `<tr><td>${link("line", l.id, l.name)}</td><td>${c(l.type)}</td><td>${c(l.speed)}</td><td class="m">${c(l.pubip)}</td><td>${c(l.wan)}</td><td>${c(l.support)}</td><td>${pill(l.status)}</td></tr>`), "No internet line added yet."), addBtn("line", "Add internet line"))}`; },
    ready: () => { const r = list("ready").sort((a, b) => Net.nat(a.sno, b.sno)); return box("Before the vendor starts work", `<p class="note">${r.filter(x => x.status === "Ready").length} of ${r.length} are ready.</p>` + table(["S.No.", "Item", "Who", "Needed by", "Status", "Checked on", "Remarks"], r.map(x => `<tr><td class="num">${c(x.sno)}</td><td>${link("ready", x.id, x.item)}</td><td>${c(x.who)}</td><td>${c(x.due)}</td><td>${x.status ? pill(x.status) : '<span class="missing">Not checked</span>'}</td><td>${c(x.on)}</td><td>${c(x.remarks)}</td></tr>`), "Nothing added yet."), addBtn("ready", "Add item")); },
    vendor: () => list("po").map(v => box(esc(v.vendor || "Vendor"), facts({"Contact person": v.contact, "Phone number": v.phone, "Email": v.email, "Second email": v.email2, "Website": v.web, "GSTIN": v.gstin, "Address": v.addr, "PO number": v.no, "PO date": v.date, "Completion date": v.due, "Warranty": v.warranty, "Vendor document": v.pack, "Our site contact": v.site}), `<button type="button" class="btn small" data-edit="po" data-id="${esc(v.id)}">Edit vendor details</button>`)).join("") + view.docs(),
    docs: () => box("Project documents", (docErr ? `<p class="warn">${esc(docErr)}</p>` : table(["Document", "Size", "Added", ""], docs.map(d => `<tr><td><button type="button" class="lnk" data-doc="${esc(d.name)}">${esc(docTitle(d.name))}</button></td><td>${d.size ? (d.size < 1048576 ? Math.max(1, Math.round(d.size / 1024)) + " KB" : (d.size / 1048576).toFixed(1) + " MB") : "–"}</td><td>${d.at ? new Date(d.at).toLocaleDateString("en-GB", {day: "numeric", month: "short", year: "numeric"}) : "–"}</td><td class="ed"><div class="bt"><button type="button" class="btn ghost small" data-docsave="${esc(d.name)}">Download</button><button type="button" class="btn ghost small" data-docdel="${esc(d.name)}">Remove</button></div></td></tr>`), "No documents yet. Add the PO copy and the vendor's PDF files here.")) + `<p class="legend"><span>PDF files up to 10 MB. Only the signed-in owner can see them.</span></p>`, `<button type="button" class="btn small" data-docadd>Add PDF</button>`),
    check: () => { const k = Plant.checks(db), N = {bad: ["Problem", "bad"], warn: ["Check", "warn"], ask: ["Question", ""]}; return box("Open points", k.length ? `<ul class="ck">${["bad", "warn", "ask"].flatMap(l => k.filter(x => x.level === l)).map(x => `<li><span class="pill ${N[x.level][1]}">${N[x.level][0]}</span><p>${esc(x.text)}</p>${x.id ? `<button type="button" class="btn ghost small" data-edit="${x.kind}" data-id="${esc(x.id)}">Open</button>` : ""}</li>`).join("")}</ul>` : "<p>Nothing to check.</p>"); }
  };
  function tiles() {
    const P = Plant.live(db, "point"), R = Plant.ring(db), n = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`, of = (...t) => P.filter(p => t.includes(p.type)).length, done = P.filter(p => /^(Installed|Tested)$/.test(p.status)).length;
    return `<div class="tiles">${n(Plant.live(db, "cabinet").length, "Cabinets")}${n(Plant.live(db, "switch").length, "Switches")}${n(of("CCTV", "ANPR camera"), "CCTV cameras")}${n(of("WiFi"), "WiFi access points")}${n(of("LAN point"), "LAN points")}${n(R.total + " m", "Fibre ring")}${n(`${done}/${P.length}`, "Points installed")}</div>`;
  }
  function render() {
    if (!db) return; const todo = can ? Plant.checks(db).length : 0, t = TABS.find(x => x[0] === tab);
    $("main").innerHTML = `<div class="ph"><div><h1>Evolvepack IT Project</h1><p>Every cabinet, cable and device of the Evolvepack plant.${DEMO ? " Test mode: changes are not saved." : ""}</p></div></div>${tiles()}
      <div class="tabs" role="tablist">${tabs().map(([id, n]) => `<button type="button" role="tab" id="t-${id}" data-tab="${id}" aria-selected="${id === tab}" aria-controls="panel" tabindex="${id === tab ? 0 : -1}">${n}${id === "check" && todo ? `<span class="n">${todo}</span>` : ""}</button>`).join("")}</div>
      <div class="sec" id="panel" role="tabpanel" aria-labelledby="t-${tab}"><h2>${t[2]}</h2>${view[tab]()}</div>`;
    if (can) for (const T of document.querySelectorAll("#panel table.t")) { // every list entry gets an Edit button
      if (T.querySelector(".ed") || !T.querySelector("tbody [data-edit]")) continue; T.tHead.rows[0].insertAdjacentHTML("beforeend", "<th></th>");
      for (const R of T.tBodies[0].rows) { const e = R.querySelector("[data-edit]"); R.insertAdjacentHTML("beforeend", `<td class="ed">${e ? `<button type="button" class="btn ghost small" data-edit="${esc(e.dataset.edit)}" data-id="${esc(e.dataset.id)}" aria-label="Edit ${esc(e.textContent)}">Edit</button>` : ""}</td>`); }
    }
    const dia = document.querySelector(".dia:not(.wide)"); if (dia) dia.scrollLeft = (dia.scrollWidth - dia.clientWidth) / 2;
  }
  const show = id => { if (id !== tab) q = fCab = fStatus = ""; tab = id; try { history.replaceState(null, "", "#" + id); } catch {} render(); };

  /* ---------- Forms ---------- */
  const dlg = $("dlg");
  const sheet = (title, body, foot) => { dlg.innerHTML = `<div class="dh"><h2 id="dlgT">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div><div class="db">${body}</div>${foot ? `<div class="df">${foot}</div>` : ""}`; if (!dlg.open) dlg.showModal(); };
  const nameOf = (kind, d) => d.tag || d.name || d.no || d.item || (d.from ? `${d.from} to ${d.to}` : "");
  // One port of a patch panel (cable number first) or of a switch (connected item first).
  function portForm(key, isSw) {
    if (!can) return showLogin("", () => portForm(key, isSw));
    const i = key.lastIndexOf("|"), no = key.slice(0, i), port = +key.slice(i + 1), box = isSw ? list("switch", x => x.name === no)[0] : list("panel", x => x.no === no)[0]; if (!box) return;
    const ps = (isSw ? swPorts : panelPorts)(box), x = ps[port - 1], cur = x.p || x.r || {}, last = port >= ps.length, mine = p => x.p && p.id === x.p.id;
    const devs = list("point", p => mine(p) || (p.cab === box.cab && p.status !== "Not needed" && (isSw || !(p.panel && p.pport)))).sort((a, b) => Net.nat(a.tag, b.tag)), now = p => isSw && !mine(p) && p.sw && p.swport ? ` (now on ${p.sw === no ? "" : p.sw + " "}port ${p.swport})` : "";
    const fCable = `<label class="f">Cable number<input type="text" name="cable" value="${esc(cur.cable)}" autocomplete="off"></label>`, fIp = `<label class="f">IP address<input type="text" name="ip" value="${esc((x.p || {}).ip)}"></label>`;
    const fDev = `<label class="f">${isSw ? "Connected item" : "Device"}<select name="dev"><option value="">${isSw ? "Not in this list" : "Not chosen yet"}</option>${devs.map(p => `<option value="${esc(p.id)}"${mine(p) ? " selected" : ""}>${esc([p.tag, p.type].join(", ") + now(p))}</option>`).join("")}</select></label>`;
    const names = isSw ? [...list("equip").filter(e => e.type !== "LIU").map(e => e.name), ...list("switch", s => s.name !== no).map(s => "Uplink to " + s.name)].sort(Net.nat) : [];
    sheet(`${no} port ${port}`, `<form id="fm"><div class="fg">${isSw ? `${fDev}<label class="f">Or type a name<input type="text" name="device" value="${esc(x.p ? "" : (x.r || {}).device)}" list="names" placeholder="Server, NVR, uplink…" autocomplete="off"></label><datalist id="names">${names.map(n => `<option value="${esc(n)}">`).join("")}</datalist>${fCable}${fIp}` : `${fCable}${fDev}<label class="f">Location<input type="text" name="loc" value="${esc(cur.loc)}"></label>${fIp}`}</div></form><p class="err" id="ferr" role="alert"></p>`,
      `${x.p ? `<button type="button" class="btn ghost l" data-edit="point" data-id="${esc(x.p.id)}">All details</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button>${last ? "" : `<button class="btn ghost" form="fm" id="sn">Save and next port</button>`}<button class="btn" form="fm" id="sv">Save</button>`);
    const F = $("fm").elements; if (isSw) F.dev.focus(); else { F.cable.focus(); F.cable.select(); }
    F.dev.onchange = () => { const p = db.point[F.dev.value] || {}; F.ip.value = p.ip || ""; if (isSw) { if (F.dev.value) { F.device.value = ""; F.cable.value = p.cable || (x.p ? "" : F.cable.value); } } else { if (p.loc) F.loc.value = p.loc; if (!F.cable.value) F.cable.value = p.cable || ""; } };
    if (isSw) F.device.oninput = () => { if (F.device.value && F.dev.value) { F.dev.value = ""; F.ip.value = ""; F.cable.value = ""; } };
    // Enter goes to the next port, so ports can be filled in one after another.
    $("fm").onkeydown = e => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); $("fm").requestSubmit($("sn") || $("sv")); } };
    $("fm").onsubmit = async e => {
      e.preventDefault(); const go = e.submitter && e.submitter.id === "sn", r = Plant[isSw ? "planSwPort" : "planPort"](db, no, port, Object.fromEntries(new FormData(e.target))), lock = on => { for (const b of [$("sn"), $("sv")]) if (b) b.disabled = on; };
      if (r.error) { $("ferr").textContent = r.error; return; } lock(true);
      try { for (const x of r.changes) await save(x.kind, x.id, x.data, x.deleted); const y = scrollY; dlg.close(); render(); scrollTo(0, y); toast([r.changes.length ? (DEMO ? "Changed in test mode only." : `Port ${port} saved.`) : "Nothing changed.", r.note].filter(Boolean).join(" ")); if (go) portForm(`${no}|${port + 1}`, isSw); }
      catch (x) { render(); if ($("ferr")) $("ferr").textContent = x.message; lock(false); }
    };
  }
  const QUICK = ["ip", "panel", "pport", "cable"];
  // quick = only the details filled in on site, with a button that goes on to the next device in the list.
  function quick(id) { if (!can) return showLogin("", () => quick(id)); if (db.point[id]) { form("point", id, null, true); const i = $("fm").elements.ip; i.focus(); i.select(); } }
  function form(kind, id, pre, short) {
    const S = Plant.SCHEMA[kind], cur = id ? db[kind][id] : null, d = {...(cur || pre || {})};
    if (!can) return cur && sheet(nameOf(kind, d), facts(Object.fromEntries(S.fields.filter(f => d[f[0]]).map(f => [f[1], d[f[0]]]))), "");
    const cabs = list("cabinet").map(x => x.no).sort(Net.nat), sel = (k, opts, v) => `<select name="${k}"><option value=""></option>${(v && !opts.includes(v) ? [...opts, v] : opts).map(x => opt(x, v)).join("")}</select>`;
    const net = d.vlan && list("vlan", v => v.no === d.vlan)[0], hint = net && net.subnet ? net.subnet.replace(/\.0\/24$/, ".") + " …" : "", order = short ? [...document.querySelectorAll("#panel [data-quick]")].map(x => x.dataset.quick) : [], nextId = order[order.indexOf(id) + 1] || "";
    const field = ([k, label, opts, long]) => { const v = Net.t(d[k]); let inp;
      if (short && !QUICK.includes(k)) return ""; if (k === "cab" || k === "from" || k === "to") inp = sel(k, cabs, v); else if (k === "sw") inp = sel(k, list("switch").map(s => s.name).sort(Net.nat), v); else if (k === "panel") inp = sel(k, list("panel", x => !short || !d.cab || x.cab === d.cab).map(s => s.no).sort(Net.nat), v); else if (opts) inp = sel(k, opts, v);
      else if (long) inp = `<textarea name="${k}" rows="2">${esc(v)}</textarea>`; else inp = `<input type="text" name="${k}" value="${esc(v)}"${["pport", "swport", "len", "qty", "got", "done", "ports"].includes(k) ? ' inputmode="decimal"' : ""}${k === "ip" && hint ? ` placeholder="${esc(hint)}"` : ""}>`;
      return `<label class="f${long ? " wide" : ""}">${label}${inp}</label>`; };
    sheet(short ? `${d.tag}: details` : cur ? `Edit ${S.one}: ${nameOf(kind, d)}` : `Add ${S.one}`, `${short ? `<p class="note">${esc([d.type, d.loc, d.cab].filter(Boolean).join(", "))}. The switch port follows the panel port.</p>` : d.ask && !d.answer ? `<p class="warn">${esc(d.ask)}</p>` : ""}<form id="fm"><div class="fg">${(short ? QUICK.map(k => S.fields.find(f => f[0] === k)) : S.fields).map(field).join("")}</div></form><p class="err" id="ferr" role="alert"></p>`, `${short ? `<button type="button" class="btn ghost l" data-edit="point" data-id="${esc(id)}">All details</button>` : cur ? `<button type="button" class="btn ghost l" id="del">Delete</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button>${nextId ? `<button class="btn ghost" form="fm" id="sn">Save and next</button>` : ""}<button class="btn" form="fm" id="sv">Save</button>`);
    const fail = m => { $("ferr").textContent = m; $("sv").disabled = false; };
    $("fm").onsubmit = async e => {
      e.preventDefault(); const go = e.submitter && e.submitter.id === "sn"; let n = {...d}; for (const [k, v] of new FormData(e.target)) { const x = v.trim(); if (x) n[k] = x; else delete n[k]; }
      if (short) n = Plant.follow(db, d, n);
      if (n.ip && !Net.ipRange(n.ip)) return fail("This IP address is not correct.");
      for (const [k, l] of [["pport", "The panel port"], ["swport", "The switch port"]]) if (n[k] && !/^\d+$/.test(n[k])) return fail(`${l} must be a number.`);
      for (const [k, l] of [["len", "The length"], ["qty", "The quantity"], ["got", "The received quantity"], ["done", "The installed quantity"]]) if (n[k] && !/^\d+(\.\d+)?$/.test(n[k])) return fail(`${l} must be a number.`);
      if (n.pport && !n.panel) return fail("Choose the patch panel for this port."); if (n.swport && !n.sw) return fail("Choose the switch for this port.");
      if (kind === "point") { const clash = (a, b, what) => { const o = n[a] && n[b] && list("point").find(x => x.id !== id && x[a] === n[a] && +x[b] === +n[b]); return o ? `${what} ${n[a]} port ${n[b]} is already used by ${o.tag}.` : ""; }, sr = n.sw && n.swport && Plant.swRec(db, n.sw, n.swport), m = clash("panel", "pport", "Patch panel") || clash("sw", "swport", "Switch") || (sr && sr.device ? `Switch ${n.sw} port ${n.swport} is already used by ${sr.device}.` : ""); if (m) return fail(m);
        const size = (k, key, v) => +((list(k).find(x => x[key] === v) || {}).ports) || 999; if (n.pport && (+n.pport < 1 || +n.pport > size("panel", "no", n.panel))) return fail("This patch panel does not have that port."); if (n.swport && (+n.swport < 1 || +n.swport > size("switch", "name", n.sw))) return fail("This switch does not have that port."); }
      if (n.ip) { const o = ["equip", "switch", "point"].flatMap(k => list(k).map(x => ({...x, k}))).find(x => !(x.k === kind && x.id === id) && x.ip === n.ip); if (o) return fail(`${n.ip} is already used by ${nameOf(o.k, o)}.`); }
      if (kind === "fibre" && n.from === n.to) return fail("Choose two different cabinets.");
      const nid = id || Plant.idFor(db, kind, n); if (!nid) return fail(kind === "fibre" ? "Choose both cabinets." : "Fill in the number or the name."); if (!cur && db[kind][nid]) return fail("This is already in the list.");
      let more = []; if (cur) { const p = Plant.planSave(db, kind, id, n); if (p.error) return fail(p.error); more = p.changes.slice(1); }
      if (more.length) { // the new name goes on every record that uses it, all in one step
        $("sv").disabled = true;
        try { await saveAll([{kind, id, data: n}, ...more], kind, id, cur); if (openCab === cur.no) openCab = n.no; if (openPanel === cur.no) openPanel = n.no; if (openSw === cur.name) openSw = n.name; dlg.close(); render(); toast(DEMO ? "Changed in test mode only" : `Saved. Also changed on ${more.length} other ${more.length > 1 ? "entries" : "entry"}.`); } catch (x) { fail(x.message); }
        return;
      }
      $("sv").disabled = true; const rec = kind === "point" && n.panel && n.pport && Plant.portRec(db, n.panel, n.pport); if (rec && !n.cable && rec.cable) n.cable = rec.cable; const srec = kind === "point" && n.sw && n.swport && Plant.swRec(db, n.sw, n.swport); if (srec && !n.cable && srec.cable) n.cable = srec.cable;
      try { await save(kind, nid, n); if (rec) await save("pport", rec.id, db.pport[rec.id], true); if (srec) await save("sport", srec.id, db.sport[srec.id], true); dlg.close(); render(); toast(DEMO ? "Changed in test mode only" : "Saved"); if (go) quick(nextId); } catch (x) { fail(x.message); }
    };
    if ($("del")) $("del").onclick = async e => {
      const b = e.target; if (!b.dataset.sure) {
        const no = d.no || d.name, used = kind === "cabinet" ? ["switch", "panel", "equip", "point"].flatMap(k => list(k, x => x.cab === no)).length + list("fibre", f => f.from === no || f.to === no).length : kind === "switch" ? list("point", p => p.sw === no).length + list("sport", p => p.sw === no).length : kind === "panel" ? list("point", p => p.panel === no).length + list("pport", p => p.panel === no).length : 0;
        if (used) return fail(`This is still used by ${used} other ${used > 1 ? "entries" : "entry"}. Change those first.`); b.dataset.sure = 1; b.textContent = "Press again to delete"; return; }
      try { await save(kind, id, cur, true); dlg.close(); render(); toast("Deleted"); } catch (x) { fail(x.message); }
    };
  }
  function group(v) { const i = v.lastIndexOf("|"), no = v.slice(0, i), t = v.slice(i + 1), ps = Plant.inCab(db, no).points.filter(p => p.type === t); sheet(`${no}: ${ps.length} ${many[t] || t}`, table(["Point", "Location", "Panel port", "Cable (m)", "Status"], ps.map(p => `<tr><td>${link("point", p.id, p.tag)}</td><td>${c(p.loc)}</td><td class="m">${panelLink(p)}</td><td class="num">${c(p.len)}</td><td>${pill(p.status)}</td></tr>`)), ""); }

  /* ---------- Excel and print ---------- */
  async function exportXl() {
    if (!window.XLSX) await load(XL); const wb = XLSX.utils.book_new();
    for (const s of Plant.toSheets(db)) { if (!can && s.rows.length < 2) continue; const keep = s.rows[0].map((_, i) => can || s.rows.slice(1).some(r => r[i])), rows = s.rows.map(r => r.filter((_, i) => keep[i])), ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = rows[0].map((h, i) => ({wch: Math.min(48, Math.max(h.length + 2, ...rows.slice(1).map(r => String(r[i] || "").length + 1)))})); ws["!autofilter"] = {ref: ws["!ref"]}; XLSX.utils.book_append_sheet(wb, ws, s.name); }
    const d = new Date(), p = n => String(n).padStart(2, "0"); XLSX.writeFile(wb, `Evolvepack-IT-Project-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`);
  }
  async function importXl(file) {
    if (!window.XLSX) await load(XL); let wb; try { wb = XLSX.read(await file.arrayBuffer()); } catch { throw new Error("This file could not be read. Choose an Excel file."); }
    const r = Plant.importSheets(db, wb.SheetNames.map(name => ({name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], {header: 1, raw: false, defval: ""})}))), add = r.changes.filter(x => x.isNew).length, per = Plant.KINDS.map(k => [Plant.SCHEMA[k].sheet, r.changes.filter(x => x.kind === k)]).filter(x => x[1].length);
    sheet("Import Excel", (r.changes.length ? `<p><b>${add}</b> new and <b>${r.changes.length - add}</b> changed entries in ${esc(file.name)}. Blank cells do not erase anything.</p>${table(["List", "New", "Changed"], per.map(([n, l]) => `<tr><td>${n}</td><td>${l.filter(x => x.isNew).length}</td><td>${l.filter(x => !x.isNew).length}</td></tr>`))}` : `<p>Nothing to import: this file matches what is already saved.</p>`) + (r.skipped.length ? `<h3>Not imported</h3><ul>${r.skipped.slice(0, 20).map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : "") + `<p class="err" id="ferr" role="alert"></p>`, r.changes.length ? `<button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" id="doimp">Import ${r.changes.length} entries</button>` : "");
    if (!r.changes.length) return;
    $("doimp").onclick = async e => {
      e.target.disabled = true; let done = 0;
      try {
        if (DEMO) db = r.db; else { for (let i = 0; i < r.changes.length; i += 200) { const part = r.changes.slice(i, i + 200), {error} = await sb.from(TABLE).upsert(part.map(x => ({site: SITE, kind: x.kind, id: x.id, data: x.data, deleted: false})), {onConflict: "tenant_id,site,kind,id"}); if (error) throw new Error(`Stopped after ${done} entries. Import the same file again to finish.`); done += part.length; } await reload(); }
        dlg.close(); render(); toast(`${r.changes.length} entries imported`);
      } catch (x) { $("ferr").textContent = x.message; e.target.disabled = false; if (!DEMO) await reload().catch(() => {}); }
    };
  }
  function printDoc(all) {
    dlg.close(); $("printdate").textContent = "Printed on " + new Date().toLocaleDateString("en-GB", {day: "numeric", month: "long", year: "numeric"});
    if (all) $("main").innerHTML = tiles() + tabs().map(([id, , h]) => `<div class="sec"><h2>${h}</h2>${view[id](true)}</div>`).join("");
    addEventListener("afterprint", () => render(), {once: true}); setTimeout(() => print(), 60);
  }

  /* ---------- Events ---------- */
  const guard = (b, fn) => async () => { b.disabled = true; try { await fn(); } catch (x) { toast(x.message); } b.disabled = false; };
  $("in").onclick = () => showLogin();
  $("refresh").onclick = guard($("refresh"), async () => { await reload(); render(); toast("Showing the newest data"); });
  $("export").onclick = guard($("export"), exportXl); $("import").onclick = () => $("file").click();
  $("file").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (f) try { await importXl(f); } catch (x) { toast(x.message); } };
  $("pdf").onchange = async e => { const f = [...e.target.files]; e.target.value = ""; if (!f.length) return; toast("Uploading…"); try { await addDocs(f); } catch (x) { toast(x.message); } };
  $("print").onclick = () => { const t = TABS.find(x => x[0] === tab); sheet("Print or save as PDF", `<p>The full document has every tab: the diagram, PO items, cabinets, points and fibre ring.</p>`, `<button type="button" class="btn ghost" id="p1">Only ${esc(t[1])}</button><button type="button" class="btn" id="p2">Full document</button>`); $("p1").onclick = () => printDoc(false); $("p2").onclick = () => printDoc(true); };
  $("out").onclick = guard($("out"), async () => { if (!DEMO) await sb.auth.signOut({scope: "local"}).catch(() => {}); db = null; stamp = {}; docs = []; tenant = ""; await openPublic(); });
  dlg.addEventListener("click", e => { if (e.target === dlg && !$("fm")) dlg.close(); });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-close],[data-tab],[data-edit],[data-add],[data-cab],[data-group],[data-pp],[data-sp],[data-panel],[data-sw],[data-graph],[data-doc],[data-docsave],[data-docdel],[data-docadd],[data-quick]"); if (!b) return; const s = b.dataset;
    if ("close" in s) dlg.close(); else if (s.quick) quick(s.quick); else if (s.tab) { if (dlg.open) dlg.close(); show(s.tab); $("t-" + s.tab).focus(); } else if (s.edit) form(s.edit, s.id); else if (s.add) form(s.add, "", s.type && {type: s.type});
    else if (s.panel || s.sw) { if (dlg.open) dlg.close(); const t = s.panel ? "panels" : "switches", stay = tab === t && b.closest(".cabs"); if (s.panel) openPanel = s.panel; else openSw = s.sw; show(t); const x = document.querySelector(".cabs"); if (x && !stay) x.scrollIntoView({block: "start"}); }
    else if ("graph" in s) { graph = !graph; render(); }
    else if ("docadd" in s) $("pdf").click(); else if (s.docdel) dropDoc(s.docdel);
    else if (s.doc || s.docsave) { b.disabled = true; openDoc(s.doc || s.docsave, !s.doc).catch(x => toast(x.message)).finally(() => b.disabled = false); }
    else if (s.group) group(s.group); else if (s.pp) portForm(s.pp); else if (s.sp) portForm(s.sp, true);
    else if (s.cab) { if (dlg.open) dlg.close(); const same = tab === "cabs"; openCab = s.cab; show("cabs"); const x = document.querySelector(".cabs"); if (x && !(same && b.closest(".cabs"))) x.scrollIntoView({block: "start"}); }
  });
  document.addEventListener("keydown", e => {
    const n = e.target.closest && e.target.closest(".dia .nd[role=button]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); n.dispatchEvent(new MouseEvent("click", {bubbles: true})); }
    if (e.target.matches && e.target.matches("[role=tab]") && /^Arrow(Left|Right)$/.test(e.key)) { const T = tabs(), i = T.findIndex(x => x[0] === tab), x = T[(i + (e.key === "ArrowRight" ? 1 : T.length - 1)) % T.length][0]; show(x); $("t-" + x).focus(); }
  });
  const trace = e => { const n = e.target.closest && e.target.closest("[data-at]"), no = n ? n.dataset.at : ""; document.querySelectorAll(".dia path.fib").forEach(p => p.classList.toggle("hot", !!no && (p.dataset.a === no || p.dataset.b === no))); };
  const wire = e => { if (tab !== "panels" || !e.target.closest) return; const n = e.target.closest("[data-w]"), id = n ? n.dataset.w : ""; document.querySelectorAll(".pan [data-w]").forEach(x => { x.classList.toggle("hot", !!id && x.dataset.w === id); x.classList.toggle("dim", !!id && x.dataset.w !== id); }); };
  document.addEventListener("mouseover", wire); document.addEventListener("focusin", wire);
  document.addEventListener("mouseover", trace); document.addEventListener("focusin", trace);
  document.addEventListener("input", e => { if (e.target.id !== "q") return; q = e.target.value; const at = e.target.selectionStart; render(); const i = $("q"); i.focus(); i.setSelectionRange(at, at); });
  document.addEventListener("change", e => { if (e.target.id === "fc") fCab = e.target.value; else if (e.target.id === "fs") fStatus = e.target.value; else return; const id = e.target.id; render(); $(id).focus(); });

  const first = location.hash.slice(1); if (TABS.some(x => x[0] === first)) tab = first;
  $("main").innerHTML = `<p class="note" style="margin-top:28px">Opening…</p>`;
  const fail = x => { $("main").innerHTML = `<p class="warn" style="margin-top:28px">${esc(x.message)}</p>`; };
  if (DEMO) reload().then(() => { mode(true); render(); }).catch(fail);
  else if (sessionStorage.getItem(KEY)) enter().catch(() => openPublic().catch(fail));
  else openPublic().catch(fail);
})();
