/* Shared lesson engine: tabs + canvas animation + Hindi voice narration */
const TAU = Math.PI * 2;
function txt(g, s, x, y, col = "#B4B4BE", size = 13, align = "left", bold = false) {
  g.fillStyle = col; g.font = `${bold ? "600 " : ""}${size}px system-ui,Segoe UI,sans-serif`; g.textAlign = align; g.fillText(s, x, y);
}
function box(g, x, y, w, h, fill, stroke, r = 10) {
  g.beginPath(); g.roundRect(x, y, w, h, r); if (fill) { g.fillStyle = fill; g.fill(); } if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1.5; g.stroke(); }
}
function line(g, x1, y1, x2, y2, col = "rgba(255,255,255,.25)", w = 2, dash) {
  g.strokeStyle = col; g.lineWidth = w; if (dash) g.setLineDash(dash); g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.setLineDash([]);
}
function dot(g, x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
function lerp(a, b, p) { return a + (b - a) * p; }
function along(pts, p) { // point along polyline, p 0..1
  const seg = []; let L = 0; for (let i = 1; i < pts.length; i++) { const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); seg.push(d); L += d; }
  let d = Math.max(0, Math.min(1, p)) * L; for (let i = 0; i < seg.length; i++) { if (d <= seg[i] || i === seg.length - 1) { const q = seg[i] ? d / seg[i] : 0; return [lerp(pts[i][0], pts[i + 1][0], q), lerp(pts[i][1], pts[i + 1][1], q)]; } d -= seg[i]; }
}
function packet(g, x, y, label, col = "#FFC93C", w) {
  g.font = "600 11px system-ui,Segoe UI,sans-serif"; const tw = w || g.measureText(label).width + 14;
  box(g, x - tw / 2, y - 11, tw, 22, col + "33", col, 6); txt(g, label, x, y + 4, col, 11, "center", true);
}
function device(g, x, y, kind, label, col = "#B4B4BE") {
  g.strokeStyle = col; g.lineWidth = 2;
  if (kind === "pc") { g.strokeRect(x - 22, y - 18, 44, 28); g.beginPath(); g.moveTo(x - 10, y + 16); g.lineTo(x + 10, y + 16); g.moveTo(x, y + 10); g.lineTo(x, y + 16); g.stroke(); }
  else if (kind === "server") { for (let i = 0; i < 3; i++) { g.strokeRect(x - 20, y - 22 + i * 14, 40, 12); dot(g, x + 13, y - 16 + i * 14, 2, "#2ECC71"); } }
  else if (kind === "cloud") { g.beginPath(); g.arc(x - 16, y + 4, 14, Math.PI * .5, Math.PI * 1.5); g.arc(x, y - 8, 18, Math.PI, 0); g.arc(x + 18, y + 4, 14, Math.PI * 1.5, Math.PI * .5); g.closePath(); g.stroke(); }
  else if (kind === "router") { g.beginPath(); g.ellipse(x, y, 26, 12, 0, 0, TAU); g.stroke(); line(g, x - 10, y, x + 10, y, col, 2); line(g, x, y - 6, x, y + 6, col, 2); }
  else if (kind === "switch") { g.strokeRect(x - 30, y - 10, 60, 20); for (let i = 0; i < 5; i++) dot(g, x - 20 + i * 10, y, 2.4, "#2ECC71"); }
  else if (kind === "fw") { box(g, x - 20, y - 26, 40, 52, "#3a1518", "#FF4757", 6); for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) g.strokeRect(x - 16 + c * 16 + (r % 2) * 8 - 4, y - 22 + r * 12, 16, 10); }
  else if (kind === "phone") { g.strokeRect(x - 10, y - 18, 20, 36); }
  if (label) txt(g, label, x, y + 40, "#F4F4F7", 12, "center");
}


/* drag-to-reorder tabs, saved per page */
function makeReorderable(nav, key, defaults, onChange){
  const saved = JSON.parse(localStorage.getItem(key) || "null");
  const order = saved && saved.length === defaults.length && defaults.every(d => saved.includes(d)) ? saved : defaults.slice();
  order.forEach(id => { const b = nav.querySelector(`[data-t="${id}"]`); if (b) nav.appendChild(b); });
  const reset = document.createElement("button"); reset.className = "reorder-reset"; reset.title = "Tabs ka default order"; reset.textContent = "↺ Order";
  reset.onclick = e => { e.stopPropagation(); localStorage.removeItem(key); defaults.forEach(id => nav.appendChild(nav.querySelector(`[data-t="${id}"]`))); nav.appendChild(reset); onChange && onChange(); };
  nav.appendChild(reset);
  let drag = null;
  nav.querySelectorAll("[data-t]").forEach(b => { b.draggable = true; b.title = "Pakad kar khisko — order badlo";
    b.addEventListener("dragstart", e => { drag = b; b.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; });
    b.addEventListener("dragend", () => { b.classList.remove("dragging"); drag = null; localStorage.setItem(key, JSON.stringify([...nav.querySelectorAll("[data-t]")].map(x => x.dataset.t))); onChange && onChange(); });
    b.addEventListener("dragover", e => { if (!drag || drag === b) return; e.preventDefault(); const r = b.getBoundingClientRect(); nav.insertBefore(drag, e.clientX < r.left + r.width / 2 ? b : b.nextSibling); }); });
}

