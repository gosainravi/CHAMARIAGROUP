/* Network Simulator engine — L2 (VLAN, trunk), L3 (routing, sub-interfaces), NAT, firewall rules, DHCP.
   Pure functions over the design object D = {devices:[], links:[]} */
const ip2n = s => { const p = String(s || "").trim().split(".").map(Number); if (p.length !== 4 || p.some(x => !(x >= 0 && x <= 255) || !Number.isInteger(x))) return null; return ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3]; };
const n2ip = n => [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join(".");
const maskN = pre => pre <= 0 ? 0 : (0xFFFFFFFF << (32 - pre)) >>> 0;
const validIP = s => ip2n(s) !== null;
const sameNet = (a, b, pre) => { const x = ip2n(a), y = ip2n(b); return x !== null && y !== null && ((x & maskN(pre)) >>> 0) === ((y & maskN(pre)) >>> 0); };
const netOf = (ip, pre) => n2ip((ip2n(ip) & maskN(pre)) >>> 0);
const isPrivate = ip => { const n = ip2n(ip); if (n === null) return false; return (n >>> 24) === 10 || ((n >>> 20) === 0xAC1) || ((n >>> 16) === 0xC0A8); };
function parseAllowed(s) { s = String(s || "all").trim().toLowerCase(); if (s === "all" || s === "") return () => true;
  const parts = s.split(",").map(x => x.trim()).filter(Boolean).map(x => x.includes("-") ? x.split("-").map(Number) : [Number(x), Number(x)]);
  return v => parts.some(([a, b]) => v >= a && v <= b); }

const TYPES = {
  pc:      { label: "PC", icon: "🖥️", ports: ["eth0"], host: true },
  laptop:  { label: "Laptop", icon: "💻", ports: ["wlan0"], host: true },
  server:  { label: "Server", icon: "🗄️", ports: ["eth0"], host: true },
  printer: { label: "Printer", icon: "🖨️", ports: ["eth0"], host: true },
  switch:  { label: "Managed Switch", icon: "🔀", ports: ["Gi0/1", "Gi0/2", "Gi0/3", "Gi0/4", "Gi0/5", "Gi0/6", "Gi0/7", "Gi0/8"], l2: true },
  ap:      { label: "Wi-Fi AP", icon: "📶", ports: ["eth0", "SSID-1", "SSID-2", "SSID-3", "SSID-4"], l2: true },
  router:  { label: "Router", icon: "🛜", ports: ["Gi0/0", "Gi0/1", "Gi0/2", "Gi0/3"], l3: true },
  firewall:{ label: "Firewall", icon: "🧱", ports: ["WAN", "LAN1", "LAN2", "DMZ"], l3: true, fw: true },
  cloud:   { label: "Internet (ISP)", icon: "☁️", ports: ["ISP"], cloud: true },
};
const CLOUD_HOSTS = { "8.8.8.8": "Google DNS", "1.1.1.1": "Cloudflare DNS", "142.250.183.14": "google.com" };

function newPort(n) { return { n, mode: "access", vlan: 1, allowed: "all", ip: "", prefix: 24, dhcpServer: false, nat: false, subs: [] }; }
function newDevice(type, x, y, D) {
  const T = TYPES[type]; D.seq = (D.seq || 0) + 1;
  const count = D.devices.filter(d => d.type === type).length + 1;
  const d = { id: "d" + D.seq + Math.random().toString(36).slice(2, 5), type, name: (type === "cloud" ? "Internet" : T.label.split(" ").pop()) + (type === "cloud" ? "" : "-" + count), x, y,
    ports: T.ports.map(newPort), gw: "", dhcp: false, routes: [], rules: [], fwDefault: "allow", vlans: [{ id: 1, name: "default" }] };
  if (type === "cloud") { d.ports[0].ip = "203.0.113.1"; d.ports[0].prefix = 24; }
  return d;
}
const devById = (D, id) => D.devices.find(d => d.id === id);
function linkAt(D, devId, pi) { return D.links.find(l => (l.a[0] === devId && l.a[1] === pi) || (l.b[0] === devId && l.b[1] === pi)); }
function peerOf(D, devId, pi) { const l = linkAt(D, devId, pi); if (!l) return null; return l.a[0] === devId && l.a[1] === pi ? l.b : l.a; }
function freePort(D, d, prefer) { const idx = d.ports.findIndex((p, i) => !linkAt(D, d.id, i) && (!prefer || prefer(p, i))); return idx; }

/* L3 interfaces of a device: [{pi, vlan(null=untagged), ip, prefix, dhcpServer, nat, ref}] */
function ifaces(d) {
  const out = []; const T = TYPES[d.type];
  d.ports.forEach((p, pi) => {
    if (T.host || T.l3 || T.cloud) { if (validIP(p.ip)) out.push({ pi, vlan: null, ip: p.ip, prefix: +p.prefix, dhcpServer: p.dhcpServer, nat: p.nat, ref: p, name: p.n }); }
    if (T.l3) (p.subs || []).forEach(s => { if (validIP(s.ip)) out.push({ pi, vlan: +s.vlan, ip: s.ip, prefix: +s.prefix, dhcpServer: s.dhcpServer, nat: false, ref: s, name: p.n + "." + s.vlan }); });
  });
  return out;
}

/* ---- Layer 2: from (dev, port, tag) find who owns targetIP (or collect all L3 ifaces when targetIP == "*") ---- */
function l2(D, startDev, startPi, tag, targetIP) {
  const start = { dev: startDev.id, pi: startPi, tag }, Q = [], seen = new Set(), drops = [], found = [], parents = new Map();
  const push = (fromKey, fromDev, fromPi, tg) => { const pe = peerOf(D, fromDev, fromPi); if (!pe) return; const k = pe[0] + "|" + pe[1] + "|" + tg; if (seen.has(k)) return; seen.add(k);
    parents.set(k, { from: fromKey, a: fromDev, b: pe[0], tag: tg }); Q.push({ dev: pe[0], pi: pe[1], tag: tg, key: k }); };
  push(null, start.dev, start.pi, tag);
  while (Q.length) {
    const cur = Q.shift(), d = devById(D, cur.dev), T = TYPES[d.type], p = d.ports[cur.pi];
    if (T.l2) {
      let v; if (p.mode === "access") { if (cur.tag !== null) { drops.push(`${d.name} ${p.n}: access port par VLAN ${cur.tag} ka tagged frame aaya → drop (port trunk hona chahiye)`); continue; } v = +p.vlan; }
      else { v = cur.tag === null ? 1 : cur.tag; if (!parseAllowed(p.allowed)(v)) { drops.push(`${d.name} ${p.n}: trunk par VLAN ${v} allowed nahi → drop`); continue; } }
      d.ports.forEach((q, qi) => { if (qi === cur.pi || !linkAt(D, d.id, qi)) return;
        if (q.mode === "access" && +q.vlan === v) push(cur.key, d.id, qi, null);
        else if (q.mode === "trunk" && parseAllowed(q.allowed)(v)) push(cur.key, d.id, qi, v === 1 ? null : v); });
    } else {
      const ifs = ifaces(d).filter(f => f.pi === cur.pi && f.vlan === cur.tag);
      if (T.host && cur.tag !== null) { drops.push(`${d.name}: PC tagged (VLAN ${cur.tag}) frame nahi samajhta → drop. Switch port access hona chahiye`); continue; }
      if (!ifs.length && T.l3 && cur.tag !== null) drops.push(`${d.name} ${p.n}: VLAN ${cur.tag} ka sub-interface nahi bana`);
      ifs.forEach(f => { if (targetIP === "*" || f.ip === targetIP) found.push({ dev: d, iface: f, key: cur.key }); });
      if (targetIP !== "*" && found.length) break;
    }
  }
  const pathTo = key => { const hops = []; let k = key; while (k) { const pr = parents.get(k); hops.unshift({ a: pr.a, b: pr.b, tag: pr.tag }); k = pr.from; } return hops; };
  if (targetIP === "*") return { found, drops };
  if (found.length) return { dev: found[0].dev, iface: found[0].iface, path: pathTo(found[0].key), drops };
  return { fail: true, drops };
}

/* ---- Layer 3 trace of one direction ---- */
function trace(D, srcDev, dstIP, opts = {}) {
  const ev = []; const log = (t, c = "") => ev.push({ log: t, c });
  const hop = (h, label, color) => ev.push({ hop: h, label, color });
  const srcIf = ifaces(srcDev)[0];
  if (!srcIf) { log(`✗ ${srcDev.name} ka IP set nahi hai.`, "bad"); return { ok: false, ev }; }
  let pkt = { src: opts.src || srcIf.ip, dst: dstIP, nat: opts.nat || null }, cur = srcDev, ttl = 16;
  const color = opts.color || "#FFC93C";
  while (ttl--) {
    const T = TYPES[cur.type], my = ifaces(cur);
    // arrived?
    if (T.cloud && (CLOUD_HOSTS[pkt.dst] || my.some(f => f.ip === pkt.dst))) { log(`✓ Internet par ${CLOUD_HOSTS[pkt.dst] || pkt.dst} tak pahunch gaya.`, "ok"); return { ok: true, ev, pkt, at: cur }; }
    const mine = my.find(f => f.ip === pkt.dst);
    if (mine) {
      if (pkt.nat && pkt.nat.dev === cur.id && pkt.dst === pkt.nat.pub) { log(`🔁 ${cur.name}: NAT table se destination ${pkt.dst} → ${pkt.nat.orig} wapas badla.`, "info"); pkt.dst = pkt.nat.orig; pkt.nat = null; continue; }
      log(`✓ ${cur.name} (${pkt.dst}) tak pahunch gaya.`, "ok"); return { ok: true, ev, pkt, at: cur };
    }
    let nextIP, egress;
    if (T.host) {
      const f = my[0];
      if (sameNet(f.ip, pkt.dst, f.prefix)) { nextIP = pkt.dst; log(`${cur.name}: ${pkt.dst} mere hi network (${netOf(f.ip, f.prefix)}/${f.prefix}) mein hai → seedha bhejo.`); }
      else { if (!validIP(cur.gw)) { log(`✗ ${cur.name}: ${pkt.dst} doosre network mein hai, par default gateway set nahi hai.`, "bad"); return { ok: false, ev }; }
        if (!sameNet(f.ip, cur.gw, f.prefix)) { log(`✗ ${cur.name}: gateway ${cur.gw} mere subnet ${netOf(f.ip, f.prefix)}/${f.prefix} mein nahi hai.`, "bad"); return { ok: false, ev }; }
        nextIP = cur.gw; log(`${cur.name}: ${pkt.dst} doosre network mein → default gateway ${cur.gw} ko bhejo.`); }
      egress = f;
    } else if (T.cloud) {
      const f = my[0]; if (sameNet(f.ip, pkt.dst, f.prefix)) { nextIP = pkt.dst; egress = f; }
      else { log(`✗ Internet: ${pkt.dst} ${isPrivate(pkt.dst) ? "private IP hai — Internet par route nahi hota. Router/Firewall ke WAN port par NAT lagao." : "tak koi raasta nahi."}`, "bad"); return { ok: false, ev }; }
    } else { // router / firewall
      if (T.fw) { const r = (cur.rules || []).find(r => (r.src === "any" || inCidr(pkt.src, r.src)) && (r.dst === "any" || inCidr(pkt.dst, r.dst)));
        const act = r ? r.action : cur.fwDefault; if (act !== "allow") { log(`🧱 ${cur.name}: rule ${r ? `"${r.action} ${r.src} → ${r.dst}"` : "default"} → DENY. Packet drop.`, "bad"); return { ok: false, ev }; }
        log(`🧱 ${cur.name}: rule ${r ? `"${r.src} → ${r.dst}"` : "default"} → ALLOW.`, "info"); }
      const conn = my.find(f => sameNet(f.ip, pkt.dst, f.prefix));
      if (conn) { nextIP = pkt.dst; egress = conn; log(`${cur.name}: ${pkt.dst} connected network ${netOf(conn.ip, conn.prefix)}/${conn.prefix} (${conn.name}) par hai.`); }
      else { const rt = (cur.routes || []).filter(r => inCidr(pkt.dst, r.net + "/" + r.prefix)).sort((a, b) => b.prefix - a.prefix)[0];
        if (!rt) { log(`✗ ${cur.name}: ${pkt.dst} ke liye routing table mein koi route nahi (default route 0.0.0.0/0 bhi nahi).`, "bad"); return { ok: false, ev }; }
        egress = my.find(f => sameNet(f.ip, rt.via, f.prefix)); if (!egress) { log(`✗ ${cur.name}: route ka next-hop ${rt.via} kisi interface ke subnet mein nahi.`, "bad"); return { ok: false, ev }; }
        nextIP = rt.via; log(`${cur.name}: route ${rt.net}/${rt.prefix} → next-hop ${rt.via} (${egress.name}).`); }
      if (egress.nat && isPrivate(pkt.src) && !pkt.nat) { log(`🔁 ${cur.name}: NAT — source ${pkt.src} → ${egress.ip} (public) badla.`, "info"); pkt.nat = { dev: cur.id, orig: pkt.src, pub: egress.ip }; pkt.src = egress.ip; }
    }
    log(`ARP: "${nextIP} kiska hai?" → ${egress.vlan ? `VLAN ${egress.vlan} (tagged) ` : ""}${egress.name} se broadcast.`, "dim");
    const r = l2(D, cur, egress.pi, egress.vlan, nextIP);
    if (r.fail) { log(`✗ ${nextIP} tak Layer-2 par nahi pahunch paaye.`, "bad"); (r.drops.length ? r.drops : ["Cable / VLAN check karo — us device tak koi raasta nahi."]).slice(0, 3).forEach(x => log("   • " + x, "bad")); return { ok: false, ev }; }
    r.path.forEach(h => hop(h, h.tag ? `VLAN ${h.tag}` : "", color));
    const sw = r.path.slice(0, -1).map(h => devById(D, h.b).name); if (sw.length) log(`   ↳ via ${sw.join(" → ")}`, "dim");
    cur = r.dev;
  }
  log("✗ TTL khatam — routing loop.", "bad"); return { ok: false, ev };
}
const inCidr = (ip, cidr) => { const [n, p] = String(cidr).split("/"); return validIP(n) && sameNet(ip, n, +(p ?? 32)); };

function ping(D, srcDev, dstIP) {
  const ev = [{ log: `▶ PING ${srcDev.name} → ${dstIP}`, c: "head" }];
  const go = trace(D, srcDev, dstIP, { color: "#FFC93C" }); ev.push(...go.ev);
  if (!go.ok) { ev.push({ log: "✗ Request timed out.", c: "bad" }); return { ok: false, ev }; }
  ev.push({ log: "↩ Reply wapas aa raha hai…", c: "head" });
  const back = trace(D, go.at, go.pkt.src, { src: dstIP, nat: go.pkt.nat, color: "#2ECC71" }); ev.push(...back.ev);
  ev.push(back.ok ? { log: `✅ Reply from ${dstIP} — ping SUCCESS`, c: "ok" } : { log: "✗ Request pahuncha par reply wapas nahi aaya.", c: "bad" });
  return { ok: back.ok, ev };
}

/* ---- DHCP: hosts with dhcp=true get an IP from a reachable dhcp-server iface ---- */
function runDHCP(D) {
  const msgs = [];
  D.devices.filter(d => TYPES[d.type].host && d.dhcp).forEach(h => {
    const r = l2(D, h, 0, null, "*"); const srv = r.found.find(f => f.iface.dhcpServer);
    if (!srv) { h.ports[0].ip = ""; h.gw = ""; msgs.push({ c: "bad", t: `${h.name}: koi DHCP server nahi mila (169.254.x.x). ${r.drops[0] || "VLAN / cable check karo."}` }); return; }
    const f = srv.iface, used = new Set(D.devices.flatMap(d => ifaces(d).map(x => x.ip)).filter(ip => ip !== h.ports[0].ip));
    let ip = h.ports[0].ip; if (!(validIP(ip) && sameNet(ip, f.ip, f.prefix) && !used.has(ip))) { const base = ip2n(netOf(f.ip, f.prefix)); ip = null;
      for (let i = 100; i < 250; i++) { const c = n2ip(base + i); if (!used.has(c)) { ip = c; break; } } }
    h.ports[0].ip = ip; h.ports[0].prefix = f.prefix; h.gw = f.ip;
    msgs.push({ c: "ok", t: `${h.name}: DORA ✓ ${srv.dev.name} (${f.name}) se ${ip}/${f.prefix}, gateway ${f.ip}` });
  });
  return msgs;
}

/* ---- Design helper: find problems ---- */
function checkDesign(D) {
  const F = []; const add = (sev, t, fix, label) => F.push({ sev, t, fix, label });
  const hosts = D.devices.filter(d => TYPES[d.type].host), allIf = D.devices.flatMap(d => ifaces(d).map(f => ({ d, f })));
  if (!D.devices.length) add("info", "Design khaali hai — Templates ya 🧙 Wizard se shuru karo.");
  D.devices.forEach(d => { if (TYPES[d.type].cloud) return; if (!d.ports.some((p, i) => linkAt(D, d.id, i))) add("warn", `${d.name} kisi se juda nahi hai (cable lagao).`); });
  const seen = {}; allIf.forEach(({ d, f }) => { (seen[f.ip] = seen[f.ip] || []).push(d.name); });
  Object.entries(seen).forEach(([ip, ns]) => { if (ns.length > 1) add("bad", `IP conflict: ${ip} → ${ns.join(", ")}`); });
  hosts.forEach(h => {
    const f = ifaces(h)[0];
    if (!f) { add("bad", `${h.name} ka IP nahi hai.`, h.dhcp ? null : () => { h.dhcp = true; runDHCP(D); }, "DHCP on karo"); return; }
    const r = l2(D, h, 0, null, "*"); const gws = r.found.filter(x => TYPES[x.dev.type].l3 && sameNet(x.iface.ip, f.ip, f.prefix));
    if (!validIP(h.gw)) add("warn", `${h.name} ka default gateway khaali hai — doosre network / Internet tak nahi jaa payega.`, gws[0] ? () => h.gw = gws[0].iface.ip : null, gws[0] ? `Gateway = ${gws[0].iface.ip}` : "");
    else if (!r.found.some(x => x.iface.ip === h.gw)) add("bad", `${h.name}: gateway ${h.gw} uske VLAN / LAN mein mila hi nahi. ${r.drops[0] || ""}`, gws[0] ? () => h.gw = gws[0].iface.ip : null, gws[0] ? `Gateway = ${gws[0].iface.ip}` : "");
    const other = r.found.filter(x => TYPES[x.dev.type].l3 && !sameNet(x.iface.ip, f.ip, f.prefix));
    if (!gws.length && other.length) {
      const pe = peerOf(D, h.id, 0), sw = pe && devById(D, pe[0]), sp = sw && sw.ports[pe[1]];
      const want = D.devices.flatMap(d => ifaces(d).filter(x => x.vlan && sameNet(x.ip, f.ip, f.prefix)))[0];
      add("bad", `${h.name}: VLAN mismatch — IP ${f.ip} (${netOf(f.ip, f.prefix)}/${f.prefix}) hai, par uske VLAN mein gateway ${other[0].iface.ip} (doosra subnet) milta hai.${sp ? ` ${sw.name} ${sp.n} abhi VLAN ${sp.vlan} par hai.` : ""}`,
        sp && TYPES[sw.type].l2 && want ? () => { sp.vlan = want.vlan; if (!sw.vlans.some(v => v.id === want.vlan)) sw.vlans.push({ id: want.vlan, name: "VLAN" + want.vlan }); } : null,
        want ? `${sp ? sp.n : "Port"} → VLAN ${want.vlan}` : "");
    } else if (r.drops.length && !gws.length) add("warn", `${h.name}: ${r.drops[0]}`);
  });
  D.links.forEach(l => { const A = devById(D, l.a[0]), B = devById(D, l.b[0]), pa = A.ports[l.a[1]], pb = B.ports[l.b[1]];
    if (TYPES[A.type].l2 && TYPES[B.type].l2 && pa.mode !== pb.mode) add("bad", `${A.name} ${pa.n} (${pa.mode}) ↔ ${B.name} ${pb.n} (${pb.mode}) — dono taraf same mode hona chahiye. Switch-to-switch link aksar trunk hota hai.`, () => { pa.mode = pb.mode = "trunk"; }, "Dono trunk karo");
    [[A, pa, B, pb], [B, pb, A, pa]].forEach(([X, px, Y, py]) => { if (TYPES[X.type].l3 && (px.subs || []).length && TYPES[Y.type].l2 && py.mode !== "trunk") add("bad", `${X.name} ${px.n} par VLAN sub-interfaces hain, par ${Y.name} ${py.n} access mode mein hai — trunk chahiye (router-on-a-stick).`, () => { py.mode = "trunk"; }, `${py.n} trunk karo`); });
    if (TYPES[A.type].l2 && TYPES[B.type].l2 && pa.mode === "trunk" && pb.mode === "trunk") { const va = new Set(A.ports.filter(p => p.mode === "access").map(p => +p.vlan)), vb = new Set(B.ports.filter(p => p.mode === "access").map(p => +p.vlan));
      [...vb].filter(v => va.has(v) || true).forEach(v => { if (!parseAllowed(pa.allowed)(v) || !parseAllowed(pb.allowed)(v)) add("warn", `Trunk ${A.name}↔${B.name} par VLAN ${v} allowed nahi, par ${B.name} par VLAN ${v} ke ports hain.`, () => { pa.allowed = pb.allowed = "all"; }, "Allowed = all"); }); }
  });
  D.devices.filter(d => TYPES[d.type].l3).forEach(r => { const wan = ifaces(r).find(f => { const x = l2(D, r, f.pi, f.vlan, "*"); return x.found.some(y => TYPES[y.dev.type].cloud); });
    if (wan) { if (!(r.routes || []).some(x => x.prefix === 0)) add("warn", `${r.name} Internet se juda hai par default route (0.0.0.0/0) nahi hai.`, () => { r.routes.push({ net: "0.0.0.0", prefix: 0, via: "203.0.113.1" }); }, "Default route add");
      if (!wan.nat) add("warn", `${r.name} ${wan.name} (Internet wala port) par NAT off hai — private IP Internet par nahi chalega.`, () => { wan.ref.nat = true; }, "NAT on karo"); } });
  const vlansUsed = new Set(D.devices.filter(d => TYPES[d.type].l2).flatMap(d => d.ports.filter((p, i) => p.mode === "access" && linkAt(D, d.id, i)).map(p => +p.vlan)));
  if (hosts.length >= 4 && vlansUsed.size <= 1) add("info", "Sab devices ek hi VLAN mein hain. Departments (Accounts, HR, Guest) ko alag VLAN mein rakhna security aur broadcast ke liye behtar hai — 🧙 Wizard try karo.");
  if (D.devices.some(d => d.type === "cloud") && !D.devices.some(d => d.type === "firewall")) add("info", "Internet seedha router se juda hai. Office mein Firewall (rules, IPS) lagana better practice hai.");
  if (!F.some(f => f.sev !== "info") && D.devices.length) add("ok", "Koi badi galti nahi mili ✓ Ab 📡 Ping test karke verify karo.");
  return F;
}
