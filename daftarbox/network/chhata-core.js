/* Chhata plant network: fields, checks, fibre ring order and Excel rows. Shares small helpers with core.js.
   No page code and no real data here, so Node can test it. A record is {kind, id, data}. */
"use strict";
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(require("./core.js")); else root.Plant = make(root.Net); })(typeof self !== "undefined" ? self : this, Net => {
  const {t, nat, slug, list, ipRange, isPrivate} = Net, squash = v => t(v).toUpperCase().replace(/[\s_:.-]/g, "");
  const STATUS = ["Planned", "Ordered", "Received", "Installed", "Tested", "Not needed"], TYPES = ["CCTV", "ANPR camera", "WiFi", "LAN point", "Access control", "Attendance", "Printer", "Other"], LIMIT = 90;
  const ASK = [["ask", "Please check", null, 1], ["answer", "Your answer", null, 1]], REM = ["remarks", "Remarks", null, 1];
  // [key, label, options list, "long"]. The label is also the Excel heading. "cab" always holds the cabinet number.
  const SCHEMA = {
    po: {sheet: "PO", one: "purchase order", key: "no", fields: [["no", "PO number"], ["date", "PO date"], ["vendor", "Vendor"], ["contact", "Vendor contact"], ["phone", "Phone number"], ["email", "Email"], ["site", "Site contact"], ["due", "Completion date"], ["warranty", "Warranty"], ["pack", "Vendor document"], REM, ...ASK]},
    order: {sheet: "PO Items", one: "PO item", key: "sno", fields: [["sno", "S.No."], ["section", "Section"], ["item", "Item"], ["make", "Make"], ["model", "Model"], ["unit", "Unit"], ["qty", "PO quantity"], ["phase1", "Phase 1"], ["phase2", "Phase 2"], ["approval", "Material approval", ["Data sheet received", "Sample received", "Approved", "Rejected"]], ["got", "Received quantity"], ["done", "Installed quantity"], ["counts", "Compare with", ["Rack", "Switch", "Patch panel", "LIU", "Firewall", "NVR", "IP-PBX", "CCTV", "ANPR camera", "WiFi"]], REM, ...ASK]},
    cabinet: {sheet: "Cabinets", one: "cabinet", key: "no", fields: [["no", "Cabinet No."], ["loc", "Location"], ["area", "Area", ["Plant", "Admin GF", "Admin FF"]], ["rack", "Rack size"], ["old", "Old number in drawing"], ["power", "Power"], ["earth", "Earthing"], ["survey", "Survey", ["Not signed", "Signed"]], ["status", "Status", STATUS], REM, ...ASK]},
    switch: {sheet: "Switches", one: "switch", key: "name", fields: [["name", "Switch name"], ["cab", "Cabinet No."], ["brand", "Brand"], ["model", "Model"], ["serial", "Serial number"], ["ports", "No. of ports"], ["ip", "Management IP"], ["mac", "MAC address"], ["vlan", "VLAN"], ["status", "Status", STATUS], REM]},
    panel: {sheet: "Patch Panels", one: "patch panel", key: "no", fields: [["no", "Panel No."], ["cab", "Cabinet No."], ["ports", "No. of ports"], ["brand", "Brand"], ["status", "Status", STATUS], REM]},
    equip: {sheet: "Equipment", one: "equipment", key: "name", fields: [["name", "Name"], ["type", "Type", ["Firewall", "NVR", "IP-PBX", "LIU", "UPS", "Server", "Router", "Other"]], ["cab", "Cabinet No."], ["brand", "Brand"], ["model", "Model"], ["ports", "No. of ports"], ["serial", "Serial number"], ["ip", "IP address"], ["mac", "MAC address"], ["vlan", "VLAN"], ["status", "Status", STATUS], REM]},
    point: {sheet: "Points", one: "point", key: "tag", fields: [["tag", "Point"], ["type", "Type", TYPES], ["area", "Area", ["Plant", "Admin GF", "Admin FF"]], ["loc", "Location"], ["cab", "Cabinet No."], ["panel", "Patch panel"], ["pport", "Panel port"], ["sw", "Switch name"], ["swport", "Switch port"], ["cable", "Cable number"], ["len", "Cable length (m)"], ["brand", "Brand"], ["model", "Model"], ["serial", "Serial number"], ["ip", "IP address"], ["mac", "MAC address"], ["vlan", "VLAN"], ["status", "Status", STATUS], REM, ...ASK]},
    fibre: {sheet: "Fibre", one: "fibre leg", fields: [["from", "From"], ["to", "To"], ["label", "Cable label"], ["len", "Length (m)"], ["media", "Cable type"], ["cores", "Core use"], ["loss", "Test result"], ["status", "Status", STATUS], REM]},
    ready: {sheet: "Site Readiness", one: "readiness item", key: "sno", fields: [["sno", "S.No."], ["item", "Item"], ["who", "Who"], ["due", "Needed by"], ["status", "Status", ["Ready", "Not ready"]], ["on", "Checked on"], REM]},
    vlan: {sheet: "VLANs", one: "VLAN", key: "no", fields: [["no", "VLAN ID"], ["name", "VLAN name"], ["subnet", "Subnet"], ["gateway", "Gateway"], ["ssid", "WiFi name (SSID)"], ["access", "Access", null, 1], REM]},
    line: {sheet: "Internet", one: "internet line", key: "name", fields: [["name", "Line / provider"], ["type", "Type", ["Leased line", "Fibre", "AirFiber", "4G / 5G", "Other"]], ["speed", "Speed"], ["pubip", "Public IP"], ["wan", "Firewall port"], ["support", "Support number"], ["status", "Status", STATUS], REM]}
  };
  const KINDS = Object.keys(SCHEMA), off = x => x.status === "Not needed", live = (db, k) => list(db, k).filter(x => !off(x));
  const findCab = (db, v) => { const f = list(db, "cabinet").find(c => squash(c.no) === squash(v)); return f ? f.no : ""; };
  const inCab = (db, no) => ({switches: live(db, "switch").filter(x => x.cab === no), panels: live(db, "panel").filter(x => x.cab === no), equip: live(db, "equip").filter(x => x.cab === no), points: live(db, "point").filter(x => x.cab === no).sort((a, b) => nat(a.tag, b.tag))});
  // The switch that stands with a patch panel: first panel with the first switch of the cabinet, and so on. Port numbers are the same on both.
  const pairOf = (db, no) => { const by = (k, f) => live(db, k).sort((a, b) => nat(a[f], b[f])), p = by("panel", "no").find(x => x.no === no); if (!p || !p.cab) return ""; const s = by("switch", "name").filter(x => x.cab === p.cab)[by("panel", "no").filter(x => x.cab === p.cab).findIndex(x => x.no === no)]; return s ? s.name : ""; };
  // A new panel port moves the switch port with it, unless someone wired the switch port differently.
  function follow(db, old, now) {
    if (t(old.panel) === t(now.panel) && t(old.pport) === t(now.pport)) return now;
    if (old.sw && !(old.sw === pairOf(db, old.panel) && +old.swport === +old.pport)) return now;
    const n = {...now}, s = n.panel && n.pport ? pairOf(db, n.panel) : ""; if (s) { n.sw = s; n.swport = n.pport; } else { delete n.sw; delete n.swport; } return n;
  }
  const poe = s => Math.min(24, +s.ports || 24); // copper ports for devices; the rest are uplinks

  /* Cabinets in the order the fibre passes them, starting at the core, and the leg between each pair.
     closed = the fibre comes back to the start. Cabinets with no fibre are in "alone". */
  function ring(db) {
    const legs = live(db, "fibre").filter(f => findCab(db, f.from) && findCab(db, f.to) && f.from !== f.to), cabs = live(db, "cabinet").sort((a, b) => nat(a.no, b.no));
    const fw = list(db, "equip").find(e => e.type === "Firewall" && e.cab), core = (fw && findCab(db, fw.cab)) || (cabs[0] || {}).no || "";
    const order = core ? [core] : [], path = [], used = new Set(); let at = core, closed = null;
    while (at) { const l = legs.find(x => !used.has(x.id) && x.from === at) || legs.find(x => !used.has(x.id) && x.to === at); if (!l) break; used.add(l.id); const n = l.from === at ? l.to : l.from; if (n === core) { closed = l; break; } if (order.includes(n)) { used.delete(l.id); break; } order.push(n); path.push(l); at = n; }
    return {core, order, path, closed, extra: legs.filter(l => !used.has(l.id)), alone: cabs.map(c => c.no).filter(n => !order.includes(n)), total: legs.reduce((a, l) => a + (+l.len || 0), 0)};
  }

  /* The fibre legs on the LIU of a cabinet. Ports 1-6 take the cable from the cabinet before it, 7-12 the one to the next. */
  function liuLegs(db, no) { const r = ring(db), i = r.order.indexOf(no); return i < 0 || r.order.length < 2 ? {before: null, next: null} : {before: i ? r.path[i - 1] : r.closed, next: r.path[i] || r.closed}; }

  function countOf(db, what) { return what === "Rack" ? live(db, "cabinet").length : what === "Switch" ? live(db, "switch").length : what === "Patch panel" ? live(db, "panel").length : ["Firewall", "NVR", "IP-PBX", "LIU"].includes(what) ? live(db, "equip").filter(e => e.type === what).length : live(db, "point").filter(p => p.type === what).length; }
  /* PO quantity against what is on the page */
  function compare(db) {
    const g = {}; for (const o of list(db, "order")) if (o.counts) g[o.counts] = (g[o.counts] || 0) + (+o.qty || 0);
    for (const p of live(db, "point")) if (["Access control", "Attendance"].includes(p.type) && !(p.type in g)) g[p.type] = 0;
    return Object.entries(g).map(([what, po]) => ({what, po, page: countOf(db, what)}));
  }

  function checks(db) {
    const out = [], add = (level, kind, id, text) => out.push({level, kind, id, text}), pts = live(db, "point").sort((a, b) => nat(a.tag, b.tag));
    const dup = (rows, key) => { const g = {}; for (const r of rows) { const k = key(r); if (k) (g[k] = g[k] || []).push(r); } return Object.values(g).filter(x => x.length > 1); };
    const name = x => x.tag || x.name || x.no || x.ip;
    for (const p of pts) if (+p.len > LIMIT) add("bad", "point", p.id, `${p.tag}: the cable is ${p.len} m. The limit for Cat6 is ${LIMIT} m.`);
    for (const g of dup(pts, p => p.panel && p.pport ? squash(p.panel) + "/" + +p.pport : "")) add("bad", "point", g[1].id, `${g[0].panel} port ${g[0].pport} is used ${g.length} times: ${g.map(name).join(", ")}.`);
    for (const g of dup(pts, p => p.sw && p.swport ? squash(p.sw) + "/" + +p.swport : "")) add("bad", "point", g[1].id, `${g[0].sw} port ${g[0].swport} is used ${g.length} times: ${g.map(name).join(", ")}.`);
    const dev = ["switch", "equip", "point"].flatMap(k => live(db, k).map(x => ({...x, kind: k})));
    for (const d of dev) if (t(d.ip) && !ipRange(d.ip)) add("bad", d.kind, d.id, `${name(d)}: "${d.ip}" is not a correct IP address.`);
    for (const g of dup(dev, d => ipRange(d.ip) ? String(ipRange(d.ip)) : "")) add("bad", g[1].kind, g[1].id, `${g[0].ip} is used ${g.length} times: ${g.map(name).join(", ")}.`);
    for (const g of dup(dev, d => squash(d.mac))) add("bad", g[1].kind, g[1].id, `Same MAC address on ${g.map(name).join(" and ")}.`);
    for (const d of dev) if (ipRange(d.ip) && !isPrivate(d.ip)) add("warn", d.kind, d.id, `${name(d)}: ${d.ip} is not a private address. Use 10.x, 172.16 to 172.31 or 192.168.x.`);
    for (const c of live(db, "cabinet").sort((a, b) => nat(a.no, b.no))) { const x = inCab(db, c.no), cap = x.switches.reduce((a, s) => a + poe(s), 0), n = x.points.length; if (n > cap) add("bad", "cabinet", c.id, `${c.no}: ${n} points but only ${cap} switch ports.`); else if (n && n === cap) add("warn", "cabinet", c.id, `${c.no}: all ${cap} switch ports are used, so there is no spare port.`); }
    for (const c of compare(db)) if (c.po !== c.page && !["Access control", "Attendance"].includes(c.what)) add("warn", "order", (list(db, "order").find(o => o.counts === c.what && +o.qty) || list(db, "order").find(o => o.counts === c.what) || {}).id || "", `${c.what}: the PO has ${c.po}, this page has ${c.page}.`);
      else if (!c.po && c.page) add("warn", "point", "", `${c.what}: ${c.page} on this page, but none in the PO.`);
    for (const o of list(db, "order")) if (o.approval === "Rejected") add("bad", "order", o.id, `PO item ${o.sno} (${o.item}) was rejected.`);
    const no = pts.filter(p => !p.cab); if (no.length) add("ask", "point", no[0].id, `${no.length} points have no cabinet: ${no.slice(0, 6).map(name).join(", ")}${no.length > 6 ? " and more" : ""}.`);
    for (const s of live(db, "switch")) if (!s.cab) add("ask", "switch", s.id, `${s.name}: which cabinet is this switch for?`);
    const r = ring(db); if (list(db, "fibre").length && !r.closed) add("bad", "fibre", "", "The fibre does not come back to the server room, so it is not a ring."); for (const n of r.alone) add("warn", "cabinet", (list(db, "cabinet").find(c => c.no === n) || {}).id, `${n} is not on the fibre ring.`);
    for (const x of list(db, "ready")) if (x.status === "Not ready") add("bad", "ready", x.id, `Site not ready: ${x.item}${x.remarks ? ` (${x.remarks})` : ""}.`);
    for (const k of ["po", "cabinet", "order", "point"]) for (const x of list(db, k).sort((a, b) => nat(a.id, b.id))) if (t(x.ask) && !t(x.answer)) add("ask", k, x.id, `${k === "order" ? `PO item ${x.sno}, ${x.item}` : name(x)}: ${x.ask}`);
    return out;
  }

  /* ---------- Excel ---------- */
  const keyVal = (kind, d) => kind === "fibre" ? (t(d.from) && t(d.to) ? `${d.from}-${d.to}` : "") : t(d[SCHEMA[kind].key]);
  const idFor = (db, kind, d) => { const k = keyVal(kind, d); if (!k) return ""; const f = list(db, kind).find(x => squash(keyVal(kind, x)) === squash(k)); return f ? f.id : ["order", "ready"].includes(kind) && /^\d$/.test(k) ? "0" + k : slug(k); };
  const toSheets = db => KINDS.map(k => ({name: SCHEMA[k].sheet, rows: [SCHEMA[k].fields.map(f => f[1]), ...list(db, k).sort((a, b) => nat(keyVal(k, a), keyVal(k, b))).map(d => SCHEMA[k].fields.map(f => t(d[f[0]])))]}));
  /* sheets: [{name, rows:[[...]]}]. Gives {db, changes:[{kind,id,data,isNew}], skipped}. Blank cells never erase. */
  function importSheets(db0, sheets) {
    const db = JSON.parse(JSON.stringify(db0)), hit = {}, skipped = [], at = s => KINDS.findIndex(k => SCHEMA[k].sheet.toLowerCase() === t(s.name).toLowerCase());
    for (const sh of [...sheets].sort((a, b) => at(a) - at(b))) {
      const kind = KINDS[at(sh)]; if (!kind) { skipped.push(`Sheet "${sh.name}" is not used.`); continue; }
      const F = SCHEMA[kind].fields, map = (sh.rows[0] || []).map(h => (F.find(f => f[1].toLowerCase() === t(h).toLowerCase()) || [])[0]);
      sh.rows.slice(1).forEach((r, i) => {
        const d = {}; map.forEach((k, j) => { const v = t(r[j]).slice(0, 500); if (k && v) d[k] = v; }); if (!Object.keys(d).length) return;
        const where = `${sh.name} row ${i + 2}`, id = idFor(db, kind, d); if (!id) return skipped.push(`${where}: the number or name is missing.`);
        for (const k of ["cab", "from", "to"]) if (d[k]) { const c = findCab(db, d[k]); if (c) d[k] = c; else if (kind === "fibre") return skipped.push(`${where}: cabinet "${d[k]}" is not in the Cabinets sheet.`); else { skipped.push(`${where}: cabinet "${d[k]}" is not in the Cabinets sheet.`); delete d[k]; } }
        db[kind] = db[kind] || {}; const old = db[kind][id], next = {...(old || {})}; let ch = !old; for (const [k, v] of Object.entries(d)) if (t(next[k]) !== v) { next[k] = v; ch = true; }
        if (ch) { db[kind][id] = next; hit[kind + "\u0000" + id] = 1; }
      });
    }
    return {db, skipped, changes: Object.keys(hit).map(k => { const [kind, id] = k.split("\u0000"); return {kind, id, data: db[kind][id], isNew: !(db0[kind] && db0[kind][id])}; })};
  }
  /* What anyone may see without signing in: no people, phone numbers, addresses, serial numbers or open questions. */
  const PRIVATE = ["contact", "phone", "email", "site", "serial", "ip", "mac", "vlan", "ask", "answer", "remarks", "approval", "pack", "due", "pubip", "wan", "support"], HIDE = ["ready", "vlan"];
  function publicCopy(db) { return Object.fromEntries(KINDS.map(k => [k, HIDE.includes(k) ? {} : Object.fromEntries(Object.entries(db[k] || {}).map(([id, d]) => [id, Object.fromEntries(Object.entries(d).filter(([f]) => !PRIVATE.includes(f)))]))])); }
  return {pairOf, follow, SCHEMA, KINDS, publicCopy, liuLegs, TYPES, STATUS, LIMIT, live, inCab, poe, ring, compare, checks, idFor, toSheets, importSheets, findCab};
});
