/* Chamaria Group – Geo attendance: "Detailed Attendance Report" Excel export.
   Writes a real .xlsx in the browser (no library): per user one summary line + Status / InTime / OutTime / Duration / Late By / Early By / OT / Shift rows,
   one column per date. Status codes: P, A, A:P / P:A (half day), WO, WO-P (worked on week off), CH (holiday), CH-P, L (leave). */

/* ---------- tiny .xlsx writer (zip "store" + CRC32) ---------- */
const XL = (() => {
  const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = b => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
  const enc = new TextEncoder();
  function zip(files) {
    const parts = [], central = []; let off = 0;
    for (const [name, text] of files) {
      const data = enc.encode(text), nm = enc.encode(name), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true);
      parts.push(new Uint8Array(h.buffer), nm, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), nm);
      off += 30 + nm.length + data.length;
    }
    const cs = central.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cs, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }
  const x = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const col = n => { let s = ""; for (n++; n; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + (n - 1) % 26) + s; return s; };
  // styles: 0 plain · 1 bold · 2 bordered+wrap · 3 bold bordered+wrap · 4 bordered+wrap, yellow (week off, holiday) · 5 bordered+wrap, light pink (leave, not punched, late coming, early checkout)
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFFF00"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFD6E0"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf></cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  // rows: [{cells:[{v, s}], h}], widths: [n], merges: ["B1:D1"]
  function book(sheetName, rows, widths, merges, freezeRows = 7) {
    const sd = rows.map((r, i) => `<row r="${i + 1}"${r.h ? ` ht="${r.h}" customHeight="1"` : ""}>${(r.cells || []).map((c, j) => c == null ? "" :
      `<c r="${col(j)}${i + 1}" t="inlineStr"${c.s ? ` s="${c.s}"` : ""}><is><t xml:space="preserve">${x(c.v ?? "")}</t></is></c>`).join("")}</row>`).join("");
    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetViews><sheetView workbookViewId="0"><pane xSplit="1" ySplit="${freezeRows}" topLeftCell="B${freezeRows + 1}" activePane="bottomRight" state="frozen"/></sheetView></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${Math.abs(w)}" customWidth="1"${w < 0 ? ' hidden="1"' : ""}/>`).join("")}</cols><sheetData>${sd}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map(m => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : ""}</worksheet>`;
    return zip([
      ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ["xl/styles.xml", STYLES],
      ["xl/worksheets/sheet1.xml", sheet]
    ]);
  }
  return { book };
})();

/* ---------- report data ---------- */
const RPT_MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const rptDate = d => `${RPT_MON[+d.slice(5, 7) - 1]} ${+d.slice(8)}, ${d.slice(0, 4)}`;
const rptTime = ts => { if (!ts) return "--"; const d = new Date(ts); let h = d.getHours(); const ap = h >= 12 ? "PM" : "AM"; h = h % 12 || 12; return `${pad(h)}:${pad(d.getMinutes())} ${ap}${odTag(ts)}`; };
const rptDur = min => { min = Math.round(min); if (!(min > 0)) return "--"; const h = Math.floor(min / 60), m = min % 60; return h ? `${h} hr ${m} min` : `${m} min`; };
const r1 = n => (Math.round(n * 10) / 10).toFixed(1);

