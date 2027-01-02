/* Delhi Office Network: sign-in, tabs, diagram, forms, Excel and print. Rules are in core.js.
   Nothing about the real network is in this file: it all comes from the database after sign-in. */
"use strict";
(() => {
  const URL_ = "https://bnaoylezumflyvfdmsnm.supabase.co";
  // Public key: it only identifies the project. The database gives nothing without the owner's sign-in.
  const PUB = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuYW95bGV6dW1mbHl2ZmRtc25tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU0OTk3NTIsImV4cCI6MjEwMTA3NTc1Mn0.MG8UmI7d7TrqWnwgAPp5dv3sEdTrNv5vuyV3lZDwYEI";
  const SUPA = ["https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js", "sha384-GFr3yTh5lJznCbZfpTtXnwboFsxqtTQoeTZCRHhE0579KrRmlCzen5AA8ohaB5ug"];
  const XL = ["https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js", "sha384-EnyY0/GSHQGSxSgMwaIPzSESbqoOLSexfnSMN2AP+39Ckmn92stwABZynq1JyzdT"];
  const TABLE = "network_records", SITE = "delhi", KINDS = [...Object.keys(Net.SCHEMA), "photo"], BUCKET = "network-photos", HASPHOTO = ["ip", "switch", "panel", "pbx", "ups"];
  // Test mode: localhost only, sample file, nothing is saved.
  const DEMO = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).has("demo");
  const $ = id => document.getElementById(id), esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
  const COLOR = {"Data": "data", "WiFi": "wifi", "CCTV": "cctv", "Access lock": "lock", "TV / AV": "tv", "Video conference": "vc", "Attendance": "att"};
  const GCOLOR = {"Computers": "data", "Printers": "data", "WiFi access points": "wifi", "WiFi controller": "wifi", "CCTV cameras": "cctv", "CCTV recorder": "cctv", "Access control": "lock", "TV and AV": "tv", "Video conference": "vc", "Attendance machines": "att"};
  const TABS = [["diagram", "Diagram", "Network diagram"], ["ip", "IP Address", "IP address list"], ["switches", "Switches", "Network switches and VLANs"], ["uplinks", "Uplinks", "Uplinks"], ["panels", "Patch Panels", "Patch panels"], ["wifi", "WiFi", "WiFi"], ["cctv", "CCTV", "CCTV"], ["epabx", "EPABX", "EPABX and extensions"], ["ups", "UPS", "UPS and batteries"], ["net", "Internet", "Internet lines"], ["check", "To check", "To check"]];
  let sb = null, db = null, stamp = {}, tab = "diagram", q = "", fType = "", fStatus = "", openSw = "", openPanel = "", tenant = ""; const graphOpen = new Set(); // panels whose graph is open

  const load = ([src, integrity]) => new Promise((ok, no) => { const s = Object.assign(document.createElement("script"), {src, integrity, crossOrigin: "anonymous", onload: ok, onerror: () => { s.remove(); no(new Error("A needed file did not load. Check the internet connection and try again.")); }}); document.head.append(s); });
  let tt; const toast = m => { const e = $("toast"); e.textContent = m; e.hidden = false; clearTimeout(tt); tt = setTimeout(() => e.hidden = true, 4200); };
  const empty = () => Object.fromEntries(KINDS.map(k => [k, {}]));
  const c = v => esc(v) || "–", kvar = k => k ? ` style="--k:var(--t-${k})"` : "";

  /* ---------- Sign-in and saving ---------- */
  async function client() {
    if (sb) return sb;
    if (!window.supabase) await load(SUPA);
    // Kept apart from the other pages' sign-in, and gone when the tab is closed.
    return sb = window.supabase.createClient(URL_, PUB, {auth: {storageKey: "delhiNetAuth", storage: sessionStorage, detectSessionInUrl: false}});
  }
  function showLogin(msg = "") {
    db = null; $("acts").hidden = true; if ($("dlg").open) $("dlg").close();
    $("main").innerHTML = `<form class="login" id="login"><h1>Delhi Office Network</h1><p>Sign in with your IT Asset portal account.</p>
      <label class="f">Email<input type="email" id="em" autocomplete="username" required></label><label class="f">Password<input type="password" id="pw" autocomplete="current-password" required></label>
      <button class="btn wide">Sign in</button><p class="err" id="lerr" role="alert">${esc(msg)}</p></form>`;
    $("login").onsubmit = async e => {
      e.preventDefault(); const b = e.target.querySelector("button"); b.disabled = true; b.textContent = "Signing in…"; $("lerr").textContent = "";
      try {
        const {error} = await (await client()).auth.signInWithPassword({email: $("em").value.trim(), password: $("pw").value});
        if (error) throw new Error(/invalid/i.test(error.message) ? "The email or password is not correct." : error.message);
        await enter();
      } catch (x) { if ($("lerr")) $("lerr").textContent = x.message; b.disabled = false; b.textContent = "Sign in"; }
    };
    $("em").focus();
  }
  async function enter() {
    const {data: {session}} = await (await client()).auth.getSession(); if (!session) return showLogin();
    const {data, error} = await sb.from("profiles").select("role,approved,tenant_id").eq("id", session.user.id).maybeSingle();
    if (error) throw new Error("The account could not be checked. Try again.");
    if (!data || !data.approved || data.role !== "owner") { await sb.auth.signOut({scope: "local"}); return showLogin("This account cannot open this page."); }
    tenant = data.tenant_id; await reload(); $("acts").hidden = false; render();
  }
  async function reload() {
    if (DEMO) { if (!db) { const r = await fetch("../network-data/seed.json").catch(() => null); db = {...empty(), ...(r && r.ok ? await r.json() : {})}; } return; }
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
  const edit = (kind, id, text = "Edit") => `<button type="button" class="btn ghost small" data-edit="${kind}" data-id="${esc(id)}">${text}</button>`;
  const link = (kind, id, text) => `<button type="button" class="lnk" data-edit="${kind}" data-id="${esc(id)}">${esc(text)}</button>`;
  const go = (what, id, text) => `<button type="button" class="lnk" data-go="${what}" data-id="${esc(id)}">${esc(text)}</button>`;
  const pill = s => !s ? "–" : `<span class="pill ${/^(Active|Wired|Up|Main)$/.test(s) ? "ok" : /Untraced|missing|Down/.test(s) ? "warn" : ""}">${esc(s)}</span>`;
  const table = (heads, rows, none) => `<div class="sx"><table class="t"><thead><tr>${heads.map(h => `<th${h ? "" : ' class="ed"'}>${h || '<span hidden>Edit</span>'}</th>`).join("")}</tr></thead><tbody>${rows.join("") || `<tr><td colspan="${heads.length}">${none}</td></tr>`}</tbody></table></div>`;
  const box = (title, body, btn = "") => `<section class="box"><div class="box-h"><h2>${title}</h2>${btn}</div><div class="box-b">${body}</div></section>`;
  const facts = o => `<dl class="facts">${Object.entries(o).map(([k, v]) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '<span class="missing">Not filled</span>'}</dd></div>`).join("")}</dl>`;
  const amcBox = u => box("Maintenance (AMC)", (Net.amcOver(u) ? `<p class="warn">The recorded AMC ended on ${esc(u.amcto)}. If it was renewed, fill in the new dates.</p>` : "") + facts({"AMC company": u.amc, "Contact person": u.contact, "Phone number": u.phone, "AMC start": u.amcfrom, "AMC end": u.amcto}));
  const swPort = (sw, p) => sw ? `${go("sw", sw, `${Net.swName(db, sw)}${p ? " / " + p : ""}`)}` : "–";
  const byIp = (a, b) => (Net.ipRange(a.ip) || [Infinity])[0] - (Net.ipRange(b.ip) || [Infinity])[0];

  /* ---------- Photos ---------- */
  // Private: the files are fetched with the owner's sign-in and never have a public address.
  const urls = new Map();
  async function urlOf(p, size) {
    const k = p.id + size; if (urls.has(k)) return urls.get(k); const path = size ? p.thumb : p.file; if (DEMO) return "../network-data/photos/" + path;
    const {data, error} = await sb.storage.from(BUCKET).download(path); if (error) throw new Error("The photo could not be loaded."); const u = URL.createObjectURL(data); urls.set(k, u); return u;
  }
  const hydrate = () => Promise.all([...document.querySelectorAll("img[data-pic]:not([src])")].map(async i => { const p = db.photo[i.dataset.pic]; if (p) try { i.src = await urlOf({...p, id: i.dataset.pic}, i.dataset.size); await i.decode(); } catch { i.alt = "The photo could not be loaded"; } }));
  const addPic = (kind, id) => `<button type="button" class="btn ghost small" data-picadd="${esc(kind + "|" + id)}">Add photo</button>`;
  const pics = (kind, id, name) => Net.photosOf(db, kind, id).map((p, i) => `<button type="button" class="pic" data-picopen="${esc(p.id)}" aria-label="Open photo ${i + 1} of ${esc(name)}"><img data-pic="${esc(p.id)}" data-size="s" alt="${esc(name)}">${p.model ? `<span>${esc(p.label || "Product photo")}</span>` : ""}</button>`).join("");
  const nameOf = (kind, id) => { const d = db[kind][id] || {}; return kind === "panel" ? "Patch panel " + d.no : d.name || d.ip || ""; };
  const strip = (kind, id) => db[kind][id] ? `<div class="pics" data-pics="${esc(kind + "|" + id)}">${pics(kind, id, nameOf(kind, id))}${addPic(kind, id)}</div>` : "";
  // Photos of one tab's equipment. Equipment without a photo is a short list of buttons.
  function gallery(titles) {
    const xs = Net.photoGroups(db).filter(g => titles.includes(g.title)).flatMap(g => g.items), has = xs.filter(x => x.photos.length), no = xs.filter(x => !x.photos.length); if (!xs.length) return "";
    return `<div data-gal="${esc(titles.join("|"))}"${has.length ? "" : ' class="empty"'}>` + box("Equipment photos", `<p class="legend">${has.length} of ${xs.length} have a photo.</p>` + (has.length ? `<div class="gal">${has.map(x => `<div class="gc"><div class="pics">${pics(x.kind, x.id, x.name)}</div><b>${link(x.kind, x.id, x.name)}</b><small>${esc(x.sub || (x.photos.find(p => p.model) || {}).model || "")}</small>${addPic(x.kind, x.id)}</div>`).join("")}</div>` : "") +
      (no.length ? `<div class="noph"><h3>Add a photo</h3><div class="bt">${no.map(x => `<button type="button" class="btn ghost small" data-picadd="${esc(x.kind + "|" + x.id)}">${esc(x.name === "CCTV" ? "CCTV " + (db.ip[x.id] || {}).ip : x.name)}</button>`).join("")}</div></div>` : "")) + "</div>";
  }
  const splitKey = k => [k.slice(0, k.indexOf("|")), k.slice(k.indexOf("|") + 1)];
  // Redraws only the photos, so a form that is being filled in keeps its values.
  function repic() { document.querySelectorAll("[data-gal]").forEach(e => { e.outerHTML = gallery(e.dataset.gal.split("|")); }); document.querySelectorAll("[data-pics]").forEach(e => { e.outerHTML = strip(...splitKey(e.dataset.pics)); }); hydrate(); }
  async function shrink(file, max, quality) {
    let b; try { b = await createImageBitmap(file); } catch { throw new Error("This photo could not be read. Choose a JPG or PNG photo."); }
    const z = Math.min(1, max / Math.max(b.width, b.height)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(b.width * z)); c.height = Math.max(1, Math.round(b.height * z)); const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(b, 0, 0, c.width, c.height); b.close();
    return new Promise((ok, no) => c.toBlob(x => x ? ok(x) : no(new Error("This photo could not be read.")), "image/jpeg", quality));
  }
  async function addPhotos(of, files) {
    let n = 0; for (const f of files) {
      const big = await shrink(f, 2000, .85), small = await shrink(f, 480, .8), id = Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8), base = `${tenant}/${SITE}/${id}`, d = {of, file: base + ".jpg", thumb: base + "-s.jpg", at: new Date().toISOString()};
      if (!DEMO) { const st = sb.storage.from(BUCKET), o = {contentType: "image/jpeg"}, r = await Promise.all([st.upload(d.file, big, o), st.upload(d.thumb, small, o)]);
        try { if (r.some(x => x.error)) throw new Error("The photo was not saved. Check the internet connection and try again."); await save("photo", id, d); } catch (x) { await st.remove([d.file, d.thumb]); throw x; } } else await save("photo", id, d);
      urls.set(id, URL.createObjectURL(big)); urls.set(id + "s", URL.createObjectURL(small)); n++; repic();
    }
    toast(DEMO ? "Added in test mode only" : n > 1 ? `${n} photos saved` : "Photo saved");
  }
  async function dropPhoto(id) { const p = db.photo[id]; await save("photo", id, p, true); if (!DEMO) await sb.storage.from(BUCKET).remove([p.file, p.thumb]); for (const k of [id, id + "s"]) if (urls.has(k)) { URL.revokeObjectURL(urls.get(k)); urls.delete(k); } }
  function openPic(id) {
    const p = db.photo[id]; if (!p) return; const v = $("pv"), title = p.model ? p.model + ", product photo" : nameOf(...splitKey(p.of)), [fk, fi] = p.model ? [] : splitKey(p.of), dev = fk && db[fk][fi], mod = dev && Net.modelKey(dev) ? dev.model : "";
    v.innerHTML = `<div class="dh"><h2 id="pvT">${esc(title)}</h2><button type="button" class="icon-btn" data-picclose aria-label="Close">✕</button></div><div class="db"><img data-pic="${esc(id)}" data-size="" alt="${esc(title)}">${p.note ? `<p class="legend">${esc(p.note)}</p>` : ""}${p.of.startsWith("model|") ? `<p class="legend">This photo shows on every ${esc(p.model)}. Deleting it removes it from all of them.</p>` : ""}<p class="err" id="perr" role="alert"></p></div><div class="df"><button type="button" class="btn ghost l" data-picdel="${esc(id)}">Delete photo</button>${mod ? `<button type="button" class="btn ghost" data-picmodel="${esc(id)}">Use for every ${esc(mod)}</button>` : ""}<button type="button" class="btn ghost" data-picclose>Close</button></div>`;
    if (!v.open) v.showModal(); hydrate();
  }
  let picFor = "";
  document.addEventListener("click", async e => {
    const b = e.target.closest("[data-picadd],[data-picopen],[data-picclose],[data-picdel],[data-picmodel]"); if (!b) return; const s = b.dataset;
    if (s.picadd) { picFor = s.picadd; $("pic").value = ""; $("pic").click(); } else if (s.picopen) openPic(s.picopen); else if (s.picmodel) {
      const p = db.photo[s.picmodel], [k, i] = splitKey(p.of), d = db[k][i]; b.disabled = true;
      try { await save("photo", s.picmodel, {...p, of: Net.modelKey(d), model: d.model}); $("pv").close(); repic(); toast(DEMO ? "Changed in test mode only" : `Now shown on every ${d.model}`); } catch (x) { $("perr").textContent = x.message; b.disabled = false; }
    } else if (s.picdel) {
      if (!s.sure) { s.sure = 1; b.textContent = "Press again to delete"; return; }
      b.disabled = true; try { await dropPhoto(s.picdel); $("pv").close(); repic(); toast("Photo deleted"); } catch (x) { $("perr").textContent = x.message; b.disabled = false; }
    } else $("pv").close();
  });
  $("pic").onchange = async e => { const fs = [...e.target.files]; if (!fs.length) return; toast("Saving the photo…"); try { await addPhotos(picFor, fs); } catch (x) { toast(x.message); } };

  /* ---------- Drawings ---------- */
  const fit = (s, w, per = 7.2) => { const n = Math.floor(w / per); s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const ICON = {
    power: '<path d="M13 2L5 13.5h6L10 22l9-12h-6.5z"/>',
    cctv: '<path d="M3 7.5l13-3 1.6 6-13 3zM17.4 8.4l3.4-.6M8.5 12.6V18H4M4 15.5v5"/>',
    wifi: '<path d="M2 8.5a14 14 0 0 1 20 0M5.5 12.2a9 9 0 0 1 13 0M9 15.8a4.2 4.2 0 0 1 6 0"/><circle cx="12" cy="19" r="1.3"/>',
    switch: '<rect x="2" y="7" width="20" height="10" rx="2"/><path d="M6 11v2M9.5 11v2M13 11v2M16.5 11v2"/>',
    firewall: '<rect x="3" y="4" width="18" height="16" rx="1.5"/><path d="M3 9.3h18M3 14.6h18M9 4v5.3M15 9.3v5.3M9 14.6V20"/>',
    net: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>'
  };
  /* One clickable box: o = {x,y,w,h,title,sub,k,icon,off,act} */
  const node = o => { const tx = o.x + (o.icon ? 42 : 14), tw = o.w - (o.icon ? 50 : 22); return `<g class="nd${o.off ? " empty" : ""}"${o.act ? ` tabindex="0" role="button" ${o.act}` : ""} aria-label="${esc([o.title, o.sub].filter(Boolean).join(", "))}"><title>${esc([o.title, o.sub].filter(Boolean).join(", "))}</title><rect class="bx" x="${o.x}" y="${o.y}" width="${o.w}" height="${o.h}" rx="9"/>${o.off ? "" : `<rect class="k" x="${o.x}" y="${o.y + 9}" width="4" height="${o.h - 18}" rx="2" style="fill:var(--t-${o.k || "other"})"/>`}${o.icon ? `<svg class="ic" x="${o.x + 13}" y="${o.y + o.h / 2 - 10}" width="20" height="20" viewBox="0 0 24 24" style="--k:var(--t-${o.k || "other"})">${ICON[o.icon]}</svg>` : ""}<text${o.off ? ' class="s"' : ""} x="${tx}" y="${o.y + (o.sub ? o.h / 2 - 3 : o.h / 2 + 5)}">${esc(fit(o.title, tw))}</text>${o.sub ? `<text class="s" x="${tx}" y="${o.y + o.h / 2 + 13}">${esc(fit(o.sub, tw, 6))}</text>` : ""}</g>`; };
  const act = (kind, id) => `data-edit="${kind}" data-id="${esc(id)}"`;
  const wire = (d, known, k, extra = "") => `<path class="${known ? "" : "u"}${extra ? " hit" : ""}"${known ? kvar(k) : ""} d="${d}"${extra}/>`;

  /* Each access point is one straight row: access point, panel port, switch port. Then the switches and the firewall. */
  function wifiDraw(aps) {
    const f = Net.topo(db), rows = [...aps].sort((a, b) => (a.path.panel ? 0 : 1) - (b.path.panel ? 0 : 1) || Net.nat(a.path.pport, b.path.pport) || Net.nat(a.name, b.name)).map(a => ({title: a.name, sub: [a.model || "Model not filled", a.ip].filter(Boolean).join(", "), act: act("ip", a.id), path: a.path, done: a.done, conf: a.linkcheck === "To confirm"}));
    return pathDraw(rows, {k: "wifi", head: "ACCESS POINT", label: "Path of every WiFi access point to its patch panel port and switch port", endHead: "FIREWALL", end: f.fw, endIcon: "firewall", known: s => f.links.some(l => l.child === s && l.known)});
  }
  function cctvDraw({cables, recorders}) {
    const r = recorders[0], rows = cables.map(p => { const d = p.devices[0]; return {title: d ? d.name || d.ip : (!/^untraced$/i.test(Net.t(p.loc)) && p.loc) || p.note || p.loc || (p.oldloc ? "Old list: " + p.oldloc : "Location not filled"), sub: d ? [d.ip, d.model].filter(Boolean).join(", ") : "Camera IP not filled", act: act("pport", p.id), path: {pport: p.id, panel: p.panel, port: p.port, cable: p.cable, sw: p.sw || "", swport: p.swport || ""}, done: !!(p.sw && p.swport), conf: !!(p.ask && !p.answer)}; });
    return pathDraw(rows, {k: "cctv", head: "CAMERA OR LOCATION", label: "Path of every CCTV cable to its patch panel port and switch port", endHead: "RECORDER", end: r, endIcon: "cctv", known: s => !!r && r.path.sw === s});
  }
  function pathDraw(rows, o) {
    const H = 42, R = rows.length > 16 ? 48 : 54, top = 34, X = {ap: 4, pp: 440, sp: 730, sw: 970, fw: 1204}, W = {ap: 296, pp: 170, sp: 130, sw: 180, fw: 192}, T = Net.topo(db);
    const h = top + rows.length * R, used = [...new Set(rows.map(a => a.path.sw).filter(Boolean))], swY = {};
    used.forEach((s, i) => swY[s] = top + (rows.length * R) * (i + .5) / used.length - 29);
    const via = s => { const l = T.links.find(x => x.child === s); return l && l.parent !== "fw" ? "via " + Net.swName(db, l.parent) : ""; }, fy = top + rows.length * R / 2 - 34; let lines = "", boxes = "";
    rows.forEach((a, i) => {
      const y = top + i * R, m = y + H / 2, p = a.path, known = !!p.pport;
      lines += wire(`M${X.ap + W.ap} ${m}H${X.pp}`, known, o.k) + wire(`M${X.pp + W.pp} ${m}H${X.sp}`, a.done, o.k);
      if (p.cable) boxes += `<text class="s" text-anchor="middle" x="${(X.ap + W.ap + X.pp) / 2}" y="${m - 6}">${esc(fit(p.cable, 160, 6))}</text>`;
      boxes += node({x: X.ap, y, w: W.ap, h: H, title: a.title, sub: a.sub, k: o.k, icon: o.k, act: a.act});
      boxes += node(p.pport ? {x: X.pp, y, w: W.pp, h: H, title: `Panel ${p.panel}, port ${p.port}`, sub: a.conf ? "To confirm" : "", k: "other", act: act("pport", p.pport)} : {x: X.pp, y, w: W.pp, h: H, title: a.done ? "No panel recorded" : "Not recorded", off: true, act: a.act});
      boxes += node(a.done ? {x: X.sp, y, w: W.sp, h: H, title: `Port ${p.swport}`, k: "data", act: act("sport", `${p.sw}-${+p.swport}`)} : {x: X.sp, y, w: W.sp, h: H, title: "Not recorded", off: true, act: p.pport ? act("pport", p.pport) : a.act});
      if (a.done) { const b = swY[p.sw] + 29; lines += wire(`M${X.sp + W.sp} ${m}C${X.sp + W.sp + 70} ${m} ${X.sw - 70} ${b} ${X.sw} ${b}`, true, "data"); }
    });
    for (const s of used) { const b = swY[s] + 29; boxes += node({x: X.sw, y: swY[s], w: W.sw, h: 58, title: Net.swName(db, s), sub: via(s) || db.switch[s].ip, k: "data", icon: "switch", act: `data-go="sw" data-id="${esc(s)}"`}); if (o.end) { const known = o.known(s); lines += wire(`M${X.sw + W.sw} ${b}C${X.sw + W.sw + 45} ${b} ${X.fw - 45} ${fy + 34} ${X.fw} ${fy + 34}`, known, "cctv"); } }
    if (!used.length) boxes += node({x: X.sw, y: fy + 5, w: W.sw, h: 58, title: "Switch not recorded", off: true, act: 'data-tab="switches"'});
    if (o.end) boxes += node({x: X.fw, y: fy, w: W.fw, h: 68, title: o.end.name, sub: o.end.ip, k: "cctv", icon: o.endIcon, act: act("ip", o.end.id)});
    const head = [[o.head, X.ap], ["CABLE", 346], ["PATCH PANEL", X.pp], ["SWITCH PORT", X.sp], ["SWITCH", X.sw], [o.endHead, X.fw]].map(([n, x]) => `<text class="r" x="${x}" y="14">${n}</text>`).join("");
    return `<div class="dia wide"><svg viewBox="0 0 1400 ${h}" role="group" aria-label="${esc(o.label)}">${head}${lines}${boxes}</svg></div>`;
  }

  /* Mains, UPS and the equipment on it in one row, with every battery drawn below. */
  function upsDraw(u) {
    const n = Math.min(60, parseInt(u.batno) || 0), per = Math.max(1, Math.min(15, n)), rows = Math.ceil(n / per), W = 1400, bw = 72, bh = 54, gap = 10, sw = per * (bw + gap) - gap, x0 = (W - sw) / 2, top = 196, a = act("ups", u.id);
    let wires = wire("M430 53H560", true, "att") + wire("M840 53H970", !!u.load, "att") + wire(`M700 92V${top - 16}`, n > 0, "data"), cells = "";
    for (let i = 0; i < n; i++) { const r = Math.floor(i / per), x = x0 + (i % per) * (bw + gap), y = top + 30 + r * (bh + 18); cells += `<g class="nd" style="cursor:default"><title>Battery ${i + 1}${u.batsize ? ", " + esc(u.batsize) : ""}</title><rect class="k" x="${x + 12}" y="${y - 5}" width="12" height="6" rx="1" style="fill:var(--t-data)"/><rect class="k" x="${x + bw - 24}" y="${y - 5}" width="12" height="6" rx="1" style="fill:var(--t-data)"/><rect class="bx" x="${x}" y="${y}" width="${bw}" height="${bh}" rx="6"/><text text-anchor="middle" x="${x + bw / 2}" y="${y + 24}">${i + 1}</text><text class="s" text-anchor="middle" x="${x + bw / 2}" y="${y + 42}">${esc(fit(u.batsize, bw, 6.4))}</text></g>`; }
    const sh = n ? rows * (bh + 18) + 62 : 60, bt = [u.batbrand, n ? `${u.batno} batteries` : "", u.batsize].filter(Boolean).join(", ") || "Batteries not recorded";
    return `<div class="dia"><svg viewBox="0 0 ${W} ${top + sh + 4}" role="group" aria-label="Mains power, UPS, batteries and the equipment on the UPS">${wires}` +
      node({x: 190, y: 24, w: 240, h: 58, title: "Mains power", sub: "Input supply", k: "other", icon: "power"}) +
      node({x: 560, y: 14, w: 280, h: 78, title: u.name, sub: [u.cap, u.model].filter(Boolean).join(", "), k: "att", icon: "power", act: a}) +
      node({x: 970, y: 24, w: 260, h: 58, title: u.load || "Equipment not recorded", k: "data", off: !u.load, act: a}) +
      `<rect class="shelf" x="${n ? x0 - 20 : 520}" y="${top - 16}" width="${n ? sw + 40 : 360}" height="${sh}" rx="14"/><text class="r" x="${n ? x0 : 540}" y="${top + 8}">${esc(bt)}</text>${cells}</svg></div>`;
  }

  /* The EPABX shelf: PRI lines above, cards in their slots, phone types below. */
  const PK = {"Digital": "data", "Analog": "att", "Hybrid": "lock", "PRI": "vc"};
  function pbxDraw({cards, ports}) {
    const W = 1400, gap = 8, y = 104, H = 190, w = Math.min(130, (W - 48 - gap * (cards.length - 1)) / cards.length), x0 = (W - cards.length * w - (cards.length - 1) * gap) / 2, cx = i => x0 + i * (w + gap) + w / 2, gy = y + H + 92; let wires = "", out = "";
    out += `<rect class="shelf" x="${x0 - 16}" y="${y - 16}" width="${cards.length * (w + gap) - gap + 32}" height="${H + 32}" rx="14"/>`;
    cards.forEach((c, i) => { const k = PK[c.type] || "other", x = x0 + i * (w + gap), num = /^\d+$/.test(c.slot), tip = `${num ? "Slot " : ""}${c.slot}: ${c.card || ""}, ${c.type || ""}${c.ports ? `, ${c.ports} ${c.type === "PRI" ? "channels" : "ports"}` : ""}`;
      out += `<g class="nd" tabindex="0" role="button" ${act("pbxcard", c.id)} aria-label="${esc(tip)}"><title>${esc(tip)}</title><rect class="bx" x="${x}" y="${y}" width="${w}" height="${H}" rx="8"/><rect class="k" x="${x + 10}" y="${y}" width="${w - 20}" height="5" rx="2" style="fill:var(--t-${k})"/>${c.light ? `<circle class="lamp" cx="${x + w / 2}" cy="${y + H - 16}" r="5" style="fill:${c.light === "Green" ? "var(--ok)" : c.light === "Red" ? "var(--danger)" : "var(--muted)"}"><title>${esc(c.light)} light</title></circle>` : ""}<text class="r" text-anchor="middle" x="${x + w / 2}" y="${y + 28}">${num ? "SLOT " + esc(c.slot) : esc(c.slot)}</text><text text-anchor="middle" x="${x + w / 2}" y="${y + 62}">${esc(fit(c.card, w, 8))}</text><text class="s" text-anchor="middle" x="${x + w / 2}" y="${y + 82}">${esc(fit(c.type, w, 6.4))}</text>${c.ports ? `<text class="big" text-anchor="middle" x="${x + w / 2}" y="${y + 134}">${esc(c.ports)}</text><text class="s" text-anchor="middle" x="${x + w / 2}" y="${y + 154}">${c.type === "PRI" ? "channels" : "ports"}</text>` : ""}</g>`; });
    const pri = cards.map((c, i) => [c, i]).filter(([c]) => c.type === "PRI"), pm = pri.reduce((a, [, i]) => a + cx(i), 0) / (pri.length || 1);
    pri.forEach(([c, i], j) => { const bw = 200, c0 = Math.min(W - 4 - bw * pri.length - 12 * (pri.length - 1), Math.max(4, pm - (bw * pri.length + 12 * (pri.length - 1)) / 2)) + j * (bw + 12); out += node({x: c0, y: 8, w: bw, h: 46, title: c.use || "Phone line not recorded", sub: c.line === "Connected" ? "Line cable connected" : c.line === "Not connected" ? "No line cable" : "", k: "vc", off: !c.use, act: act("pbxcard", c.id)}); wires += wire(`M${c0 + bw / 2} 54C${c0 + bw / 2} 74 ${cx(i)} 70 ${cx(i)} ${y}`, c.line ? c.line === "Connected" : !!c.use, "vc"); });
    const kinds = ["Digital", "Analog", "Hybrid"].map(n => ({n, at: cards.map((c, i) => [c, i]).filter(([c]) => c.type === n).map(([, i]) => cx(i))})).filter(g => g.at.length).sort((a, b) => a.at.reduce((p, q) => p + q, 0) / a.at.length - b.at.reduce((p, q) => p + q, 0) / b.at.length);
    kinds.forEach((g, j) => { const bw = 240, x = (W - kinds.length * bw - (kinds.length - 1) * 60) / 2 + j * (bw + 60); out += `<g class="nd" style="cursor:default"><rect class="bx" x="${x}" y="${gy}" width="${bw}" height="56" rx="9"/><rect class="k" x="${x}" y="${gy + 10}" width="4" height="36" rx="2" style="fill:var(--t-${PK[g.n]})"/><text x="${x + 16}" y="${gy + 24}">${g.n} phones</text><text class="s" x="${x + 16}" y="${gy + 42}">${ports[g.n] || 0} ports on ${g.at.length} card${g.at.length > 1 ? "s" : ""}</text></g>`; for (const a of g.at) wires += wire(`M${a} ${y + H}C${a} ${y + H + 50} ${x + bw / 2} ${gy - 50} ${x + bw / 2} ${gy}`, true, PK[g.n]); });
    return `<div class="dia"><svg viewBox="0 0 ${W} ${gy + 64}" role="group" aria-label="EPABX shelf with every card in its slot">${out.replace(/^(<rect class="shelf"[^>]*>)/, "$1" + wires)}</svg></div>`;
  }

  /* One panel's ports on the left, every switch's ports on the right, and the wire between them. */
  function panelDraw(no, ps, where) {
    const L = Net.link(db), core = Net.topo(db).core, sws = Net.list(db, "switch").sort((a, b) => (b.id === core) - (a.id === core) || Net.nat(a.name, b.name));
    const R = 32, top = 30, LW = 420, SX = 640, SW = 756, PH = 27, BUS = 16, TITLE = 20, BLOCK = TITLE + BUS * 2 + PH * 2 + 3, GAP = 18, at = {};
    const hl = ps.length * R, hr = sws.length * (BLOCK + GAP) - GAP, h = top + Math.max(hl, hr, 60), yl = top + Math.max(0, (hr - hl) / 2), yr = top + Math.max(0, (hl - hr) / 2);
    const cells = [], used = new Set(ps.filter(x => x.p.sw && x.p.swport).map(x => `${x.p.sw}-${+x.p.swport}`)); let left = "", right = "", wires = "";
    sws.forEach((s, i) => {
      const y = yr + i * (BLOCK + GAP), n = Math.min(parseInt(s.ports) || 24, 128), cols = Math.ceil(n / 2), cw = SW / cols, y1 = y + TITLE + BUS, y2 = y1 + PH + 3;
      right += `<g class="nd" tabindex="0" role="button" data-go="sw" data-id="${esc(s.id)}"><title>Open ${esc(s.name)}</title><text x="${SX}" y="${y + 13}">${esc(s.name)}${s.id === core ? " (core)" : ""}</text><text class="s" text-anchor="end" x="${SX + SW}" y="${y + 13}">${esc([[s.brand, s.model].filter(Boolean).join(" ").replace(/ \(.*/, ""), s.ip].filter(Boolean).join(", "))}</text></g>`;
      for (let k = 1; k <= n; k++) {
        const id = `${s.id}-${k}`, l = L.bySport[id] || [], up = k % 2 === 1, x = SX + (Math.ceil(k / 2) - 1) * cw, py = up ? y1 : y2, mine = ps.find(z => used.has(id) && `${z.p.sw}-${+z.p.swport}` === id), pp = l.find(z => z.pport), txt = pp ? pp.pport.replace("-", "/") : l.some(z => z.via === "uplink") ? "UP" : l.length ? "●" : "";
        at[id] = {x: x + cw / 2, y: up ? y1 : y2 + PH, bus: up ? y + TITLE + 2 : y2 + PH + BUS - 2, dir: up ? 1 : -1};
        const k2 = mine ? COLOR[mine.p.type] || "other" : l.some(z => z.via === "uplink") ? "lock" : "other";
        cells.push(`<g class="nd pt${mine ? " on" : l.length ? "" : " empty"}"${mine ? ` data-w="${esc(mine.id)}"` : ""} tabindex="${l.length ? 0 : -1}" role="button" ${act("sport", id)} aria-label="${esc(`${s.name} port ${k}: ${l.map(z => (z.pport ? "panel " + Net.pportText(z.pport) + ", " : "") + z.name).join(", ") || "nothing recorded"}`)}"><title>${esc(`${s.name} port ${k}: ${l.map(z => (z.pport ? "panel " + Net.pportText(z.pport) + ", " : "") + z.name).join(", ") || "nothing recorded"}`)}</title><rect class="bx" x="${x + 1}" y="${py}" width="${cw - 2}" height="${PH}" rx="4"${kvar(mine || l.length ? k2 : "")}/><text class="n" text-anchor="middle" x="${x + cw / 2}" y="${py + (txt ? 11 : 17)}">${k}</text>${txt ? `<text class="n s" text-anchor="middle" x="${x + cw / 2}" y="${py + 22}">${txt}</text>` : ""}</g>`);
      }
    });
    const on = ps.filter(x => at[`${x.p.sw}-${+x.p.swport}`]);
    ps.forEach((x, i) => {
      const y = yl + i * R, m = y + 13, to = at[`${x.p.sw}-${+x.p.swport}`], k = x.off ? "other" : COLOR[x.p.type] || "other", tip = `Panel ${no} port ${x.no}: ${[x.p.cable, where(x), to && `${Net.swName(db, x.p.sw)} port ${+x.p.swport}`].filter(Boolean).join(", ") || "not used"}`;
      if (to) { const v = SX - 14 - on.indexOf(x) * Math.min(7, 90 / on.length), b = to.bus + to.dir * (on.indexOf(x) % 5) * 2.4; wires += `<path data-w="${esc(x.id)}"${kvar(k)} d="M${4 + LW} ${m}C${4 + LW + 60} ${m} ${v - 50} ${b} ${v} ${b}H${to.x - 4}Q${to.x} ${b} ${to.x} ${b + to.dir * 4}V${to.y}"/>`; }
      else if (!x.off) wires += `<path class="u" d="M${4 + LW} ${m}h34"/>`;
      left += `<g class="nd${x.off ? " empty" : ""}"${to ? ` data-w="${esc(x.id)}"` : ""} tabindex="0" role="button" ${act("pport", x.id)} aria-label="${esc(tip)}"><title>${esc(tip)}</title><rect class="bx" x="4" y="${y}" width="${LW}" height="26" rx="6"/>${x.off ? "" : `<rect class="k" x="4" y="${y + 5}" width="4" height="16" rx="2" style="fill:var(--t-${k})"/>`}<text x="38" y="${y + 18}" text-anchor="end">${x.no}</text><text class="s" x="52" y="${y + 17}">${esc(x.off ? "Not used" : fit(x.p.cable || "No cable number", 130, 6.2))}</text><text class="s" x="188" y="${y + 17}">${esc(x.off ? "" : fit(where(x), 232, 6.1))}</text></g>`;
    });
    return `<div class="dia wide pan"><svg viewBox="0 0 1400 ${h + 4}" role="group" aria-label="Patch panel ${esc(no)} ports wired to switch ports"><text class="r" x="4" y="${yl - 12}">PATCH PANEL ${esc(no)}</text><text class="r" x="${SX}" y="${yr - 16}">SWITCH PORTS</text>${wires}${left}${right}${cells.join("")}</svg></div><p class="legend"><span>${on.length} of ${ps.filter(x => !x.off).length} used ports have a switch port recorded.</span><span>In a switch port, 3/17 means panel 3 port 17, UP is an uplink and ● is a device whose panel port is not recorded.</span><span>Short dashed line: switch port not recorded. Click a port to fill it in.</span></p>`;
  }

  /* Internet lines, firewall, then the switches level by level. Ports are written at both ends of a line. */
  function topoDraw(T) {
    const W = 1400, H = 62, pos = {}, V = 150, levels = [T.lines.length ? T.lines.map(l => ({id: "line:" + l.id, l})) : [{id: "line:", none: 1}], T.fw ? [{id: "fw"}] : [], ...T.levels].filter(x => x.length), most = Math.min(8, Math.max(...levels.map(l => l.length))), gap = most > 4 ? 24 : 40, w = Math.min(250, (W - 8 - gap * (most - 1)) / most);
    let y = 8, boxes = "", lines = "", tags = "";
    levels.forEach(row => { const per = 8; for (let i = 0; i < row.length; i += per) { const part = row.slice(i, i + per), bw = part.length > 1 ? w : Math.min(W - 8, Math.max(w, 76 * Math.max(T.links.filter(l => l.parent === part[0].id).length, T.links.filter(l => l.child === part[0].id).length))), tot = part.length * bw + (part.length - 1) * gap; part.forEach((n, j) => pos[n.id] = {x: (W - tot) / 2 + j * (bw + gap), y, w: bw}); y += i + per < row.length ? H + 40 : V; } });
    const tag = (x, y0, s, cls = "") => { if (!s) return ""; const tw = String(s).length * 6.6 + 16; return `<g class="tag ${cls}"><rect x="${x - tw / 2}" y="${y0 - 10}" width="${tw}" height="20" rx="10"/><text x="${x}" y="${y0 + 4}" text-anchor="middle">${esc(s)}</text></g>`; };
    const join = (a, b, o) => { const x1 = a.x + a.w / 2 + (o.off1 || 0), x2 = b.x + b.w / 2 + (o.off2 || 0), y1 = a.y + H, y2 = b.y, m = (y2 - y1) / 2; lines += wire(y2 > y1 ? `M${x1} ${y1}C${x1} ${y1 + m} ${x2} ${y2 - m} ${x2} ${y2}` : `M${x1} ${y1}C${x1} ${y1 + 60} ${x2} ${b.y + H + 60} ${x2} ${b.y + H}`, o.known, o.k, o.act ? ` ${o.act}` : ""); const yb = y2 > y1 ? y2 - 15 : b.y + H + 15; tags += tag(x1, y1 + 15, o.p1) + tag(x2, yb, o.p2) + tag((x1 + x2) / 2, (y1 + Math.max(y2, y1 + 60)) / 2, o.mid, "q"); };
    const pt = v => v ? (/^\d+$/.test(v) ? "Port " + v : v) : "Port ?", spread = (n, i, bw = w) => (i - (n - 1) / 2) * Math.min(74, (bw - 10) / Math.max(n, 1));
    if (T.fw) { T.lines.forEach((l, i) => join(pos["line:" + l.id], pos.fw, {off2: spread(T.lines.length, i, pos.fw.w), p2: pt(l.wan), mid: l.speed, known: !!l.wan, k: "vc"})); if (!T.lines.length) join(pos["line:"], pos.fw, {known: false}); }
    const outN = {}, inN = {}; for (const l of T.links) { (outN[l.parent] = outN[l.parent] || []).push(l); (inN[l.child] = inN[l.child] || []).push(l); }
    for (const k in outN) outN[k].sort((a, b) => pos[a.child].x - pos[b.child].x); for (const k in inN) inN[k].sort((a, b) => (pos[a.parent] || {x: 0}).x - (pos[b.parent] || {x: 0}).x);
    for (const l of T.links) { if (!pos[l.parent] || !pos[l.child]) continue; const o = outN[l.parent], n = inN[l.child]; join(pos[l.parent], pos[l.child], {off1: spread(o.length, o.indexOf(l), pos[l.parent].w), off2: spread(n.length, n.indexOf(l), pos[l.child].w), p1: l.known ? pt(l.toport) : "", p2: l.known ? pt(l.swport) : "", mid: l.known ? [l.speed, l.media].filter(Boolean).join(", ") : "", known: l.known && l.status !== "Not in use", k: l.parent === "fw" ? "cctv" : "data", act: l.known ? act("uplink", l.id) : ""}); }
    for (const l of T.lines) boxes += node({...pos["line:" + l.id], h: H, title: [l.name, l.phone].filter(Boolean).join(", "), sub: [l.type, l.pubip].filter(Boolean).join(", "), k: "vc", icon: "net", act: act("line", l.id)});
    if (!T.lines.length) boxes += node({...pos["line:"], h: H, title: "Internet lines not added", off: true, icon: "net", act: 'data-tab="net"'});
    if (T.fw) boxes += node({...pos.fw, h: H, title: T.fw.name, sub: T.fw.ip, k: "cctv", icon: "firewall", act: act("ip", T.fw.id)});
    for (const s of T.levels.flat()) boxes += node({...pos[s.id], h: H, title: s.name, sub: [s.id === T.core && "Core", s.ip, s.layer, parseInt(s.ports) && parseInt(s.ports) + " ports"].filter(Boolean).join(", "), k: "data", icon: "switch", act: `data-go="sw" data-id="${esc(s.id)}"`});
    return `<div class="dia"><svg viewBox="0 0 ${W} ${y - V + H + 30}" role="group" aria-label="Uplinks between internet, firewall and switches with port numbers">${lines}${boxes}${tags}</svg></div>`;
  }

  /* ---------- Sections ---------- */
  const view = {
    diagram() {
      const g = Net.graph(db), W = 1400, H = 58, pos = {}, of = r => g.nodes.filter(n => n.row === r), T = Net.topo(db);
      // Switches level by level; devices plugged straight into a switch stand beside the last level; device groups sit under their panels.
      const lv = T.levels.map(l => l.map(s => g.nodes.find(n => n.id === "sw:" + s.id))), side = of(2).filter(n => n.kind !== "switch"), last = lv[lv.length - 1];
      const own = !last || last.length + side.length > 8, up = own && lv.length > 1 && lv[0].length + side.length <= 8 && side.every(n => n.loose), at = up ? 0 : lv.length - 1, base = lv[at]; if (!own || up) lv[at] = [...side.filter((_, i) => i % 2), ...base, ...side.filter((_, i) => !(i % 2))];
      const pan = of(3), dev = of(4), mid = id => { const at = g.edges.filter(e => e.b === id).map(e => pan.findIndex(n => n.id === e.a)).filter(i => i >= 0); return at.length ? at.reduce((a, b) => a + b, 0) / at.length : 99; }; dev.sort((a, b) => mid(a.id) - mid(b.id));
      const rows = [["INTERNET", of(0)], ["FIREWALL", of(1)], ...lv.map((l, i) => [T.core && !i && T.levels[0].length === 1 ? "CORE SWITCH" : i && !T.core ? "NEXT SWITCHES" : "SWITCHES", l]), ...(own && !up && side.length ? [["OTHER DEVICES", side]] : []), ["PATCH PANELS", pan], ["DEVICES", dev]].filter(r => r[1].length), bands = [], left = 118, gap = 14, per = 8; let y = 12;
      rows.forEach(([name, ns]) => { const k = Math.min(per, ns.length), w = Math.min(name === "PATCH PANELS" || name === "DEVICES" ? 190 : 230, (W - left - 10 - gap * (k - 1)) / k), y0 = y;
        for (let i = 0; i < ns.length; i += per) { const line = ns.slice(i, i + per), tw = line.length * w + (line.length - 1) * gap, x0 = left + (W - left - 10 - tw) / 2; line.forEach((n, j) => pos[n.id] = {x: x0 + j * (w + gap), y, w}); bands.push({y, gaps: [x0 - gap / 2, ...line.map((_, j) => x0 + (j + 1) * (w + gap) - gap / 2)], label: i ? "" : name}); y += H + 16; } y += name === "PATCH PANELS" ? 74 : 46; });
      const total = y - 46, col = n => n.kind === "group" ? GCOLOR[n.ref] || "other" : n.kind === "firewall" ? "cctv" : n.kind === "line" ? "vc" : n.kind === "switch" ? "data" : "other";
      const byId = Object.fromEntries(g.nodes.map(n => [n.id, n]));
      const path = e => { const a = pos[e.a], b = pos[e.b], x1 = a.x + a.w / 2, x2 = b.x + b.w / 2; if (a.y === b.y) { const y0 = a.y; return `M${x1} ${y0}C${x1} ${y0 - 30} ${x2} ${y0 - 30} ${x2} ${y0}`; } // A line that passes another row goes through a gap between its boxes, never behind one.
        let d = `M${x1} ${a.y + H}`, x = x1, yy = a.y + H; const to = (nx, ny) => { const m = (ny - yy) / 2; d += `C${x} ${yy + m} ${nx} ${ny - m} ${nx} ${ny}`; x = nx; yy = ny; };
        for (const r of bands) if (r.y > a.y && r.y < b.y) { const want = x + (x2 - x) * (r.y - yy) / (b.y - yy), gx = r.gaps.reduce((p, q) => Math.abs(q - want) < Math.abs(p - want) ? q : p); to(gx, r.y); d += `V${r.y + H}`; yy = r.y + H; }
        to(x2, b.y); return d; };
      const cut = (s, w) => { const n = Math.floor((w - 24) / 7.2); s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
      const svg = `<svg viewBox="0 0 ${W} ${total}" role="group" aria-label="Network diagram: internet lines, firewall, switches, patch panels and devices">
        ${bands.map(r => `<text class="r" x="4" y="${r.y + H / 2 + 4}">${r.label}</text>`).join("")}
        ${g.edges.map(e => `<path data-a="${esc(e.a)}" data-b="${esc(e.b)}" class="${e.known ? "" : "u"}"${kvar(e.known ? col(byId[e.b]) : "")} d="${path(e)}"/>`).join("")}
        ${g.nodes.map(n => { const p = pos[n.id]; return `<g class="nd${n.empty ? " empty" : ""}${n.loose ? " loose" : ""}" tabindex="0" role="button" data-node="${esc(n.id)}" aria-label="${esc(n.title + ", " + n.sub)}"><title>${esc(n.title)}</title><rect class="bx" x="${p.x}" y="${p.y}" width="${p.w}" height="${H}" rx="10"/><rect class="k" x="${p.x}" y="${p.y + 12}" width="4" height="${H - 24}" rx="2" style="fill:var(--t-${col(n)})"/><text x="${p.x + 15}" y="${p.y + 25}">${esc(cut(n.title, p.w))}</text><text class="s" x="${p.x + 15}" y="${p.y + 43}">${esc(cut(n.sub, p.w * 1.12))}</text></g>`; }).join("")}</svg>`;
      const unknown = g.edges.filter(e => !e.known).length;
      return box("Network diagram", `<div class="dia">${svg}</div><p class="legend">Solid line: recorded connection. Dashed line: connection not recorded yet${unknown ? ` (${unknown} now)` : ""}. ${g.nodes.some(n => n.loose) ? "Dashed box: its switch is not recorded yet. " : ""}Click a box for its details.</p>`);
    },
    ip() {
      const all = Net.list(db, "ip").sort(byIp), L = Net.link(db), s = q.toLowerCase();
      const rows = all.filter(d => (!fType || d.type === fType) && (!fStatus || d.status === fStatus) && (!s || [d.ip, d.name, d.type, d.mac, d.model, d.loc, d.vlan, d.remarks, d.serial].join(" ").toLowerCase().includes(s)));
      const opt = (l, v, all) => `<option value="">${all}</option>` + l.map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
      return `<div class="bar"><input type="search" id="q" placeholder="Search IP, device, MAC or location" aria-label="Search the IP list" value="${esc(q)}"><select id="ft" aria-label="Device type">${opt([...new Set(all.map(d => d.type).filter(Boolean))].sort(), fType, "All device types")}</select><select id="fs" aria-label="Status">${opt(["Active", "Reserve", "Free"], fStatus, "Any status")}</select><button type="button" class="btn small" data-add="ip">Add device</button><span class="c">${rows.length} of ${all.length}</span></div>` +
        (q || fType || fStatus ? "" : gallery(["Servers and storage", "Printers", "TV", "Access control", "Other devices"])) + box("IP address list", table(["IP address", "Device", "Type", "MAC address", "Model", "VLAN", "Cable", "Panel port", "Switch port", "Status", ""], rows.map(d => { const p = L.path[d.id]; return `<tr class="${d.status === "Active" ? "" : "off"}"><td class="m">${c(d.ip)}</td><td>${c(d.name)}${d.remarks ? `<br><small>${esc(d.remarks)}</small>` : ""}</td><td>${c(d.type)}</td><td class="m">${c(d.mac)}</td><td>${c(d.model)}</td><td>${c(d.vlan)}</td><td>${c(p.cable)}</td><td>${p.pport ? go("pport", p.pport, Net.pportText(p.pport)) : "–"}</td><td>${swPort(p.sw, p.swport)}</td><td>${pill(d.status)}</td><td class="ed">${edit("ip", d.id)}</td></tr>`; }), "No device matches this search."));
    },
    switches(all) {
      const sws = Net.list(db, "switch").sort((a, b) => Net.nat(a.name, b.name)), L = Net.link(db), core = Net.topo(db).core;
      if (!sws.some(s => s.id === openSw)) openSw = sws[0] ? sws[0].id : "";
      const list = box("Network switches", table(["Switch", "Model", "Serial number", "Type", "Ports", "Management IP", "Location", "Ports in use", ""], sws.map(s => `<tr><td>${go("sw", s.id, s.name)}${s.id === core ? " <small>(core)</small>" : ""}</td><td>${c([s.brand, s.model].filter(Boolean).join(" "))}</td><td class="m">${c(s.serial)}</td><td>${c(s.layer)}</td><td>${c(s.ports)}</td><td class="m">${c(s.ip)}</td><td>${c(s.loc)}</td><td>${Object.keys(L.bySport).filter(k => k.replace(/-\d+$/, "") === s.id).length}</td><td class="ed">${edit("switch", s.id)}</td></tr>`), "No switch is added yet."), `<button type="button" class="btn small" data-add="switch">Add switch</button>`);
      const one = s => {
        const n = Math.min(parseInt(s.ports) || 24, 128), ps = Array.from({length: n}, (_, i) => { const id = `${s.id}-${i + 1}`, r = db.sport[id] || {}, l = L.bySport[id] || []; return {no: i + 1, id, r, l, name: l.map(x => x.name).join(", ") || r.device || ""}; });
        const face = `<div class="face sw" role="group" aria-label="Front view of ${esc(s.name)}">${ps.map(p => `<button type="button" data-edit="sport" data-id="${esc(p.id)}" class="${p.name || p.r.mode ? "" : "none"}"${kvar(p.r.mode === "Trunk" || p.l.some(x => x.via === "uplink") ? "lock" : p.name ? "wifi" : "")} title="Port ${p.no}: ${esc(p.name || "nothing recorded")}"><b>${p.no}</b><span class="w">${esc(p.name) || "–"}</span><span>${esc(p.r.mode === "Trunk" ? "Trunk" : p.r.native ? "VLAN " + p.r.native : "")}</span></button>`).join("")}</div><p class="legend"><span><i class="dot"${kvar("wifi")}></i>Device connected</span><span><i class="dot"${kvar("lock")}></i>Trunk or uplink port</span><span>Dashed: nothing recorded. Click a port to fill it in.</span></p>`;
        return box(esc(s.name) + ": ports", facts({"Model": [s.brand, s.model].filter(Boolean).join(" "), "Serial number": s.serial, "Type": s.layer, "Management IP": s.ip, "Location / rack": s.loc, "Uplink to": Net.list(db, "uplink").filter(u => u.sw === s.id).map(u => `${Net.swName(db, u.to)}${u.toport ? " port " + u.toport : ""}`).join(", ")}) + strip("switch", s.id) + face +
          table(["Port", "Connected device", "Panel port", "Cable", "Mode", "Access / native VLAN", "Active VLANs", "State", "Remarks", ""], ps.map(p => `<tr class="${p.name || p.r.mode ? "" : "off"}"><td class="m">${p.no}</td><td>${c(p.name)}</td><td>${p.l.filter(x => x.pport).map(x => go("pport", x.pport, Net.pportText(x.pport))).join(", ") || "–"}</td><td>${c(p.l.map(x => x.cable).filter(Boolean).join(", "))}</td><td>${c(p.r.mode)}</td><td>${c(p.r.native)}</td><td>${c(p.r.vlans)}</td><td>${pill(p.r.state)}</td><td>${c(p.r.remarks)}</td><td class="ed">${edit("sport", p.id)}</td></tr>`), ""));
      };
      const vl = box("VLANs", table(["VLAN ID", "Name", "Subnet", "Gateway", "WiFi name (SSID)", "Devices", "Remarks", ""], Net.list(db, "vlan").sort((a, b) => Net.nat(a.no, b.no)).map(v => `<tr><td class="m">${c(v.no)}</td><td>${c(v.name)}</td><td class="m">${c(v.subnet)}</td><td class="m">${c(v.gateway)}</td><td>${c(v.ssid)}</td><td>${Net.list(db, "ip").filter(d => Net.t(d.vlan) === Net.t(v.no)).length}</td><td>${c(v.remarks)}</td><td class="ed">${edit("vlan", v.id)}</td></tr>`), "No VLAN is added yet."), `<button type="button" class="btn small" data-add="vlan">Add VLAN</button>`);
      return list + gallery(["Switches"]) + (all ? sws : sws.filter(s => s.id === openSw)).map(one).join("") + vl;
    },
    panels(all) {
      const nos = Net.panelNos(db), L = Net.link(db); if (!nos.includes(openPanel)) openPanel = nos[0] || "";
      const pick = `<div class="bar">${nos.map(n => `<button type="button" class="btn small ${n === openPanel ? "" : "ghost"}" data-panel="${esc(n)}" aria-pressed="${n === openPanel}">Panel ${esc(n)}</button>`).join("")}<button type="button" class="btn ghost small" data-add="panel">Add panel</button></div>`;
      const one = no => {
        const pid = (Net.list(db, "panel").find(p => Net.t(p.no) === no) || {}).id, info = db.panel[pid] || {};
        const ps = Array.from({length: Net.panelSize(db, no)}, (_, i) => { const id = `${no}-${i + 1}`, p = db.pport[id] || {}; return {no: i + 1, id, p, off: !db.pport[id] || Net.unused(p), devs: L.byPport[id] || []}; });
        const where = x => x.devs.map(d => d.name).join(", ") || x.p.device || x.p.loc || x.p.note || x.p.oldloc || "";
        const hasSw = Net.list(db, "switch").length > 0, open = !all && hasSw && graphOpen.has(no), gid = `graph-${esc(no)}`;
        const gbtn = !all && hasSw ? `<button type="button" class="btn small" data-graph="${esc(no)}" aria-expanded="${open}" aria-controls="${gid}">${open ? "Hide graph" : "Show graph"}</button>` : "";
        return (all && hasSw && ps.some(x => x.p.sw && x.p.swport) ? box(`Patch panel ${esc(no)} to switches`, panelDraw(no, ps, where)) : "") + box(`Patch panel ${esc(no)}${info.loc ? ", " + esc(info.loc) : ""}`, `${pid ? strip("panel", pid) : ""}<div id="${gid}"${open ? "" : " hidden"}>${open ? panelDraw(no, ps, where) : ""}</div><div class="face" role="group" aria-label="Front view of patch panel ${esc(no)}">${ps.map(x => `<button type="button" data-edit="pport" data-id="${esc(x.id)}" class="${x.off ? "none" : ""}${x.p.ask && !x.p.answer ? " ask" : ""}"${kvar(x.off ? "" : COLOR[x.p.type] || "other")} title="Port ${x.no}: ${esc([x.p.cable, where(x)].filter(Boolean).join(", ") || "not used")}"><b>${x.no}</b><span class="w">${esc(x.off ? "" : x.p.cable) || "–"}</span><span>${esc(x.off ? "" : where(x))}</span></button>`).join("")}</div><p class="legend">${[...new Set(ps.filter(x => !x.off).map(x => x.p.type))].filter(Boolean).map(k => `<span><i class="dot"${kvar(COLOR[k] || "other")}></i>${esc(k)}</span>`).join("")}<span>"?" means something is still to be checked.</span></p>` +
          table(["Port", "Cable number", "Side", "Location", "Connected device", "Type", "Switch port", "Status", "Notes", ""], ps.map(x => `<tr class="${x.off ? "off" : ""}"><td class="m">${x.no}</td><td>${c(x.p.cable)}</td><td>${c(x.p.side)}</td><td>${c(x.p.loc)}</td><td>${x.devs.map(d => link("ip", d.id, d.name || d.ip) + (d.linkcheck === "To confirm" ? " <small>(to confirm)</small>" : "")).join(", ") || c(x.p.device)}</td><td>${c(x.p.type)}</td><td>${swPort(x.p.sw, x.p.swport)}</td><td>${pill(x.p.status)}</td><td>${[x.p.note && "Handwritten: " + x.p.note, x.p.oldloc && x.p.oldloc !== x.p.loc && "Old list: " + x.p.oldloc, x.p.answer && "Answer: " + x.p.answer].filter(Boolean).map(esc).join("<br>") || "–"}</td><td class="ed">${edit("pport", x.id)}</td></tr>`), ""), `<div class="bt">${gbtn}${pid ? `<button type="button" class="btn ghost small" data-edit="panel" data-id="${esc(pid)}">Edit panel</button>` : ""}</div>`);
      };
      return (all ? "" : pick) + (all ? nos : nos.filter(n => n === openPanel)).map(one).join("") + (nos.length ? "" : box("Patch panels", "No patch panel is added yet."));
    },
    net() {
      return gallery(["Firewall"]) + box("Internet lines", table(["Line / provider", "Landline number", "Type", "Speed", "Public IP", "FortiGate port", "Support number", "Status", "Remarks", ""], Net.list(db, "line").sort(Net.byWan).map(l => `<tr><td>${c(l.name)}</td><td class="m">${c(l.phone)}</td><td>${c(l.type)}</td><td>${c(l.speed)}</td><td class="m">${c(l.pubip)}</td><td>${c(l.wan)}</td><td class="m">${c(l.support)}</td><td>${pill(l.status)}</td><td>${c(l.remarks)}</td><td class="ed">${edit("line", l.id)}</td></tr>`), "No internet line is added yet."), `<button type="button" class="btn small" data-add="line">Add internet line</button>`);
    },
    wifi() {
      const nets = Net.list(db, "vlan").filter(v => Net.t(v.ssid)).sort((a, b) => Net.nat(a.no, b.no)), portVlan = p => { const s = p.swport && db.sport[`${p.sw}-${+p.swport}`]; return s && s.mode ? esc(`${s.mode}, native ${s.native || "?"}${s.mode === "Trunk" ? ", tagged " + (Net.t(s.vlans).split(/[,\s]+/).filter(x => x && x !== Net.t(s.native)).join(", ") || "none") : ""}`) : "–"; }, {aps, spare} = Net.wifi(db), done = aps.filter(a => a.done).length, conf = a => a.linkcheck === "To confirm" ? " <small>(to confirm)</small>" : "";
      return box("WiFi connections", aps.length ? wifiDraw(aps) + `<p class="legend"><span>${done} of ${aps.length} access points have a switch port recorded.</span><span>Models: ${esc(Object.entries(aps.reduce((o, a) => { const m = a.model || "not filled"; o[m] = (o[m] || 0) + 1; return o; }, {})).sort((a, b) => (a[0] === "not filled") - (b[0] === "not filled") || b[1] - a[1]).map(([m, n]) => `${n} × ${m}`).join(", "))}.</span><span>Dashed: not recorded yet. Click any box to fill it in.</span></p>` : "No access point is added yet.") +
        gallery(["WiFi"]) + box("WiFi networks (SSID) and VLANs", table(["WiFi name (SSID)", "VLAN", "Subnet", "Gateway", "Security", "Used for", ""], nets.map(v => `<tr><td><b>${esc(v.ssid)}</b></td><td class="m">${c(v.no)}</td><td class="m">${c(v.subnet)}</td><td class="m">${c(v.gateway)}</td><td>${c(v.sec)}</td><td>${c(v.remarks)}</td><td class="ed">${edit("vlan", v.id)}</td></tr>`), "No WiFi name is added yet. Add it on the VLAN in the Switches tab.")) +
        box("WiFi access points", table(["Access point", "Model", "IP address", "Switch", "Switch port", "Patch panel", "Panel port", "Cable", "Networks", "Port VLANs", "MAC address", ""], aps.map(a => `<tr><td>${c(a.name)}${a.role === "Master" ? " <small>(master)</small>" : ""}</td><td>${c(a.model)}</td><td class="m">${c(a.ip)}</td><td>${a.path.sw ? go("sw", a.path.sw, Net.swName(db, a.path.sw)) : '<span class="missing">Not filled</span>'}</td><td>${a.path.swport ? esc(a.path.swport) : '<span class="missing">Not filled</span>'}</td><td>${a.path.panel ? "Panel " + esc(a.path.panel) : '<span class="missing">Not filled</span>'}</td><td>${a.path.port ? go("pport", a.path.pport, a.path.port) + conf(a) : "–"}</td><td>${c(a.path.cable)}</td><td>${c(a.ssid)}</td><td>${portVlan(a.path)}</td><td class="m">${c(a.mac)}</td><td class="ed">${edit("ip", a.id)}</td></tr>`), "No access point is added yet.")) +
        (spare.length ? box("WiFi cables without an access point", table(["Panel", "Port", "Cable", "Side", "Location or note", "Switch port", ""], spare.map(p => `<tr><td>${c(p.panel)}</td><td>${go("pport", p.id, p.port)}</td><td>${c(p.cable)}</td><td>${c(p.side)}</td><td>${c([p.loc, p.note, !p.loc && p.oldloc && "Old list: " + p.oldloc].filter(Boolean).join(". "))}</td><td>${swPort(p.sw, p.swport)}</td><td class="ed">${edit("pport", p.id)}</td></tr>`), "")) : "");
    },
    cctv() {
      const D = Net.cctv(db), {cables, loose, recorders} = D, per = {}; for (const p of cables) per[p.panel] = (per[p.panel] || 0) + 1;
      const where = p => [p.loc, p.note, !p.loc && p.oldloc && "Old list: " + p.oldloc].filter(Boolean).join(". ");
      return box("CCTV connections", cables.length ? cctvDraw(D) + `<p class="legend"><span>${cables.length} CCTV cables: ${esc(Object.entries(per).map(([n, k]) => `Panel ${n}: ${k}`).join(", "))}.</span><span>Dashed: not recorded yet. Click any box to fill it in.</span></p>` : "No CCTV cable is on a patch panel yet.") +
        gallery(["Recorder", "CCTV cameras"]) + box("CCTV cables on the patch panels", table(["Patch panel", "Panel port", "Cable", "Side", "Location or note", "Camera", "Camera IP", "Switch port", "Please check", ""], cables.map(p => `<tr><td>Panel ${esc(p.panel)}</td><td>${go("pport", p.id, p.port)}</td><td>${c(p.cable)}</td><td>${c(p.side)}</td><td>${c(where(p))}</td><td>${c(p.devices.map(d => d.name).join(", "))}</td><td class="m">${p.devices.length ? esc(p.devices.map(d => d.ip).join(", ")) : '<span class="missing">Not filled</span>'}</td><td>${p.sw && p.swport ? swPort(p.sw, p.swport) : '<span class="missing">Not filled</span>'}</td><td>${c(p.answer ? "" : p.ask)}</td><td class="ed">${edit("pport", p.id)}</td></tr>`), "No CCTV cable is on a patch panel yet.")) +
        box("Cameras without a cable", table(["IP address", "Name", "Model", "MAC address", "Location", ""], [...recorders.filter(d => !d.pport), ...loose].map(d => `<tr><td class="m">${c(d.ip)}</td><td>${c(d.name)}${d.type === "NVR" ? " <small>(recorder)</small>" : ""}</td><td>${c(d.model)}</td><td class="m">${c(d.mac)}</td><td>${c(d.loc)}</td><td class="ed">${edit("ip", d.id)}</td></tr>`), "Every camera is matched to a cable."));
    },
    epabx() {
      const P = Net.epabx(db), {pbx, cards, ports, exts} = P, many = k => cards.filter(c => c.type === k).length, per = k => `${many(k)} card${many(k) === 1 ? "" : "s"}`;
      const count = `<h3>Total count</h3><div class="tiles cnt">${[["Total phone ports", ["Digital", "Analog", "Hybrid"].reduce((a, k) => a + (ports[k] || 0), 0), "Digital + Analog + Hybrid"], ["Digital ports", ports.Digital || 0, per("Digital")], ["Analog ports", ports.Analog || 0, per("Analog")], ["Hybrid ports", ports.Hybrid || 0, per("Hybrid")], ["PRI cards", many("PRI"), `${ports.PRI || 0} channels`], ["Power supply", many("Power supply"), cards.filter(c => c.type === "Power supply").map(c => c.card).join(", ")]].map(([l, n, s]) => `<div><b>${n}</b><span>${l}</span><small>${esc(s)}</small></div>`).join("")}</div>`;
      const n = exts.filter(x => Net.t(x.ext)).length;
      return box(pbx ? esc([pbx.brand, pbx.model].filter(Boolean).join(" ") || pbx.name) : "EPABX", (pbx ? facts({"Model": [pbx.brand, pbx.model].filter(Boolean).join(" "), "Serial number": pbx.serial, "Power supply": pbx.power, "Location / rack": pbx.loc, ...(pbx.remarks ? {"Remarks": pbx.remarks} : {})}) + strip("pbx", pbx.id) + count : "No EPABX is added yet.") + (cards.length ? pbxDraw(P) + `<p class="legend"><span>${n} extension numbers are in the list.</span><span>Dashed: not recorded yet. Click a card to fill it in.</span></p>` : ""), pbx ? `<button type="button" class="btn ghost small" data-edit="pbx" data-id="${esc(pbx.id)}">Edit EPABX</button>` : `<button type="button" class="btn small" data-add="pbx">Add EPABX</button>`) +
        (pbx ? amcBox(pbx) : "") + box("EPABX cards", table(["Slot", "Card", "Card type", "Ports / channels", "Connected to", "Status light", "Line cable", "Remarks", ""], cards.map(c0 => `<tr><td class="m">${c(c0.slot)}</td><td>${c(c0.card)}</td><td>${c(c0.type)}</td><td>${c(c0.ports)}</td><td>${c(c0.use)}</td><td>${c0.light ? `<span class="pill ${c0.light === "Green" ? "ok" : c0.light === "Red" ? "warn" : ""}">${esc(c0.light)}</span>` : "–"}</td><td>${c(c0.line)}</td><td>${c(c0.remarks)}</td><td class="ed">${edit("pbxcard", c0.id)}</td></tr>`), "No card is added yet."), `<button type="button" class="btn small" data-add="pbxcard">Add card</button>`) +
        box("Extension numbers", table(["Extension", "Name", "Phone type", "EPABX slot", "EPABX port", "Location", "Remarks", ""], exts.map(x => `<tr><td class="m">${x.ext ? esc(x.ext) : '<span class="missing">Not filled</span>'}</td><td>${c(x.name)}</td><td>${c(x.set)}</td><td>${c(x.slot)}</td><td>${c(x.port)}</td><td>${c(x.loc)}</td><td>${c(x.remarks)}</td><td class="ed">${edit("ext", x.id)}</td></tr>`), "No extension is added yet."), `<button type="button" class="btn small" data-add="ext">Add extension</button>`);
    },
    ups() {
      const all = Net.list(db, "ups").sort((a, b) => Net.nat(a.name, b.name)), add = `<button type="button" class="btn small" data-add="ups">Add UPS</button>`;
      return (all.length ? "" : box("UPS", "No UPS is added yet.", add)) + all.map((u, i) => box(esc(u.name), facts({"Brand": u.brand, "Capacity": u.cap, "Model": u.model, "Serial number": u.serial, "Location": u.loc, "Backup time": u.backup, ...(u.remarks ? {"Remarks": u.remarks} : {})}) + strip("ups", u.id) + upsDraw(u) + `<p class="legend"><span>Dashed: not recorded yet. Click the UPS to fill it in.</span></p>`, `<div class="bt">${i ? "" : add}<button type="button" class="btn ghost small" data-edit="ups" data-id="${esc(u.id)}">Edit UPS</button></div>`) +
        box("Batteries", facts({"Brand": u.batbrand, "Size": u.batsize, "Number of batteries": u.batno, "Installed on": u.batdate})) +
        amcBox(u)).join("");
    },
    uplinks() {
      const ups = Net.list(db, "uplink").sort((a, b) => Net.nat(Net.swName(db, a.sw) + a.swport, Net.swName(db, b.sw) + b.swport)), T = Net.topo(db);
      return box("Uplink diagram", topoDraw(T) + `<p class="legend"><span>The numbers on a line are the ports at both ends.</span><span>Dashed: uplink not recorded yet. Click a line or box to open it.</span></p>`) +
        box("Uplinks", table(["Switch", "Switch port", "Connected to", "Port on other side", "Cable type", "Speed", "VLANs carried", "Status", "Remarks", ""], ups.map(u => `<tr><td>${go("sw", u.sw, Net.swName(db, u.sw))}</td><td>${c(u.swport)}</td><td>${c(Net.swName(db, u.to))}</td><td>${c(u.toport)}</td><td>${c(u.media)}</td><td>${c(u.speed)}</td><td>${c(u.vlans)}</td><td>${pill(u.status)}</td><td>${c(u.remarks)}</td><td class="ed">${edit("uplink", u.id)}</td></tr>`), "No uplink is added yet."), `<button type="button" class="btn small" data-add="uplink">Add uplink</button>`);
    },
    check() {
      const ck = Net.checks(db), W = {bad: ["Problem", "bad"], warn: ["Repeat", "warn"], ask: ["Question", ""], info: ["Note", ""]};
      return box("To check", ck.length ? `<ul class="ck">${["bad", "warn", "ask", "info"].flatMap(l => ck.filter(x => x.level === l)).map(x => `<li><span class="pill ${W[x.level][1]}">${W[x.level][0]}</span><p>${esc(x.text)}</p>${x.id ? edit(x.kind, x.id, "Open") : ""}</li>`).join("")}</ul>` : "Nothing to check.");
    }
  };

  function tiles() {
    const ip = Net.list(db, "ip"), pp = Net.list(db, "pport"), n = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    return `<div class="tiles">${n(ip.filter(d => d.status === "Active" && d.name).length, "Devices with an IP")}${n(Net.list(db, "switch").length, "Switches")}${n(Net.panelNos(db).length, "Patch panels")}${n(`${pp.filter(p => !Net.unused(p)).length}/${Net.panelNos(db).reduce((a, x) => a + Net.panelSize(db, x), 0)}`, "Panel ports used")}${n(ip.filter(d => d.type === "WiFi" && d.name).length, "WiFi access points")}${n(ip.filter(d => d.type === "CCTV").length, "CCTV cameras")}${n(Net.list(db, "line").length, "Internet lines")}</div>`;
  }
  function render() {
    if (!db) return; const todo = Net.checks(db).filter(x => x.level !== "info").length, t = TABS.find(x => x[0] === tab);
    $("main").innerHTML = `<div class="ph"><div><h1>Delhi Office Network</h1><p>Every device, cable and port in one place.${DEMO ? " Test mode: changes are not saved." : ""}</p></div></div>${tiles()}
      <div class="tabs" role="tablist">${TABS.map(([id, n]) => `<button type="button" role="tab" id="t-${id}" data-tab="${id}" aria-selected="${id === tab}" aria-controls="panel" tabindex="${id === tab ? 0 : -1}">${n}${id === "check" && todo ? `<span class="n">${todo}</span>` : ""}</button>`).join("")}</div>
      <div class="sec" id="panel" role="tabpanel" aria-labelledby="t-${tab}"><h2>${t[2]}</h2>${view[tab]()}</div>`;
    const dia = document.querySelector(".dia"); if (dia) dia.scrollLeft = ["wifi", "panels", "cctv", "epabx", "ups"].includes(tab) ? 0 : (dia.scrollWidth - dia.clientWidth) / 2;
    hydrate();
  }
  const show = id => { tab = id; try { history.replaceState(null, "", "#" + id); } catch {} render(); };

  /* ---------- Forms ---------- */
  const dlg = $("dlg");
  const sheet = (title, body, foot) => { dlg.innerHTML = `<div class="dh"><h2 id="dlgT">${esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">✕</button></div><div class="db">${body}</div>${foot ? `<div class="df">${foot}</div>` : ""}`; if (!dlg.open) dlg.showModal(); };
  function form(kind, id) {
    const S = Net.SCHEMA[kind], isNew = !id, cur = id ? db[kind][id] : null, d = {...(cur || {})};
    if (id && !cur) { const i = id.lastIndexOf("-"); if (kind === "pport") { d.panel = id.slice(0, i); d.port = id.slice(i + 1); } if (kind === "sport") { d.sw = id.slice(0, i); d.port = id.slice(i + 1); } }
    // Behind a patch panel the switch port is kept on the panel port. Show it here too, and save it there.
    const was = kind === "ip" && id ? Net.link(db).path[id] : null; if (was && was.pport) { d.sw = was.sw; d.swport = was.swport; }
    const fixed = !isNew && (kind === "pport" || kind === "sport") ? [kind === "pport" ? "panel" : "sw", "port"] : !isNew && kind === "panel" ? ["no"] : [];
    const sws = Net.list(db, "switch").sort((a, b) => Net.nat(a.name, b.name));
    const sel = (k, opts, v) => `<select name="${k}"><option value=""></option>${(v && !opts.some(o => o[0] === v) ? [...opts, [v, v]] : opts).map(([x, n]) => `<option value="${esc(x)}"${x === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select>`;
    const field = ([k, label, opts, long]) => {
      if (fixed.includes(k)) return ""; const v = Net.t(d[k]); let inp;
      if (k === "sw") inp = sel(k, sws.map(s => [s.id, s.name]), v);
      else if (k === "to") inp = sel(k, [...Net.list(db, "ip").filter(x => x.type === "Firewall").map(x => [x.name, x.name]), ...sws.map(s => [s.id, s.name])], v);
      else if (k === "vlan" || k === "native") inp = `<input type="text" name="${k}" list="vl" value="${esc(v)}">`;
      else if (k === "pport") inp = `<input type="text" name="${k}" value="${esc(Net.pportText(v))}" placeholder="Panel / port, for example 3 / 17">`;
      else if (opts) inp = sel(k, opts.map(o => [o, o]), v);
      else if (long) inp = `<textarea name="${k}" rows="2">${esc(v)}</textarea>`;
      else inp = `<input type="text" name="${k}" value="${esc(v)}"${k === "vlans" ? ' placeholder="For example 10, 20, 30"' : ""}${["port", "swport", "ports"].includes(k) ? ' inputmode="numeric"' : ""}>`;
      return `<label class="f${long ? " wide" : ""}">${label}${inp}</label>`;
    };
    const title = kind === "pport" && !isNew ? `Patch panel ${d.panel}, port ${d.port}` : kind === "sport" && !isNew ? `${Net.swName(db, d.sw)}, port ${d.port}` : kind === "uplink" && !isNew ? `Uplink: ${Net.swName(db, d.sw)} to ${Net.swName(db, d.to)}` : isNew ? `Add ${S.one}` : `Edit ${S.one}: ${kind === "pbxcard" ? "slot " + d.slot : d.name || d.ip || d.no || ""}`;
    const here = kind === "sport" ? (Net.link(db).bySport[id] || []) : [];
    sheet(title, `${here.length ? `<p class="note">Connected through the other tabs: ${esc(here.map(x => x.name + (x.pport ? ` (panel ${Net.pportText(x.pport)})` : "")).join(", "))}.</p>` : ""}${d.ask && !d.answer ? `<p class="warn">${esc(d.ask)}</p>` : ""}<form id="fm"><div class="fg">${S.fields.map(field).join("")}</div><datalist id="vl">${Net.list(db, "vlan").map(v => `<option value="${esc(v.no)}">${esc(v.name)}</option>`).join("")}</datalist></form>${cur && HASPHOTO.includes(kind) ? `<h3>Photos</h3>` + strip(kind, id) : ""}<p class="err" id="ferr" role="alert"></p>`,
      `${cur ? `<button type="button" class="btn ghost l" id="del">Delete</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn" form="fm" id="sv">Save</button>`); hydrate();
    const fail = m => { $("ferr").textContent = m; $("sv").disabled = false; };
    $("fm").onsubmit = async e => {
      e.preventDefault(); const n = {...d}; for (const [k, v] of new FormData(e.target)) { const x = v.trim(); if (x) n[k] = x; else delete n[k]; }
      if (n.pport) { const p = Net.pportId(n.pport); if (!p || !db.pport[p]) return fail("Write the panel port as panel / port, for example 3 / 17. It must exist in Patch Panels."); n.pport = p; }
      if (n.ip && kind !== "switch" && !Net.ipRange(n.ip)) return fail("This IP address is not correct.");
      if (kind === "ip" && n.ip) { const o = Net.list(db, "ip").find(x => x.id !== id && Net.t(x.ip) === n.ip); if (o) return fail(`${n.ip} is already used by ${o.name || "another entry"}.`); }
      if (kind === "uplink") { if (!n.sw || !n.to) return fail("Choose the switch and what it is connected to."); if (n.sw === n.to) return fail("A switch cannot have an uplink to itself."); const o = db.switch[n.to]; if (o && n.toport && (!/^\d+$/.test(n.toport) || +n.toport < 1 || +n.toport > (parseInt(o.ports) || 999))) return fail(`${o.name} does not have that port number.`); }
      if (n.swport && !n.sw) return fail("Choose the switch for this switch port.");
      if (n.sw && n.swport && (!/^\d+$/.test(n.swport) || +n.swport < 1 || +n.swport > (parseInt((db.switch[n.sw] || {}).ports) || 999))) return fail("This switch does not have that port number.");
      if (kind === "ext" && n.ext) { if (!/^[\d*#]+$/.test(n.ext)) return fail("The extension must be a number."); const o = Net.list(db, "ext").find(x => x.id !== id && Net.t(x.ext) === n.ext); if (o) return fail(`Extension ${n.ext} is already given to ${o.name || "another entry"}.`); }
      if (kind === "pbxcard" && !isNew && Net.slug(n.slot) !== id) return fail("The slot cannot be changed. Delete this card and add it in the new slot.");
      for (const k of ["port", "ports", "batno"]) if (n[k] && !/^\d+/.test(n[k])) return fail(k === "batno" ? "The number of batteries must be a number." : "The port number must be a number.");
      const nid = id || Net.keyOf(kind, n, db, new Set(Object.keys(db[kind])));
      if (!nid) return fail("Fill in the number or the name."); if (isNew && db[kind][nid]) return fail("This is already in the list.");
      $("sv").disabled = true; try {
        if (kind === "ip" && n.pport) {
          const p = db.pport[n.pport], moved = !was || was.pport !== n.pport, same = was && Net.t(n.sw) === was.sw && Net.t(n.swport) === was.swport;
          if (!(moved && (same || !n.sw)) && (Net.t(p.sw) !== Net.t(n.sw) || Net.t(p.swport) !== Net.t(n.swport))) { const q2 = {...p, sw: n.sw, swport: n.swport}; if (!n.sw) { delete q2.sw; delete q2.swport; } await save("pport", n.pport, q2); }
          delete n.sw; delete n.swport;
        }
        await save(kind, nid, n); dlg.close(); render(); toast(DEMO ? "Changed in test mode only" : "Saved"); } catch (x) { fail(x.message); }
    };
    if ($("del")) $("del").onclick = async e => {
      const b = e.target; if (!b.dataset.sure) {
        const used = kind === "switch" ? [...Net.list(db, "pport"), ...Net.list(db, "ip"), ...Net.list(db, "uplink")].filter(x => x.sw === id || x.to === id).length : kind === "panel" ? Net.list(db, "pport").filter(p => Net.t(p.panel) === Net.t(d.no) && !Net.unused(p)).length : kind === "pport" ? Net.list(db, "ip").filter(x => x.pport === id).length : 0;
        if (used) return fail(`This is still used by ${used} other ${used > 1 ? "entries" : "entry"}. Change those first.`);
        b.dataset.sure = 1; b.textContent = "Press again to delete"; return;
      }
      try { const ph = HASPHOTO.includes(kind) ? Net.photosOf(db, kind, id).filter(p => p.of === kind + "|" + id) : []; await save(kind, id, cur, true); for (const p of ph) await dropPhoto(p.id); dlg.close(); render(); toast("Deleted"); } catch (x) { fail(x.message); }
    };
  }
  function nodeInfo(nid) {
    const n = Net.graph(db).nodes.find(x => x.id === nid); if (!n) return;
    if (n.kind === "switch") { openSw = n.ref; return show("switches"); } if (n.kind === "panel") { openPanel = n.ref; return show("panels"); }
    if (n.kind === "line") return n.ref ? form("line", n.ref) : show("net"); if (n.kind === "firewall") return form("ip", n.ref);
    const g = Net.inGroup(db, n.ref), L = Net.link(db);
    sheet(n.title, (g.devices.length ? `<h3>Devices</h3>` + table(["Device", "IP address", "Panel port", "Switch port"], g.devices.sort(byIp).map(d => `<tr><td>${link("ip", d.id, d.name)}</td><td class="m">${c(d.ip)}</td><td>${c(Net.pportText(d.pport))}</td><td>${swPort(L.path[d.id].sw, L.path[d.id].swport)}</td></tr>`)) : "") + (g.cables.length ? `<h3>Cables</h3>` + table(["Panel port", "Cable", "Side", "Location"], g.cables.sort((a, b) => Net.nat(a.id, b.id)).map(p => `<tr><td>${link("pport", p.id, Net.pportText(p.id))}</td><td>${c(p.cable)}</td><td>${c(p.side)}</td><td>${c(p.loc || p.oldloc)}</td></tr>`)) : ""));
  }

  /* ---------- Excel and print ---------- */
  async function exportXl() {
    if (!window.XLSX) await load(XL); const wb = XLSX.utils.book_new();
    for (const s of Net.toSheets(db)) { const ws = XLSX.utils.aoa_to_sheet(s.rows); ws["!cols"] = s.rows[0].map((h, i) => ({wch: Math.min(42, Math.max(h.length + 2, ...s.rows.slice(1).map(r => String(r[i] || "").length + 1)))})); ws["!autofilter"] = {ref: ws["!ref"]}; XLSX.utils.book_append_sheet(wb, ws, s.name); }
    const d = new Date(), p = n => String(n).padStart(2, "0"); XLSX.writeFile(wb, `Delhi-Office-Network-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.xlsx`);
  }
  async function importXl(file) {
    if (!window.XLSX) await load(XL); let wb; try { wb = XLSX.read(await file.arrayBuffer()); } catch { throw new Error("This file could not be read. Choose an Excel file."); }
    const r = Net.importSheets(db, wb.SheetNames.map(name => ({name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], {header: 1, raw: false, defval: ""})}))), add = r.changes.filter(x => x.isNew).length;
    const per = Object.keys(Net.SCHEMA).map(k => [Net.SCHEMA[k].sheet, r.changes.filter(x => x.kind === k)]).filter(x => x[1].length);
    sheet("Import Excel", r.changes.length ? `<p><b>${add}</b> new and <b>${r.changes.length - add}</b> changed entries in ${esc(file.name)}. Blank cells do not erase anything.</p>${table(["List", "New", "Changed"], per.map(([n, l]) => `<tr><td>${n}</td><td>${l.filter(x => x.isNew).length}</td><td>${l.filter(x => !x.isNew).length}</td></tr>`))}${r.skipped.length ? `<h3>Not imported</h3><ul>${r.skipped.slice(0, 20).map(s => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}<p class="err" id="ferr" role="alert"></p>` : `<p>Nothing to import: this file matches what is already saved.</p>${r.skipped.map(s => `<p>${esc(s)}</p>`).join("")}`, r.changes.length ? `<button type="button" class="btn ghost" data-close>Cancel</button><button type="button" class="btn" id="doimp">Import ${r.changes.length} entries</button>` : "");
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
    if (all) { const keep = [q, fType, fStatus]; q = fType = fStatus = ""; $("main").innerHTML = tiles() + TABS.map(([id, , h]) => `<div class="sec"><h2>${h}</h2>${view[id](true)}</div>`).join(""); [q, fType, fStatus] = keep; }
    addEventListener("afterprint", () => render(), {once: true}); hydrate().finally(() => setTimeout(() => print(), 60));
  }

  /* ---------- Events ---------- */
  const guard = (b, fn) => async () => { b.disabled = true; try { await fn(); } catch (x) { toast(x.message); } b.disabled = false; };
  $("refresh").onclick = guard($("refresh"), async () => { await reload(); render(); toast("Showing the newest data"); });
  $("export").onclick = guard($("export"), exportXl);
  $("import").onclick = () => $("file").click();
  $("file").onchange = async e => { const f = e.target.files[0]; e.target.value = ""; if (f) try { await importXl(f); } catch (x) { toast(x.message); } };
  $("print").onclick = () => { const t = TABS.find(x => x[0] === tab); sheet("Print or save as PDF", `<p>The full document has the diagram, IP list, every switch, uplink and panel, WiFi, internet and open checks.</p>`, `<button type="button" class="btn ghost" id="p1">Only ${esc(t[1])}</button><button type="button" class="btn" id="p2">Full document</button>`); $("p1").onclick = () => printDoc(false); $("p2").onclick = () => printDoc(true); };
  $("out").onclick = async () => { if (!DEMO) await sb.auth.signOut({scope: "local"}).catch(() => {}); showLogin(); };
  dlg.addEventListener("click", e => { if (e.target === dlg && !$("fm")) dlg.close(); });
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-close],[data-tab],[data-edit],[data-add],[data-go],[data-panel],[data-graph],[data-node]"); if (!b) return; const s = b.dataset;
    if ("close" in s) dlg.close(); else if (s.tab) { show(s.tab); $("t-" + s.tab).focus(); } else if (s.edit) form(s.edit, s.id); else if (s.add) form(s.add, ""); else if (s.panel) { openPanel = s.panel; render(); }
    else if (s.graph) { if (!graphOpen.delete(s.graph)) graphOpen.add(s.graph); render(); document.querySelector("[data-graph]").focus({preventScroll: true}); }
    else if (s.node) nodeInfo(s.node); else if (s.go) { if (dlg.open) dlg.close(); if (s.go === "sw") { openSw = s.id; show("switches"); } else { openPanel = s.id.slice(0, s.id.lastIndexOf("-")); show("panels"); form("pport", s.id); } }
  });
  document.addEventListener("keydown", e => {
    const n = e.target.closest && e.target.closest(".dia .nd[role=button]"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); n.dispatchEvent(new MouseEvent("click", {bubbles: true})); }
    if (e.target.matches && e.target.matches("[role=tab]") && /^Arrow(Left|Right)$/.test(e.key)) { const i = TABS.findIndex(x => x[0] === tab), x = TABS[(i + (e.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length][0]; show(x); $("t-" + x).focus(); }
  });
  const trace = id => document.querySelectorAll(".dia path").forEach(p => { const on = id && (p.dataset.a === id || p.dataset.b === id); p.classList.toggle("hot", !!on); p.classList.toggle("dim", !!id && !on); });
  document.addEventListener("mouseover", e => { if (tab === "diagram" && db) { const n = e.target.closest("[data-node]"); trace(n ? n.dataset.node : ""); } });
  const wireOf = e => { if (tab !== "panels" || !e.target.closest) return; const n = e.target.closest("[data-w]"), id = n ? n.dataset.w : ""; document.querySelectorAll(".pan [data-w]").forEach(x => { x.classList.toggle("hot", !!id && x.dataset.w === id); x.classList.toggle("dim", !!id && x.dataset.w !== id); }); };
  document.addEventListener("mouseover", wireOf); document.addEventListener("focusin", wireOf);
  document.addEventListener("focusin", e => { if (tab === "diagram" && db) { const n = e.target.closest("[data-node]"); trace(n ? n.dataset.node : ""); } });
  document.addEventListener("input", e => { if (e.target.id !== "q") return; q = e.target.value; const at = e.target.selectionStart; render(); const i = $("q"); i.focus(); i.setSelectionRange(at, at); });
  document.addEventListener("change", e => { if (e.target.id === "ft") fType = e.target.value; else if (e.target.id === "fs") fStatus = e.target.value; else return; render(); });

  const first = location.hash.slice(1); if (TABS.some(x => x[0] === first)) tab = first;
  if (DEMO) reload().then(() => { $("acts").hidden = false; render(); });
  else { $("main").innerHTML = `<p class="note" style="margin-top:28px">Opening…</p>`; enter().catch(x => showLogin(x.message)); }
})();
