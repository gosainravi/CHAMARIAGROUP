/* Daily IT work: the page. Rules are in core.js. */
"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const KEY = "daftarbox-dailywork";
const fresh = () => ({app:"daily-work", company:"", staff:[], branches:[{id:uid(), name:"Head office"}], cats:DW.CATEGORIES.map(name => ({id:uid(), name})), receivers:[], jobs:[], checks:{}});

let toastTimer;
function toast(text) { $("toast").textContent = text; $("toast").hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").hidden = true, 4000); }

/* ---------- Saved data ---------- */
function read() {
  const raw = localStorage.getItem(KEY);
  if (!raw) return fresh();
  try { const s = JSON.parse(raw); if (DW.validState(s)) return s; } catch (e) { /* handled below */ }
  // Never write over data we cannot read: keep a copy first.
  localStorage.setItem(KEY + "-unreadable-" + Date.now(), raw);
  alert("The saved records could not be read. A copy was kept in this browser, and the page has started empty. Restore your last backup from Setup.");
  return fresh();
}
let state = read();
// Applies one change to the newest saved data, so two open tabs do not overwrite each other.
function change(fn) {
  const next = read(), out = fn(next);
  if (out === false) return false;
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch (e) { alert("This could not be saved because the browser's storage is full or blocked. Download a backup from Setup."); return false; }
  state = next; draw(); return true;
}
addEventListener("storage", e => { if (e.key === KEY || String(e.key).startsWith("itCheckDashboard")) { state = read(); draw(); } });

const nameOf = (list, id) => (state[list].find(x => x.id === id) || {name:"-"}).name;
const staffName = id => nameOf("staff", id), branchName = id => nameOf("branches", id), catName = id => nameOf("cats", id);

/* ---------- Small HTML helpers ---------- */
const pill = s => `<span class="pill ${({Completed:"ok", Pending:"warn", "On hold":"bad"})[s] || ""}">${esc(s)}</span>`;
const pri = p => p === "High" ? '<span class="pill bad">High</span>' : esc(p);
const table = (head, rows, none) => rows.length ? `<table class="t"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.join("")}</tr>`).join("")}</tbody></table>` : `<p class="empty">${esc(none)}</p>`;
const td = (html, cls = "") => `<td class="${cls}">${html}</td>`;
const box = (title, body) => `<div class="box"><div class="box-h"><h2>${esc(title)}</h2></div><div class="scroll">${body}</div></div>`;
const stats = list => list.map(([n, label]) => `<div class="stat"><b>${esc(n)}</b><span>${esc(label)}</span></div>`).join("");
const time = l => l.a ? esc(l.a) + (l.b ? "–" + esc(l.b) : "") : "-";
const days = n => n === 0 ? "New" : n + (n === 1 ? " day" : " days");
function fill(el, items, first) {
  const old = $(el).value;
  $(el).innerHTML = (first === undefined ? "" : `<option value="">${esc(first)}</option>`) + items.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("");
  if (items.some(([v]) => v === old)) $(el).value = old;
}
const live = (list, keep) => state[list].filter(x => !x.off || x.id === keep).map(x => [x.id, x.name]);

/* ---------- Daily work ---------- */
let date = DW.today(), seenToday = date, editing = null;

function drawDay() {
  const now = DW.today(), S = DW.daySummary(state.jobs, date);
  $("date").value = date; $("date").max = now; $("next").disabled = date >= now; $("goToday").disabled = date === now;
  $("dayName").textContent = DW.nice(date) + (date === now ? " (today)" : "");
  $("needStaff").hidden = state.staff.some(p => !p.off);
  $("dayStats").innerHTML = stats([[S.jobs, "Jobs worked on"], [S.done, "Completed"], [S.open, "Still open"], [S.high, "High priority open"], [DW.hm(S.mins), "Time recorded"]]);
  const none = DW.missing(state.jobs, state.staff, date);
  $("missing").hidden = !none.length; $("missing").textContent = "No work entered on this day: " + none.map(p => p.name).join(", ");

  const who = j => td(esc(staffName(j.staff)) + `<span class="s">${esc(branchName(j.branch))}</span>`);
  const what = (j, l) => td(esc(j.work) + `<span class="s">${esc(catName(j.cat))}${j.by ? " · for " + esc(j.by) : ""}${l.r ? " · " + esc(l.r) : ""}</span>`, "work");
  const act = (j, label) => td(`<button class="btn ghost small" data-edit="${esc(j.id)}">${label}</button> <button class="btn ghost small" data-del="${esc(j.id)}">Delete</button>`, "nw");
  $("dayJobs").innerHTML = table(["Work", "Staff", "Priority", "Status", "Time", "Open for", ""], DW.workedOn(state.jobs, date)
    .sort((a, b) => (a.log[date].a || "99").localeCompare(b.log[date].a || "99"))
    .map(j => { const l = j.log[date]; return [what(j, l), who(j), td(pri(j.pri)), td(pill(l.s)), td(time(l), "nw"), td(l.s === DW.DONE ? "-" : days(DW.age(j, date)), "nw"), act(j, "Edit")]; }),
    "No work entered for this day yet.");
  $("dayCarried").innerHTML = table(["Work", "Staff", "Priority", "Open for", "Status", ""], DW.carried(state.jobs, date)
    .sort((a, b) => (b.pri === "High") - (a.pri === "High") || (a.created < b.created ? -1 : 1))
    .map(j => { const l = DW.asOf(j, date); return [what(j, l), who(j), td(pri(j.pri)), td(days(DW.age(j, date)), "nw"),
      td(`<select data-quick="${esc(j.id)}" aria-label="Status of ${esc(j.work)}">${DW.STATUSES.map(s => `<option${s === l.s ? " selected" : ""}>${s}</option>`).join("")}</select>`), act(j, "Update")]; }),
    "Nothing is pending from earlier days.");
  $("dayStaff").innerHTML = table(["Staff", "Jobs", "Completed", "Still open", "Time"], state.staff.filter(p => !p.off || state.jobs.some(j => j.staff === p.id && j.log[date]))
    .map(p => { const s = DW.daySummary(state.jobs.filter(j => j.staff === p.id), date); return [p.name, s.jobs, s.done, s.open, DW.hm(s.mins)].map(v => td(esc(v))); }),
    "Add your IT staff in Setup.");
}

function drawForm() {
  const j = editing && state.jobs.find(x => x.id === editing);
  if (editing && !j) return resetForm(); // deleted in another tab
  fill("fStaff", live("staff", j && j.staff), "Choose"); fill("fBranch", live("branches", j && j.branch)); fill("fCat", live("cats", j && j.cat));
  const again = j && !j.log[date];
  $("formTitle").textContent = !j ? "Add work" : again ? "Update carried forward work" : "Edit work";
  $("formSub").textContent = j ? "Started " + DW.nice(j.created) : "Saved under " + DW.nice(date);
  $("fSave").textContent = j ? "Save changes" : "Add work"; $("fCancel").hidden = !j;
}
function showTime() {
  const a = $("fStart").value, b = $("fEnd").value;
  $("fTime").textContent = a && b ? DW.hm(DW.minutes(a, b)) + (b < a ? ", ends the next day" : "") : "";
}
function resetForm() {
  editing = null;
  // Staff, branch and category stay chosen, because people usually enter several jobs in a row.
  ["fWork", "fBy", "fStart", "fEnd", "fRemarks"].forEach(id => $(id).value = "");
  $("fPri").value = "Normal"; $("fStatus").value = DW.DONE; showTime(); drawForm();
}
function edit(id) {
  const j = state.jobs.find(x => x.id === id); if (!j) return;
  editing = id; drawForm();
  const own = j.log[date], l = own || DW.asOf(j, date);
  Object.entries({fWork:j.work, fStaff:j.staff, fBranch:j.branch, fCat:j.cat, fBy:j.by, fPri:j.pri, fStatus:l.s, fStart:own ? l.a : "", fEnd:own ? l.b : "", fRemarks:l.r}).forEach(([k, v]) => $(k).value = v);
  showTime(); $("form").scrollIntoView({block:"center"}); $("fStatus").focus({preventScroll:true});
}
function setDate(d) {
  if (!DW.isDate(d)) return drawDay();
  if (editing) resetForm();
  date = d > DW.today() ? DW.today() : d; draw();
}
$("form").onsubmit = e => {
  e.preventDefault();
  const work = $("fWork").value.trim(), a = $("fStart").value, b = $("fEnd").value;
  if (!work) { $("fWork").value = ""; $("fWork").reportValidity(); return; }
  if (!!a !== !!b) { toast(a ? "Enter the end time too, or clear the start time." : "Enter the start time too, or clear the end time."); return; }
  const info = {staff:$("fStaff").value, branch:$("fBranch").value, cat:$("fCat").value, by:$("fBy").value.trim(), work, pri:$("fPri").value};
  const log = {s:$("fStatus").value, a, b, r:$("fRemarks").value.trim()}, id = editing;
  const ok = change(s => {
    if (!id) { s.jobs.push({id:uid(), created:date, ...info, log:{[date]:log}}); return; }
    const j = s.jobs.find(x => x.id === id); if (!j) return false;
    Object.assign(j, info); j.log[date] = log;
  });
  if (ok) { resetForm(); toast(id ? "Changes saved." : "Work added."); }
};
$("fCancel").onclick = resetForm;
$("fStart").oninput = $("fEnd").oninput = showTime;
$("date").onchange = () => setDate($("date").value);
$("prev").onclick = () => setDate(DW.addDays(date, -1));
$("next").onclick = () => setDate(DW.addDays(date, 1));
$("goToday").onclick = () => setDate(DW.today());
$("v-day").addEventListener("click", e => {
  const b = e.target.closest("[data-edit],[data-del]"); if (!b) return;
  if (b.dataset.edit) return edit(b.dataset.edit);
  const j = state.jobs.find(x => x.id === b.dataset.del); if (!j) return;
  const n = Object.keys(j.log).length;
  if (confirm(`Delete "${j.work.slice(0, 80)}"?` + (n > 1 ? ` Its updates on all ${n} days will be deleted.` : "") + " This cannot be undone.")) change(s => { s.jobs = s.jobs.filter(x => x.id !== j.id); });
});
$("v-day").addEventListener("change", e => {
  const id = e.target.dataset.quick; if (!id) return;
  const s = e.target.value;
  if (change(st => { const j = st.jobs.find(x => x.id === id); if (!j) return false; j.log[date] = {s, a:"", b:"", r:DW.asOf(j, date).r}; })) toast("Status saved: " + s + ".");
});
// A page left open overnight moves on to the new day.
document.addEventListener("visibilitychange", () => {
  const now = DW.today(); if (document.hidden || now === seenToday) return;
  if (date === seenToday && !editing && !$("fWork").value) date = now;
  seenToday = now; draw();
});

/* ---------- Reports ---------- */
let current = null;
const filters = () => ({from:$("rFrom").value, to:$("rTo").value, staff:$("rStaff").value, branch:$("rBranch").value, cat:$("rCat").value, status:$("rStatus").value});
const period = f => f.from === f.to ? DW.nice(f.from) : DW.nice(f.from) + " to " + DW.nice(f.to);
let preset = "Daily"; // set by the quick buttons, worked out from the dates otherwise
const reportName = () => preset + " IT work report";
function guessPreset() {
  const f = filters(); if (!DW.isDate(f.from) || !DW.isDate(f.to)) return;
  const month = f.from.slice(8) === "01" && DW.addDays(f.to, 1) === DW.addDays(f.from, 32).slice(0, 8) + "01";
  preset = f.from === f.to ? "Daily" : month ? "Monthly" : DW.daysBetween(f.from, f.to) === 6 ? "Weekly" : "Period";
}
// The System Check Dashboard (index.html) saves in this same browser, so its records are read directly.
function dashboard() {
  const data = {};
  Object.keys(localStorage).filter(k => k.startsWith("itCheckDashboard")).forEach(k => data[k] = localStorage.getItem(k));
  try { return DW.readChecks(data); } catch (e) { return {checks:{}, staff:[], branches:[], receivers:[]}; }
}
const allChecks = () => ({...state.checks, ...dashboard().checks});
const checkRows = (f, all = allChecks()) => Object.keys(all).filter(d => d >= f.from && d <= f.to).sort().flatMap(d => all[d].map(c => ({date:d, ...c})));

function setPeriod(q) {
  const t = DW.today(), m = t.slice(0, 8) + "01", last = DW.addDays(m, -1), w = DW.monday(t);
  const [a, b] = {today:[t, t], yesterday:[DW.addDays(t, -1), DW.addDays(t, -1)], week:[w, t], lastweek:[DW.addDays(w, -7), DW.addDays(w, -1)], month:[m, t], lastmonth:[last.slice(0, 8) + "01", last]}[q];
  $("rFrom").value = a; $("rTo").value = b; preset = /week/.test(q) ? "Weekly" : /month/.test(q) ? "Monthly" : "Daily"; drawReport();
}
function drawReport() {
  const all = list => state[list].map(x => [x.id, x.name + (x.off ? " (removed)" : "")]);
  fill("rStaff", all("staff"), "All staff"); fill("rBranch", all("branches"), "All branches"); fill("rCat", all("cats"), "All categories"); fill("rStatus", DW.STATUSES.map(s => [s, s]), "All statuses");
  $("rFrom").max = $("rTo").max = DW.today();
  const f = filters(); current = null;
  const bad = !DW.isDate(f.from) || !DW.isDate(f.to) ? "Choose both dates." : f.from > f.to ? "The From date is after the To date." : "";
  ["rPrint", "rExcel", "rMail"].forEach(id => $(id).disabled = !!bad);
  $("rInfo").textContent = bad; if (bad) { $("rBody").innerHTML = ""; return; }
  const r = DW.report(state.jobs, f), T = r.total, ck = checkRows(f);
  const chosen = [f.staff && staffName(f.staff), f.branch && branchName(f.branch), f.cat && catName(f.cat), f.status].filter(Boolean);
  current = {f, r, ck, chosen};
  $("pTitle").textContent = (state.company ? state.company + " – " : "") + reportName();
  $("rInfo").textContent = period(f) + (chosen.length ? " · " + chosen.join(", ") : "");
  const group = (title, rows, name) => box(title, table([title.replace("-wise", ""), "Jobs", "Completed", "Open", "Time"], rows.map(x => [name(x.id), x.jobs, x.done, x.open, DW.hm(x.mins)].map(v => td(esc(v)))), "No work in this period."));
  $("rBody").innerHTML = `<div class="stats">${stats([[T.jobs, "Total jobs"], [T.done, "Completed"], [T.open, "Still open"], [T.high, "High priority open"], [T.jobs ? Math.round(T.done / T.jobs * 100) + "%" : "-", "Completion"], [DW.hm(T.mins), "Time recorded"]])}</div>`
    + `<div class="two">${group("Staff-wise", r.staff, staffName)}${group("Category-wise", r.cats, catName)}</div>`
    + (r.branches.length > 1 ? group("Branch-wise", r.branches, branchName) : "")
    + box("Work still open", table(["Work", "Staff", "Branch", "Priority", "Status", "Started", "Open for", "Remarks"], r.open.map(x => [td(esc(x.job.work), "work"), td(esc(staffName(x.job.staff))), td(esc(branchName(x.job.branch))), td(pri(x.job.pri)), td(pill(x.status)), td(esc(DW.nice(x.job.created)), "nw"), td(days(x.age), "nw"), td(esc(x.remark))]), "Nothing is open."))
    + box("Work details", table(["Date", "Work", "Staff", "Branch", "Category", "Requested by", "Priority", "Status", "Time", "Remarks"], r.lines.map(x => [td(esc(DW.nice(x.date)), "nw"), td(esc(x.job.work), "work"), ...[staffName(x.job.staff), branchName(x.job.branch), catName(x.job.cat), x.job.by || "-"].map(v => td(esc(v))), td(pri(x.job.pri)), td(pill(x.log.s)), td(time(x.log), "nw"), td(esc(x.log.r))]), "No work in this period."))
    // Checks come from another tool and have no job category or status, so they are shown only in an unfiltered report.
    + (ck.length && !chosen.length ? box("System checks", table(["Date", "Check", "Checked by", "Branch", "Status", "Remarks"], ck.map(c => [td(esc(DW.nice(c.date)), "nw"), td(esc(c.check)), td(esc(c.by || "-")), td(esc(c.branch || "-")), td(`<span class="pill ${({ok:"ok", issue:"bad", pending:"warn"})[c.sid] || ""}">${esc(c.status)}</span>`), td(esc(c.r))]), "")) : "");
}
$("filters").onchange = e => { if (e.target.type === "date") guessPreset(); drawReport(); };
$("quick").onclick = e => { const q = e.target.dataset.q; if (q) setPeriod(q); };
$("rPrint").onclick = () => { const t = document.title; document.title = reportName() + " " + current.f.from + (current.f.to !== current.f.from ? " to " + current.f.to : ""); print(); document.title = t; };

function download(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
let excel;
const loadExcel = () => excel ||= new Promise((ok, no) => { const s = document.createElement("script"); s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js"; s.onload = () => ok(window.XLSX); s.onerror = () => { excel = null; no(); }; document.head.append(s); });
function sheets({f, r, ck, chosen}) {
  const T = r.total, hrs = n => Math.round(n / 60 * 100) / 100, grp = (label, rows, name) => [[], [label, "Jobs", "Completed", "Open", "Hours"], ...rows.map(x => [name(x.id), x.jobs, x.done, x.open, hrs(x.mins)])];
  const out = [
    ["Summary", [[(state.company ? state.company + " - " : "") + reportName()], [$("rInfo").textContent], [], ["Total jobs", T.jobs], ["Completed", T.done], ["Still open", T.open], ["High priority open", T.high], ["Hours recorded", hrs(T.mins)],
      ...grp("Staff", r.staff, staffName), ...grp("Category", r.cats, catName), ...grp("Branch", r.branches, branchName)]],
    ["Work details", [["Date", "Work", "Staff", "Branch", "Category", "Requested by", "Priority", "Status", "Start", "End", "Hours", "Remarks"], ...r.lines.map(x => [x.date, x.job.work, staffName(x.job.staff), branchName(x.job.branch), catName(x.job.cat), x.job.by, x.job.pri, x.log.s, x.log.a, x.log.b, hrs(DW.minutes(x.log.a, x.log.b)), x.log.r])]],
    ["Still open", [["Work", "Staff", "Branch", "Priority", "Status", "Started", "Days open", "Remarks"], ...r.open.map(x => [x.job.work, staffName(x.job.staff), branchName(x.job.branch), x.job.pri, x.status, x.job.created, x.age, x.remark])]]
  ];
  if (ck.length && !chosen.length) out.push(["System checks", [["Date", "Check", "Checked by", "Branch", "Status", "Remarks"], ...ck.map(c => [c.date, c.check, c.by, c.branch, c.status, c.r])]]);
  return out;
}
$("rExcel").onclick = async () => {
  const cur = current, all = sheets(cur), name = "IT work report " + cur.f.from + " to " + cur.f.to;
  try {
    const X = await loadExcel(), wb = X.utils.book_new();
    all.forEach(([title, rows]) => { const ws = X.utils.aoa_to_sheet(rows); ws["!cols"] = rows.reduce((w, r) => (r.forEach((v, i) => w[i] = Math.min(60, Math.max(w[i] || 10, String(v ?? "").length + 2))), w), []).map(wch => ({wch})); X.utils.book_append_sheet(wb, ws, title); });
    download(name + ".xlsx", new Blob([X.write(wb, {bookType:"xlsx", type:"array"})], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}));
  } catch (e) {
    // Offline: a plain file Excel can open. Text that looks like a formula is made harmless.
    const q = v => { let s = String(v ?? ""); if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
    download(name + ".csv", new Blob(["\ufeff" + all[1][1].map(r => r.map(q).join(",")).join("\r\n")], {type:"text/csv"}));
    toast("Excel support needs internet, so work details were saved as a CSV file.");
  }
};

/* ---------- Email ---------- */
function mailBody({f, r, ck, chosen}) {
  const T = r.total, g = (rows, name) => rows.map(x => `- ${name(x.id)}: ${x.jobs} jobs, ${x.done} completed, ${x.open} open, ${DW.hm(x.mins)}`);
  const out = ["Hello,", "", reportName(), $("rInfo").textContent, "", `Total jobs: ${T.jobs}`, `Completed: ${T.done}`, `Still open: ${T.open} (high priority: ${T.high})`, `Time recorded: ${DW.hm(T.mins)}`,
    "", "Staff-wise:", ...g(r.staff, staffName), "", "Work done:", ...r.lines.map(x => `- ${f.from === f.to ? "" : DW.nice(x.date) + " | "}${staffName(x.job.staff)} | ${x.job.work} | ${x.log.s}${x.log.r ? " | " + x.log.r : ""}`),
    "", "Still open:", ...(r.open.length ? r.open.map(x => `- ${x.job.work} | ${staffName(x.job.staff)} | ${x.job.pri} priority | ${x.status} | started ${DW.nice(x.job.created)}`) : ["- None"])];
  if (ck.length && !chosen.length) {
    const bad = ck.filter(c => c.sid !== "ok");
    out.push("", `System checks: ${ck.length} recorded, ${ck.length - bad.length} OK`, ...bad.map(c => `- ${DW.nice(c.date)} | ${c.check} | ${c.status}${c.r ? " | " + c.r : ""}`));
  }
  return [...out, "", "Regards,", state.company ? "IT Department, " + state.company : "IT Department"].join("\n");
}
$("rMail").onclick = () => {
  $("mailText").value = mailBody(current);
  $("mailTo").textContent = state.receivers.length ? "To: " + state.receivers.map(r => r.email).join(", ") : "No report receivers added yet. Add them in Setup, or type the address in Gmail.";
  $("mail").showModal();
};
const copyMail = () => navigator.clipboard.writeText($("mailText").value);
$("mailCopy").onclick = () => copyMail().then(() => toast("Report copied."), () => { $("mailText").select(); toast("Press Ctrl+C to copy the selected text."); });
$("mailOpen").onclick = () => {
  const to = state.receivers.map(r => r.email).join(","), subject = (state.company ? state.company + " - " : "") + reportName() + " - " + period(current.f);
  const link = body => "https://mail.google.com/mail/?view=cm&fs=1&to=" + encodeURIComponent(to) + "&su=" + encodeURIComponent(subject) + "&body=" + encodeURIComponent(body);
  let url = link($("mailText").value);
  if (url.length > 7000) { // too long for a Gmail link
    copyMail().catch(() => alert("The report could not be copied. Close Gmail, then use Copy text here."));
    url = link("The full report is copied. Press Ctrl+V here to paste it.");
  }
  window.open(url, "_blank", "noopener");
};
document.querySelector("[data-close]").onclick = () => $("mail").close();

/* ---------- Setup ---------- */
const USED = {staff:"staff", branches:"branch", cats:"cat"};
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
function addName(s, list, name) {
  name = name.trim(); if (!name) return false;
  const old = s[list].find(x => same(x.name, name));
  if (old) { if (!old.off) return false; delete old.off; return true; } // bring back someone removed earlier
  s[list].push({id:uid(), name}); return true;
}
function drawSetup() {
  Object.keys(USED).forEach(k => $("l-" + k).innerHTML = state[k].filter(x => !x.off).map(x => `<li>${esc(x.name)}<button data-ren="${esc(x.id)}" data-k="${k}">Rename</button><button data-rem="${esc(x.id)}" data-k="${k}">Remove</button></li>`).join(""));
  $("l-rec").innerHTML = state.receivers.map(r => `<li>${esc(r.email)}<button data-rec="${esc(r.email)}">Remove</button></li>`).join("");
  if (document.activeElement !== $("company")) $("company").value = state.company || "";
  const d = Object.keys(allChecks()).sort();
  $("ckInfo").textContent = d.length ? `Checks found for ${d.length} ${d.length === 1 ? "day" : "days"}, ${DW.nice(d[0])} to ${DW.nice(d[d.length - 1])}.` : "No checks recorded yet.";
}
document.querySelectorAll("[data-list]").forEach(form => form.onsubmit = e => {
  e.preventDefault(); const input = form.querySelector("input");
  if (!input.value.trim()) return;
  if (change(s => addName(s, form.dataset.list, input.value))) input.value = ""; else toast("That name is already in the list.");
});
$("addRec").onsubmit = e => { e.preventDefault(); const email = $("recEmail").value.trim(); if (change(s => { if (s.receivers.some(r => same(r.email, email))) return false; s.receivers.push({name:"", email}); })) $("recEmail").value = ""; else toast("That address is already in the list."); };
$("company").onchange = () => change(s => { s.company = $("company").value.trim(); });
$("v-setup").addEventListener("click", e => {
  const d = e.target.dataset;
  if (d.rec) return change(s => { s.receivers = s.receivers.filter(r => r.email !== d.rec); });
  const x = d.k && state[d.k].find(i => i.id === (d.ren || d.rem)); if (!x) return;
  if (d.ren) {
    const name = (prompt("New name", x.name) || "").trim(); if (!name || name === x.name) return;
    if (state[d.k].some(i => i !== x && same(i.name, name))) return toast("That name is already in the list.");
    return change(s => { s[d.k].find(i => i.id === x.id).name = name; });
  }
  if (d.k !== "staff" && state[d.k].filter(i => !i.off).length === 1) return toast("Keep at least one in this list.");
  const used = state.jobs.some(j => j[USED[d.k]] === x.id);
  if (confirm(`Remove "${x.name}" from the list?` + (used ? " Its past work stays in your reports." : ""))) change(s => { if (used) s[d.k].find(i => i.id === x.id).off = true; else s[d.k] = s[d.k].filter(i => i.id !== x.id); });
});
$("ckPeople").onclick = () => {
  const got = dashboard(); let n = 0;
  change(s => {
    n = got.staff.filter(x => addName(s, "staff", x)).length + got.branches.filter(x => addName(s, "branches", x)).length;
    got.receivers.forEach(r => { if (!s.receivers.some(x => same(x.email, r.email))) { s.receivers.push(r); n++; } });
    return n > 0;
  });
  toast(n ? `${n} ${n === 1 ? "name" : "names"} added.` : "Nothing new to add. People saved in the dashboard's Users tab are copied.");
};
$("bkSave").onclick = () => download("Daily IT Work Backup " + DW.today() + ".json", new Blob([JSON.stringify(state)], {type:"application/json"}));
$("bkFile").onchange = async () => {
  const file = $("bkFile").files[0]; if (!file) return;
  let s = null; try { s = JSON.parse(await file.text()); } catch (e) { /* reported below */ }
  if (!DW.validState(s)) alert("This is not a Daily IT Work backup file.");
  else if (window.DWSync && DWSync.online()) { if (confirm(`Add the ${s.jobs.length} jobs in this backup to the online data? Jobs that are in both are replaced by the backup. Nothing else is removed.`)) await DWSync.merge({[KEY]:s}); }
  else if (confirm(`Replace the ${state.jobs.length} jobs saved here with the ${s.jobs.length} jobs in this backup?`) && change(old => { Object.keys(old).forEach(k => delete old[k]); Object.assign(old, s); })) { resetForm(); toast("Backup restored."); }
  $("bkFile").value = "";
};

/* ---------- Sections ---------- */
const VIEWS = {day:() => { drawDay(); drawForm(); }, reports:drawReport, setup:drawSetup};
const view = () => { const v = location.hash.replace("#/", ""); return VIEWS[v] ? v : "day"; };
function draw() {
  const v = view();
  Object.keys(VIEWS).forEach(k => $("v-" + k).hidden = k !== v);
  document.querySelectorAll(".nav a").forEach(a => a.getAttribute("href") === "#/" + v ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  VIEWS[v]();
}
addEventListener("hashchange", () => { draw(); scrollTo(0, 0); });
fill("fPri", DW.PRIORITIES.map(p => [p, p])); fill("fStatus", DW.STATUSES.map(s => [s, s]));
$("rFrom").value = $("rTo").value = DW.today();
resetForm(); draw();
