/* Office network documentation: fields, links between records, checks, Excel rows and the diagram's graph.
   No page code here, so Node can test it. A record is {kind, id, data}. */
"use strict";
(function (root, make) { if (typeof module === "object" && module.exports) module.exports = make(); else root.Net = make(); })(typeof self !== "undefined" ? self : this, () => {
  // [key, label, options list, "long"]. The label is also the Excel heading.
  const TYPES = ["Firewall", "Switch", "WiFi", "WiFi controller", "CCTV", "NVR", "Server", "NAS", "Computer", "Printer", "Access control", "Attendance", "TV", "IP phone", "AV", "Mobile", "DHCP range", "SSL VPN reserve", "Other"];
  const CABLES = ["Data", "WiFi", "CCTV", "Access lock", "TV / AV", "Video conference", "Attendance", "Voice", "Other"];
  const SCHEMA = {
    pport: {sheet: "Patch Panels", one: "patch panel port", fields: [["panel", "Panel No."], ["port", "Port No."], ["cable", "Cable / Wire No."], ["side", "Office side", ["O1", "O2", "O1 (confirm)", "O2 (confirm)", "Confirm"]], ["loc", "Location"], ["device", "Connected device name"], ["type", "Type", CABLES], ["status", "Status", ["Wired", "Vacant seat", "Untraced", "Location missing", "Not used / no wire"]], ["sw", "Switch name"], ["swport", "Switch port"], ["note", "Handwritten note"], ["oldloc", "Location in old cable list"], ["ask", "Please check", null, 1], ["answer", "Your answer", null, 1]]},
    switch: {sheet: "Switches", one: "switch", fields: [["name", "Switch name"], ["brand", "Brand"], ["model", "Model"], ["serial", "Serial number"], ["layer", "Type (L2/L3)", ["L2", "L3"]], ["ports", "No. of ports"], ["ip", "Management IP"], ["loc", "Location / rack"], ["remarks", "Remarks", null, 1]]},
    uplink: {sheet: "Uplinks", one: "uplink", fields: [["sw", "Switch name"], ["swport", "Switch port"], ["to", "Connected to"], ["toport", "Port on other side"], ["media", "Cable type", ["Cat6", "Cat6A", "Fibre single-mode", "Fibre multi-mode", "DAC", "Other"]], ["speed", "Speed", ["1G", "2.5G", "10G", "25G", "40G"]], ["vlans", "VLANs carried"], ["status", "Status", ["Main", "Backup", "Not in use"]], ["remarks", "Remarks", null, 1]]},
    sport: {sheet: "Switch Ports", one: "switch port", fields: [["sw", "Switch name"], ["port", "Port No."], ["device", "Connected device"], ["mode", "Mode (Access/Trunk)", ["Access", "Trunk"]], ["native", "Access / native VLAN"], ["vlans", "Active VLANs"], ["state", "Port state", ["Up", "Down", "Disabled"]], ["remarks", "Remarks", null, 1]]},
    ip: {sheet: "IP Address", one: "device", fields: [["ip", "IP address"], ["name", "Device name"], ["type", "Device type", TYPES], ["model", "Model"], ["serial", "Serial number"], ["mac", "MAC address"], ["status", "Status", ["Active", "Reserve", "Free"]], ["vlan", "VLAN"], ["loc", "Location"], ["pport", "Patch panel port"], ["sw", "Switch name"], ["swport", "Switch port"], ["role", "WiFi role", ["Master", "Member"]], ["ssid", "WiFi networks"], ["linkcheck", "Connection checked", ["Yes", "To confirm"]], ["remarks", "Remarks", null, 1]]},
    vlan: {sheet: "VLANs", one: "VLAN", fields: [["no", "VLAN ID"], ["name", "VLAN name"], ["subnet", "Subnet"], ["gateway", "Gateway"], ["ssid", "WiFi name (SSID)"], ["sec", "WiFi security"], ["remarks", "Remarks", null, 1]]},
    line: {sheet: "Internet", one: "internet line", fields: [["name", "Line / provider"], ["phone", "Landline number"], ["type", "Type", ["Fibre", "Leased line", "Broadband", "4G / 5G", "Other"]], ["speed", "Speed"], ["pubip", "Public IP"], ["wan", "FortiGate WAN port"], ["support", "Support number"], ["status", "Status", ["Main", "Backup", "Not in use"]], ["remarks", "Remarks", null, 1]]},
    pbx: {sheet: "EPABX", one: "EPABX", fields: [["name", "EPABX name"], ["brand", "Brand"], ["model", "Model"], ["serial", "Serial number"], ["power", "Power supply"], ["loc", "Location / rack"], ["contact", "Maintained by"], ["amc", "AMC company"], ["phone", "AMC phone number"], ["amcfrom", "AMC start"], ["amcto", "AMC end"], ["remarks", "Remarks", null, 1]]},
    pbxcard: {sheet: "EPABX Cards", one: "EPABX card", fields: [["slot", "Slot"], ["card", "Card"], ["type", "Card type", ["Digital", "Analog", "Hybrid", "PRI", "Power supply", "Main processor", "Other"]], ["ports", "Ports / channels"], ["use", "Connected to"], ["light", "Status light", ["Green", "Red", "Off"]], ["line", "Line cable", ["Connected", "Not connected"]], ["remarks", "Remarks", null, 1]]},
    ext: {sheet: "Extensions", one: "extension", fields: [["ext", "Extension"], ["name", "Name"], ["set", "Phone type", ["Digital", "Analog", "Hybrid"]], ["slot", "EPABX slot"], ["port", "EPABX port"], ["loc", "Location"], ["remarks", "Remarks", null, 1]]},
    ups: {sheet: "UPS", one: "UPS", fields: [["name", "UPS name"], ["brand", "Brand"], ["cap", "Capacity"], ["model", "Model"], ["serial", "Serial number"], ["loc", "Location"], ["batbrand", "Battery brand"], ["batsize", "Battery size"], ["batno", "Number of batteries"], ["batdate", "Battery installed on"], ["backup", "Backup time"], ["load", "Equipment on this UPS", null, 1], ["contact", "Maintained by"], ["amc", "AMC company"], ["phone", "AMC phone number"], ["amcfrom", "AMC start"], ["amcto", "AMC end"], ["remarks", "Remarks", null, 1]]},
    panel: {sheet: "Panels", one: "patch panel", fields: [["no", "Panel No."], ["ports", "No. of ports"], ["loc", "Location / rack"], ["remarks", "Remarks", null, 1]]}
  };
  // Older headings and sheets that mean the same thing.
  const ALIAS = {"location (printed)": "loc", "wire no.": "cable", "status in list": "status", "switch": "sw", "question": "ask"};
  const t = v => String(v ?? "").trim(), up = v => t(v).toUpperCase(), squash = v => up(v).replace(/[\s_-]/g, "");
  const slug = v => t(v).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "item";
  const nat = (a, b) => t(a).localeCompare(t(b), "en", {numeric: true, sensitivity: "base"});
  const list = (db, kind) => Object.entries(db[kind] || {}).map(([id, d]) => ({...d, id}));
  const byWan = (a, b) => !t(a.wan) - !t(b.wan) || nat(a.name, b.name) || nat(a.wan, b.wan); // no port filled: last
  const unused = p => /^not used/i.test(t(p.status));

  function ipNum(v) { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(t(v)); if (!m) return null; const o = m.slice(1).map(Number); return o.some(x => x > 255) ? null : o.reduce((a, b) => a * 256 + b, 0); }
  /* "10.0.0.5" or a range written "10.0.0.115-250" */
  function ipRange(v) { const s = t(v).replace(/\s/g, ""), m = /^(.+\.)(\d+)-(\d+)$/.exec(s); if (!m) { const n = ipNum(s); return n === null ? null : [n, n]; } const a = ipNum(m[1] + m[2]), b = ipNum(m[1] + m[3]); return a === null || b === null || b < a ? null : [a, b]; }
  function isPrivate(v) { const r = ipRange(v); if (!r) return null; const a = Math.floor(r[0] / 2 ** 24), b = Math.floor(r[0] / 65536) % 256; return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168); }

  /* "3 / 24", "3-24" or "P3 port 24" all mean panel 3, port 24 */
  function pportId(v) { const m = t(v).match(/\d+/g); return m && m.length === 2 ? `${+m[0]}-${+m[1]}` : ""; }
  const pportText = id => id ? id.replace("-", " / ") : "";
  const findSwitch = (db, name) => { if (!t(name)) return ""; if (db.switch && db.switch[name]) return name; const f = list(db, "switch").find(s => squash(s.name) === squash(name)); return f ? f.id : ""; };
  const swName = (db, id) => (db.switch && db.switch[id] && db.switch[id].name) || t(id);
  function panelNos(db) { const s = new Set([...list(db, "panel").map(p => t(p.no)), ...list(db, "pport").map(p => t(p.panel))]); return [...s].filter(Boolean).sort(nat); }
  function panelSize(db, no) { const p = list(db, "panel").find(x => t(x.no) === t(no)); return Math.max(+(p && p.ports) || 0, ...list(db, "pport").filter(x => t(x.panel) === t(no)).map(x => +x.port || 0)) || 24; }

  /* Follow every stored link once, so each tab shows the same connection. */
  function link(db) {
    const byPport = {}, bySport = {}, path = {}; // path: device id to its cable, panel port and switch port
    const put = (o, k, v) => (o[k] = o[k] || []).push(v);
    for (const d of list(db, "ip")) if (d.pport) put(byPport, d.pport, d);
    for (const p of list(db, "pport")) if (p.sw && p.swport) put(bySport, `${p.sw}-${+p.swport}`, {via: "panel", pport: p.id, name: (byPport[p.id] || []).map(d => d.name).join(", ") || p.device || p.loc || p.cable, cable: p.cable});
    for (const d of list(db, "ip")) if (!d.pport && d.sw && d.swport) put(bySport, `${d.sw}-${+d.swport}`, {via: "direct", ip: d.id, name: d.name || d.ip});
    for (const u of list(db, "uplink")) {
      const o = findSwitch(db, u.to);
      if (u.sw && u.swport) put(bySport, `${u.sw}-${+u.swport}`, {via: "uplink", uplink: u.id, name: `Uplink to ${swName(db, o || u.to)}${u.toport ? " port " + u.toport : ""}`});
      if (o && /^\d+$/.test(t(u.toport))) put(bySport, `${o}-${+u.toport}`, {via: "uplink", uplink: u.id, name: `Uplink from ${swName(db, u.sw)}${u.swport ? " port " + u.swport : ""}`});
    }
    for (const d of list(db, "ip")) { const p = d.pport && (db.pport || {})[d.pport]; const sw = p ? p.sw : d.pport ? "" : d.sw, port = p ? p.swport : d.pport ? "" : d.swport; path[d.id] = {pport: d.pport || "", cable: p ? p.cable : "", sw: sw || "", swport: sw ? t(port) : ""}; }
    return {byPport, bySport, path};
  }

  function checks(db) {
    const out = [], add = (level, kind, id, text) => out.push({level, kind, id, text}), L = link(db);
    const dup = (rows, key) => { const g = {}; for (const r of rows) { const k = key(r); if (k) (g[k] = g[k] || []).push(r); } return Object.values(g).filter(x => x.length > 1); };
    const ips = list(db, "ip"), ports = list(db, "pport").filter(p => !unused(p)).sort((a, b) => nat(a.id, b.id));
    const rs = ips.map(d => ({d, r: ipRange(d.ip)}));
    for (const x of rs) if (t(x.d.ip) && !x.r) add("bad", "ip", x.d.id, `"${x.d.ip}" is not a correct IP address.`);
    const ok = rs.filter(x => x.r).sort((a, b) => a.r[0] - b.r[0]); let top = null;
    for (const x of ok) { if (top && x.r[0] <= top.r[1]) add("bad", "ip", x.d.id, `${x.d.ip} (${x.d.name || "no name"}) overlaps ${top.d.ip} (${top.d.name || "no name"}).`); if (!top || x.r[1] > top.r[1]) top = x; }
    for (const g of dup(ips, d => squash(d.mac).replace(/[:.]/g, ""))) add("bad", "ip", g[1].id, `Same MAC address on ${g.map(d => d.ip || d.name).join(" and ")}.`);
    const nets = [...new Set(ok.filter(x => !isPrivate(x.d.ip)).map(x => t(x.d.ip).split(".").slice(0, 3).join(".")))];
    for (const n of nets) add("info", "ip", "", `${n}.x is not a private range. Private ranges are 10.x, 172.16 to 172.31 and 192.168.x. Some internet sites may not open from this network.`);
    const cableKey = p => { const s = squash(p.cable); if (!/\d/.test(s)) return ""; const side = /^O[12]/.test(s) ? s.slice(0, 2) : (/^O[12]/.exec(t(p.side)) || ["?"])[0]; return side + s.replace(/^O[12]/, "").replace("CAMERA", "CCTV"); };
    for (const g of dup(ports, cableKey)) add("warn", "pport", g[1].id, `Cable ${g[1].cable} is on ${g.map(p => `panel ${p.panel} port ${p.port} (${p.cable})`).join(" and ")}.`);
    for (const [k, v] of Object.entries(L.bySport)) if (v.length > 1) { const i = k.lastIndexOf("-"); add("bad", "sport", k, `${swName(db, k.slice(0, i))} port ${k.slice(i + 1)} is used ${v.length} times: ${v.map(x => x.name).join(", ")}.`); }
    for (const [k, v] of Object.entries(L.byPport)) if (v.length > 1) add("warn", "pport", k, `Panel port ${pportText(k)} has ${v.length} devices: ${v.map(d => d.name || d.ip).join(", ")}.`);
    for (const p of ports) if (t(p.ask) && !t(p.answer)) add("ask", "pport", p.id, `Panel ${p.panel} port ${p.port}${p.cable ? ` (${p.cable})` : ""}: ${p.ask}`);
    for (const x of list(db, "pbxcard")) if (x.light === "Red") add("bad", "pbxcard", x.id, `EPABX slot ${x.slot} (${x.card || "card"}) has a red light${x.line === "Not connected" ? " and no line cable" : ""}.`);
    for (const k of ["pbx", "ups"]) for (const x of list(db, k)) if (amcOver(x)) add("bad", k, x.id, `${x.name}: the recorded AMC ended on ${x.amcto}. Was it renewed?`);
    for (const g of dup(list(db, "ext"), x => t(x.ext))) add("bad", "ext", g[1].id, `Extension ${g[0].ext} is given ${g.length} times: ${g.map(x => x.name).join(", ")}.`);
    for (const x of list(db, "ext")) if (!t(x.ext)) add("ask", "ext", x.id, `${x.name}: what is the extension number?`);
    for (const u of list(db, "uplink")) { if (findSwitch(db, u.to) === u.sw) add("bad", "uplink", u.id, `${swName(db, u.sw)} has an uplink to itself.`); if (!t(u.swport) || !t(u.toport)) add("ask", "uplink", u.id, `Uplink from ${swName(db, u.sw)} to ${swName(db, u.to)}: a port number is missing.`); }
    for (const d of ips) { if (/^to confirm/i.test(t(d.linkcheck))) add("ask", "ip", d.id, `${d.name || d.ip}: is it really on panel port ${pportText(d.pport) || "?"}?`); if (d.status === "Active" && !t(d.name)) add("ask", "ip", d.id, `${d.ip} is in use but has no device name.`); }
    return out;
  }

  /* ---------- Diagram ---------- */
  const GROUP = {"WiFi": "WiFi access points", "CCTV": "CCTV cameras", "NVR": "CCTV recorder", "Server": "Servers", "NAS": "NAS storage", "Computer": "Computers", "Printer": "Printers", "Access control": "Access control", "TV": "TV and AV", "AV": "TV and AV", "Attendance": "Attendance machines", "IP phone": "IP phones", "WiFi controller": "WiFi controller", "Mobile": "Computers", "Other": "Other devices"};
  const CABLE_GROUP = {"Data": "Computers", "WiFi": "WiFi access points", "CCTV": "CCTV cameras", "Access lock": "Access control", "TV / AV": "TV and AV", "Video conference": "Video conference", "Attendance": "Attendance machines", "Voice": "IP phones", "Other": "Other devices"};
  const ORDER = ["Computers", "Printers", "WiFi access points", "WiFi controller", "CCTV cameras", "CCTV recorder", "Access control", "Attendance machines", "TV and AV", "Video conference", "Servers", "NAS storage", "IP phones", "Other devices"];
  function graph(db) {
    const nodes = [], edges = {}, L = link(db);
    const edge = (a, b, known, n = 1) => { const k = a + "|" + b, e = edges[k] = edges[k] || {a, b, n: 0, known: false}; e.n += n; e.known = e.known || known; };
    const ips = list(db, "ip"), real = ips.filter(d => t(d.name) && d.status !== "Reserve" && !["DHCP range", "SSL VPN reserve"].includes(d.type));
    const fws = ips.filter(d => d.type === "Firewall"), fw = fws.length ? "fw:" + fws[0].id : "";
    for (const l of list(db, "line").sort(byWan)) { nodes.push({id: "line:" + l.id, row: 0, kind: "line", title: l.name || "Internet line", sub: [l.speed, l.phone || l.type].filter(Boolean).join(", "), ref: l.id}); if (fw && l.status !== "Not in use") edge("line:" + l.id, fw, !!l.wan); }
    if (!list(db, "line").length) { nodes.push({id: "line:none", row: 0, kind: "line", title: "Internet lines", sub: "Not added yet", ref: "", empty: true}); if (fw) edge("line:none", fw, false); }
    for (const f of fws) nodes.push({id: "fw:" + f.id, row: 1, kind: "firewall", title: f.name, sub: f.ip, ref: f.id});
    const sws = list(db, "switch").sort((a, b) => nat(a.name, b.name));
    const core = topo(db).core;
    for (const s of sws) {
      nodes.push({id: "sw:" + s.id, row: 2, kind: "switch", title: s.name, sub: [s.id === core && "Core", s.ip, parseInt(s.ports) && `${parseInt(s.ports)} ports`].filter(Boolean).join(", "), ref: s.id});
      let found = false;
      for (const u of list(db, "uplink").filter(x => x.sw === s.id && x.status !== "Not in use")) {
        const o = findSwitch(db, u.to), f = fws.find(x => squash(x.name) === squash(u.to));
        if (o && o !== s.id) { edge("sw:" + o, "sw:" + s.id, true); found = true; } else if (f) { edge("fw:" + f.id, "sw:" + s.id, true); found = true; }
      }
      if (!found && fw) edge(fw, "sw:" + s.id, false);
    }
    const firstSw = sws.length === 1 ? "sw:" + sws[0].id : "" /* with several switches, never guess which one */, counts = {}, cab = {};
    for (const no of panelNos(db)) {
      const ps = list(db, "pport").filter(p => t(p.panel) === no), used = ps.filter(p => !unused(p));
      nodes.push({id: "pp:" + no, row: 3, kind: "panel", title: "Panel " + no, sub: `${used.length} of ${panelSize(db, no)} used`, ref: no});
      const linked = used.filter(p => p.sw && p.swport); for (const p of linked) edge("sw:" + p.sw, "pp:" + no, true);
      if (!linked.length && firstSw) edge(firstSw, "pp:" + no, false, 0);
      for (const p of used) { const g = CABLE_GROUP[p.type] || "Other devices"; cab[g] = (cab[g] || 0) + 1; edge("pp:" + no, "g:" + g, true); }
    }
    for (const d of real) { if (d.type === "Firewall" || d.type === "Switch") continue; const g = GROUP[d.type] || "Other devices"; counts[g] = (counts[g] || 0) + 1; const p = L.path[d.id]; if (!d.pport && p.sw) edge("sw:" + p.sw, "g:" + g, true); }
    for (const g of ORDER) if (counts[g] || cab[g]) {
      nodes.push({id: "g:" + g, row: 4, kind: "group", title: g, sub: [counts[g] && `${counts[g]} device${counts[g] > 1 ? "s" : ""}`, cab[g] && `${cab[g]} cable${cab[g] > 1 ? "s" : ""}`].filter(Boolean).join(", "), ref: g});
      if (!Object.values(edges).some(e => e.b === "g:" + g) && firstSw){ edge(firstSw, "g:" + g, false, 0); }
    }
    // Groups that no patch panel leads to stand beside the switches.
    for (const n of nodes) if (n.kind === "group" && !Object.values(edges).some(e => e.b === n.id && e.a.startsWith("pp:"))) n.row = 2;
    for (const n of nodes) if ((n.kind === "panel" || n.kind === "group") && !Object.values(edges).some(e => e.b === n.id)) n.loose = true;
    const have = new Set(nodes.map(n => n.id));
    return {nodes, edges: Object.values(edges).filter(e => have.has(e.a) && have.has(e.b))};
  }
  const inGroup = (db, g) => ({devices: list(db, "ip").filter(d => t(d.name) && d.status !== "Reserve" && !["Firewall", "Switch", "DHCP range", "SSL VPN reserve"].includes(d.type) && (GROUP[d.type] || "Other devices") === g), cables: list(db, "pport").filter(p => !unused(p) && (CABLE_GROUP[p.type] || "Other devices") === g)});

  /* Each access point with its whole path, and the WiFi cables no access point is matched to. */
  function wifi(db) {
    const L = link(db), aps = list(db, "ip").filter(d => d.type === "WiFi" && t(d.name)).sort((a, b) => (ipRange(a.ip) || [Infinity])[0] - (ipRange(b.ip) || [Infinity])[0]).map(d => { const p = L.path[d.id], i = p.pport.lastIndexOf("-"); return {...d, path: {...p, panel: i < 0 ? "" : p.pport.slice(0, i), port: i < 0 ? "" : p.pport.slice(i + 1)}, done: !!(p.sw && p.swport)}; });
    return {aps, spare: list(db, "pport").filter(p => p.type === "WiFi" && !unused(p) && !L.byPport[p.id]).sort((a, b) => nat(a.id, b.id))};
  }

  /* Every CCTV cable with its panel port, switch port and camera, and the cameras no cable is matched to. */
  function cctv(db) {
    const L = link(db), cables = list(db, "pport").filter(p => p.type === "CCTV" && !unused(p)).sort((a, b) => nat(a.id, b.id)).map(p => ({...p, devices: L.byPport[p.id] || []}));
    return {cables, loose: list(db, "ip").filter(d => d.type === "CCTV" && !d.pport).sort((a, b) => nat(a.ip, b.ip)), recorders: list(db, "ip").filter(d => d.type === "NVR").map(d => ({...d, path: L.path[d.id]}))};
  }

  /* True when the recorded AMC end date has passed. The end date itself is still covered. */
  const amcOver = (x, now = new Date()) => { const d = Date.parse(t(x.amcto)); return !isNaN(d) && now - d >= 864e5; };

  /* Equipment that should have a photo, in groups. Other devices are listed only when they have one. */
  // A product photo belongs to a model ("model|ruckusr650") and shows on every device of that model, after the device's own photos.
  const modelKey = d => d && t(d.model) ? "model|" + t(d.model).toLowerCase().replace(/[^a-z0-9]/g, "") : "";
  const photosOf = (db, kind, id) => list(db, "photo").filter(p => p.of === kind + "|" + id || (p.of.startsWith("model|") && p.of === modelKey((db[kind] || {})[id]))).sort((a, b) => !!a.model - !!b.model || nat(a.at, b.at) || nat(a.id, b.id));
  function photoGroups(db) {
    const has = new Set(list(db, "photo").map(p => p.of)), ip = list(db, "ip").sort((a, b) => nat(a.ip, b.ip)), G = [], used = new Set();
    const put = (title, kind, xs, name) => { xs.forEach(x => used.add(kind + "|" + x.id)); if (xs.length) G.push({title, items: xs.map(x => ({kind, id: x.id, name: name(x), sub: [x.brand, x.model].filter(Boolean).join(" ") || x.loc || "", photos: photosOf(db, kind, x.id)}))}); }, nm = x => t(x.name) || t(x.ip), of = (...ts) => ip.filter(x => ts.includes(x.type) && x.status !== "Free" && x.status !== "Reserve");
    put("Firewall", "ip", of("Firewall"), nm); put("Switches", "switch", list(db, "switch").sort((a, b) => nat(a.name, b.name)), nm);
    put("Patch panels", "panel", list(db, "panel").sort((a, b) => nat(a.no, b.no)), x => "Patch panel " + x.no); put("EPABX", "pbx", list(db, "pbx"), nm); put("UPS", "ups", list(db, "ups"), nm);
    put("WiFi", "ip", of("WiFi", "WiFi controller"), nm); put("Servers and storage", "ip", of("Server", "NAS"), nm); put("Recorder", "ip", of("NVR"), nm); put("CCTV cameras", "ip", of("CCTV"), nm);
    put("Access control", "ip", of("Access control"), nm); put("Printers", "ip", of("Printer"), nm); put("TV", "ip", of("TV"), nm);
    put("Other devices", "ip", ip.filter(x => has.has("ip|" + x.id) && !used.has("ip|" + x.id)), nm); return G;
  }

  /* EPABX: cards in slot order (power supply first, main card last), ports per card type, extensions in number order. */
  function epabx(db) {
    const at = c => /^\d+$/.test(t(c.slot)) ? +c.slot : c.type === "Power supply" ? -1 : 999, cards = list(db, "pbxcard").sort((a, b) => at(a) - at(b) || nat(a.slot, b.slot)), ports = {};
    for (const c of cards) if (+c.ports) ports[c.type] = (ports[c.type] || 0) + +c.ports;
    return {pbx: list(db, "pbx")[0], cards, ports, exts: list(db, "ext").sort((a, b) => !t(a.ext) - !t(b.ext) || nat(a.ext, b.ext))};
  }

  /* Internet, firewall and switches in levels, with the port at both ends of every uplink. */
  function topo(db) {
    const fw = list(db, "ip").find(d => d.type === "Firewall"), sws = list(db, "switch").sort((a, b) => nat(a.name, b.name)), depth = {}, links = [];
    for (const u of list(db, "uplink")) { const o = findSwitch(db, u.to), f = !o && fw && squash(fw.name) === squash(u.to); if (o !== u.sw && (o || f)) links.push({...u, parent: o || "fw", child: u.sw, known: true}); }
    for (const s of sws) if (!links.some(l => l.child === s.id)) { depth[s.id] = 1; if (fw) links.push({parent: "fw", child: s.id, known: false}); }
    for (const l of links) if (l.parent === "fw") depth[l.child] = 1;
    for (let i = 0; i < sws.length; i++) for (const l of links) if (l.parent !== "fw" && depth[l.parent] && !depth[l.child]) depth[l.child] = depth[l.parent] + 1;
    for (const s of sws) depth[s.id] = depth[s.id] || 1;
    const first = sws.filter(s => depth[s.id] === 1 && links.some(l => l.parent === s.id)), core = first.length === 1 ? first[0].id : ""; // the one switch the others hang from
    return {fw, core, lines: list(db, "line").sort(byWan), levels: [...new Set(Object.values(depth))].sort((a, b) => a - b).map(n => { const row = sws.filter(s => depth[s.id] === n), ok = row.filter(s => links.some(l => l.known && (l.child === s.id || l.parent === s.id))), no = row.filter(s => !ok.includes(s)), h = Math.ceil(no.length / 2); return [...no.slice(0, h), ...ok, ...no.slice(h)]; }), links};
  }

  /* ---------- Excel ---------- */
  function toSheets(db) {
    return Object.entries(SCHEMA).map(([kind, s]) => ({name: s.sheet, rows: [s.fields.map(f => f[1]), ...list(db, kind).sort((a, b) => kind === "ip" ? (ipRange(a.ip) || [Infinity])[0] - (ipRange(b.ip) || [Infinity])[0] : nat(a.id, b.id)).map(d => s.fields.map(([k]) => k === "sw" ? (d.sw ? swName(db, d.sw) : "") : k === "to" ? swName(db, d.to) : k === "pport" ? pportText(d.pport) : t(d[k])))]}));
  }
  const cell = v => t(v).slice(0, 500);
  function keyOf(kind, d, db, taken) {
    if (kind === "pport") return t(d.panel) && +d.port > 0 ? `${t(d.panel)}-${+d.port}` : "";
    if (kind === "sport") return d.sw && +d.port > 0 ? `${d.sw}-${+d.port}` : "";
    if (kind === "uplink") { if (!d.sw || !t(d.to)) return ""; const same = list(db, "uplink").find(x => x.sw === d.sw && (t(d.swport) && t(x.swport) ? +x.swport === +d.swport : squash(swName(db, findSwitch(db, x.to) || x.to)) === squash(swName(db, findSwitch(db, d.to) || d.to)))); if (same) return same.id; const b = slug(`${d.sw}-${t(d.swport) || "to-" + d.to}`); let id = b, n = 2; while (taken.has(id)) id = `${b}-${n++}`; return id; }
    if (kind === "pbxcard") return t(d.slot) ? slug(d.slot) : ""; if (kind === "ext" && t(d.ext)) { const same = list(db, "ext").find(x => t(x.ext) === t(d.ext)); return same ? same.id : slug(d.ext); }
    if (kind === "ext") { const same = list(db, "ext").find(x => !t(x.ext) && squash(x.name) === squash(d.name)); return same ? same.id : t(d.name) ? slug("no-number-" + d.name) : ""; }
    if (kind === "panel") return t(d.no); if (kind === "vlan") return t(d.no);
    if (kind === "ip") { const same = list(db, "ip").find(x => t(d.ip) ? t(x.ip) === t(d.ip) : t(d.name) && !t(x.ip) && squash(x.name) === squash(d.name)); if (same) return same.id; }
    else { const same = list(db, kind).find(x => squash(x.name) === squash(d.name)); if (same) return same.id; }
    if (!t(d.ip) && !t(d.name)) return "";
    const base = slug(t(d.ip) || d.name); let id = base, n = 2; while (taken.has(id)) id = `${base}-${n++}`; return id;
  }
  /* sheets: [{name, rows:[[...]]}]. Gives {db, changes:[{kind,id,data,isNew}], skipped}. Blank cells never erase. */
  function importSheets(db0, sheets) {
    const db = JSON.parse(JSON.stringify(db0)), changed = {}, skipped = [];
    const save = (kind, id, d) => { db[kind] = db[kind] || {}; const old = db[kind][id], next = {...(old || {})}; let hit = !old; for (const [k, v] of Object.entries(d)) if (t(v) && t(next[k]) !== t(v)) { next[k] = t(v); hit = true; } if (hit) { db[kind][id] = next; changed[kind + "\u0000" + id] = 1; } };
    // Behind a patch panel, the switch port belongs to the panel port. Fill it there, but never replace what is there.
    const behind = (d, old) => { const pp = d.pport || (old && old.pport); if (!pp || !d.sw) return; const p = (db.pport || {})[pp]; if (p && !t(p.sw)) save("pport", pp, {sw: d.sw, swport: d.swport}); delete d.sw; delete d.swport; };
    const order = ["Panels", "VLANs", "Switches", "Uplinks", "Patch Panels", "Switch Ports", "IP Address", "Internet", "WiFi", "To Check"];
    const sorted = [...sheets].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    for (const sh of sorted) {
      const head = (sh.rows[0] || []).map(x => t(x).toLowerCase());
      if (sh.name === "WiFi") {
        const at = n => head.indexOf(n);
        sh.rows.slice(1).forEach(r => { const g = n => at(n) < 0 ? "" : cell(r[at(n)]), ip = g("ip address"); if (!ip) return; const old = list(db, "ip").find(x => t(x.ip) === ip), pp = pportId(g("patch panel port")), d = {ip, type: "WiFi", mac: g("mac address"), model: g("model"), role: g("role"), loc: g("access point")}; if (!old || !t(old.name)) d.name = "WiFi AP " + g("access point"); if (pp && !(old && old.pport)) { d.pport = pp; if (head.some(h => /confirm/.test(h))) d.linkcheck = "To confirm"; } if (g("switch name")) { d.sw = g("switch name"); d.swport = g("switch port"); const id = findSwitch(db, d.sw); if (id) d.sw = id; else { skipped.push(`WiFi, ${d.loc || ip}: switch "${d.sw}" is not in the Switches sheet.`); delete d.sw; delete d.swport; } } behind(d, old); save("ip", keyOf("ip", d, db, new Set(Object.keys(db.ip || {}))), d); });
        continue;
      }
      const kind = sh.name === "To Check" ? "pport" : (Object.entries(SCHEMA).find(([, s]) => s.sheet.toLowerCase() === sh.name.toLowerCase()) || [])[0];
      if (!kind) { skipped.push(`Sheet "${sh.name}" is not used.`); continue; }
      const F = SCHEMA[kind].fields, map = head.map(h => ALIAS[h] && F.some(f => f[0] === ALIAS[h]) ? ALIAS[h] : (F.find(f => f[1].toLowerCase() === h) || [])[0]);
      sh.rows.slice(1).forEach((r, i) => {
        const d = {}; map.forEach((k, j) => { const v = k ? cell(r[j]) : ""; if (k && v) d[k] = v; });
        if (!Object.keys(d).length) return;
        if (sh.name === "To Check") { if (!d.answer) return; for (const k of ["loc", "cable", "ask"]) delete d[k]; }
        if (d.sw) { const id = findSwitch(db, d.sw); if (!id) { skipped.push(`${sh.name} row ${i + 2}: switch "${d.sw}" is not in the Switches sheet.`); if (kind === "sport") return; delete d.sw; delete d.swport; } else d.sw = id; }
        if (d.pport) { const p = pportId(d.pport); if (p) d.pport = p; else delete d.pport; }
        if (kind === "ip" && d.status) d.status = /^done$/i.test(d.status) ? "Active" : d.status;
        if (kind === "ip") behind(d, list(db, "ip").find(x => t(d.ip) && t(x.ip) === t(d.ip)));
        if (kind === "uplink" && d.to) d.to = findSwitch(db, d.to) || d.to;
        if (kind === "sport" && Object.keys(d).length <= 2) return;
        const id = keyOf(kind, d, db, new Set(Object.keys(db[kind] || {})));
        if (!id) { skipped.push(`${sh.name} row ${i + 2}: number or name is missing.`); return; }
        save(kind, id, d);
      });
    }
    for (const no of panelNos(db)) if (!list(db, "panel").some(p => t(p.no) === no)) save("panel", no, {no, ports: panelSize(db, no)});
    const changes = Object.keys(changed).map(k => { const [kind, id] = k.split("\u0000"); return {kind, id, data: db[kind][id], isNew: !(db0[kind] && db0[kind][id])}; });
    return {db, changes, skipped};
  }
  return {SCHEMA, TYPES, CABLES, t, nat, slug, list, unused, ipRange, isPrivate, pportId, pportText, findSwitch, swName, panelNos, panelSize, link, checks, graph, inGroup, toSheets, importSheets, keyOf, wifi, cctv, epabx, amcOver, modelKey, photosOf, photoGroups, topo, byWan};
});
