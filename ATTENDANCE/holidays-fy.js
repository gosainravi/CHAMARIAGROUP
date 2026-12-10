/* Company holiday list per calendar year (Jan–Dec; changed from Apr–Mar on 10 Dec 2026): design it as a draft, then "Apply to company".
 * Active holidays = API.db.holidays (used by reports, calendar, attendance). Drafts = settings.holDraftCY[year] (old Apr–Mar drafts in settings.holDraft are not used) = [{date, name, type}].
 * Once a year's list is applied, the automatic Indian public-holiday import is switched off (settings.customHolidays). */
"use strict";

const fyOf = day => +day.slice(0, 4);
const fyRange = y => ({ from: `${y}-01-01`, to: `${y}-12-31`, label: `Jan – Dec ${y}` });
let HFY = null, HFD = null;   // selected calendar year, working copy of its list

const _autoInHolidaysFY = autoInHolidays;
autoInHolidays = function () { if (API.db.settings.customHolidays) return; return _autoInHolidaysFY(); };

function hfyActive(y) { const r = fyRange(y); return API.db.holidays.filter(h => h.date >= r.from && h.date <= r.to).sort((a, b) => a.date.localeCompare(b.date)); }
function hfyLoad(y) { const d = (API.db.settings.holDraftCY ||= {})[y]; HFY = y; HFD = (d || hfyActive(y)).map(h => ({ date: h.date, name: h.name, type: h.type || "Compulsory" })); }

