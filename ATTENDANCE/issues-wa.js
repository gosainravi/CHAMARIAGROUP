/* 1) "Report an issue": any signed-in user reports a problem; Admin sees all of them in one list.
   2) Daily present / absent list as a short WhatsApp message (opens WhatsApp with the text ready). */

/* ---------- report an issue ---------- */
function reportIssue() {
  const me = API.me(); if (!me) return;
  const m = modal(`<h2 style="margin-top:0">Report an issue</h2>
    <label>What kind of problem?</label><select id="iscat"><option>Check-in / check-out</option><option>Camera / face</option><option>Location / GPS</option><option>Login / password</option><option>Wrong attendance or report</option><option>Leave</option><option>Suggestion</option><option>Other</option></select>
    <label>Describe the problem</label><textarea id="istxt" rows="4" maxlength="800" placeholder="What happened? What did you expect?"></textarea>
    <p class="muted small">Your name, phone model and the screen you were on are sent with it.</p>
    <div class="row" style="margin-top:12px"><button class="btn ghost" data-close style="flex:1">Cancel</button><button class="btn red" id="isgo" style="flex:1">Send</button></div>`);
  m.querySelector("#isgo").onclick = () => {
    const txt = m.querySelector("#istxt").value.trim(); if (txt.length < 5) return alert("Please write a few words about the problem.");
    API.db.notes.push({ id: uid(), ts: Date.now(), kind: "ISSUE", empId: me.id, text: `${me.name}: [${m.querySelector("#iscat").value}] ${txt}`,
      cat: m.querySelector("#iscat").value, issue: txt, page: location.hash || "#/", ua: navigator.userAgent.slice(0, 160), ver: document.querySelector('script[src^="app.js"]')?.src.split("v=")[1] || "", read: false, status: "Open" });
    LocalServer.save(); m.remove(); alert("Thank you. Your issue has been sent to Admin.");
  };
}
(function () {
  // a "Report an issue" link on the check-in page and on My profile
  // placed once just above the page area (outside the part that redraws), so the screen never jumps
  const put = () => {
    let b = document.getElementById("isrep");
    if (!b) { app.insertAdjacentHTML("beforebegin", `<div id="isrep" style="display:none;max-width:560px;margin:8px auto 0;padding:0 16px;text-align:right"><a href="javascript:reportIssue()" class="btn ghost sm">⚠️ Report an issue</a></div>`); b = document.getElementById("isrep"); }
    const on = !!API.me() && !API.session?.owner && /^#\/(profile)?$/.test(location.hash || "#/");
    const d = on ? "" : "none"; if (b.style.display !== d) b.style.display = d;
  };
  setInterval(put, 1000); setTimeout(put, 400); addEventListener("hashchange", () => setTimeout(put, 0));
})();