function Lesson(cfg) {
  const $ = s => document.querySelector(s);
  document.title = cfg.title + " — IT Learning | Chamaria Group";
  document.body.innerHTML = `<div class="wrap">
    <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><h1 style="margin-right:auto">${cfg.title} <span>— ${cfg.tag}</span></h1>
    <span class="lang" id="lang"><button data-l="hi">Hinglish</button><button data-l="en">English</button></span></div>
    <p class="sub" id="sub"></p>
    <nav class="tabs" id="tabs" role="tablist">${cfg.topics.map(t => `<button role="tab" data-t="${t.id}">${t.tab}</button>`).join("")}</nav>
    <div id="panel"></div></div>`;
  const V = { on: false, auto: true, utt: null };
  let LANG = localStorage.getItem("itl-lang") || "hi";
  function setLang(l){ LANG=l; localStorage.setItem("itl-lang",l); document.querySelectorAll("#lang button").forEach(b=>b.classList.toggle("on",b.dataset.l===l));
    $("#sub").innerHTML = l==="en" && cfg.subEn ? cfg.subEn : cfg.sub; const c=$("#info"); if(c && cur) c.innerHTML = l==="en" && cur.en ? cur.en : cur.html; }
  let cur = null, cv, g, last = 0;
  const hindi = () => { const vs = speechSynthesis.getVoices(); return vs.find(v => /hi[-_]IN/i.test(v.lang)) || vs.find(v => /^hi/i.test(v.lang)); };
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
  function stop() { if ("speechSynthesis" in window) speechSynthesis.cancel(); V.on = false; ui(); }
  function ui() { const b = $("#vPlay"); if (!b) return; b.textContent = V.on ? "⏹ Roko" : "🔊 Hindi mein suno"; b.classList.toggle("ghost", V.on); }
  function speak() {
    if (!("speechSynthesis" in window)) { alert("Is browser mein awaaz ka feature nahi hai. Chrome ya Edge use karein."); return; }
    speechSynthesis.cancel(); const say = typeof cur.say === "function" ? cur.say() : cur.say;
    const parts = say.split(/(?<=[।?!])\s+/).filter(Boolean); V.on = true; ui();
    if (!hindi()) $("#vNow").innerHTML = `<b style="color:var(--e)">Hindi voice nahi mili</b> — Chrome (Google हिन्दी) ya Edge use karein.`;
    parts.forEach((s, i) => { const u = new SpeechSynthesisUtterance(s); u.lang = "hi-IN"; const v = hindi(); if (v) u.voice = v; u.rate = +$("#vRate").value;
      u.onstart = () => { $("#vNow").innerHTML = `<span class="speaking">🗣️ ${s}</span>`; if (cur.onSay) cur.onSay(i, parts.length); };
      u.onend = () => { if (i === parts.length - 1) { V.on = false; ui(); $("#vNow").textContent = "✔ Poora samjha diya. Dobara sunne ke liye button dabao."; } };
      speechSynthesis.speak(u); });
  }
  function show(id) {
    cur = cfg.topics.find(t => t.id === id) || cfg.topics[0];
    document.querySelectorAll("#tabs button").forEach(b => b.setAttribute("aria-selected", b.dataset.t === cur.id));
    $("#panel").innerHTML = `<div class="panel">
      <div class="card"><div class="voice"><button class="btn" id="vPlay">🔊 Hindi mein suno</button>
        <label class="ck">Speed <input type="range" id="vRate" min="0.6" max="1.4" step="0.1" value="${V.rate || 0.95}" style="width:90px"></label>
        <label class="ck"><input type="checkbox" id="vAuto" ${V.auto ? "checked" : ""}> Tab badalte hi bolo</label>
        <div class="now" id="vNow" style="flex-basis:100%">Button dabao — ye topic Hindi mein bol kar samjhaya jayega.</div></div>
        <canvas id="cv" width="760" height="${cur.h || 380}"></canvas>${cur.controls ? `<div class="bar">${cur.controls}</div>` : ""}</div>
      <div class="card" id="info"></div></div>`;
    setLang(LANG);
    cv = $("#cv"); g = cv.getContext("2d");
    $("#vPlay").onclick = () => { if (V.on) stop(); else { V.played = true; speak(); } };
    $("#vRate").oninput = e => V.rate = +e.target.value;
    $("#vAuto").onchange = e => V.auto = e.target.checked;
    history.replaceState(null, "", "#" + cur.id);
    cur.st = {}; if (cur.init) cur.init(cur.st, $);
    const wasOn = V.on; stop(); if (V.auto && (wasOn || V.played)) speak();
  }
  $("#lang").onclick = e => { const b = e.target.closest("button"); if (b) setLang(b.dataset.l); };
  makeReorderable($("#tabs"), "itl-order-" + cfg.title, cfg.topics.map(t => t.id));
  $("#tabs").onclick = e => { const b = e.target.closest("button"); if (b) show(b.dataset.t); };
  const first = location.hash.slice(1); show.started = false; show(cfg.topics.some(t => t.id === first) ? first : cfg.topics[0].id);
  function loop(ms) { const t = ms / 1000, dt = Math.min(.1, t - last); last = t;
    try { g.clearRect(0, 0, cv.width, cv.height); cur.draw(g, t, cv.width, cv.height, dt, cur.st); } catch (e) { console.error(e); }
    requestAnimationFrame(loop); }
  requestAnimationFrame(loop);
  window.addEventListener("pagehide", () => { if ("speechSynthesis" in window) speechSynthesis.cancel(); });
}