function hfyCard() {
  const cur = fyOf(dayKey(Date.now())); if (HFY == null) hfyLoad(cur);
  const r = fyRange(HFY), draft = API.db.settings.holDraftCY?.[HFY], act = hfyActive(HFY);
  const st = draft ? `<span class="pill warn">Draft – not applied yet</span>` : act.length ? `<span class="pill ok">Active · ${act.length} holidays</span>` : `<span class="pill grey">No list yet</span>`;
  return `<div class="card" id="hfy"><div class="row" style="justify-content:space-between;gap:8px;flex-wrap:wrap"><h2 style="margin:0">Company holiday list</h2>
      <div class="row" style="gap:8px"><label style="margin:0">Year</label><select id="hfys" style="width:auto">${[cur - 1, cur, cur + 1, cur + 2].map(y => `<option value="${y}" ${y === HFY ? "selected" : ""}>${fyRange(y).label}</option>`).join("")}</select></div></div>
    <p class="muted small" style="margin:6px 0 10px">Design the list for the year, then press <b>Apply to company</b>. Until then it is a draft and attendance uses the active list. ${st}</p>
    <div class="scroll"><table class="tbl"><thead><tr><th style="width:170px">Date</th><th>Holiday</th><th style="width:150px">Type</th><th style="width:60px"></th></tr></thead><tbody>
    ${HFD.map((h, i) => `<tr><td><input type="date" data-f="date" data-i="${i}" value="${h.date}" min="${r.from}" max="${r.to}"></td><td><input data-f="name" data-i="${i}" value="${esc(h.name)}" placeholder="Holiday name"></td>
      <td><select data-f="type" data-i="${i}">${["Compulsory", "Optional"].map(t => `<option ${t === h.type ? "selected" : ""}>${t}</option>`).join("")}</select></td><td><button class="btn ghost sm" data-del="${i}" title="Remove">🗑</button></td></tr>`).join("")
      || `<tr><td colspan="4" class="muted" style="text-align:center;padding:18px">No holidays in this year's list.</td></tr>`}</tbody></table></div>
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-top:12px"><button class="btn ghost" id="hfadd">+ Add holiday</button><button class="btn ghost" id="hfcp">⧉ Copy from ${fyRange(HFY - 1).label}</button>
      <span style="flex:1"></span>${draft ? `<button class="btn ghost" id="hfdis">Discard draft</button>` : ""}<button class="btn ghost" id="hfsave">Save draft</button><button class="btn red" id="hfapp">✓ Apply to company</button></div>
    <div id="hfm"></div></div>`;
}
function hfyWire(p) {
  const box = p.querySelector("#hfy"), redraw = () => { box.outerHTML = hfyCard(); hfyWire(p); }, msg = t => box.querySelector("#hfm").innerHTML = t;
  box.querySelector("#hfys").onchange = e => { hfyLoad(+e.target.value); redraw(); };
  box.querySelectorAll("[data-f]").forEach(x => x.onchange = () => { HFD[+x.dataset.i][x.dataset.f] = x.value; });
  box.querySelectorAll("[data-del]").forEach(b => b.onclick = () => { HFD.splice(+b.dataset.del, 1); redraw(); });
  box.querySelector("#hfadd").onclick = () => { HFD.push({ date: "", name: "", type: "Compulsory" }); redraw(); box.ownerDocument.querySelector("#hfy tbody tr:last-child input")?.focus(); };
  box.querySelector("#hfcp").onclick = () => {
    const prev = ((API.db.settings.holDraftCY || {})[HFY - 1] || hfyActive(HFY - 1));
    if (!prev.length) return msg('<div class="err">The previous year has no holiday list to copy.</div>');
    if (HFD.length && !confirm("Replace this year's list with a copy of the previous year?")) return;
    HFD = prev.map(h => ({ date: (+h.date.slice(0, 4) + 1) + h.date.slice(4), name: h.name, type: h.type || "Compulsory" })).filter(h => !/-02-29$/.test(h.date));
    redraw(); msg('<div class="note">Copied with the same dates one year later. Festival dates move every year – please check each one, then Save draft or Apply.</div>');
  };
  const check = () => {
    const r = fyRange(HFY), bad = HFD.find(h => !h.date || !h.name.trim() || h.date < r.from || h.date > r.to);
    if (bad) return `Every holiday needs a name and a date inside ${r.label}.`;
    const seen = new Set(); for (const h of HFD) { if (seen.has(h.date)) return `Two holidays on ${fmtDay(h.date)} – keep one (you can join the names).`; seen.add(h.date); }
    return "";
  };
  box.querySelector("#hfsave").onclick = () => { const e = check(); if (e) return msg(`<div class="err">${esc(e)}</div>`);
    API.requireAdmin(); (API.db.settings.holDraftCY ||= {})[HFY] = HFD.map(h => ({ ...h, name: h.name.trim() })); LocalServer.save(); redraw(); msg('<div class="okm">Draft saved. Attendance still uses the active list until you apply it.</div>'); };
  box.querySelector("#hfdis") && (box.querySelector("#hfdis").onclick = () => { if (!confirm("Discard the draft and go back to the active list?")) return;
    API.requireAdmin(); delete API.db.settings.holDraftCY[HFY]; LocalServer.save(); hfyLoad(HFY); redraw(); });
  box.querySelector("#hfapp").onclick = () => {
    const e = check(); if (e) return msg(`<div class="err">${esc(e)}</div>`);
    const r = fyRange(HFY); if (!confirm(`Apply this list of ${HFD.length} holidays to the whole company for ${r.label}? It replaces the current holidays of that year.`)) return;
    API.requireAdmin(); const D = API.db;
    D.holidays = D.holidays.filter(h => h.date < r.from || h.date > r.to).concat(HFD.map(h => ({ date: h.date, name: h.name.trim(), type: h.type, src: "company" })));
    if (D.settings.holDraftCY) delete D.settings.holDraftCY[HFY]; D.settings.customHolidays = true;
    LocalServer.audit(API.me().id, "holidays-apply", `${r.label}: ${HFD.length}`); LocalServer.save(); route();
  };
}
const _adHolidaysFY = adHolidays;
adHolidays = function (p) {
  _adHolidaysFY(p);
  // the old quick "Add holiday" form and tap-to-remove list are replaced by the yearly list
  p.querySelectorAll(".card").forEach(c => { if (c.querySelector("#hf") || /^Holiday list/.test(c.querySelector("h2")?.textContent || "")) c.remove(); });
  (p.querySelector("#wocard") || p.firstElementChild)?.insertAdjacentHTML("afterend", hfyCard());
  hfyWire(p);
};
document.head.insertAdjacentHTML("beforeend", `<style>#hfy input[data-f="name"]{min-width:200px}#hfy td{vertical-align:middle}</style>`);