function detailedDay(e, d) {
  const today = dayKey(Date.now()), st = API.dayStatus(e, d);
  const r = dayRows(d).find(x => x.e.id === e.id), sh = shiftFor(e, d), off = sh === "OFF", hol = !!API.holiday(d);
  const out = { earlyAll: 0, status: "--", inT: "--", outT: "--", dur: "--", late: "--", early: "--", ot: "--", shift: off ? (e.shift || API.db.shifts[0]?.id || "WO") : sh?.id || "--", P: 0, A: 0, L: 0, mins: 0, lateM: 0, earlyM: 0, outside: "--", outM: 0, gps: "--", gpsM: 0 };
  if (!st || d > today) return out;
  const present = st === "Present" && r?.s.firstIn;
  // half-day leave (12 Dec 2026): "1" = first half on leave, "2" = second half on leave
  const lvH = API.leaveOn(e.id, d), half = lvH && lvH.half ? lvH.half : "";
  if (present) {
    const s = r.s, lastOut = s.lastOut && s.lastOut >= s.firstIn ? s.lastOut : null, span = lastOut ? (lastOut - s.firstIn) / 60000 : 0;
    out.inT = rptTime(s.firstIn); out.outT = rptTime(lastOut); out.dur = rptDur(span); out.mins = span;
    const om = Math.round((s.outside || 0) / 60000); if (om > 0) { out.outM = om; out.outside = rptDur(om); }
    const gm = Math.round((s.gpsOff || 0) / 60000); if (gm > 0) { out.gpsM = gm; out.gps = rptDur(gm); }
    // each time out of the geo-fence: Out – In (Admin information only, no effect on attendance)
    const xs = s.exitTimes || [], ns = s.entryTimes || [];
    if (xs.length) out.outTimes = xs.map((x, i) => { const back = ns.find(n => n > x && (xs[i + 1] == null || n <= xs[i + 1])); return `${rptTime(x)} – ${back ? rptTime(back) : "--"}`; }).join(", ");
    if (!off && !hol && sh && half) {
      // the leave half is not work time: late is counted from the middle of the shift (first half on leave),
      // early going up to the middle of the shift (second half on leave)
      const mid = shiftMid(sh), w = half === "1" ? { ...sh, start: mid } : { ...sh, end: mid };
      const lateM = lateMinsOf(s.firstIn, w), wn = toMin(w.end) <= toMin(w.start), nd = lastOut && dayKey(lastOut) > d;
      const earlyM = !lastOut ? 0 : nd ? (wn ? toMin(w.end) - minOf(lastOut) : 0) : wn ? 1440 - minOf(lastOut) + toMin(w.end) : toMin(w.end) - minOf(lastOut);
      if (lateM > 0) { out.late = rptDur(lateM); out.lateM = lateM; }
      if (earlyM > 0) { out.early = rptDur(earlyM); out.earlyM = earlyM; out.earlyAll = earlyM; }
      const halfMin = shiftMs(sh) / 120000;
      out.L = 0.5;
      if ((!lastOut && d < today) || (lastOut && halfMin && span < halfMin / 2)) { out.status = half === "1" ? "L:A" : "A:L"; out.A = 0.5; out.late = "--"; out.lateM = 0; out.early = "--"; out.earlyM = 0; out.earlyAll = 0; }
      else { out.status = half === "1" ? "L:P" : "P:L"; out.P = 0.5; }
    } else if (!off && !hol && sh) {
      const lateM = lateMinsOf(s.firstIn, sh), night = toMin(sh.end) <= toMin(sh.start), nextDay = lastOut && dayKey(lastOut) > d;
      // check-out after midnight: day shift = no early going; night shift = compare with the shift end next morning
      const earlyM = !lastOut ? 0 : nextDay ? (night ? toMin(sh.end) - minOf(lastOut) : 0) : night ? 1440 - minOf(lastOut) + toMin(sh.end) : toMin(sh.end) - minOf(lastOut);
      if (lateM > 0) { out.late = rptDur(lateM); out.lateM = lateM; }
      // early check-out: noted for everyone in its own "Early By" line, also on a half day (12 Dec 2026: shown on its own,
      // NOT added to late coming). Coming in early is never counted (lateMinsOf gives 0 before the shift start).
      if (earlyM > 0) { out.early = rptDur(earlyM); out.earlyM = earlyM; out.earlyAll = earlyM; }
      const full = shiftMs(sh) / 60000;
      // absent: no check-out on a past day, or less than half the shift worked → day is A and its late time is not counted
      if ((!lastOut && d < today) || (lastOut && full && span < full / 2)) { out.status = "A"; out.A = 1; out.late = "--"; out.lateM = 0; out.early = "--"; out.earlyM = 0; out.earlyAll = 0; }
      // half day: worked clearly short of the shift (more than 1.5 h less) → first or second half missing
      else if (lastOut && full && span < full - 90) { out.status = Math.max(lateM, 0) >= Math.max(earlyM, 0) ? "A:P" : "P:A"; out.P = 0.5; out.A = 0.5; }
      else { out.status = "P"; out.P = 1; }
    } else { out.status = off ? "WO-P" : "CH-P"; out.P = 1; }
    const ot = otMinutes({ ...r, shift: sh }); if (ot) out.ot = rptDur(ot);
    return out;
  }
  if (st === "Week Off") out.status = "WO";
  else if (st === "Holiday") out.status = "CH";
  else if (st === "Leave" && half) { out.status = d === today ? "L" : half === "1" ? "L:A" : "A:L"; out.L = 0.5; out.A = d === today ? 0 : 0.5; }   // half-day leave, other half not worked
  else if (st === "Leave") { out.status = "L"; out.L = 1; if (r?.s.firstIn) { out.inT = rptTime(r.s.firstIn); out.outT = rptTime(r.s.lastOut); out.workedOnLeave = true; } }   // punched on a leave day: stays L until Admin removes the day
  else if (st === "Absent") { out.status = "A"; out.A = 1; }
  // approved leave, no punch: "Leave applied" in the in / out time (20 Dec 2026)
  if (st === "Leave" && !r?.s.firstIn) { const w = leaveIO(e.id, d); if (w) { out.inT = w; out.outT = w; } }
  return out;
}

