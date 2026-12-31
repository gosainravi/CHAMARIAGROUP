/* Daily IT Report on the IT Asset dashboard: today's status and four charts, read only.
   The rules come from the report's own files (report-core.js, sync-core.js), so both pages count the same way. */
"use strict";
const DailyIt = (() => {
  const HOME = "../daftarbox/daily-work/", KEY = "dailyItReport", STAFF = ["owner", "admin", "it_staff"];
  let range = 7, data = null, loadedAt = 0, loading = false;
  const pad = n => String(n).padStart(2, "0");
  const iso = d => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const daysBack = n => Array.from({length:n}, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (n - 1 - i)); return iso(d); });
  const nice = d => new Date(d + "T12:00").toLocaleDateString("en-IN", {day:"numeric", month:"short"});
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));

  const script = src => new Promise((ok, no) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => { s.remove(); no(new Error("Could not load " + src)); }; document.head.append(s); });
  async function rules() {
    if (typeof SyncCore === "undefined") await script(HOME + "sync-core.js?v=20261231");
    if (typeof DR === "undefined") await script(HOME + "report-core.js?v=20261231");
  }

  /* ---------- Reading ---------- */
  async function read(db) {
    const {data:{session}} = await db.auth.getSession();
    if (!session) return {no:"Sign in to see the Daily IT Report."};
    const p = await db.from("profiles").select("tenant_id,role,approved").eq("id", session.user.id).maybeSingle();
    if (p.error) throw p.error;
    if (!p.data || !p.data.approved || !STAFF.includes(p.data.role)) return {no:"The Daily IT Report is shown to IT staff only."};
    const rows = [];
    for (let from = 0; ; from += 1000) {
      const r = await db.from("daily_it_records").select("item,value,deleted").eq("tenant_id", p.data.tenant_id).eq("k", KEY).order("seq").range(from, from + 999);
      if (r.error) throw r.error;
      rows.push(...r.data); if (r.data.length < 1000) break;
    }
    const since = new Date(Date.now() - 34 * 864e5).toISOString();
    const t = await db.from("health_telemetry").select("source,collected_at,metrics").in("source", ["commvault", "trendmicro_detail"]).gte("collected_at", since).order("collected_at", {ascending:false}).limit(300);
    if (t.error) throw t.error;
    return {saved:SyncCore.apply(KEY, null, rows.filter(r => !r.deleted).map(r => [r.item, r.value])) || {}, feed:t.data.reverse()};
  }

  /* ---------- Counting: [good, not good] for each day, or null for a day with nothing recorded ---------- */
  function figures(saved, feed, days) {
    const all = saved.days || {}, cfg = DR.cfgOf(saved), at = r => iso(new Date(r.collected_at));
    const sums = days.map(d => DR.summary(DR.cfgAt(cfg, d), all[d] || {})), pair = (a, b) => a + b ? [a, b] : null;
    const jobs = new Map();
    feed.filter(r => r.source === "commvault" && r.metrics && DR.num(r.metrics.jobs_24h) !== null).forEach(r => jobs.set(at(r), [r.metrics.succeeded || 0, Math.max(0, r.metrics.jobs_24h - (r.metrics.succeeded || 0))]));
    const auto = d => { const r = feed.filter(x => x.source === "trendmicro_detail" && ((x.metrics || {}).by_date || {})[d]).pop(); return r ? r.metrics.by_date[d] : null; };
    return {
      rooms:sums.map(s => pair(s.ok, s.bad)),
      links:sums.map(s => pair(s.up + s.wifiUp + s.vpnUp, s.down + s.wifiDown + s.vpnDown)),
      threats:days.map(d => { const a = auto(d), t = DR.threats(all[d] || {}, a && {found:a.found, handled:a.handled, users:[]}); if (t.found === null) return null; const h = Math.min(t.handled || 0, t.found); return [h, t.found - h]; }),
      jobs:days.map(d => jobs.get(d) || null),
      sent:days.map(d => all[d] && all[d].sub ? "sub" : DR.hasData(all[d]) ? "part" : ""),
      last:sums[sums.length - 1]};
  }

  /* ---------- Drawing ---------- */
  const niceMax = n => { const p = 10 ** Math.floor(Math.log10(Math.max(n, 1))); return [1, 2, 4, 5, 10].map(k => k * p).find(v => v >= n && v % 2 === 0) || Math.max(2, 10 * p); };
  function chart({title, sub, good, bad, vals, none}, days) {
    const has = vals.some(Boolean), W = 460, H = 150, L = 34, B = 20, T = 8, top = niceMax(Math.max(1, ...vals.map(v => v ? v[0] + v[1] : 0)));
    const step = (W - L - 4) / days.length, w = Math.min(24, step * 0.62), y = v => T + (H - T - B) * (1 - v / top), base = y(0);
    // Rounded at the top end only; square on the baseline or where the next part sits on it.
    const bar = (x, y1, y2, cls, round) => { const h = y2 - y1; if (h <= 0) return ""; const r = round ? Math.min(4, h, w / 2) : 0; return `<path class="${cls}" d="M${x} ${y2}V${y1 + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y2}z"/>`; };
    const every = Math.ceil(days.length / 7);
    const cols = days.map((d, i) => {
      const v = vals[i], x = L + step * i + (step - w) / 2, tip = nice(d) + ": " + (v ? v[0] + " " + good.toLowerCase() + ", " + v[1] + " " + bad.toLowerCase() : "nothing recorded");
      const split = v ? y(v[0]) : 0, gap = v && v[0] && v[1] ? 2 : 0;
      return `<g class="dit-col" tabindex="0" role="img" aria-label="${esc(tip)}" data-dit-tip="${esc(tip)}"><rect class="dit-hit" x="${L + step * i}" y="${T}" width="${step}" height="${H - T - B}"/>${v ? bar(x, split, base, "dit-good", !v[1]) + bar(x, Math.min(y(v[0] + v[1]), split - gap - 2), split - gap, "dit-bad", true).repeat(v[1] ? 1 : 0) : ""}</g>${(days.length - 1 - i) % every ? "" : `<text class="dit-tick" x="${i === days.length - 1 ? W - 2 : x + w / 2}" y="${H - 5}" text-anchor="${i === days.length - 1 ? "end" : "middle"}">${esc(nice(d))}</text>`}`;
    }).join("");
    return `<div class="dit-chart"><h4>${esc(title)}</h4><p>${esc(sub)}</p>${has ? `<div class="dit-key"><span><i class="g"></i>${esc(good)}</span><span><i class="b"></i>${esc(bad)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc(title)}">${[0, top / 2, top].map(v => `<line class="dit-grid" x1="${L}" x2="${W - 4}" y1="${y(v)}" y2="${y(v)}"/><text class="dit-tick" x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${v}</text>`).join("")}${cols}</svg>` : `<div class="dit-none">${esc(none)}</div>`}</div>`;
  }
  const tile = (label, value, note, state) => `<div class="dit-tile ${state}"><span>${esc(label)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`;
  function draw() {
    const box = document.getElementById("dailyItBody"); if (!box) return;
    if (!data) return;
    if (data.no || data.error) { box.innerHTML = `<div class="dit-none">${esc(data.no || data.error)}</div>`; return; }
    const days = daysBack(range), f = figures(data.saved, data.feed, days), s = f.last, sent = f.sent[days.length - 1], end = a => { let i = a.length - 1; while (i >= 0 && !a[i]) i--; return i < 0 ? null : {v:a[i], d:days[i], today:i === a.length - 1}; };
    const when = e => e.today ? "Today" : "Last on " + nice(e.d), now = (up, down, n) => up + down ? [up + " of " + n, down ? down + " not working" : "Today", down ? "bad" : "ok"] : ["-", "Not checked today", ""];
    const j = end(f.jobs), t = end(f.threats), rooms = s.ok + s.bad;
    const list = [["Room checks OK", f.rooms], ["Room issues", f.rooms, 1], ["Links working", f.links], ["Links not working", f.links, 1], ["Threats handled", f.threats], ["Threats not handled", f.threats, 1], ["Backups completed", f.jobs], ["Backups not completed", f.jobs, 1]];
    box.innerHTML = `<div class="dit-tiles">
      ${tile("Today's report", sent === "sub" ? "Submitted" : sent ? "Started" : "Pending", sent === "sub" ? "Done" : sent ? "Not submitted yet" : "Not started yet", sent === "sub" ? "ok" : "warn")}
      ${tile("Room checks", rooms ? s.bad + (s.bad === 1 ? " issue" : " issues") : "-", rooms ? "Today" : "Not checked today", rooms ? (s.bad ? "bad" : "ok") : "")}
      ${tile("Internet lines", ...now(s.up, s.down, s.lines))}${tile("WiFi", ...now(s.wifiUp, s.wifiDown, s.wifi))}${tile("VPN", ...now(s.vpnUp, s.vpnDown, s.vpn))}
      ${t ? tile("Threats not handled", t.v[1], when(t), t.v[1] ? "bad" : "ok") : tile("Threats not handled", "-", "No reading", "")}
      ${j ? tile("Backups not completed", j.v[1], when(j), j.v[1] ? "bad" : "ok") : tile("Backups not completed", "-", "No reading", "")}</div>
      <div class="dit-charts">
      ${chart({title:"Room checks", sub:"Equipment checks each day", good:"OK", bad:"Issue", vals:f.rooms, none:"No room checks in this period."}, days)}
      ${chart({title:"Internet, WiFi and VPN", sub:"Connections checked each day", good:"Working", bad:"Not working", vals:f.links, none:"No connection checks in this period."}, days)}
      ${chart({title:"Antivirus threats", sub:"Threats found by Trend Micro each day", good:"Handled", bad:"Not handled", vals:f.threats, none:"No Trend Micro reading in this period."}, days)}
      ${chart({title:"Commvault backup jobs", sub:"Jobs in the 24 hours before each reading", good:"Completed", bad:"Not completed", vals:f.jobs, none:"No Commvault reading in this period."}, days)}</div>
      <details class="dit-table"><summary>Show these figures as a table</summary><div><table class="mini-table"><thead><tr><th>Date</th>${list.map(([n]) => `<th>${n}</th>`).join("")}</tr></thead><tbody>${days.map((d, i) => `<tr><td>${esc(nice(d))}</td>${list.map(([, a, k = 0]) => `<td>${a[i] ? a[i][k] : "-"}</td>`).join("")}</tr>`).reverse().join("")}</tbody></table></div></details>`;
  }

  async function load(db) {
    if (loading || !db) return;
    loading = true;
    try { await rules(); data = await read(db); loadedAt = Date.now(); }
    catch (e) { console.warn("Daily IT Report not shown:", e); if (!data || !data.saved) data = {error:"The Daily IT Report could not be read. Open it with the button above, or reload this page."}; }
    finally { loading = false; }
    draw();
  }
  const refresh = db => { if (Date.now() - loadedAt > 3e5) load(db); };

  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-dit-range]"); if (!b) return;
    range = +b.dataset.ditRange; document.querySelectorAll("[data-dit-range]").forEach(x => x.setAttribute("aria-pressed", x === b)); draw();
  });
  const tip = document.createElement("div"); tip.className = "dit-tip"; tip.hidden = true; document.body.append(tip);
  const place = (x, y) => { tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x + 12)) + "px"; tip.style.top = Math.max(8, y - tip.offsetHeight - 10) + "px"; };
  const over = e => { const g = e.target.closest && e.target.closest("[data-dit-tip]"); tip.hidden = !g; if (g) tip.textContent = g.dataset.ditTip; return g; };
  document.addEventListener("pointermove", e => { if (over(e)) place(e.clientX, e.clientY); });
  document.addEventListener("focusin", e => { const g = over(e); if (g) { const r = g.getBoundingClientRect(); place(r.left, r.top); } });
  document.addEventListener("focusout", () => { tip.hidden = true; });
  return {load, refresh, figures};
})();