/* Admin › Reported issues */
function adIssues(p) {
  const D = API.db, L = D.notes.filter(n => n.kind === "ISSUE").sort((a, b) => b.ts - a.ts);
  const f = adIssues.f || "Open", list = L.filter(n => f === "All" || (n.status || "Open") === f);
  const name = id => D.employees.find(e => e.id === id)?.name || id;
  p.innerHTML = `<div class="row" style="gap:8px;margin-bottom:12px">${["Open", "Done", "All"].map(x => `<button class="btn ${x === f ? "red" : "ghost"} sm" data-f="${x}">${x} (${x === "All" ? L.length : L.filter(n => (n.status || "Open") === x).length})</button>`).join("")}
      <button class="btn ghost sm" id="iscsv" style="margin-left:auto">Download</button></div>
    <div class="card">${list.map(n => `<div class="mc-row" style="align-items:flex-start"><div class="nm" style="flex:1"><b>${esc(name(n.empId))}</b> <span class="pill grey">${esc(n.cat || "Issue")}</span>
      <div style="margin:4px 0;white-space:pre-wrap">${esc(n.issue || n.text)}</div><small>${new Date(n.ts).toLocaleString("en-IN")} · ${esc(n.page || "")} · ${esc((n.ua || "").replace(/^Mozilla\/5.0 \(/, "").slice(0, 60))}</small></div>
      <button class="btn ${(n.status || "Open") === "Done" ? "ghost" : "red"} sm" data-d="${n.id}">${(n.status || "Open") === "Done" ? "Reopen" : "Mark done"}</button></div>`).join("") || '<p class="muted">No issues here.</p>'}</div>`;
  p.querySelectorAll("[data-f]").forEach(b => b.onclick = () => { adIssues.f = b.dataset.f; adIssues(p); });
  p.querySelectorAll("[data-d]").forEach(b => b.onclick = () => { API.requireAdmin(); const n = D.notes.find(x => x.id === b.dataset.d); n.status = (n.status || "Open") === "Done" ? "Open" : "Done"; n.read = true; LocalServer.save(); adIssues(p); });
  $("#iscsv").onclick = () => download(`Reported issues ${dayKey(Date.now())}.csv`, "﻿" + [["Date", "Name", "Emp ID", "Type", "Issue", "Screen", "Phone", "Status"], ...L.map(n => [new Date(n.ts).toLocaleString("en-IN"), name(n.empId), n.empId, n.cat || "", n.issue || n.text, n.page || "", n.ua || "", n.status || "Open"])]
    .map(x => x.map(c => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\r\n"), "text/csv");
}
NAV.push(["issues", "Reported issues", "bell"]);
TITLES.issues = "Reported issues";
ADMIN_PAGES.issues = adIssues;

/* ---------- daily present / absent list for WhatsApp ---------- */
function dailyWaText(day = dayKey(Date.now())) {
  const rows = dayRows(day).filter(r => r.e.status === "Active");
  const pres = rows.filter(r => r.s.firstIn), abs = rows.filter(r => !r.s.firstIn);
  const leave = abs.filter(r => API.dayStatus(r.e, day) === "Leave"), notIn = abs.filter(r => API.dayStatus(r.e, day) !== "Leave");
  const bySite = list => { const g = {}; list.forEach(r => { const k = API.db.offices.find(o => o.id === r.e.office)?.name || "Other"; (g[k] ||= []).push(r); }); return g; };
  let t = `*Chamaria Group – Attendance ${fmtDay(day)}*\nTotal ${rows.length} · ✅ Present ${pres.length} · ❌ Not in ${notIn.length}${leave.length ? ` · 🌴 Leave ${leave.length}` : ""}\n`;
  for (const [site, list] of Object.entries(bySite(pres))) t += `\n*✅ Present – ${site} (${list.length})*\n` + list.sort((a, b) => a.s.firstIn - b.s.firstIn).map((r, i) => `${i + 1}. ${r.e.name} – ${tm(r.s.firstIn)}${r.s.lastOut ? " to " + tm(r.s.lastOut) : ""}`).join("\n") + "\n";
  if (notIn.length) t += `\n*❌ Not checked in (${notIn.length})*\n` + notIn.map((r, i) => `${i + 1}. ${r.e.name}`).join("\n") + "\n";
  if (leave.length) t += `\n*🌴 On leave (${leave.length})*\n` + leave.map((r, i) => `${i + 1}. ${r.e.name}`).join("\n") + "\n";
  return t.trim();
}
function sendDailyWa(day) {
  const num = String(API.db.settings.waNumber || "").replace(/\D/g, ""), txt = dailyWaText(day);
  open(`https://wa.me/${num.length === 10 ? "91" + num : num}?text=${encodeURIComponent(txt)}`, "_blank");
}
(function () {
  const _t = adToday;
  adToday = function (p, day) {
    const r = _t.apply(this, arguments);
    const d = day || dayKey(Date.now());
    p.insertAdjacentHTML("afterbegin", `<div class="row" style="justify-content:flex-end;gap:8px;margin-bottom:10px"><button class="btn ghost sm" id="wacopy">Copy list</button><button class="btn red sm" id="wasend">🟢 Send present list on WhatsApp</button></div>`);
    $("#wasend").onclick = () => sendDailyWa(d);
    $("#wacopy").onclick = () => navigator.clipboard.writeText(dailyWaText(d)).then(() => alert("Copied. Paste it in any WhatsApp chat or group."));
    return r;
  };
  ADMIN_PAGES.today = (p) => adToday(p);
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const S = API.db.settings, card = p.querySelector(".card");
    card?.insertAdjacentHTML("beforeend", `<label>WhatsApp number for the daily present list</label><input id="wanum" inputmode="numeric" placeholder="98XXXXXXXX (leave empty to choose the chat each time)" value="${esc(S.waNumber || "")}">`);
    $("#wanum")?.addEventListener("change", e => { API.requireAdmin(); S.waNumber = e.target.value.replace(/\D/g, "").slice(-12); API.saveSettings ? API.saveSettings(S) : LocalServer.save(); });
  };
})();
try { route(); } catch (e) {}