function detailedReport(from, to, emps) {
  if (window.syncCompanyGroups && syncCompanyGroups()) LocalServer.save();
  const days = daysBetween(from, to), n = days.length;
  const type = n <= 7 ? "Weekly Detailed Attendance Report" : "Monthly Detailed Attendance Report";
  const emailOf = id => API.db.employees.find(x => x.id === id)?.email || "";
  const now = new Date(), B = v => ({ v, s: 3 }), C = v => ({ v, s: 2 });
  const rows = [
    { cells: [{ v: "Company:" }, B(API.db.settings.company || "Chamaria Group"), B(""), B("")] },
    { cells: [{ v: "Report Type:" }, B(type), B(""), B("")] },
    { cells: [{ v: "Generated For:" }, B(`${rptDate(from)} - ${rptDate(to)}`), B(""), B("")] },
    { cells: [{ v: "Generated On:" }, B(`${rptDate(dayKey(now))} at ${rptTime(now)} Hrs`), B(""), B("")] },
    {}, {},
    { cells: ["User", "Employee Code", "User Email", "Reporting Manager Email", "Employee Type", "Days", ...days.map(rptDate), "Total Late Coming (Month)", "Total Early Going (Month)", "Allowed Late Coming (Month)", "Final Late Coming (Month)", "Half Day Penalty (Days)"].map(B) }
  ];
  const LINES = [["Status", "status"], ["InTime", "inT"], ["OutTime", "outT"], ["Duration", "dur"], ["Late By", "late"], ["Early By", "early"], ["OT", "ot"], ["Outside Office", "outside"], ["Out of Office (Out – In)", "outTimes"], ["GPS Off", "gps"], ["Shift", "shift"], ["OD", "od"], ["STL", "stl"], ["FGTP", "fgtp"]];
  for (const e of emps) {
    const per = days.map(d => detailedDay(e, d)), sum = k => per.reduce((s, x) => s + x[k], 0);
    // OD and short leave: shown on their own lines only, not used in the attendance calculation
    per.forEach((x, i) => { const L = k => (API.db.outduty || []).filter(o => o.empId === e.id && o.day === days[i] && (o.kind === "STL" || o.kind === "FGTP" ? o.kind : "OD") === k && !["Rejected", "Cancelled"].includes(o.status)).map(o => `${o.fromT}–${o.toT}`).join(", ") || "--"; x.od = L("OD"); x.stl = L("STL"); x.fgtp = L("FGTP"); });
    const summary = `Total Work Duration: ${r1(sum("mins") / 60)}) (Present: ${r1(sum("P"))}) (Absent: ${r1(sum("A"))}) (Late By Hrs: ${r1(sum("lateM") / 60)}) (Early Exit By Hrs: ${r1(sum("earlyM") / 60)}) (Leaves Taken: ${r1(sum("L"))}) (Outside Office Hrs: ${r1(sum("outM") / 60)}) (GPS Off Hrs: ${r1(sum("gpsM") / 60)})`;
    // late coming: only for users with a late coming rule (directly or through a user group)
    const rule = typeof lateRuleOf === "function" ? lateRuleOf(e) : null;
    // Total Late Coming (Month) = late coming minutes only; early going has its own total (12 Dec 2026) and no penalty
    const byMonth = {}; per.forEach((x, i) => { const m = days[i].slice(0, 7); byMonth[m] = (byMonth[m] || 0) + Math.max(x.lateM, 0); });
    const months = Object.keys(byMonth), lateTot = per.reduce((s, x) => s + Math.max(x.lateM, 0), 0), earlyTot = sum("earlyAll"), hm = m => rptDur(m) === "--" ? "0 min" : rptDur(m);
    let lateCells = [C(hm(lateTot)), C(hm(earlyTot)), C("No rule"), C("--"), C("--")];
    if (rule) {
      const A = +rule.allowMin || 0, step = +rule.step || 0, run = +rule.streakDays || 5, pen = +rule.penalty || 0;
      const lateNet = months.reduce((t, m) => t + Math.max(0, byMonth[m] - A), 0);
      // penalty per calendar month: after the free minutes every late coming = pen days;
      // within them, late by more than "step" min on "run" working days in a row = pen days (then the count restarts);
      // days without attendance (week off, holiday, leave, absent) neither break nor extend a run
      const used = {}, streak = {}; let penalty = 0;
      per.forEach((x, i) => {
        const m = days[i].slice(0, 7); if (!x.P) return;
        const late = x.lateM > 0 ? x.lateM : 0; used[m] = (used[m] || 0) + late;   // same total as "Total Late Coming" (late only)
        if (late && used[m] > A) { penalty += pen; streak[m] = 0; return; }
        if (late > step) { streak[m] = (streak[m] || 0) + 1; if (streak[m] === run) { penalty += pen; streak[m] = 0; } }
        else streak[m] = 0;
      });
      lateCells = [C(hm(lateTot)), C(hm(earlyTot)), C(hm(A * months.length)), C(hm(lateNet)), C(r1(penalty))];
    }
    // colours: week off + holiday = yellow (whole day); leave / not punched = light pink (whole day);
    // late coming = InTime + Late By pink; early checkout = OutTime + Early By pink
    const whole = per.map(x => (x.status === "WO" || x.status === "CH") ? 4 : (x.status === "L" || (x.status === "A" && x.inT === "--")) ? 5 : 0);
    const Y = (v, i, k) => ({ v, s: whole[i] || ((k === "inT" || k === "late") && per[i].lateM > 0) || ((k === "outT" || k === "early") && per[i].earlyAll > 0) ? (whole[i] || 5) : 2 });
    rows.push({ h: 30, cells: [C(e.name + (e.status !== "Active" ? " (Deactivated)" : "")), C(e.id), C(e.email || ""), C(emailOf(e.manager)), C(e.empType || e.dept || ""), C(summary), ...days.map((_, i) => Y("", i)), ...lateCells] });
    LINES.forEach(([label, k]) => rows.push({ cells: [null, null, null, null, null, C(label), ...per.map((x, i) => Y(x[k] ?? "--", i, k))] }));
    rows.push({}, {});
  }
  const merges = ["B1:D1", "B2:D2", "B3:D3", "B4:D4"];
  return { name: `${type.replace(/ /g, "_")}_${from}_to_${to}.xlsx`, blob: XL.book("Sheet1", rows, [30, 30, -40, -40, 20, 60, ...days.map(() => 20), 26, 26, 28, 26, 24], merges) };
}

/* ---------- button on Admin › Reports ---------- */
const _adReportsX = adReports;
adReports = function (p) {
  _adReportsX(p);
  const b = document.createElement("button"); b.className = "btn red"; b.id = "xlsd"; b.textContent = "Detailed Excel report";
  $("#xls").after(b);
  b.onclick = () => {
    const from = $("#rf").value, to = $("#rto").value, dep = $("#rd").value, one = $("#re").value;
    if (!from || !to || from > to) return alert("Choose a valid From and To date.");
    if (daysBetween(from, to).length > 62) return alert("Choose at most 62 days for the detailed report.");
    const emps = API.db.employees.filter(e => (!one || e.id === one) && (!dep || e.dept === dep) && (one || e.status === "Active" || API.db.events.some(x => x.empId === e.id && x.day >= from && x.day <= to)))
      .sort((a, b) => a.name.localeCompare(b.name));
    const r = detailedReport(from, to, emps), a = document.createElement("a");
    a.href = URL.createObjectURL(r.blob); a.download = r.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
};
