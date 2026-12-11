/* Attendance records start date (11 Dec 2026)
 * Admin → Settings → "Attendance records start from": punches and regularisation requests dated before this day
 * are not shown anywhere in the portal or the app (reports, calendars, user screens). NOTHING is deleted: the
 * records stay on the server exactly as they are, and clearing the date shows them again. Photos and the face
 * references used for face matching are not touched. Before the date is set, Admin downloads a CSV backup.
 * Days before the date have no status (blank), not "Absent".
 * cloud.js asks recordHidden() for every record it receives and leaves hidden ones out of the sync list, so a
 * hidden record is never deleted from the server by accident. */
(function () {
  const from = () => String(API.db.settings?.recordsFrom || "");
  // server mode: app.js declares `const CLOUD` – a global binding, not a window property (11 Dec 2026 fix)
  const onServer = () => (typeof CLOUD !== "undefined" ? !!CLOUD : true);
  // coll = local collection name ("events" | "regs")
  window.recordHidden = function (coll, d) {
    const f = from(); if (!f || !d || (coll !== "events" && coll !== "regs")) return false;
    const day = d.day || (d.ts ? dayKey(d.ts) : "");
    return !!day && day < f;
  };
  // demo / local data (no server): leave hidden records out of memory
  function forgetLocal() {
    if (onServer()) return;   // server data: cloud.js drops hidden records from memory AND the sync list
    for (const k of ["events", "regs"]) { const a = API.db[k]; if (!Array.isArray(a)) continue; let j = 0; for (const x of a) if (!recordHidden(k, x)) a[j++] = x; a.length = j; }
  }
  forgetLocal();

  // no status before the start date
  const _ds = API.dayStatus;
  API.dayStatus = function (emp, day) { const f = from(); if (f && day < f) return null; return _ds.apply(this, arguments); };

  const csvCell = v => { v = v == null ? "" : String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  const hm = ts => ts ? new Date(ts).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }) : "";
  function backup(f) {
    const D = API.db, emp = id => D.employees.find(e => e.id === id), off = id => D.offices.find(o => o.id === id)?.name || id || "";
    const evs = (D.events || []).filter(e => (e.day || dayKey(e.ts)) < f).sort((a, b) => a.ts - b.ts);
    const rgs = (D.regs || []).filter(r => (r.day || dayKey(r.ts)) < f).sort((a, b) => a.ts - b.ts);
    const rows = [["Record", "Employee", "Employee ID", "Department", "Date", "Time", "Type", "Method", "Site", "Latitude", "Longitude", "Distance (m)", "Flags / status", "Reason / note", "Record ID"]];
    evs.forEach(e => { const p = emp(e.empId); rows.push(["Punch", p?.name || "", e.empId, p?.dept || "", e.day || dayKey(e.ts), hm(e.ts), e.type || e.kind || "", e.method || (e.photo ? "camera" : ""), off(e.office), e.lat ?? "", e.lng ?? "", e.dist ?? "", (e.flags || []).join(" / ") + (e.reg ? " regularised" : "") + (e.offline ? " offline" : ""), e.note || "", e.id || ""]); });
    rgs.forEach(r => { const p = emp(r.empId); rows.push(["Regularisation", p?.name || "", r.empId, p?.dept || "", r.day || "", [r.inT, r.outT].filter(Boolean).join(" – "), "", "", "", "", "", "", r.status || "", r.reason || "", r.id || ""]); });
    download(`Attendance backup before ${f}.csv`, "﻿" + rows.map(r => r.map(csvCell).join(",")).join("\r\n"));
    return { evs: evs.length, rgs: rgs.length };
  }
  window.recordsBackup = backup;

  if (typeof adSettings === "function") {
    const _s = adSettings;
    adSettings = function (p) {
      _s(p);
      const S = API.db.settings, f = from();
      p.insertAdjacentHTML("beforeend", `<div class="card" id="rsc"><h2>Attendance records start from</h2>
        <p class="muted small">Punches and regularisation requests before this date are hidden everywhere (portal, app, reports), and those days show no status. Nothing is deleted – the records and photos stay on the server, face matching is not affected, and clearing the date shows them again. A CSV backup is downloaded first.</p>
        <div class="row" style="align-items:flex-end;gap:10px;flex-wrap:wrap"><div><label>Start date</label><input type="date" id="rsd" value="${f}"></div>
        <button class="btn red" id="rsa">Download backup and apply</button>${f ? `<button class="btn ghost" id="rsx">Show all records again</button>` : ""}</div>
        <div id="rsm">${f ? `<p class="small">Now: records before <b>${typeof fmtDay === "function" ? fmtDay(f) : f}</b> are hidden.</p>` : ""}</div></div>`);
      const done = async msg => {
        API.saveSettings ? API.saveSettings(S) : LocalServer.save();
        $("#rsm", p).innerHTML = `<div class="okm">${msg}</div>`;
        if (onServer()) { await new Promise(r => setTimeout(r, 400)); await window.CLOUD_STATE?.pending; setTimeout(() => location.reload(), 600); }
        else { forgetLocal(); }
      };
      $("#rsa", p).onclick = async () => {
        API.requireAdmin(); const d = $("#rsd", p).value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return alert("Pick the start date.");
        if (d > dayKey(Date.now())) return alert("The start date can't be in the future.");
        const n = backup(d);
        if (!confirm(`Backup downloaded: ${n.evs} punches and ${n.rgs} regularisation requests before ${d}.\n\nHide them from the portal and the app now? Nothing is deleted from the server.`)) return;
        S.recordsFrom = d; LocalServer.audit(API.me().id, "settings", `attendance records start from ${d} (hidden: ${n.evs} punches, ${n.rgs} regularisations; backup downloaded)`);
        done(`Done. Records before ${d} are hidden.${onServer() ? " Reloading…" : ""}`);
      };
      const x = $("#rsx", p); if (x) x.onclick = () => {
        API.requireAdmin(); if (!confirm("Show all old punches and regularisation requests again?")) return;
        delete S.recordsFrom; LocalServer.audit(API.me().id, "settings", "attendance records start date cleared (all records shown)");
        done(`All records are shown again.${onServer() ? " Reloading…" : " Reload the page to see them."}`);
      };
    };
    if (typeof ADMIN_PAGES !== "undefined" && ADMIN_PAGES.settings) ADMIN_PAGES.settings = q => adSettings(q);
  }
})();
