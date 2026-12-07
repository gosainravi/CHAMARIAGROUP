/* Data retention: attendance records (punches, GPS points, photos, regularisations, leaves, notes) are kept for
   3, 6 or 12 months (default 6). Each day, once Admin opens the portal, records older than that are deleted,
   so the oldest day drops off day by day. Employees, sites and settings are never deleted.
   The audit log is always kept for at least 12 months. */
const RETAIN = {
  months: () => { const v = +(API.db.company?.retainMonths || API.db.settings.retainMonths); return [3, 6, 12].includes(v) ? v : 6; },
  cutoffDay(m = RETAIN.months()) { const d = new Date(); d.setMonth(d.getMonth() - m); return dayKey(d.getTime()); },
  cutoffTs(m) { return new Date(RETAIN.cutoffDay(m) + "T00:00").getTime(); },
  // remove old records from this browser's copy
  local() {
    const D = API.db, cut = RETAIN.cutoffTs(), aCut = RETAIN.cutoffTs(Math.max(12, RETAIN.months()));
    let n = 0; const liveIds = new Set(D.employees.filter(isLive).map(e => e.id));
    const keep = (k, f) => { if (!Array.isArray(D[k])) return; const b = D[k].length; D[k] = D[k].filter(f); n += b - D[k].length; };
    keep("events", x => !(x.ts < cut)); keep("samples", x => !(x.ts < cut) && !(liveIds.has(x.empId) && x.ts < Date.now() - liveDays() * 864e5)); keep("regs", x => !(x.ts < cut)); keep("outduty", x => !(x.ts < cut));
    keep("leaves", x => !(x.to && x.to < RETAIN.cutoffDay())); keep("notes", x => !(x.ts < cut)); keep("audit", x => !(x.ts < aCut));
    return n;
  },
  async run(force) {
    const me = API.me(), S = API.db.settings, today = dayKey(Date.now());
    if (!me || !isAdminRole(me.role) || (!force && S.lastPurge === today)) return 0;
    let n = RETAIN.local();
    if (window.cloudPurge && window.CLOUD_STATE?.admin) n += await window.cloudPurge(RETAIN.cutoffTs(), RETAIN.cutoffTs(Math.max(12, RETAIN.months())));
    S.lastPurge = today; S.lastPurgeCount = n;
    if (n) LocalServer.audit(me.id, "retention", `${n} records older than ${RETAIN.cutoffDay()} deleted`);
    LocalServer.save();
    return n;
  }
};
(function () {
  // once a day, a few seconds after Admin opens the portal
  setInterval(() => { if (window.cloudReady || !window.CLOUD_STATE) RETAIN.run().catch(e => console.warn("retention", e.message)); }, 60000);
  setTimeout(() => { if (window.cloudReady || !window.CLOUD_STATE) RETAIN.run().catch(() => {}); }, 8000);
  const _s = adSettings;
  adSettings = function (p) {
    _s(p);
    const S = API.db.settings, card = p.querySelector(".card");
    card?.insertAdjacentHTML("beforeend", `<label>Keep attendance data for</label>
      <select id="retm">${[3, 6, 12].map(m => `<option value="${m}" ${m === RETAIN.months() ? "selected" : ""}>${m} months</option>`).join("")}</select>
      <label>Live tracking history</label>
      <select id="livd">${LIVE_PACKS.map(d => `<option value="${d}" ${d === liveDays() ? "selected" : ""} ${d > liveMax() ? "disabled" : ""}>${d} days${d > liveMax() ? " (needs live tracking package)" : ""}</option>`).join("")}</select>
      <p class="muted small">For users with live tracking on. Your package allows up to ${liveMax()} days; contact Geo Attendance for a bigger package.</p>
      <p class="muted small" id="retnote">Punches, GPS points, photos, leaves and regularisations older than this are deleted day by day (now: before ${fmtDay(RETAIN.cutoffDay())}). Employees, sites and settings are kept.${S.lastPurge ? ` Last clean-up ${fmtDay(S.lastPurge)}: ${S.lastPurgeCount || 0} records.` : ""}</p>`);
    $("#livd")?.addEventListener("change", e => { API.requireAdmin(); const d = +e.target.value; if (d > liveMax()) { e.target.value = liveDays(); return; } S.liveDays = d; LocalServer.audit(API.me().id, "live-days", String(d)); LocalServer.save(); RETAIN.run(true).then(() => alert(`Live tracking history: ${d} days.`)); });
    $("#retm")?.addEventListener("change", e => {
      API.requireAdmin();
      const m = +e.target.value;
      if (m < RETAIN.months() && !confirm(`Records before ${fmtDay(RETAIN.cutoffDay(m))} will be deleted permanently. Continue?`)) { e.target.value = RETAIN.months(); return; }
      S.retainMonths = m; LocalServer.save();
      RETAIN.run(true).then(n => { alert(`Saved. ${n} old records deleted.`); route(); });
    });
  };
})();
try { route(); } catch (e) {}
