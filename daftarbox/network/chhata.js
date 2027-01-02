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
  const TABS = [["diagram", "Diagram", "Network diagram"], ["po", "PO items", "PO items"], ["cabs", "Cabinets", "Cabinets and ports"], ["cctv", "CCTV", "CCTV cameras"], ["wifi", "WiFi", "WiFi access points"], ["lan", "LAN points", "LAN points and printers"], ["access", "Access and attendance", "Access control and attendance"], ["panels", "Patch panels and LIU", "Patch panels and LIU"], ["fibre", "Fibre ring", "Fibre ring"], ["equip", "Switches and equipment", "Switches and equipment"], ["ip", "IP and VLAN", "IP addresses, VLANs and internet"], ["ready", "Site readiness", "Site readiness"], ["check", "To check", "To check"]];
  const OPEN = ["diagram", "po", "cabs", "cctv", "wifi", "lan", "access", "panels", "fibre", "equip"]; // tabs without sign-in
  let sb = null, db = null, stamp = {}, tab = "diagram", q = "", fCab = "", fStatus = "", openCab = "", can = false;
  const tabs = () => TABS.filter(x => can || OPEN.includes(x[0]));

  const load = ([src, integrity]) => new Promise((ok, no) => { const s = Object.assign(document.createElement("script"), {src, integrity, crossOrigin: "anonymous", onload: ok, onerror: () => { s.remove(); no(new Error("A needed file did not load. Check the internet connection and try again.")); }}); document.head.append(s); });
  let tt; const toast = m => { const e = $("toast"); e.textContent = m; e.hidden = false; clearTimeout(tt); tt = setTimeout(() => e.hidden = true, 4200); };
  const empty = () => Object.fromEntries(Plant.KINDS.map(k => [k, {}])), c = v => esc(v) || "–", list = (k, f) => Net.list(db, k).filter(f || (() => true));

  /* ---------- Sign-in and saving ---------- */
  const mode = on => { can = on; $("acts").hidden = false; for (const id of ["refresh", "import", "out"]) $(id).hidden = !on; $("in").hidden = on; if (!tabs().some(x => x[0] === tab)) tab = "diagram"; };
  async function client() { if (sb) return sb; if (!window.supabase) await load(SUPA); return sb = window.supabase.createClient(URL_, PUB, {auth: {storageKey: KEY, storage: sessionStorage, detectSessionInUrl: false}}); }
  async function openPublic() { const r = await fetch("chhata-public.json", {cache: "no-cache"}).catch(() => null); if (!r || !r.ok) throw new Error("The page data could not be loaded. Check the internet connection and open the page again."); db = {...empty(), ...await r.json()}; mode(false); render(); }
  function showLogin(msg = "") {
    sheet("Sign in to edit", `<form id="login"><p>Use your IT Asset portal account.</p><label class="f">Email<input type="email" id="em" autocomplete="username" required></label><label class="f">Password<input type="password" id="pw" autocomplete="current-password" required></label><p class="err" id="lerr" role="alert">${esc(msg)}</p></form>`, `<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" form="login" id="lgo">Sign in</button>`);
    $("login").onsubmit = async e => {
      e.preventDefault(); const b = $("lgo"); b.disabled = true; $("lerr").textContent = "";
      try { const {error} = await (await client()).auth.signInWithPassword({email: $("em").value.trim(), password: $("pw").value}); if (error) throw new Error(/invalid/i.test(error.message) ? "The email or password is not correct." : error.message); await enter(); dlg.close(); }
      catch (x) { if ($("lerr")) $("lerr").textContent = x.message; b.disabled = false; }
    };
    $("em").focus();
  }
  async function enter() {
    const {data: {session}} = await (await client()).auth.getSession(); if (!session) throw new Error("Please sign in again.");
    const {data, error} = await sb.from("profiles").select("role,approved").eq("id", session.user.id).maybeSingle();
    if (error) throw new Error("The account could not be checked. Try again.");
    if (!data || !data.approved || data.role !== "owner") { await sb.auth.signOut({scope: "local"}); throw new Error("This account cannot edit this page."); }
    await reload(); mode(true); render();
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
    db = next; stamp = st;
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

  /* ---------- Small parts ---------- */
  const link = (kind, id, text) => `<button type="button" class="lnk" data-edit="${kind}" data-id="${esc(id)}">${esc(text)}</button>`;
  const cabLink = no => no ? `<button type="button" class="lnk" data-cab="${esc(no)}">${esc(no)}</button>` : '<span class="missing">Not decided</span>';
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
      const items = [(y1) => node({x, y: y1, w: bw, h: 42, title: `${d.switches.length} switch${d.switches.length === 1 ? "" : "es"}`, sub: `${d.points.length} of ${d.switches.reduce((a, s) => a + Plant.poe(s), 0)} ports`, k: "data", icon: "switch", act: `data-cab="${esc(no)}"`, cab: no}), y1 => node({x, y: y1, w: bw, h: 42, title: `${d.panels.length} patch panel${d.panels.length === 1 ? "" : "s"}`, sub: lius(d) ? `${lius(d)} LIU` : "", k: "fibre", icon: "switch", act: 'data-tab="panels"', cab: no}), ...types(d.points).map(([t, n]) => y1 => chip(no, t, n, x, y1, bw))];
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
      return `${all ? "" : bar(`${rows.length} of ${every.length}`)}${draw ? box("Drawing", pointDraw(rows) || "<p>Nothing matches.</p>") : ""}${box("List", table(["Point", ...(multi ? ["Type"] : []), "Area", "Location", "Cabinet", "Panel port", ...(can ? ["Switch port", "IP address"] : []), "Cable (m)", "Make and model", "Status"], rows.map(p => `<tr><td>${link("point", p.id, p.tag)}${can && p.ask && !p.answer ? `<span class="ask">${esc(p.ask)}</span>` : ""}</td>${multi ? `<td>${c(p.type)}</td>` : ""}<td>${c(p.area)}</td><td>${c(p.loc)}</td><td>${cabLink(p.cab)}</td><td class="m">${c(panelAt(p))}</td>${can ? `<td>${c([p.sw, p.swport].filter(Boolean).join(" / "))}</td><td class="m">${c(p.ip)}</td>` : ""}<td class="num">${+p.len > Plant.LIMIT ? `<span class="pill bad">${esc(p.len)}</span>` : c(p.len)}</td><td>${c([p.brand, p.model].filter(Boolean).join(" "))}</td><td>${pill(p.status)}</td></tr>`), "Nothing matches."), addBtn("point", "Add point"))}`; };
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
        const faces = ps.map(p => `<h3>${link("panel", p.id, p.no)}</h3><div class="face">${Array.from({length: Math.min(96, +p.ports || 24)}, (_, i) => { const x = at[p.no.toUpperCase() + "/" + (i + 1)] || []; return x.length ? `<button type="button" data-edit="point" data-id="${esc(x[0].id)}" style="--k:var(--t-${COLOR[x[0].type] || "other"})"><b>${i + 1}</b><span class="w">${esc(x.map(y => y.tag).join(", "))}</span><span>${esc(x[0].len ? x[0].len + " m" : x[0].type)}</span></button>` : `<button type="button" class="none"${can ? "" : " disabled"}${can ? ` data-port="${esc([k.no, p.no, i + 1].join("|"))}"` : ""} aria-label="Port ${i + 1}, free"><b>${i + 1}</b><span>Free</span></button>`; }).join("")}</div>`).join("");
        return box(`${esc(k.no)}`, (can && k.ask && !k.answer ? `<p class="warn">${esc(k.ask)}</p>` : "") + facts({"Location": k.loc, "Rack size": k.rack, "Area": k.area, "Power": k.power, "Earthing": k.earth, "Number in the old drawing": k.old, "Survey": k.survey, "Status": k.status}) + `<p class="legend">${d.switches.sort((a, b) => Net.nat(a.name, b.name)).map(s => `<span>${link("switch", s.id, s.name)}</span>`).join("")}${d.equip.map(e => `<span>${link("equip", e.id, e.name)}</span>`).join("")}</p>` + faces + (free.length ? `<h3>${free.length} points without a panel port</h3>` + table(["Point", "Type", "Location", "Cable (m)", "Status"], free.map(p => `<tr><td>${link("point", p.id, p.tag)}</td><td>${c(p.type)}</td><td>${c(p.loc)}</td><td class="num">${c(p.len)}</td><td>${pill(p.status)}</td></tr>`)) : ""), can ? `<button type="button" class="btn ghost small" data-edit="cabinet" data-id="${esc(k.id)}">Edit</button>` : ""); };
      const sum = box("All cabinets", table(["Cabinet", "Location", "Rack", "CCTV", "WiFi", "LAN", "Other", "Total", "Switches", "Panels", "Free switch ports", "Cable (m)", "Status"], cabs.map(k => { const d = Plant.inCab(db, k.no), n = (...t) => d.points.filter(p => t.includes(p.type)).length, a = n("CCTV", "ANPR camera"), w = n("WiFi"), l = n("LAN point"), cap = d.switches.reduce((x, s) => x + Plant.poe(s), 0) - d.points.length; return `<tr><td>${cabLink(k.no)}</td><td>${c(k.loc)}</td><td>${c(k.rack)}</td>${[a, w, l, d.points.length - a - w - l, d.points.length, d.switches.length, d.panels.length].map(v => `<td class="num">${v}</td>`).join("")}<td class="num">${cap > 0 ? cap : `<span class="pill ${cap < 0 ? "bad" : "warn"}">${cap}</span>`}</td><td class="num">${d.points.reduce((x, p) => x + (+p.len || 0), 0).toLocaleString("en-IN")}</td><td>${pill(k.status)}</td></tr>`; })), addBtn("cabinet", "Add cabinet"));
      return sum + (all ? cabs.map(one).join("") : `<div class="cabs">${cabs.map(k => `<button type="button" class="btn ghost small" data-cab="${esc(k.no)}" aria-pressed="${k.no === openCab}">${esc(k.no)}</button>`).join("")}</div>` + one(cabs.find(x => x.no === openCab)));
    },
    cctv: pointTab(["CCTV", "ANPR camera"]), wifi: pointTab(["WiFi"]), lan: pointTab(["LAN point", "Printer", "Other"]), access: pointTab(["Access control", "Attendance"]),
    panels: all => {
      const ok = x => all || ((!fCab || x.cab === fCab || (fCab === "-" && !x.cab)) && (!fStatus || x.status === fStatus)), same = (a, b) => String(a).toUpperCase() === String(b).toUpperCase(), word = x => all || !q || Object.values(x).join(" ").toLowerCase().includes(q.toLowerCase());
      const sort = k => (a, b) => Net.nat(a.cab || "~", b.cab || "~") || Net.nat(a[k], b[k]), P = list("panel").sort(sort("no")), L = list("equip", e => e.type === "LIU").sort((a, b) => !a.cab - !b.cab || sort("name")(a, b)), used = p => list("point", x => x.panel && x.pport && same(x.panel, p.no)).sort((a, b) => a.pport - b.pport);
      const ports = P.filter(ok).flatMap(p => used(p).map(x => ({...x, pn: p.no}))).filter(word), leg = (l, no) => l ? `${link("fibre", l.id, l.label || l.from + " to " + l.to)} (${esc(l.from === no ? l.to : l.from)})` : "–";
      const po = list("order", o => /patch panel|\bLIU\b/i.test(o.item)).sort((a, b) => Net.nat(a.sno, b.sno));
      return `${box("In the purchase order", table(["S.No.", "Item", "Make", "Quantity", "Received", "Installed", "On this page"], po.map(o => `<tr${+o.qty ? "" : ' class="off"'}><td class="num">${c(o.sno)}</td><td>${link("order", o.id, o.item)}</td><td>${c(o.make)}</td><td class="num">${+o.qty ? esc(o.qty) : "Nil"}</td><td class="num">${c(o.got)}</td><td class="num">${c(o.done)}</td><td class="num">${o.counts === "Patch panel" ? P.length : o.counts === "LIU" ? L.length : "–"}</td></tr>`), "No patch panel or LIU in the PO."))}
        ${all ? "" : bar(`${P.length} panels, ${L.length} LIU`)}
        ${box("Patch panels", table(["Panel", "Cabinet", "Location", "Make", "Ports", "Used", "Free", "Status"], P.filter(p => ok(p) && word(p)).map(p => { const u = used(p).length; return `<tr><td>${link("panel", p.id, p.no)}</td><td>${cabLink(p.cab)}</td><td>${c((list("cabinet", k => k.no === p.cab)[0] || {}).loc)}</td><td>${c(p.brand)}</td><td class="num">${c(p.ports)}</td><td class="num">${u}</td><td class="num">${(+p.ports || 24) - u}</td><td>${pill(p.status)}</td></tr>`; }), "Nothing matches."), addBtn("panel", "Add patch panel"))}
        ${box("LIU (fibre boxes)", table(["LIU", "Cabinet", "Make", "Ports", "Ports 1 to 6, fibre from", "Ports 7 to 12, fibre to", "Status"], L.filter(l => ok(l) && word(l)).map(l => { const g = Plant.liuLegs(db, l.cab); return `<tr><td>${link("equip", l.id, l.name)}</td><td>${l.cab ? cabLink(l.cab) : "Spare"}</td><td>${c(l.brand)}</td><td class="num">${c(l.ports)}</td><td>${leg(g.before, l.cab)}</td><td>${leg(g.next, l.cab)}</td><td>${pill(l.status)}</td></tr>`; }), L.length ? "Nothing matches." : "No LIU added yet."), addBtn("equip", "Add LIU").replace("data-add", 'data-type="LIU" data-add'))}
        ${box("Patch panel ports in use", table(["Panel", "Port", "Point", "Type", "Cabinet", "Location", "Cable (m)", "Status"], ports.map(x => `<tr><td class="m">${esc(x.pn)}</td><td class="num">${esc(x.pport)}</td><td>${link("point", x.id, x.tag)}</td><td>${c(x.type)}</td><td>${cabLink(x.cab)}</td><td>${c(x.loc)}</td><td class="num">${c(x.len)}</td><td>${pill(x.status)}</td></tr>`), "Nothing matches."))}`;
    },
    fibre: () => { const R = Plant.ring(db), legs = [...R.path, ...(R.closed ? [R.closed] : []), ...R.extra, ...list("fibre", f => f.status === "Not needed")]; return box("Ring", ringDraw() || "<p>No fibre added yet.</p>") + box("Fibre legs", table(["Cable label", "From", "To", "Length (m)", "Cable type", "Core use", ...(can ? ["Test result"] : []), "Status"], legs.map(l => `<tr><td>${link("fibre", l.id, l.label || `${l.from} to ${l.to}`)}</td><td>${cabLink(l.from)}</td><td>${cabLink(l.to)}</td><td class="num">${c(l.len)}</td><td>${c(l.media)}</td><td>${c(l.cores)}</td>${can ? `<td>${c(l.loss)}</td>` : ""}<td>${pill(l.status)}</td></tr>`), "No fibre added yet."), addBtn("fibre", "Add fibre leg")); },
    equip: () => { const T = (k, name) => list(k).sort((a, b) => Net.nat(a.cab, b.cab) || Net.nat(a[name], b[name])), sn = x => can ? `<td class="m">${c(x.serial)}</td><td class="m">${c(x.ip)}</td>` : "", hs = can ? ["Serial number", "IP address"] : [];
      return box("Switches", table(["Switch", "Cabinet", "Make and model", "Ports", ...hs, "Status"], T("switch", "name").map(s => `<tr><td>${link("switch", s.id, s.name)}</td><td>${cabLink(s.cab)}</td><td>${c([s.brand, s.model].filter(Boolean).join(" "))}</td><td class="num">${c(s.ports)}</td>${sn(s)}<td>${pill(s.status)}</td></tr>`), "No switches yet."), addBtn("switch", "Add switch")) + box("Firewall, recorders and IP-PBX", table(["Name", "Type", "Cabinet", "Make and model", ...hs, "Status"], T("equip", "name").filter(s => s.type !== "LIU").map(s => `<tr><td>${link("equip", s.id, s.name)}</td><td>${c(s.type)}</td><td>${cabLink(s.cab)}</td><td>${c([s.brand, s.model].filter(Boolean).join(" "))}</td>${sn(s)}<td>${pill(s.status)}</td></tr>`), "No equipment yet."), addBtn("equip", "Add equipment")); },
    ip: all => { const dev = [...list("equip", x => x.type !== "LIU").map(x => ({...x, k: "equip", n: x.name})), ...list("switch").map(x => ({...x, k: "switch", n: x.name, type: "Switch"})), ...list("point", p => p.type !== "LAN point").map(x => ({...x, k: "point", n: x.tag}))], rows = dev.filter(d => match(d, all)).sort((a, b) => (Net.ipRange(a.ip) || [1e12])[0] - (Net.ipRange(b.ip) || [1e12])[0]), have = dev.filter(d => d.ip).length;
      return `${all ? "" : bar(`${have} of ${dev.length} have an IP`)}${box("IP addresses", table(["IP address", "Device", "Type", "Cabinet", "VLAN", "MAC address", "Model"], rows.map(d => `<tr><td class="m">${d.ip ? esc(d.ip) : '<span class="missing">Not filled</span>'}</td><td>${link(d.k, d.id, d.n)}</td><td>${c(d.type)}</td><td>${cabLink(d.cab)}</td><td>${c(d.vlan)}</td><td class="m">${c(d.mac)}</td><td>${c(d.model)}</td></tr>`), "Nothing matches."))}${box("VLANs", table(["VLAN", "Name", "Subnet", "Gateway", "WiFi name", "Access", "Remarks"], list("vlan").sort((a, b) => Net.nat(a.no, b.no)).map(v => `<tr><td>${link("vlan", v.id, v.no)}</td><td>${c(v.name)}</td><td class="m">${c(v.subnet)}</td><td class="m">${c(v.gateway)}</td><td>${c(v.ssid)}</td><td>${c(v.access)}</td><td>${c(v.remarks)}</td></tr>`), "The VLAN plan is not added yet."), addBtn("vlan", "Add VLAN"))}${box("Internet", table(["Line", "Type", "Speed", "Public IP", "Firewall port", "Support", "Status"], list("line").map(l => `<tr><td>${link("line", l.id, l.name)}</td><td>${c(l.type)}</td><td>${c(l.speed)}</td><td class="m">${c(l.pubip)}</td><td>${c(l.wan)}</td><td>${c(l.support)}</td><td>${pill(l.status)}</td></tr>`), "No internet line added yet."), addBtn("line", "Add internet line"))}`; },
    ready: () => { const r = list("ready").sort((a, b) => Net.nat(a.sno, b.sno)); return box("Before the vendor starts work", `<p class="note">${r.filter(x => x.status === "Ready").length} of ${r.length} are ready.</p>` + table(["S.No.", "Item", "Who", "Needed by", "Status", "Checked on", "Remarks"], r.map(x => `<tr><td class="num">${c(x.sno)}</td><td>${link("ready", x.id, x.item)}</td><td>${c(x.who)}</td><td>${c(x.due)}</td><td>${x.status ? pill(x.status) : '<span class="missing">Not checked</span>'}</td><td>${c(x.on)}</td><td>${c(x.remarks)}</td></tr>`), "Nothing added yet."), addBtn("ready", "Add item")); },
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
    const dia = document.querySelector(".dia:not(.wide)"); if (dia) dia.scrollLeft = (dia.scrollWidth - dia.clientWidth) / 2;
  }
  const show = id => { if (id !== tab) q = fCab = fStatus = ""; tab = id; try { history.replaceState(null, "", "#" + id); } catch {} render(); };

  /* ---------- Forms ---------- */
  const dlg = $("dlg");
  const sheet = (title, body, foot) => { dlg.innerHTML = `<div class="dh"><h2 id="dlgT">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div><div class="db">${body}</div>${foot ? `<div class="df">${foot}</div>` : ""}`; if (!dlg.open) dlg.showModal(); };
  const nameOf = (kind, d) => d.tag || d.name || d.no || d.item || (d.from ? `${d.from} to ${d.to}` : "");
  function form(kind, id, pre) {
    const S = Plant.SCHEMA[kind], cur = id ? db[kind][id] : null, d = {...(cur || pre || {})};
    if (!can) return cur && sheet(nameOf(kind, d), facts(Object.fromEntries(S.fields.filter(f => d[f[0]]).map(f => [f[1], d[f[0]]]))), "");
    const cabs = list("cabinet").map(x => x.no).sort(Net.nat), sel = (k, opts, v) => `<select name="${k}"><option value=""></option>${(v && !opts.includes(v) ? [...opts, v] : opts).map(x => opt(x, v)).join("")}</select>`;
    const field = ([k, label, opts, long]) => { const v = Net.t(d[k]), fixed = cur && (k === S.key || (kind === "fibre" && (k === "from" || k === "to"))); let inp;
      if (fixed) return ""; if (k === "cab" || k === "from" || k === "to") inp = sel(k, cabs, v); else if (k === "sw") inp = sel(k, list("switch").map(s => s.name).sort(Net.nat), v); else if (k === "panel") inp = sel(k, list("panel").map(s => s.no).sort(Net.nat), v); else if (opts) inp = sel(k, opts, v);
      else if (long) inp = `<textarea name="${k}" rows="2">${esc(v)}</textarea>`; else inp = `<input type="text" name="${k}" value="${esc(v)}"${["pport", "swport", "len", "qty", "got", "done", "ports"].includes(k) ? ' inputmode="decimal"' : ""}>`;
      return `<label class="f${long ? " wide" : ""}">${label}${inp}</label>`; };
    sheet(cur ? `Edit ${S.one}: ${nameOf(kind, d)}` : `Add ${S.one}`, `${d.ask && !d.answer ? `<p class="warn">${esc(d.ask)}</p>` : ""}<form id="fm"><div class="fg">${S.fields.map(field).join("")}</div></form><p class="err" id="ferr" role="alert"></p>`, `${cur ? `<button type="button" class="btn ghost l" id="del">Delete</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" form="fm" id="sv">Save</button>`);
    const fail = m => { $("ferr").textContent = m; $("sv").disabled = false; };
    $("fm").onsubmit = async e => {
      e.preventDefault(); const n = {...d}; for (const [k, v] of new FormData(e.target)) { const x = v.trim(); if (x) n[k] = x; else delete n[k]; }
      if (n.ip && !Net.ipRange(n.ip)) return fail("This IP address is not correct.");
      for (const [k, l] of [["pport", "The panel port"], ["swport", "The switch port"]]) if (n[k] && !/^\d+$/.test(n[k])) return fail(`${l} must be a number.`);
      for (const [k, l] of [["len", "The length"], ["qty", "The quantity"], ["got", "The received quantity"], ["done", "The installed quantity"]]) if (n[k] && !/^\d+(\.\d+)?$/.test(n[k])) return fail(`${l} must be a number.`);
      if (n.pport && !n.panel) return fail("Choose the patch panel for this port."); if (n.swport && !n.sw) return fail("Choose the switch for this port.");
      if (kind === "point") { const clash = (a, b, what) => { const o = n[a] && n[b] && list("point").find(x => x.id !== id && x[a] === n[a] && +x[b] === +n[b]); return o ? `${what} ${n[a]} port ${n[b]} is already used by ${o.tag}.` : ""; }, m = clash("panel", "pport", "Patch panel") || clash("sw", "swport", "Switch"); if (m) return fail(m);
        const size = (k, key, v) => +((list(k).find(x => x[key] === v) || {}).ports) || 999; if (n.pport && (+n.pport < 1 || +n.pport > size("panel", "no", n.panel))) return fail("This patch panel does not have that port."); if (n.swport && (+n.swport < 1 || +n.swport > size("switch", "name", n.sw))) return fail("This switch does not have that port."); }
      if (n.ip) { const o = ["equip", "switch", "point"].flatMap(k => list(k).map(x => ({...x, k}))).find(x => !(x.k === kind && x.id === id) && x.ip === n.ip); if (o) return fail(`${n.ip} is already used by ${nameOf(o.k, o)}.`); }
      if (kind === "fibre" && n.from === n.to) return fail("Choose two different cabinets.");
      const nid = id || Plant.idFor(db, kind, n); if (!nid) return fail(kind === "fibre" ? "Choose both cabinets." : "Fill in the number or the name."); if (!cur && db[kind][nid]) return fail("This is already in the list.");
      $("sv").disabled = true; try { await save(kind, nid, n); dlg.close(); render(); toast(DEMO ? "Changed in test mode only" : "Saved"); } catch (x) { fail(x.message); }
    };
    if ($("del")) $("del").onclick = async e => {
      const b = e.target; if (!b.dataset.sure) {
        const no = d.no || d.name, used = kind === "cabinet" ? ["switch", "panel", "equip", "point"].flatMap(k => list(k, x => x.cab === no)).length + list("fibre", f => f.from === no || f.to === no).length : kind === "switch" ? list("point", p => p.sw === no).length : kind === "panel" ? list("point", p => p.panel === no).length : 0;
        if (used) return fail(`This is still used by ${used} other ${used > 1 ? "entries" : "entry"}. Change those first.`); b.dataset.sure = 1; b.textContent = "Press again to delete"; return; }
      try { await save(kind, id, cur, true); dlg.close(); render(); toast("Deleted"); } catch (x) { fail(x.message); }
    };
  }
  function group(v) { const i = v.lastIndexOf("|"), no = v.slice(0, i), t = v.slice(i + 1), ps = Plant.inCab(db, no).points.filter(p => p.type === t); sheet(`${no}: ${ps.length} ${many[t] || t}`, table(["Point", "Location", "Panel port", "Cable (m)", "Status"], ps.map(p => `<tr><td>${link("point", p.id, p.tag)}</td><td>${c(p.loc)}</td><td class="m">${c(panelAt(p))}</td><td class="num">${c(p.len)}</td><td>${pill(p.status)}</td></tr>`)), ""); }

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
  $("print").onclick = () => { const t = TABS.find(x => x[0] === tab); sheet("Print or save as PDF", `<p>The full document has every tab: the diagram, PO items, cabinets, points and fibre ring.</p>`, `<button type="button" class="btn ghost" id="p1">Only ${esc(t[1])}</button><button type="button" class="btn" id="p2">Full document</button>`); $("p1").onclick = () => printDoc(false); $("p2").onclick = () => printDoc(true); };
  $("out").onclick = guard($("out"), async () => { if (!DEMO) await sb.auth.signOut({scope: "local"}).catch(() => {}); db = null; stamp = {}; await openPublic(); });
  dlg.addEventListener("click", e => { if (e.target === dlg && !$("fm")) dlg.close(); });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-close],[data-tab],[data-edit],[data-add],[data-cab],[data-group],[data-port]"); if (!b) return; const s = b.dataset;
    if ("close" in s) dlg.close(); else if (s.tab) { if (dlg.open) dlg.close(); show(s.tab); $("t-" + s.tab).focus(); } else if (s.edit) form(s.edit, s.id); else if (s.add) form(s.add, "", s.type && {type: s.type});
    else if (s.group) group(s.group); else if (s.port) { const [cab, panel, pport] = s.port.split("|"); form("point", "", {cab, panel, pport}); }
    else if (s.cab) { if (dlg.open) dlg.close(); const same = tab === "cabs"; openCab = s.cab; show("cabs"); const x = document.querySelector(".cabs"); if (x && !(same && b.closest(".cabs"))) x.scrollIntoView({block: "start"}); }
  });
  document.addEventListener("keydown", e => {
    const n = e.target.closest && e.target.closest(".dia .nd[role=button]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); n.dispatchEvent(new MouseEvent("click", {bubbles: true})); }
    if (e.target.matches && e.target.matches("[role=tab]") && /^Arrow(Left|Right)$/.test(e.key)) { const T = tabs(), i = T.findIndex(x => x[0] === tab), x = T[(i + (e.key === "ArrowRight" ? 1 : T.length - 1)) % T.length][0]; show(x); $("t-" + x).focus(); }
  });
  const trace = e => { const n = e.target.closest && e.target.closest("[data-at]"), no = n ? n.dataset.at : ""; document.querySelectorAll(".dia path.fib").forEach(p => p.classList.toggle("hot", !!no && (p.dataset.a === no || p.dataset.b === no))); };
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
