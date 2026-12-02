/* Daftarbox Audio Studio – multi-track, sample-accurate audio editor. Everything runs locally. */
(function () {
  "use strict";
  const SX = window.SX, AK = window.AK, FXL = SX.FX, db2g = SX.db2g, g2db = SX.g2db;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const COLORS = ["#4f8cff", "#3ecf8e", "#ffb547", "#ff6b9a", "#a78bfa", "#38d0e0", "#ff8a4c", "#c4e04f"];
  const HEAD = 15; /* clip title bar height */
  let uid = 1; const nid = p => (p || "") + (uid++);

  /* ---------------- state ---------------- */
  const P = { name: "Untitled project", sr: 48000, fps: 30, bpm: 120, beats: 4, master: 0, tracks: [], markers: [] };
  const V = { spp: 600, scroll: 0, ph: 0, sel: null, clips: new Set(), track: null, tool: "select", snap: true, snapTo: "edges", ripple: true, vzoom: 1, vscale: "lin", fmt: "hms", follow: true, loop: false, rate: 1, hover: -1 };
  const BIN = []; /* {buf} */
  let noiseProfile = null, clipboard = null;

  /* ---------------- buffers & peaks ---------------- */
  function mkBuf(ch, sr, name) { return { id: nid("b"), sr: sr, ch: ch, name: name || "audio", _pk: null, _ab: null }; }
  const blen = b => b.ch[0].length;
  function peaks(b) {
    if (b._pk) return b._pk;
    const lv = []; let B = 64;
    const l0 = b.ch.map(d => { const n = Math.ceil(d.length / B), mn = new Float32Array(n), mx = new Float32Array(n); for (let i = 0; i < n; i++) { let lo = 1, hi = -1; const e = Math.min(d.length, (i + 1) * B); for (let j = i * B; j < e; j++) { const v = d[j]; if (v < lo) lo = v; if (v > hi) hi = v; } mn[i] = lo; mx[i] = hi; } return { mn, mx }; });
    lv.push({ B, ch: l0 });
    while (lv[lv.length - 1].ch[0].mn.length > 4) {
      const pv = lv[lv.length - 1]; B *= 4;
      lv.push({ B, ch: pv.ch.map(p => { const n = Math.ceil(p.mn.length / 4), mn = new Float32Array(n), mx = new Float32Array(n); for (let i = 0; i < n; i++) { let lo = 1, hi = -1; for (let j = i * 4; j < Math.min(p.mn.length, i * 4 + 4); j++) { if (p.mn[j] < lo) lo = p.mn[j]; if (p.mx[j] > hi) hi = p.mx[j]; } mn[i] = lo; mx[i] = hi; } return { mn, mx }; }) });
    }
    return (b._pk = lv);
  }
  function touchPeaks(b, i0, i1) { /* after pencil edits */
    const lv = b._pk; if (!lv) return; b._ab = null;
    let a = Math.floor(i0 / 64), z = Math.floor(i1 / 64);
    lv.forEach((L, li) => {
      L.ch.forEach((p, k) => {
        for (let i = a; i <= z && i < p.mn.length; i++) {
          let lo = 1, hi = -1;
          if (li === 0) { const d = b.ch[k]; for (let j = i * 64; j < Math.min(d.length, i * 64 + 64); j++) { if (d[j] < lo) lo = d[j]; if (d[j] > hi) hi = d[j]; } }
          else { const q = lv[li - 1].ch[k]; for (let j = i * 4; j < Math.min(q.mn.length, i * 4 + 4); j++) { if (q.mn[j] < lo) lo = q.mn[j]; if (q.mx[j] > hi) hi = q.mx[j]; } }
          p.mn[i] = lo; p.mx[i] = hi;
        }
      });
      a = Math.floor(a / 4); z = Math.floor(z / 4);
    });
  }
  function getAB(b) {
    if (b._ab) return b._ab;
    const ab = new AudioBuffer({ length: Math.max(1, blen(b)), numberOfChannels: b.ch.length, sampleRate: b.sr });
    b.ch.forEach((d, i) => ab.copyToChannel(d, i));
    return (b._ab = ab);
  }

  /* ---------------- time formatting ---------------- */
  const pad = (n, w) => String(n).padStart(w || 2, "0");
  function fmt(s, f) {
    f = f || V.fmt; const sr = P.sr, sec = s / sr, neg = sec < 0 ? "-" : ""; let a = Math.abs(sec);
    if (f === "samples") return String(Math.round(s));
    if (f === "sec") return sec.toFixed(6);
    if (f === "frames") return String(Math.floor(sec * P.fps + 1e-9));
    if (f === "bars") { const bt = a * P.bpm / 60; return neg + (Math.floor(bt / P.beats) + 1) + "|" + (Math.floor(bt % P.beats) + 1) + "|" + pad(Math.floor((bt % 1) * 100)); }
    const h = Math.floor(a / 3600), m = Math.floor(a / 60) % 60, ss = Math.floor(a) % 60;
    if (f === "smpte") return neg + pad(h) + ":" + pad(m) + ":" + pad(ss) + ":" + pad(Math.floor((a % 1) * P.fps + 1e-9));
    return neg + pad(h) + ":" + pad(m) + ":" + pad(ss) + "." + pad(Math.floor((a % 1) * 1000 + 1e-6), 3);
  }
  function parseT(str, f) {
    f = f || V.fmt; str = String(str).trim(); if (!str) return NaN; const sr = P.sr;
    if (f === "samples") return Math.round(+str);
    if (f === "frames") return Math.round(+str / P.fps * sr);
    if (f === "sec") return Math.round(+str * sr);
    if (f === "bars") { const p = str.split("|").map(Number); return Math.round((((p[0] || 1) - 1) * P.beats + ((p[1] || 1) - 1) + (p[2] || 0) / 100) * 60 / P.bpm * sr); }
    const p = str.split(":"); let fr = 0;
    if (f === "smpte" && p.length === 4) fr = +p.pop() / P.fps;
    let sec = 0; p.forEach(x => sec = sec * 60 + parseFloat(x || 0));
    return Math.round((sec + fr) * sr);
  }
  const fsec = s => (s / P.sr).toFixed(3) + " s";

  /* ---------------- DOM refs ---------------- */
  const scrollEl = $("#tlscroll"), lanes = $("#lanes"), tc = $("#tc"), oc = $("#oc"), ruler = $("#ruler"), heads = $("#heads");
  const tx = tc.getContext("2d"), ox = oc.getContext("2d"), rx = ruler.getContext("2d");
  let W = 800, H = 400, DPR = 1;

  /* ---------------- project helpers ---------------- */
  const tById = id => P.tracks.find(t => t.id === id);
  function clipById(id) { for (const t of P.tracks) for (const c of t.clips) if (c.id === id) return { t, c }; return null; }
  const cEnd = c => c.start + c.len;
  function projEnd() { let e = 0; P.tracks.forEach(t => t.clips.forEach(c => { if (cEnd(c) > e) e = cEnd(c); })); P.markers.forEach(m => { e = Math.max(e, m.e || m.s); }); return e; }
  function trackY(t) { let y = 0; for (const x of P.tracks) { if (x === t) return y; y += x.h; } return y; }
  function trackAt(y) { let acc = 0; for (const t of P.tracks) { if (y >= acc && y < acc + t.h) return t; acc += t.h; } return null; }
  function totalH() { return P.tracks.reduce((a, t) => a + t.h, 0); }
  function newTrack(name, at) {
    const t = { id: nid("t"), name: name || "Track " + (P.tracks.length + 1), color: COLORS[P.tracks.length % COLORS.length], gain: 0, pan: 0, mute: false, solo: false, arm: false, h: 120, view: "wave", clips: [] };
    if (at == null) P.tracks.push(t); else P.tracks.splice(at, 0, t);
    return t;
  }
  function newClip(buf, start, name) { return { id: nid("c"), buf, start: Math.max(0, Math.round(start)), off: 0, len: blen(buf), gain: 0, fi: 0, fo: 0, name: name || buf.name }; }
  const sortClips = t => t.clips.sort((a, b) => a.start - b.start);
  const frameS = () => P.sr / P.fps;

  /* ---------------- history ---------------- */
  const HIST = []; let hi = -1;
  function snapState() { return { tracks: P.tracks.map(t => Object.assign({}, t, { clips: t.clips.map(c => Object.assign({}, c)) })), markers: P.markers.map(m => Object.assign({}, m)) }; }
  function commit(label) {
    HIST.splice(hi + 1); HIST.push({ label, state: snapState(), time: new Date() }); if (HIST.length > 150) HIST.shift(); hi = HIST.length - 1;
    afterChange();
  }
  function restore(i) {
    if (i < 0 || i >= HIST.length) return; hi = i; const s = HIST[i].state;
    P.tracks = s.tracks.map(t => Object.assign({}, t, { clips: t.clips.map(c => Object.assign({}, c)) }));
    P.markers = s.markers.map(m => Object.assign({}, m));
    [...V.clips].forEach(id => { if (!clipById(id)) V.clips.delete(id); });
    if (V.track && !tById(V.track)) V.track = null;
    afterChange(true);
  }
  function undo() { if (hi > 0) { restore(hi - 1); toast("Undo: " + HIST[hi + 1].label); } }
  function redo() { if (hi < HIST.length - 1) { restore(hi + 1); toast("Redo: " + HIST[hi].label); } }
  function afterChange(noRestart) {
    renderHeads(); layout(); renderInspector(); renderHist(); renderMarks();
    $("#bUndo").disabled = hi <= 0; $("#bRedo").disabled = hi >= HIST.length - 1;
    if (PB && !REC) play(curPos(), PB.opts);
    autosave();
  }

  /* ---------------- UI helpers ---------------- */
  let toastT;
  function toast(msg, err) { const t = $("#toast"); t.textContent = msg; t.className = "toast" + (err ? " err" : ""); t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, err ? 5000 : 2400); }
  async function busy(title, fn) {
    const b = $("#busy"), p = $("#busyp"); $("#busyt").textContent = title; p.removeAttribute("value"); b.hidden = false;
    await new Promise(r => setTimeout(r, 30));
    try { return await fn(v => { p.value = clamp(v, 0, 1); }); }
    catch (e) { console.error(e); toast(e.message || String(e), true); return null; }
    finally { b.hidden = true; }
  }
  const dlg = $("#dlg"); let dlgClose = null;
  function openDlg(title, body, buttons, wide, onClose) {
    $("#dlgt").textContent = title; const b = $("#dlgb"); b.innerHTML = ""; if (typeof body === "string") b.innerHTML = body; else b.appendChild(body);
    const f = $("#dlgf"); f.innerHTML = "";
    (buttons || []).forEach(x => { const btn = document.createElement("button"); btn.className = "btn small " + (x.cls || ""); btn.textContent = x.label; btn.onclick = x.onClick; f.appendChild(btn); });
    $("#dlgcard").className = "card" + (wide ? " wide" : ""); dlg.hidden = false; dlgClose = onClose || null;
    const first = b.querySelector("input,select"); if (first) setTimeout(() => first.focus(), 30);
  }
  function closeDlg() { dlg.hidden = true; if (dlgClose) { const f = dlgClose; dlgClose = null; f(); } }
  dlg.addEventListener("click", e => { if (e.target === dlg || e.target.closest("[data-close]")) closeDlg(); });
  function download(blob, name) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  const safeName = s => (String(s).replace(/[\\/:*?"<>|]+/g, "_").trim() || "audio");

  /* tabs */
  $$(".ptabs").forEach(tb => tb.addEventListener("click", e => {
    const b = e.target.closest("button[data-tab]"); if (!b) return; const panel = tb.parentElement;
    $$("button", tb).forEach(x => x.setAttribute("aria-selected", x === b)); $$(".pbody", panel).forEach(p => p.hidden = p.dataset.pane !== b.dataset.tab);
    if (b.dataset.tab === "proj") renderProject();
  }));
  $("#bLeft").onclick = () => { $("#pLeft").classList.toggle("open"); $("#pRight").classList.remove("open"); };
  $("#bRight").onclick = () => { $("#pRight").classList.toggle("open"); $("#pLeft").classList.remove("open"); };

  /* ---------------- coordinates ---------------- */
  const s2x = s => (s - V.scroll) / V.spp, x2s = x => V.scroll + x * V.spp;
  function maxSpp() { return Math.max(P.sr * 4, (projEnd() * 1.3) / Math.max(100, W)); }
  function clampScroll() { V.scroll = clamp(V.scroll, 0, Math.max(0, Math.max(projEnd(), x2s(W) - V.scroll) - W * V.spp * 0.5)); if (V.scroll < 0) V.scroll = 0; }
  function setZoom(spp, ax) { ax = ax == null ? (V.ph >= V.scroll && V.ph <= x2s(W) ? s2x(V.ph) : W / 2) : ax; const s = x2s(ax); V.spp = clamp(spp, 1 / 64, maxSpp()); V.scroll = Math.max(0, s - ax * V.spp); clampScroll(); dirty(); }
  function zoomFit() { const e = projEnd() || P.sr * 30; V.spp = clamp(e / (W * 0.96), 1 / 64, maxSpp()); V.scroll = 0; dirty(); }
  function zoomRange(a, b) { if (b <= a) return; V.spp = clamp((b - a) / (W * 0.9), 1 / 64, maxSpp()); V.scroll = Math.max(0, a - W * 0.05 * V.spp); dirty(); }

  /* ---------------- snapping ---------------- */
  function gridStep() {
    if (V.snapTo === "frames") return frameS();
    if (V.snapTo === "beats") return P.sr * 60 / P.bpm / (V.spp < P.sr * 60 / P.bpm / 60 ? 4 : 1);
    if (V.snapTo === "sec") { const t = rulerSteps(); return Math.max(t.minor, 1); }
    return 0;
  }
  function snap(s, ignore) {
    s = Math.round(s); if (!V.snap) return s;
    let best = null, bd = 8 * V.spp;
    const cand = [V.ph, 0];
    if (V.sel) cand.push(V.sel.a, V.sel.b);
    P.markers.forEach(m => { cand.push(m.s); if (m.e) cand.push(m.e); });
    P.tracks.forEach(t => t.clips.forEach(c => { if (!ignore || !ignore.has(c.id)) cand.push(c.start, cEnd(c)); }));
    cand.forEach(c => { const d = Math.abs(c - s); if (d < bd) { bd = d; best = c; } });
    if (best != null) return best;
    const g = gridStep(); if (g > 0) return Math.round(Math.round(s / g) * g);
    return s;
  }

  /* ---------------- layout & drawing ---------------- */
  let need = true; const dirty = () => { need = true; };
  function layout() {
    DPR = window.devicePixelRatio || 1;
    W = Math.max(50, lanes.clientWidth); H = Math.max(50, scrollEl.clientHeight);
    lanes.style.height = (totalH() + 80) + "px"; heads.style.minHeight = (totalH() + 80) + "px";
    [tc, oc].forEach(c => { c.width = W * DPR; c.height = H * DPR; c.style.width = W + "px"; c.style.height = H + "px"; c.style.top = scrollEl.scrollTop + "px"; });
    const rw = ruler.clientWidth; ruler.width = rw * DPR; ruler.height = 30 * DPR;
    $("#emptytl").hidden = P.tracks.some(t => t.clips.length);
    $("#tcount").textContent = P.tracks.length ? P.tracks.length + " tr" : "";
    dirty();
  }
  scrollEl.addEventListener("scroll", () => { tc.style.top = oc.style.top = scrollEl.scrollTop + "px"; dirty(); });
  window.addEventListener("resize", layout);

  function rulerSteps() {
    const sr = P.sr, minPx = 90, f = V.fmt; let list = [];
    const s125 = (lo, hi) => { const o = []; for (let e = lo; e <= hi; e++) [1, 2, 5].forEach(m => o.push(m * Math.pow(10, e))); return o; };
    if (f === "samples") list = s125(0, 10);
    else if (f === "frames" || f === "smpte") { const fs = sr / P.fps; list = [1, 2, 5, 10].map(n => n * fs).concat([1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].map(x => x * sr)); list = s125(0, 3).filter(x => x < fs).concat(list); }
    else if (f === "bars") { const bt = sr * 60 / P.bpm, bar = bt * P.beats; list = s125(0, 3).filter(x => x < bt / 16).concat([bt / 16, bt / 8, bt / 4, bt / 2, bt, bar, bar * 2, bar * 4, bar * 8, bar * 16, bar * 32, bar * 64]); }
    else list = s125(0, 3).filter(x => x < sr / 10000).concat(s125(-4, -1).map(x => x * sr)).concat([1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200].map(x => x * sr));
    let major = list[list.length - 1]; for (const x of list) if (x / V.spp >= minPx) { major = x; break; }
    const div = f === "bars" ? 4 : (String(Math.round(major)).startsWith("2") ? 4 : 5);
    return { major, minor: Math.max(1, major / div) };
  }

  function drawRuler() {
    const w = ruler.width / DPR, c = rx; c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.fillStyle = "#16171b"; c.fillRect(0, 0, w, 30);
    if (V.sel && V.sel.b > V.sel.a) { c.fillStyle = V.loop ? "#3ecf8e33" : "#4f8cff33"; c.fillRect(s2x(V.sel.a), 0, s2x(V.sel.b) - s2x(V.sel.a), 30); }
    const st = rulerSteps(); c.strokeStyle = "#5a5d66"; c.fillStyle = "#b5b7bf"; c.font = "10px system-ui,sans-serif"; c.textBaseline = "top";
    const s0 = Math.floor(V.scroll / st.minor) * st.minor; c.beginPath();
    for (let s = s0; s2x(s) < w; s += st.minor) {
      const x = Math.round(s2x(s)) + 0.5, maj = Math.abs(s / st.major - Math.round(s / st.major)) < 1e-6;
      c.moveTo(x, maj ? 12 : 22); c.lineTo(x, 30);
      if (maj) c.fillText(fmt(Math.round(s)), x + 3, 2);
    }
    c.stroke();
    P.markers.forEach(m => {
      const x = s2x(m.s); if (m.e) { c.fillStyle = "#ffb54733"; c.fillRect(x, 18, s2x(m.e) - x, 12); }
      if (x < -60 || x > w) return; c.fillStyle = m.color || "#ffb547"; c.beginPath(); c.moveTo(x, 18); c.lineTo(x + 7, 22); c.lineTo(x, 26); c.fill(); c.fillRect(x - 1, 14, 2, 16);
      if (m.label) { c.fillStyle = "#ffd08a"; c.fillText(m.label, x + 9, 17); }
    });
    const px = s2x(curPos()); if (px >= -8 && px <= w + 8) { c.fillStyle = REC ? "#ff5d5d" : "#fff"; c.beginPath(); c.moveTo(px - 6, 18); c.lineTo(px + 6, 18); c.lineTo(px, 30); c.fill(); }
  }

  /* spectrogram colour map */
  const LUT = (() => { const o = []; const st = [[0, 0, 4], [40, 11, 84], [101, 21, 110], [159, 42, 99], [212, 72, 66], [245, 125, 21], [250, 193, 39], [252, 255, 164]]; for (let i = 0; i < 256; i++) { const f = i / 255 * (st.length - 1), j = Math.floor(f), t = f - j, a = st[j], b = st[Math.min(st.length - 1, j + 1)]; o.push([a[0] + (b[0] - a[0]) * t | 0, a[1] + (b[1] - a[1]) * t | 0, a[2] + (b[2] - a[2]) * t | 0]); } return o; })();
  const specCache = new Map();

  function drawSpec(c, t, cl, x0, x1, y, hCss) {
    const h = Math.max(1, Math.floor(hCss * DPR));
    const key = [cl.id, cl.buf.id, cl.off, cl.len, cl.start, V.scroll, V.spp, x0, x1, y, h, W, DPR].join(",");
    let img = specCache.get(t.id + cl.id);
    if (!img || img.key !== key) {
      const w = Math.max(1, Math.ceil((x1 - x0) * DPR)), N = 1024, re = new Float32Array(N), im = new Float32Array(N), win = SX.hann(N), b = cl.buf, L = blen(b);
      const id = new ImageData(w, Math.max(1, h)), nyq = P.sr / 2, rows = new Int32Array(h);
      for (let r = 0; r < h; r++) { const fr = 20 * Math.pow(nyq / 20, 1 - r / (h - 1)); rows[r] = clamp(Math.round(fr / nyq * (N / 2)), 1, N / 2 - 1); }
      const mags = new Float32Array(N / 2); let prevCol = null;
      for (let px = 0; px < w; px++) {
        if (px % 2 === 1 && prevCol) { for (let r = 0; r < h; r++) { const o = (r * w + px) * 4, q = (r * w + px - 1) * 4; id.data[o] = id.data[q]; id.data[o + 1] = id.data[q + 1]; id.data[o + 2] = id.data[q + 2]; id.data[o + 3] = 255; } continue; }
        const center = Math.round(cl.off + x2s(x0 + px / DPR) - cl.start);
        for (let i = 0; i < N; i++) { const j = center - N / 2 + i; let v = 0; if (j >= cl.off && j < cl.off + cl.len && j < L) for (let k = 0; k < b.ch.length; k++) v += b.ch[k][j]; re[i] = v / b.ch.length * win[i]; im[i] = 0; }
        SX.fft(re, im, false);
        for (let i = 1; i < N / 2; i++) mags[i] = re[i] * re[i] + im[i] * im[i];
        for (let r = 0; r < h; r++) { const db = 10 * Math.log10(mags[rows[r]] + 1e-12) + 10; const v = clamp(Math.round((db + 90) / 90 * 255), 0, 255), col = LUT[v], o = (r * w + px) * 4; id.data[o] = col[0]; id.data[o + 1] = col[1]; id.data[o + 2] = col[2]; id.data[o + 3] = 255; }
        prevCol = true;
      }
      img = { key, id }; specCache.set(t.id + cl.id, img);
    }
    c.putImageData(img.id, Math.round(x0 * DPR), Math.round(y * DPR)); /* device pixels: putImageData ignores the transform */
  }

  function drawWave(c, cl, x0, x1, top, h, color, g) {
    const b = cl.buf, nc = b.ch.length, lh = h / nc, L = blen(b), lo0 = cl.off, hi0 = cl.off + cl.len;
    const amp = (lh / 2 - 1) * V.vzoom * g, db = V.vscale === "db";
    const sc = v => { if (!db) return v; const a = Math.abs(v); if (a < 0.001) return 0; return Math.sign(v) * Math.max(0, (20 * Math.log10(a) + 60) / 60); };
    for (let k = 0; k < nc; k++) {
      const mid = top + lh * k + lh / 2, d = b.ch[k];
      c.strokeStyle = "#ffffff18"; c.beginPath(); c.moveTo(x0, Math.round(mid) + 0.5); c.lineTo(x1, Math.round(mid) + 0.5); c.stroke();
      if (k) { c.strokeStyle = "#00000080"; c.beginPath(); c.moveTo(x0, top + lh * k); c.lineTo(x1, top + lh * k); c.stroke(); }
      c.save(); c.beginPath(); c.rect(x0, top + lh * k, x1 - x0, lh); c.clip();
      c.fillStyle = color; c.strokeStyle = color;
      if (V.spp < 1) {
        const i0 = Math.max(lo0, Math.floor(cl.off + x2s(x0) - cl.start) - 1), i1 = Math.min(hi0 - 1, Math.ceil(cl.off + x2s(x1) - cl.start) + 1);
        c.lineWidth = 1.4; c.beginPath();
        for (let i = i0; i <= i1; i++) { const x = s2x(cl.start + i - cl.off), y = mid - sc(d[i]) * amp; if (i === i0) c.moveTo(x, y); else c.lineTo(x, y); }
        c.stroke(); c.lineWidth = 1;
        if (1 / V.spp >= 6) { const r = 1 / V.spp >= 16 ? 3 : 2; for (let i = i0; i <= i1; i++) { const x = s2x(cl.start + i - cl.off), y = mid - sc(d[i]) * amp; c.fillRect(x - r, y - r, r * 2, r * 2); if (1 / V.spp >= 16) { c.globalAlpha = 0.35; c.fillRect(x - 0.5, Math.min(y, mid), 1, Math.abs(y - mid)); c.globalAlpha = 1; } } }
      } else {
        const pk = V.spp >= 64 ? peaks(b) : null; let lvl = null;
        if (pk) { lvl = pk[0]; for (const l of pk) if (l.B <= V.spp) lvl = l; }
        const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W, Math.ceil(x1));
        for (let px = xa; px < xb; px++) {
          let s0 = Math.floor(cl.off + x2s(px) - cl.start), s1 = Math.floor(cl.off + x2s(px + 1) - cl.start);
          s0 = Math.max(lo0, s0); s1 = Math.min(hi0, Math.max(s1, s0 + 1)); if (s0 >= s1) continue;
          let mn = 1, mx = -1;
          if (lvl) { const p = lvl.ch[k], B = lvl.B; for (let j = Math.floor(s0 / B); j < Math.ceil(s1 / B) && j < p.mn.length; j++) { if (p.mn[j] < mn) mn = p.mn[j]; if (p.mx[j] > mx) mx = p.mx[j]; } }
          else for (let j = s0; j < s1 && j < L; j++) { const v = d[j]; if (v < mn) mn = v; if (v > mx) mx = v; }
          if (mx < mn) continue;
          const ya = mid - sc(mx) * amp, yb = mid - sc(mn) * amp;
          c.fillRect(px, ya, 1, Math.max(1, yb - ya));
          if (Math.abs(mx) >= 0.999 || Math.abs(mn) >= 0.999) { c.fillStyle = "#ff5d5d"; c.fillRect(px, top + lh * k, 1, 3); c.fillStyle = color; }
        }
      }
      c.restore();
    }
  }

  function draw() {
    const c = tx, st = scrollEl.scrollTop; c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.fillStyle = "#121316"; c.fillRect(0, 0, W, H);
    /* grid */
    const rs = rulerSteps(); c.strokeStyle = "#ffffff0b"; c.beginPath();
    for (let s = Math.floor(V.scroll / rs.major) * rs.major; s2x(s) < W; s += rs.major) { const x = Math.round(s2x(s)) + 0.5; c.moveTo(x, 0); c.lineTo(x, H); }
    c.stroke();
    if (V.snap && V.snapTo === "frames" && frameS() / V.spp > 6) { c.strokeStyle = "#ffffff08"; c.beginPath(); const fs = frameS(); for (let s = Math.floor(V.scroll / fs) * fs; s2x(s) < W; s += fs) { const x = Math.round(s2x(s)) + 0.5; c.moveTo(x, 0); c.lineTo(x, H); } c.stroke(); }
    let y = -st;
    const sel = V.sel && V.sel.b > V.sel.a ? V.sel : null;
    P.tracks.forEach((t, ti) => {
      const h = t.h;
      if (y + h > 0 && y < H) {
        c.fillStyle = V.track === t.id ? "#1b1e26" : ti % 2 ? "#141519" : "#121316"; c.fillRect(0, y, W, h);
        c.fillStyle = "#2b2d33"; c.fillRect(0, y + h - 1, W, 1);
        const anySolo = P.tracks.some(x => x.solo), dim = t.mute || (anySolo && !t.solo);
        t.clips.forEach(cl => {
          const xa = s2x(cl.start), xb = s2x(cEnd(cl)); if (xb < 0 || xa > W) return;
          const x0 = Math.max(xa, -2), x1 = Math.min(xb, W + 2), selC = V.clips.has(cl.id);
          c.globalAlpha = dim ? 0.45 : 1;
          c.fillStyle = t.color + "22"; c.fillRect(x0, y + 1, x1 - x0, h - 3);
          c.fillStyle = selC ? t.color : t.color + "99"; c.fillRect(x0, y + 1, x1 - x0, HEAD);
          c.fillStyle = selC ? "#000" : "#fff"; c.font = "600 10px system-ui,sans-serif"; c.textBaseline = "middle";
          if (x1 - Math.max(xa, 0) > 30) { c.save(); c.beginPath(); c.rect(x0, y, x1 - x0, HEAD); c.clip(); c.fillText(cl.name + (cl.gain ? "  " + (cl.gain > 0 ? "+" : "") + cl.gain.toFixed(1) + " dB" : ""), Math.max(xa, 0) + 5, y + 1 + HEAD / 2); c.restore(); }
          const top = y + 1 + HEAD, wh = h - HEAD - 4;
          if (t.view === "spec" && wh > 10) drawSpec(c, t, cl, Math.max(0, x0), Math.min(W, x1), top, Math.floor(wh));
          else drawWave(c, cl, x0, x1, top, wh, dim ? "#8a8d96" : lighten(t.color), db2g(cl.gain));
          /* fades */
          const fiX = s2x(cl.start + cl.fi), foX = s2x(cEnd(cl) - cl.fo), yb = top + wh;
          c.fillStyle = "#00000066";
          if (cl.fi > 0) { c.beginPath(); c.moveTo(xa, top); c.lineTo(fiX, top); c.lineTo(xa, yb); c.fill(); c.strokeStyle = "#fff"; c.beginPath(); c.moveTo(xa, yb); c.lineTo(fiX, top); c.stroke(); }
          if (cl.fo > 0) { c.beginPath(); c.moveTo(foX, top); c.lineTo(xb, top); c.lineTo(xb, yb); c.fill(); c.strokeStyle = "#fff"; c.beginPath(); c.moveTo(foX, top); c.lineTo(xb, yb); c.stroke(); }
          if (selC || V.hoverClip === cl.id) { c.fillStyle = "#fff"; c.fillRect(fiX - 4, top - 1, 8, 8); c.fillRect(foX - 4, top - 1, 8, 8); }
          c.globalAlpha = 1;
          c.strokeStyle = selC ? "#fff" : "#00000088"; c.lineWidth = selC ? 1.5 : 1; c.strokeRect(xa + 0.5, y + 1.5, xb - xa - 1, h - 4); c.lineWidth = 1;
        });
        if (sel && sel.tracks.has(t.id)) { const a = s2x(sel.a), b = s2x(sel.b); c.fillStyle = "#4f8cff38"; c.fillRect(a, y, Math.max(1, b - a), h - 1); c.fillStyle = "#4f8cffaa"; c.fillRect(a, y, 1, h - 1); c.fillRect(b, y, 1, h - 1); }
      }
      y += h;
    });
    if (sel) { const a = s2x(sel.a), b = s2x(sel.b); c.fillStyle = "#4f8cff10"; c.fillRect(a, 0, b - a, H); }
    P.markers.forEach(m => { const x = s2x(m.s); if (x >= 0 && x <= W) { c.fillStyle = (m.color || "#ffb547") + "88"; c.fillRect(Math.round(x), 0, 1, H); } if (m.e) { const xe = s2x(m.e); if (xe >= 0 && xe <= W) { c.fillStyle = "#ffb54788"; c.fillRect(Math.round(xe), 0, 1, H); } } });
    if (V.zoomDrag) { const a = s2x(V.zoomDrag.a), b = s2x(V.zoomDrag.b); c.strokeStyle = "#fff"; c.setLineDash([4, 3]); c.strokeRect(Math.min(a, b), 0, Math.abs(b - a), H); c.setLineDash([]); }
    drawHScroll();
    $("#zoomlbl").textContent = V.spp < 1 ? Math.round(1 / V.spp) + " px/sample" : V.spp < 2 ? "sample level" : Math.round(V.spp) + " samples/px";
  }
  function lighten(hex) { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255, f = v => Math.round(v + (255 - v) * 0.25); return "rgb(" + f(r) + "," + f(g) + "," + f(b) + ")"; }

  function drawOverlay() {
    const c = ox, st = scrollEl.scrollTop; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, W, H);
    if (V.hover >= 0 && !PB) { const x = Math.round(s2x(V.hover)) + 0.5; c.strokeStyle = "#ffffff40"; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    if (REC) {
      const t = tById(REC.track); if (t) {
        const y = trackY(t) - st, x0 = s2x(REC.start), n = REC.pk.length, BS = 256, mid = y + HEAD + (t.h - HEAD) / 2, amp = (t.h - HEAD) / 2 - 4;
        const x1 = s2x(REC.start + n * BS); c.fillStyle = "#ff5d5d22"; c.fillRect(x0, y + 1, x1 - x0, t.h - 3); c.fillStyle = "#ff5d5d"; c.fillRect(x0, y + 1, x1 - x0, HEAD);
        c.fillStyle = "#fff"; c.font = "600 10px system-ui"; c.textBaseline = "middle"; c.fillText("● Recording " + fsec(n * BS), x0 + 5, y + 1 + HEAD / 2);
        c.fillStyle = "#ffb4b4"; const step = Math.max(1, Math.floor(V.spp / BS));
        for (let i = Math.max(0, Math.floor((V.scroll - REC.start) / BS)); i < n; i += step) { const x = s2x(REC.start + i * BS); if (x > W) break; let m = 0; for (let j = i; j < i + step && j < n; j++) m = Math.max(m, REC.pk[j]); c.fillRect(x, mid - m * amp, Math.max(1, BS * step / V.spp), m * amp * 2 || 1); }
      }
    }
    const px = Math.round(s2x(curPos())) + 0.5;
    if (px >= 0 && px <= W) { c.strokeStyle = REC ? "#ff5d5d" : "#fff"; c.lineWidth = 1; c.beginPath(); c.moveTo(px, 0); c.lineTo(px, H); c.stroke(); }
  }

  function drawHScroll() {
    const el = $("#hscroll"), th = $("#hthumb"), w = el.clientWidth, total = Math.max(projEnd() * 1.1, x2s(W), P.sr * 10);
    th.style.left = (V.scroll / total * w) + "px"; th.style.width = Math.max(20, W * V.spp / total * w) + "px";
  }
  (function () {
    const el = $("#hscroll"), th = $("#hthumb"); let d = null;
    th.addEventListener("pointerdown", e => { d = { x: e.clientX, s: V.scroll }; th.setPointerCapture(e.pointerId); e.stopPropagation(); });
    th.addEventListener("pointermove", e => { if (!d) return; const total = Math.max(projEnd() * 1.1, x2s(W), P.sr * 10); V.scroll = Math.max(0, d.s + (e.clientX - d.x) / el.clientWidth * total); dirty(); });
    th.addEventListener("pointerup", () => d = null);
    el.addEventListener("pointerdown", e => { if (e.target !== el) return; const total = Math.max(projEnd() * 1.1, x2s(W), P.sr * 10); V.scroll = Math.max(0, e.offsetX / el.clientWidth * total - W * V.spp / 2); dirty(); });
  })();

  /* ---------------- track headers ---------------- */
  function renderHeads() {
    heads.innerHTML = "";
    P.tracks.forEach((t, i) => {
      const d = document.createElement("div"); d.className = "th" + (V.track === t.id ? " sel" : ""); d.style.height = t.h + "px"; d.dataset.id = t.id;
      d.innerHTML = '<i class="strip" style="background:' + t.color + '"></i><div class="r1"><input class="tn" value="' + esc(t.name) + '" aria-label="Track name"><button class="tb m" title="Mute" aria-pressed="' + t.mute + '">M</button><button class="tb s" title="Solo" aria-pressed="' + t.solo + '">S</button><button class="tb r" title="Arm for recording" aria-pressed="' + t.arm + '">●</button><button class="tb more" title="Track menu">⋯</button></div>' +
        (t.h >= 70 ? '<div class="sl"><span>Vol</span><input type="range" class="vol" min="-60" max="12" step="0.5" value="' + t.gain + '"><output>' + t.gain.toFixed(1) + '</output></div>' : "") +
        (t.h >= 92 ? '<div class="sl"><span>Pan</span><input type="range" class="pan" min="-100" max="100" step="1" value="' + t.pan + '"><output>' + panTxt(t.pan) + '</output></div>' : "") +
        '<div class="tmeter"><i></i></div><div class="rsz" title="Drag to resize"></div>';
      d.addEventListener("pointerdown", e => { if (e.target.closest("input,button,.rsz")) return; V.track = t.id; renderHeads(); renderInspector(); dirty(); });
      const nm = $(".tn", d); nm.onchange = () => { t.name = nm.value || t.name; commit("Rename track"); };
      $(".m", d).onclick = () => { t.mute = !t.mute; updateMix(); renderHeads(); dirty(); };
      $(".s", d).onclick = e => { if (e.ctrlKey || e.metaKey) P.tracks.forEach(x => x.solo = x === t ? !t.solo : false); else t.solo = !t.solo; updateMix(); renderHeads(); dirty(); };
      $(".r", d).onclick = () => { t.arm = !t.arm; renderHeads(); };
      $(".more", d).onclick = e => trackMenu(t, e.clientX, e.clientY);
      const vol = $(".vol", d); if (vol) { vol.oninput = () => { t.gain = +vol.value; vol.nextElementSibling.textContent = t.gain.toFixed(1); updateMix(); }; vol.onchange = () => commit("Track volume"); vol.ondblclick = () => { t.gain = 0; commit("Reset volume"); updateMix(); }; }
      const pan = $(".pan", d); if (pan) { pan.oninput = () => { t.pan = +pan.value; pan.nextElementSibling.textContent = panTxt(t.pan); updateMix(); }; pan.onchange = () => commit("Track pan"); pan.ondblclick = () => { t.pan = 0; commit("Center pan"); updateMix(); }; }
      const rz = $(".rsz", d); rz.addEventListener("pointerdown", e => { e.preventDefault(); const y0 = e.clientY, h0 = t.h; rz.setPointerCapture(e.pointerId); rz.onpointermove = ev => { t.h = clamp(h0 + ev.clientY - y0, 46, 600); d.style.height = t.h + "px"; layout(); }; rz.onpointerup = () => { rz.onpointermove = null; renderHeads(); }; });
      heads.appendChild(d);
    });
  }
  const panTxt = p => p === 0 ? "C" : (p < 0 ? "L" : "R") + Math.abs(p);

  function trackMenu(t, x, y) {
    const i = P.tracks.indexOf(t);
    menu(x, y, [
      ["Duplicate track", () => { const n = newTrack(t.name + " copy", i + 1); Object.assign(n, { color: t.color, gain: t.gain, pan: t.pan, h: t.h, view: t.view }); n.clips = t.clips.map(c => Object.assign({}, c, { id: nid("c") })); commit("Duplicate track"); }],
      ["Move up", () => { if (i > 0) { P.tracks.splice(i, 1); P.tracks.splice(i - 1, 0, t); commit("Move track"); } }],
      ["Move down", () => { if (i < P.tracks.length - 1) { P.tracks.splice(i, 1); P.tracks.splice(i + 1, 0, t); commit("Move track"); } }],
      null,
      [t.view === "spec" ? "Show waveform" : "Show spectrogram", () => { t.view = t.view === "spec" ? "wave" : "spec"; commit("Track view"); }],
      ["Colour…", () => { const inp = document.createElement("input"); inp.type = "color"; inp.value = t.color; inp.oninput = () => { t.color = inp.value; renderHeads(); dirty(); }; inp.onchange = () => commit("Track colour"); inp.click(); }],
      ["Height: small / normal / large", () => { t.h = t.h < 100 ? 120 : t.h < 180 ? 220 : 70; renderHeads(); layout(); }],
      ["Select all on track", () => { const e = t.clips.reduce((m, c) => Math.max(m, cEnd(c)), 0); setSel(0, e, [t.id]); }],
      ["Mix track down to one clip", () => mixTrackDown(t)],
      null,
      ["Delete track", () => { P.tracks.splice(i, 1); if (V.track === t.id) V.track = null; commit("Delete track"); }]
    ]);
  }
  function menu(x, y, items) {
    const m = $("#ctx"); m.innerHTML = "";
    items.forEach(it => { if (!it) { m.appendChild(document.createElement("hr")); return; } const b = document.createElement("button"); b.innerHTML = esc(it[0]) + (it[2] ? "<span>" + esc(it[2]) + "</span>" : ""); b.onclick = () => { m.hidden = true; it[1](); }; m.appendChild(b); });
    m.hidden = false; const r = m.getBoundingClientRect(); m.style.left = Math.min(x, innerWidth - r.width - 6) + "px"; m.style.top = Math.min(y, innerHeight - r.height - 6) + "px";
  }
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#ctx")) $("#ctx").hidden = true; });

  /* ---------------- selection ---------------- */
  function setSel(a, b, tracks) {
    if (a > b) [a, b] = [b, a];
    V.sel = { a: Math.max(0, Math.round(a)), b: Math.max(0, Math.round(b)), tracks: new Set(tracks || P.tracks.map(t => t.id)) };
    renderSelBox(); renderInspector(); dirty();
  }
  function clearSel() { V.sel = null; renderSelBox(); renderInspector(); dirty(); }
  function renderSelBox() {
    const s = V.sel; $("#selA").value = s ? fmt(s.a) : fmt(V.ph); $("#selB").value = s ? fmt(s.b) : fmt(V.ph); $("#selL").value = s ? fmt(s.b - s.a) : fmt(0);
  }
  ["#selA", "#selB", "#selL"].forEach((id, i) => $(id).addEventListener("change", e => {
    const v = parseT(e.target.value); if (isNaN(v)) { renderSelBox(); return; }
    const s = V.sel || { a: V.ph, b: V.ph, tracks: new Set(P.tracks.map(t => t.id)) };
    if (i === 0) s.a = v; else if (i === 1) s.b = v; else s.b = s.a + v;
    setSel(s.a, s.b, [...s.tracks]);
  }));
  function selTracks() { if (V.sel && V.sel.tracks.size) return P.tracks.filter(t => V.sel.tracks.has(t.id)); if (V.track) return [tById(V.track)]; return P.tracks.slice(); }
  const hasRange = () => V.sel && V.sel.b > V.sel.a;

  /* ---------------- non-destructive edit ops ---------------- */
  function splitAt(t, s) {
    let did = false;
    t.clips.slice().forEach(c => {
      if (s <= c.start || s >= cEnd(c)) return; const k = s - c.start;
      const c2 = Object.assign({}, c, { id: nid("c"), start: s, off: c.off + k, len: c.len - k, fi: 0 });
      c.len = k; c.fo = 0; c.fi = Math.min(c.fi, c.len); c2.fo = Math.min(c2.fo, c2.len);
      t.clips.push(c2); did = true;
    });
    sortClips(t); return did;
  }
  function removeRange(t, a, b, ripple) {
    splitAt(t, a); splitAt(t, b);
    t.clips = t.clips.filter(c => !(c.start >= a && cEnd(c) <= b));
    if (ripple) t.clips.forEach(c => { if (c.start >= b) c.start -= (b - a); });
  }
  function copyRange(t, a, b) {
    const out = [];
    t.clips.forEach(c => {
      const s = Math.max(a, c.start), e = Math.min(b, cEnd(c)); if (e <= s) return;
      out.push(Object.assign({}, c, { id: nid("c"), start: s - a, off: c.off + (s - c.start), len: e - s, fi: s === c.start ? c.fi : 0, fo: e === cEnd(c) ? c.fo : 0 }));
    });
    return out;
  }
  function insertAt(t, at, clips, len, ripple) {
    if (ripple) { splitAt(t, at); t.clips.forEach(c => { if (c.start >= at) c.start += len; }); }
    clips.forEach(c => t.clips.push(Object.assign({}, c, { id: nid("c"), start: c.start + at })));
    sortClips(t);
  }
  function needSel(what) { if (!hasRange()) { toast("Select a range first (drag across the waveform)" + (what ? " to " + what : "") + "."); return false; } return true; }

  function doCopy() { if (!needSel("copy")) return false; const ts = selTracks(); clipboard = { len: V.sel.b - V.sel.a, tracks: ts.map(t => copyRange(t, V.sel.a, V.sel.b)) }; toast("Copied " + fsec(clipboard.len)); return true; }
  function doCut() { if (!doCopy()) return; selTracks().forEach(t => removeRange(t, V.sel.a, V.sel.b, V.ripple)); const a = V.sel.a; V.ph = a; if (V.ripple) clearSel(); commit("Cut"); }
  function doDelete(invertRipple) {
    if (!hasRange()) { if (V.clips.size) { P.tracks.forEach(t => t.clips = t.clips.filter(c => !V.clips.has(c.id))); V.clips.clear(); commit("Delete clip"); } else toast("Select a range or a clip to delete."); return; }
    const rp = invertRipple ? !V.ripple : V.ripple; selTracks().forEach(t => removeRange(t, V.sel.a, V.sel.b, rp)); V.ph = V.sel.a; if (rp) clearSel(); commit(rp ? "Delete (ripple)" : "Delete");
  }
  function doSilence() { if (!needSel("silence")) return; selTracks().forEach(t => removeRange(t, V.sel.a, V.sel.b, false)); commit("Silence"); }
  function doPaste() {
    if (!clipboard) { toast("Nothing copied yet."); return; }
    let ts = selTracks(); if (!ts.length) ts = [newTrack()];
    const at = hasRange() ? V.sel.a : V.ph;
    if (hasRange()) ts.forEach(t => removeRange(t, V.sel.a, V.sel.b, V.ripple));
    clipboard.tracks.forEach((cl, i) => { let t = ts[i]; if (!t) { t = newTrack(); } insertAt(t, at, cl, clipboard.len, V.ripple); });
    setSel(at, at + clipboard.len, ts.map(t => t.id)); commit("Paste");
  }
  function doTrim() { if (!needSel("trim to")) return; const { a, b } = V.sel; selTracks().forEach(t => { splitAt(t, a); splitAt(t, b); t.clips = t.clips.filter(c => c.start >= a && cEnd(c) <= b); }); commit("Trim to selection"); }
  function doDup() {
    if (hasRange()) { const { a, b } = V.sel, L = b - a; selTracks().forEach(t => insertAt(t, b, copyRange(t, a, b), L, V.ripple)); setSel(b, b + L, [...V.sel.tracks]); commit("Duplicate"); return; }
    if (V.clips.size) { const n = []; P.tracks.forEach(t => t.clips.slice().forEach(c => { if (V.clips.has(c.id)) { const d = Object.assign({}, c, { id: nid("c"), start: cEnd(c) }); t.clips.push(d); n.push(d.id); } })); V.clips = new Set(n); commit("Duplicate clip"); return; }
    toast("Select a range or clip to duplicate.");
  }
  function doSplit() {
    const pts = hasRange() ? [V.sel.a, V.sel.b] : [V.ph]; let any = false;
    (hasRange() || V.track ? selTracks() : P.tracks).forEach(t => pts.forEach(s => { if (splitAt(t, s)) any = true; }));
    if (any) commit("Split"); else toast("Nothing to split at the playhead.");
  }
  function insertSilence(sec) {
    const L = Math.round(sec * P.sr), ts = selTracks(); if (!ts.length) return;
    ts.forEach(t => { splitAt(t, V.ph); t.clips.forEach(c => { if (c.start >= V.ph) c.start += L; }); }); commit("Insert silence");
  }
  function selectAll() { const e = projEnd(); if (!e) return; setSel(0, e); }

  function mixTrackDown(t) {
    if (!t.clips.length) return;
    busy("Mixing track…", async () => {
      const a = t.clips[0].start, b = t.clips.reduce((m, c) => Math.max(m, cEnd(c)), 0);
      const d = await mixdown(a, b, { tracks: [t.id], nc: Math.max(...t.clips.map(c => c.buf.ch.length)), noTrack: true, noMaster: true });
      const buf = mkBuf(d.ch, P.sr, t.name + " (mix)"); t.clips = [newClip(buf, a)]; commit("Mix down track");
    });
  }

  /* ---------------- destructive processing ---------------- */
  function cloneBuf(b) { return mkBuf(b.ch.map(d => new Float32Array(d)), b.sr, b.name); }
  function matchCh(out, nc) {
    if (out.ch.length === nc) return out.ch;
    if (out.ch.length > nc) return out.ch.slice(0, nc).map((c, i) => { if (nc === 1) { const m = new Float32Array(c.length); out.ch.forEach(x => { for (let j = 0; j < m.length; j++) m[j] += x[j] / out.ch.length; }); return m; } return c; });
    const r = []; for (let i = 0; i < nc; i++) r.push(out.ch[Math.min(i, out.ch.length - 1)]); return r;
  }
  async function processClipRange(c, la, lb, fx, params, ctx) {
    const b = c.buf, s0 = c.off + la, s1 = c.off + lb;
    const seg = { sr: b.sr, ch: b.ch.map(d => d.slice(s0, s1)) };
    let out = await fx.run(seg, Object.assign({}, params), ctx);
    if (!out || !out.ch) return 0;
    if (out.note) ctx.notes.push(out.note);
    let nc = b.ch.length, base = b.ch;
    if (out.ch.length > nc) { nc = out.ch.length; base = []; for (let i = 0; i < nc; i++) base.push(b.ch[Math.min(i, b.ch.length - 1)]); }
    const och = matchCh(out, nc), olen = och[0].length, L = blen(b), nl = L - (s1 - s0) + olen;
    const ch = base.map((d, k) => { const o = new Float32Array(nl); o.set(d.subarray(0, s0)); o.set(och[k].subarray(0, olen), s0); o.set(d.subarray(s1), s0 + olen); return o; });
    c.buf = mkBuf(ch, b.sr, b.name);
    const delta = olen - (s1 - s0); c.len += delta; c.fi = Math.min(c.fi, c.len); c.fo = Math.min(c.fo, c.len);
    return delta;
  }
  function targets() {
    if (hasRange()) return selTracks().map(t => ({ t, a: V.sel.a, b: V.sel.b, only: null }));
    if (V.clips.size) { const o = []; P.tracks.forEach(t => t.clips.forEach(c => { if (V.clips.has(c.id)) o.push({ t, a: c.start, b: cEnd(c), only: c }); })); return o; }
    return [];
  }
  async function applyFx(fx, params) {
    const tg = targets(); if (!tg.length) { toast("Select a range (drag on the waveform) or click a clip first."); return; }
    if (fx.profile && !noiseProfile) { toast("Capture a noise profile first.", true); return; }
    const res = await busy(fx.name + "…", async prog => {
      const ctx = { noiseProfile, progress: null, notes: [] }; let n = 0, totalDelta = 0;
      for (let ti = 0; ti < tg.length; ti++) {
        const { t, a, b, only } = tg[ti]; let shift = 0;
        const list = t.clips.slice().sort((x, y) => x.start - y.start);
        for (const c of list) {
          const os = c.start, oe = cEnd(c);
          if (fx.changesLength && V.ripple) c.start += shift;
          if ((only && c !== only) || oe <= a || os >= b) continue;
          ctx.progress = p => prog((ti + p) / tg.length);
          const d = await processClipRange(c, Math.max(a, os) - os, Math.min(b, oe) - os, fx, params, ctx); shift += d; n++;
        }
        totalDelta = shift;
        prog((ti + 1) / tg.length);
      }
      return { n, notes: ctx.notes, delta: totalDelta };
    });
    if (!res) return;
    if (!res.n) { toast("No audio in the selection."); return; }
    if (hasRange() && fx.changesLength) V.sel.b = Math.max(V.sel.a + 1, V.sel.b + res.delta);
    commit(fx.name); toast(fx.name + " applied" + (res.notes.length ? " – " + res.notes[0] : ""));
  }

  /* gather the raw audio of a range on one track (for previews, noise profiles) */
  function rangeData(t, a, b, maxLen) {
    if (maxLen && b - a > maxLen) b = a + maxLen;
    const L = Math.max(1, b - a), nc = Math.max(1, ...t.clips.map(c => c.buf.ch.length)), out = SX.mk(nc, L, P.sr);
    t.clips.forEach(c => {
      const s = Math.max(a, c.start), e = Math.min(b, cEnd(c)); if (e <= s) return;
      for (let k = 0; k < nc; k++) { const src = c.buf.ch[Math.min(k, c.buf.ch.length - 1)], dst = out.ch[k]; for (let i = s; i < e; i++) dst[i - a] += src[c.off + i - c.start]; }
    });
    return out;
  }
  function captureProfile() {
    const tg = targets(); if (!tg.length) { toast("Select a stretch of pure background noise first."); return; }
    const d = rangeData(tg[0].t, tg[0].a, tg[0].b, P.sr * 30);
    if (d.ch[0].length < 2048) { toast("Select a bit more noise (at least 0.05 s).", true); return; }
    noiseProfile = SX.avgSpectrum(d, 2048); toast("Noise profile captured (" + fsec(d.ch[0].length) + "). Now select the audio to clean and apply Noise reduction.");
    renderFxLib();
  }

  /* ---------------- playback ---------------- */
  let AC = null, MST = null, PB = null, REC = null;
  function ac() {
    if (AC && AC.sampleRate !== P.sr && !PB) { AC.close(); AC = null; }
    if (!AC) {
      try { AC = new AudioContext({ sampleRate: P.sr, latencyHint: "interactive" }); } catch (e) { AC = new AudioContext(); }
      const g = AC.createGain(), sp = AC.createChannelSplitter(2), aL = AC.createAnalyser(), aR = AC.createAnalyser(), aS = AC.createAnalyser();
      aL.fftSize = aR.fftSize = 2048; aS.fftSize = 4096; aS.smoothingTimeConstant = 0.75;
      g.connect(AC.destination); g.connect(sp); sp.connect(aL, 0); sp.connect(aR, 1); g.connect(aS);
      g.gain.value = db2g(P.master); MST = { g, aL, aR, aS };
    }
    if (AC.state === "suspended") AC.resume();
    return AC;
  }
  function clipEnv(c) { const G = db2g(c.gain), p = []; if (c.fi > 0) { p.push([0, 0], [c.fi, G]); } else p.push([0, G]); if (c.fo > 0) { p.push([c.len - c.fo, G], [c.len, 0]); } else p.push([c.len, G]); return p; }
  function envAt(p, x) { for (let i = 1; i < p.length; i++) if (x <= p[i][0]) { const a = p[i - 1], b = p[i], d = b[0] - a[0]; return d > 0 ? a[1] + (b[1] - a[1]) * (x - a[0]) / d : b[1]; } return p[p.length - 1][1]; }
  function schedule(ctx, dest, from, t0, rate, onlyTracks, store, until) {
    const anySolo = P.tracks.some(t => t.solo), sr = P.sr;
    P.tracks.forEach(t => {
      if (onlyTracks && onlyTracks.indexOf(t.id) < 0) return;
      const audible = onlyTracks ? true : !t.mute && (!anySolo || t.solo);
      if (!audible && !store) return;
      const g = ctx.createGain(); g.gain.value = audible ? db2g(t.gain) : 0;
      const pn = ctx.createStereoPanner(); pn.pan.value = t.pan / 100; g.connect(pn); pn.connect(dest);
      let an = null; if (store) { an = ctx.createAnalyser(); an.fftSize = 512; pn.connect(an); store.tracks[t.id] = { g, pn, an }; }
      t.clips.forEach(c => {
        const ce = cEnd(c); if (ce <= from || (until != null && c.start >= until)) return;
        const so = Math.max(0, from - c.start), end = until != null ? Math.min(ce, until) : ce, durS = end - c.start - so; if (durS <= 0) return;
        const src = ctx.createBufferSource(); src.buffer = getAB(c.buf); src.playbackRate.value = rate;
        const cg = ctx.createGain(); src.connect(cg); cg.connect(g);
        const when = t0 + Math.max(0, c.start - from) / sr / rate, env = clipEnv(c);
        cg.gain.setValueAtTime(envAt(env, so), when);
        env.forEach(pt => { if (pt[0] > so) cg.gain.linearRampToValueAtTime(pt[1], when + (pt[0] - so) / sr / rate); });
        src.start(when, (c.off + so) / sr, durS / sr);
        if (store) store.srcs.push(src);
      });
    });
  }
  function curPos() { if (!PB) return V.ph; return Math.max(PB.from, PB.from + (AC.currentTime - PB.t0) * P.sr * PB.rate); }
  function play(from, opts) {
    opts = opts || {}; stopNodes(); ac();
    if (from == null) from = V.ph;
    if (from >= projEnd() && !REC && !opts.until) from = 0;
    const t0 = AC.currentTime + 0.04;
    PB = { from, t0, rate: V.rate, srcs: [], tracks: {}, opts, startedAt: opts.startedAt != null ? opts.startedAt : from };
    schedule(AC, MST.g, from, t0, V.rate, null, PB, opts.until);
    $("#playIco").innerHTML = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>';
  }
  function stopNodes() { if (PB) { PB.srcs.forEach(s => { try { s.stop(); } catch (e) { } }); Object.values(PB.tracks).forEach(n => { try { n.pn.disconnect(); } catch (e) { } }); } }
  function stop(toStart) { if (!PB) return; const p = curPos(), st = PB.startedAt; stopNodes(); PB = null; V.ph = toStart ? st : Math.round(p); $("#playIco").innerHTML = '<path d="M7 5v14l12-7z"/>'; renderSelBox(); }
  function togglePlay() { if (REC) { stopRec(); return; } if (PB) stop(false); else { const lp = V.loop && hasRange(); play(lp ? V.sel.a : V.ph, lp ? { loop: true } : {}); } }
  function playSel() { if (!hasRange()) { togglePlay(); return; } play(V.sel.a, { until: V.sel.b, loop: V.loop }); }
  function updateMix() {
    if (!PB) return; const anySolo = P.tracks.some(t => t.solo);
    P.tracks.forEach(t => { const n = PB.tracks[t.id]; if (!n) return; const aud = !t.mute && (!anySolo || t.solo); n.g.gain.setTargetAtTime(aud ? db2g(t.gain) : 0, AC.currentTime, 0.01); n.pn.pan.setTargetAtTime(t.pan / 100, AC.currentTime, 0.01); });
  }

  /* ---------------- recording ---------------- */
  let micStream = null, wkReady = false;
  async function startRec() {
    if (REC) { stopRec(); return; }
    let t = P.tracks.find(x => x.arm) || (V.track && tById(V.track));
    if (!t) { t = newTrack("Recording " + (P.tracks.filter(x => /^Recording/.test(x.name)).length + 1)); t.arm = true; renderHeads(); layout(); }
    try {
      ac();
      if (!micStream) micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 } });
      if (!wkReady) {
        const code = "class C extends AudioWorkletProcessor{process(i){const x=i[0];if(x&&x.length){this.port.postMessage({f:currentFrame,d:x.map(c=>c.slice())});}return true}}registerProcessor('dcap',C);";
        await AC.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "application/javascript" }))); wkReady = true;
      }
    } catch (e) { toast("Microphone not available: " + (e.message || e.name) + ". Allow microphone access in the browser and try again.", true); return; }
    const src = AC.createMediaStreamSource(micStream), node = new AudioWorkletNode(AC, "dcap"), z = AC.createGain(); z.gain.value = 0;
    src.connect(node); node.connect(z); z.connect(AC.destination);
    const start = V.ph;
    play(start, { rec: true });
    REC = { track: t.id, start, chunks: [], pk: [], acc: [], src, node, z, t0: PB.t0 };
    node.port.onmessage = e => {
      const { f, d } = e.data; REC.chunks.push({ f, d });
      const ch0 = d[0]; for (let i = 0; i < ch0.length; i++) { REC.acc.push(Math.abs(ch0[i])); if (REC.acc.length === 256) { REC.pk.push(Math.max.apply(null, REC.acc)); REC.acc = []; } }
      const m = $(".th[data-id='" + t.id + "'] .tmeter i"); if (m) { let p = 0; for (let i = 0; i < ch0.length; i++) p = Math.max(p, Math.abs(ch0[i])); m.style.width = clamp((g2db(p) + 60) / 60 * 100, 0, 100) + "%"; }
    };
    $("#tRec").setAttribute("aria-pressed", "true"); toast("Recording… press Space or the record button to stop.");
  }
  function stopRec() {
    if (!REC) return; const R = REC; REC = null;
    try { R.src.disconnect(); R.node.disconnect(); R.z.disconnect(); } catch (e) { }
    stop(false); $("#tRec").setAttribute("aria-pressed", "false");
    const sr = AC.sampleRate, f0 = Math.round(R.t0 * sr); let nc = 1; R.chunks.forEach(c => nc = Math.max(nc, c.d.length));
    const parts = []; let total = 0;
    R.chunks.forEach(c => { const skip = Math.max(0, f0 - c.f); const n = c.d[0].length - skip; if (n <= 0) return; parts.push({ skip, d: c.d, n }); total += n; });
    if (total < sr * 0.05) { toast("Recording too short – nothing added."); afterChange(true); return; }
    const ch = []; for (let k = 0; k < nc; k++) { const o = new Float32Array(total); let w = 0; parts.forEach(p => { const s = p.d[Math.min(k, p.d.length - 1)]; o.set(s.subarray(p.skip), w); w += p.n; }); ch.push(o); }
    let data = { sr, ch };
    if (sr !== P.sr) data = AK.resample(data, sr, P.sr);
    const lat = Math.round(((AC.outputLatency || 0) + (AC.baseLatency || 0)) * P.sr);
    const buf = mkBuf(data.ch, P.sr, "Recording"), t = tById(R.track);
    const c = newClip(buf, R.start); if (lat > 0 && lat < c.len) { const cut = Math.min(lat, R.start >= lat ? 0 : lat - R.start); c.start = Math.max(0, R.start - lat); c.off = cut; c.len -= cut; }
    t.clips.push(c); sortClips(t); BIN.push({ buf }); renderBin();
    V.clips = new Set([c.id]); V.ph = cEnd(c); commit("Record " + fsec(c.len));
  }

  /* ---------------- mixdown / export ---------------- */
  async function mixdown(a, b, opt) {
    opt = opt || {}; const nc = opt.nc || 2, L = Math.max(1, b - a), oc2 = new OfflineAudioContext(nc, L, P.sr);
    const m = oc2.createGain(); m.gain.value = opt.noMaster ? 1 : db2g(P.master); m.connect(oc2.destination);
    schedule(oc2, m, a, 0, 1, opt.tracks || null, null, b);
    const r = await oc2.startRendering(), ch = []; for (let i = 0; i < nc; i++) ch.push(r.getChannelData(i).slice());
    return { sr: P.sr, ch };
  }
  function encWav(d, bits) {
    const nc = d.ch.length, L = d.ch[0].length, by = bits / 8, fl = bits === 32, data = L * nc * by, buf = new ArrayBuffer(44 + data), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, "RIFF"); v.setUint32(4, 36 + data, true); w(8, "WAVE"); w(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, fl ? 3 : 1, true); v.setUint16(22, nc, true);
    v.setUint32(24, d.sr, true); v.setUint32(28, d.sr * nc * by, true); v.setUint16(32, nc * by, true); v.setUint16(34, bits, true); w(36, "data"); v.setUint32(40, data, true);
    let o = 44;
    for (let i = 0; i < L; i++) for (let k = 0; k < nc; k++) {
      let s = d.ch[k][i];
      if (fl) { v.setFloat32(o, s, true); o += 4; continue; }
      s = s < -1 ? -1 : s > 1 ? 1 : s;
      if (bits === 16) { v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7FFF, true); o += 2; }
      else { const x = Math.round(s < 0 ? s * 0x800000 : s * 0x7FFFFF); v.setUint8(o, x & 255); v.setUint8(o + 1, (x >> 8) & 255); v.setUint8(o + 2, (x >> 16) & 255); o += 3; }
    }
    return new Blob([buf], { type: "audio/wav" });
  }
  let lamePromise = null;
  function needLame() { if (window.lamejs) return Promise.resolve(); return lamePromise || (lamePromise = new Promise((res, rej) => { const s = document.createElement("script"); s.src = "https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js"; s.onload = res; s.onerror = () => { lamePromise = null; rej(new Error("Couldn't load the MP3 encoder (are you offline?). Export as WAV instead.")); }; document.head.appendChild(s); })); }

  function exportDlg() {
    if (!projEnd()) { toast("Nothing to export yet – import or record some audio first."); return; }
    const regions = P.markers.filter(m => m.e > m.s);
    const body = document.createElement("div");
    body.innerHTML =
      '<label class="fld"><span>What to export</span><select id="xr"><option value="all">Whole project mix</option>' + (hasRange() ? '<option value="sel" selected>Selection only (' + fsec(V.sel.b - V.sel.a) + ')</option>' : "") + (regions.length ? '<option value="regions">Each region as its own file (' + regions.length + ')</option>' : "") + '<option value="stems">Each track as a stem</option></select></label>' +
      '<div class="row2"><label class="fld"><span>Format</span><select id="xf"><option value="wav16">WAV 16-bit</option><option value="wav24">WAV 24-bit</option><option value="wav32">WAV 32-bit float</option><option value="mp3-320">MP3 320 kbps</option><option value="mp3-192" selected>MP3 192 kbps</option><option value="mp3-128">MP3 128 kbps</option><option value="mp3-64">MP3 64 kbps (voice)</option></select></label>' +
      '<label class="fld"><span>Channels</span><select id="xc"><option value="2">Stereo</option><option value="1">Mono</option></select></label></div>' +
      '<div class="row2"><label class="fld"><span>Sample rate</span><select id="xs"><option value="0">Project (' + P.sr + ' Hz)</option><option>8000</option><option>16000</option><option>22050</option><option>32000</option><option>44100</option><option>48000</option><option>88200</option><option>96000</option></select></label>' +
      '<label class="fld"><span>Loudness</span><select id="xn"><option value="">As mixed</option><option value="peak">Normalize peak to −1 dB</option><option value="-14">−14 LUFS (streaming)</option><option value="-16">−16 LUFS (podcast)</option><option value="-23">−23 LUFS (broadcast)</option></select></label></div>' +
      '<label class="fld"><span>File name</span><input type="text" id="xname" value="' + esc(P.name) + '"></label>' +
      '<label class="chk"><input type="checkbox" id="xtail"> Include 2 s of tail after the end (reverb / echo ring-out)</label>';
    openDlg("Export audio", body, [{ label: "Cancel", cls: "ghost", onClick: closeDlg }, { label: "Export", onClick: () => { const o = { r: $("#xr").value, f: $("#xf").value, nc: +$("#xc").value, sr: +$("#xs").value, n: $("#xn").value, name: $("#xname").value, tail: $("#xtail").checked }; closeDlg(); doExport(o); } }]);
  }
  async function doExport(o) {
    await busy("Exporting…", async prog => {
      if (o.f.startsWith("mp3")) await needLame();
      const end = projEnd(), tail = o.tail ? P.sr * 2 : 0, jobs = [];
      if (o.r === "sel" && hasRange()) jobs.push({ a: V.sel.a, b: V.sel.b + tail, name: o.name + " (selection)" });
      else if (o.r === "regions") P.markers.filter(m => m.e > m.s).forEach((m, i) => jobs.push({ a: m.s, b: m.e + tail, name: o.name + " - " + String(i + 1).padStart(2, "0") + (m.label ? " " + m.label : "") }));
      else if (o.r === "stems") P.tracks.filter(t => t.clips.length).forEach(t => jobs.push({ a: 0, b: end + tail, tracks: [t.id], name: o.name + " - " + t.name }));
      else jobs.push({ a: 0, b: end + tail, name: o.name });
      for (let j = 0; j < jobs.length; j++) {
        const jb = jobs[j]; prog(j / jobs.length);
        let d = await mixdown(jb.a, jb.b, { nc: o.nc, tracks: jb.tracks });
        if (o.n === "peak") d = FXL.find(f => f.id === "normalize").run(d, { db: -1, indep: false, dc: false });
        else if (o.n) d = await FXL.find(f => f.id === "loudness").run(d, { preset: o.n, tp: -1 });
        if (o.sr && o.sr !== d.sr) d = AK.resample(d, d.sr, o.sr);
        let blob;
        if (o.f.startsWith("wav")) blob = encWav(d, +o.f.slice(3));
        else { const parts = await AK.encodeMp3(d, +o.f.split("-")[1], window.lamejs, p => prog((j + p) / jobs.length)); blob = new Blob(parts, { type: "audio/mpeg" }); }
        download(blob, safeName(jb.name) + (o.f.startsWith("wav") ? ".wav" : ".mp3"));
        await new Promise(r => setTimeout(r, 300));
      }
      toast("Exported " + jobs.length + " file" + (jobs.length > 1 ? "s" : "") + ".");
    });
  }

  /* ---------------- project files ---------------- */
  function usedBufs() { const m = new Map(); P.tracks.forEach(t => t.clips.forEach(c => m.set(c.buf.id, c.buf))); BIN.forEach(x => m.set(x.buf.id, x.buf)); return [...m.values()]; }
  function projMeta() {
    return { v: 1, name: P.name, sr: P.sr, fps: P.fps, bpm: P.bpm, beats: P.beats, master: P.master, markers: P.markers, bin: BIN.map(x => x.buf.id),
      tracks: P.tracks.map(t => Object.assign({}, t, { clips: t.clips.map(c => Object.assign({}, c, { buf: c.buf.id })) })), view: { spp: V.spp, scroll: V.scroll, ph: V.ph } };
  }
  function loadMeta(meta, bufMap) {
    Object.assign(P, { name: meta.name, sr: meta.sr, fps: meta.fps, bpm: meta.bpm, beats: meta.beats, master: meta.master || 0, markers: meta.markers || [] });
    P.tracks = meta.tracks.map(t => Object.assign({}, t, { clips: t.clips.filter(c => bufMap.get(c.buf)).map(c => Object.assign({}, c, { buf: bufMap.get(c.buf) })) }));
    BIN.length = 0; (meta.bin || []).forEach(id => { if (bufMap.get(id)) BIN.push({ buf: bufMap.get(id) }); });
    let mx = 0; const bump = s => { const n = parseInt(String(s).replace(/\D/g, "")) || 0; if (n > mx) mx = n; };
    P.tracks.forEach(t => { bump(t.id); t.clips.forEach(c => bump(c.id)); }); bufMap.forEach((b, id) => bump(id)); P.markers.forEach(m => bump(m.id)); uid = mx + 1;
    if (meta.view) { V.spp = meta.view.spp; V.scroll = meta.view.scroll; V.ph = meta.view.ph; }
    $("#pname").value = P.name; if (MST) MST.g.gain.value = db2g(P.master); $("#mvol").value = P.master;
    V.sel = null; V.clips.clear(); HIST.length = 0; hi = -1; commit("Open project"); renderBin(); layout();
  }
  async function saveProject() {
    await busy("Saving project…", async () => {
      const bufs = usedBufs(), meta = projMeta(); let off = 0;
      meta.bufs = bufs.map(b => { const r = { id: b.id, name: b.name, sr: b.sr, nc: b.ch.length, len: blen(b), off }; off += b.ch.length * blen(b) * 4; return r; });
      const js = new TextEncoder().encode(JSON.stringify(meta)), head = new Uint8Array(12), dv = new DataView(head.buffer);
      head.set([68, 65, 70, 65, 85, 68, 49, 0]); dv.setUint32(8, js.length, true);
      const parts = [head, js]; bufs.forEach(b => b.ch.forEach(c => parts.push(new Uint8Array(c.buffer, c.byteOffset, c.byteLength))));
      download(new Blob(parts, { type: "application/octet-stream" }), safeName(P.name) + ".daftaraudio");
      toast("Project saved (" + (off / 1048576).toFixed(1) + " MB of audio).");
    });
  }
  async function openProject(file) {
    await busy("Opening project…", async () => {
      const ab = await file.arrayBuffer(), u = new Uint8Array(ab, 0, 8);
      if (String.fromCharCode.apply(null, u.slice(0, 6)) !== "DAFAUD") throw new Error("That isn't a Daftarbox audio project file.");
      const jl = new DataView(ab).getUint32(8, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 12, jl))), base = 12 + jl, map = new Map();
      meta.bufs.forEach(b => { const ch = []; for (let k = 0; k < b.nc; k++) ch.push(new Float32Array(ab.slice(base + b.off + k * b.len * 4, base + b.off + (k + 1) * b.len * 4))); const x = mkBuf(ch, b.sr, b.name); x.id = b.id; map.set(b.id, x); });
      stop(); loadMeta(meta, map); toast("Opened " + P.name);
    });
  }

  /* autosave to IndexedDB (buffers stored once by id) */
  let idb = null, asT = null, asOn = false;
  function openIDB() { return idb || (idb = new Promise((res, rej) => { const r = indexedDB.open("daftar-audio-studio", 1); r.onupgradeneeded = () => { r.result.createObjectStore("meta"); r.result.createObjectStore("bufs"); }; r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })); }
  function autosave() { if (!asOn) return; clearTimeout(asT); asT = setTimeout(async () => {
    try {
      const db = await openIDB(), bufs = usedBufs(), meta = projMeta(), ids = new Set(bufs.map(b => b.id));
      meta.bufs = bufs.map(b => ({ id: b.id, name: b.name, sr: b.sr })); meta.saved = Date.now();
      const tx = db.transaction(["meta", "bufs"], "readwrite"), bs = tx.objectStore("bufs");
      tx.objectStore("meta").put(meta, "current");
      const keys = await new Promise(r => { const q = bs.getAllKeys(); q.onsuccess = () => r(q.result); q.onerror = () => r([]); });
      keys.forEach(k => { if (!ids.has(k)) bs.delete(k); });
      bufs.forEach(b => { if (keys.indexOf(b.id) < 0) bs.put(b.ch, b.id); });
    } catch (e) { console.warn("autosave", e); }
  }, 2500); }
  async function tryRestore() {
    try {
      const db = await openIDB(); const meta = await new Promise(r => { const q = db.transaction("meta").objectStore("meta").get("current"); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
      if (!meta || !meta.tracks || !meta.tracks.some(t => t.clips.length) || P.tracks.some(t => t.clips.length)) { asOn = true; return; }
      openDlg("Restore your last session?", '<p class="hint" style="font-size:.9rem">“' + esc(meta.name) + '” was saved automatically ' + new Date(meta.saved).toLocaleString() + ' with ' + meta.tracks.length + ' track(s).</p>', [
        { label: "Start fresh", cls: "ghost", onClick: () => { closeDlg(); } },
        { label: "Restore", onClick: async () => { dlgClose = null; closeDlg(); asOn = true; await busy("Restoring…", async () => { const st = db.transaction("bufs").objectStore("bufs"), map = new Map(); for (const b of meta.bufs) { const ch = await new Promise(r => { const q = st.get(b.id); q.onsuccess = () => r(q.result); q.onerror = () => r(null); }); if (ch) { const x = mkBuf(ch, b.sr, b.name); x.id = b.id; map.set(b.id, x); } } loadMeta(meta, map); setTimeout(zoomFit, 50); }); } }
      ], false, () => { asOn = true; autosave(); });
    } catch (e) { asOn = true; }
  }

  /* ---------------- import ---------------- */
  function sniffRate(u8) {
    const s = String.fromCharCode.apply(null, u8.slice(0, 4));
    if (s === "RIFF") { for (let i = 12; i < Math.min(u8.length - 8, 4096); i++) if (u8[i] === 102 && u8[i + 1] === 109 && u8[i + 2] === 116 && u8[i + 3] === 32) return new DataView(u8.buffer, u8.byteOffset).getUint32(i + 12, true); }
    if (s === "fLaC") { const b = u8.slice(18, 21); return (b[0] << 12) | (b[1] << 4) | (b[2] >> 4); }
    let p = 0; if (s.slice(0, 3) === "ID3") p = 10 + ((u8[6] & 127) << 21 | (u8[7] & 127) << 14 | (u8[8] & 127) << 7 | (u8[9] & 127));
    for (let i = p; i < Math.min(u8.length - 4, p + 8192); i++) if (u8[i] === 255 && (u8[i + 1] & 0xE0) === 0xE0) { const ver = (u8[i + 1] >> 3) & 3, idx = (u8[i + 2] >> 2) & 3; if (idx === 3 || ver === 1) continue; const base = [44100, 48000, 32000][idx]; return ver === 3 ? base : ver === 2 ? base / 2 : base / 4; }
    return 0;
  }
  async function importFiles(files, at, trackId) {
    files = [...files].filter(f => f && f.size); if (!files.length) return;
    const proj = files.find(f => /\.daftaraudio$/i.test(f.name)); if (proj) { openProject(proj); return; }
    const empty = !P.tracks.some(t => t.clips.length);
    const added = await busy("Importing " + files.length + " file" + (files.length > 1 ? "s" : "") + "…", async prog => {
      const out = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i], ab = await f.arrayBuffer();
        if (empty && i === 0) { const r = sniffRate(new Uint8Array(ab, 0, Math.min(ab.byteLength, 65536))); if (r >= 8000 && r <= 192000 && r !== P.sr) { P.sr = r; if (AC && !PB) { AC.close(); AC = null; } } }
        let decoded;
        try { decoded = await new OfflineAudioContext(1, 1, P.sr).decodeAudioData(ab); }
        catch (e) { toast("Couldn't read “" + f.name + "” – the browser can't decode this format.", true); continue; }
        const ch = []; for (let k = 0; k < decoded.numberOfChannels; k++) ch.push(decoded.getChannelData(k).slice());
        const buf = mkBuf(ch, P.sr, f.name.replace(/\.[^.]+$/, ""));
        peaks(buf); BIN.push({ buf }); out.push(buf); prog((i + 1) / files.length);
      }
      return out;
    });
    if (!added || !added.length) return;
    let start = at != null ? at : (empty ? 0 : V.ph);
    added.forEach((buf, i) => {
      let t = i === 0 && trackId ? tById(trackId) : null;
      if (!t) { const e = P.tracks.find(x => !x.clips.length && !x.arm); t = e || newTrack(buf.name); if (e && /^Track \d+$/.test(e.name)) e.name = buf.name; }
      const c = newClip(buf, start); t.clips.push(c); sortClips(t);
    });
    renderBin(); commit("Import " + added.length + " file" + (added.length > 1 ? "s" : ""));
    if (empty) setTimeout(zoomFit, 30);
  }
  function renderBin() {
    const el = $("#bin"); if (!BIN.length) return;
    el.innerHTML = "";
    BIN.forEach(x => {
      const b = x.buf, d = document.createElement("div"); d.className = "m"; d.draggable = true;
      d.innerHTML = '<b title="' + esc(b.name) + '">' + esc(b.name) + '</b><div class="acts"><button class="ib" title="Place at playhead on selected track" style="width:24px;height:24px">+</button></div><span>' + fsec(blen(b)) + " · " + (b.ch.length > 1 ? "stereo" : "mono") + '</span><canvas></canvas>';
      $("button", d).onclick = () => { let t = V.track ? tById(V.track) : null; if (!t) t = newTrack(b.name); t.clips.push(newClip(b, V.ph)); sortClips(t); commit("Add clip"); };
      d.addEventListener("dragstart", e => { e.dataTransfer.setData("text/x-daftar-buf", b.id); e.dataTransfer.effectAllowed = "copy"; });
      el.appendChild(d);
      const cv = $("canvas", d); requestAnimationFrame(() => { const w = cv.clientWidth || 200; cv.width = w; cv.height = 26; const c = cv.getContext("2d"), pk = peaks(b), L = blen(b); let lv = pk[0]; pk.forEach(l => { if (l.B <= L / w) lv = l; }); c.fillStyle = "#4f8cff"; for (let px = 0; px < w; px++) { const a = Math.floor(px * L / w / lv.B), z = Math.max(a + 1, Math.floor((px + 1) * L / w / lv.B)); let m = 0; for (let j = a; j < z && j < lv.ch[0].mn.length; j++) m = Math.max(m, lv.ch[0].mx[j], -lv.ch[0].mn[j]); c.fillRect(px, 13 - m * 12, 1, Math.max(1, m * 24)); } });
    });
  }
  $("#fileIn").onchange = e => { importFiles(e.target.files); e.target.value = ""; };
  $("#bImport").onclick = () => $("#fileIn").click();
  $("#projIn").onchange = e => { if (e.target.files[0]) openProject(e.target.files[0]); e.target.value = ""; };
  $("#bOpen").onclick = () => $("#projIn").click();
  $("#bSave").onclick = saveProject;
  $("#bExport").onclick = exportDlg;
  let dragDepth = 0;
  window.addEventListener("dragenter", e => { if (e.dataTransfer.types.includes("Files")) { dragDepth++; document.body.classList.add("dragging"); } });
  window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } });
  window.addEventListener("dragover", e => e.preventDefault());
  window.addEventListener("drop", e => {
    e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging");
    const r = lanes.getBoundingClientRect(), inLanes = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= scrollEl.getBoundingClientRect().top;
    const at = inLanes ? snap(x2s(e.clientX - r.left)) : null, t = inLanes ? trackAt(e.clientY - r.top) : null;
    const bid = e.dataTransfer.getData("text/x-daftar-buf");
    if (bid) { const x = BIN.find(z => z.buf.id === bid); if (!x) return; let tt = t || newTrack(x.buf.name); tt.clips.push(newClip(x.buf, at != null ? at : V.ph)); sortClips(tt); commit("Add clip"); return; }
    if (e.dataTransfer.files.length) importFiles(e.dataTransfer.files, at, t ? t.id : null);
  });

  /* ---------------- pointer interaction ---------------- */
  let drag = null;
  function hit(x, y) {
    const t = trackAt(y); if (!t) return { t: null };
    const ty = trackY(t), s = x2s(x);
    const c = t.clips.slice().reverse().find(c => s >= c.start && s < cEnd(c) || (Math.abs(s2x(c.start) - x) < 5 || Math.abs(s2x(cEnd(c)) - x) < 5) && x >= s2x(c.start) - 5 && x <= s2x(cEnd(c)) + 5);
    let zone = "body";
    if (c) {
      const xa = s2x(c.start), xb = s2x(cEnd(c)), top = ty + 1 + HEAD;
      if (Math.abs(y - top - 3) < 7 && Math.abs(x - s2x(c.start + c.fi)) < 7) zone = "fi";
      else if (Math.abs(y - top - 3) < 7 && Math.abs(x - s2x(cEnd(c) - c.fo)) < 7) zone = "fo";
      else if (Math.abs(x - xa) < 6 && xb - xa > 14) zone = "l";
      else if (Math.abs(x - xb) < 6 && xb - xa > 14) zone = "r";
      else if (y - ty < HEAD + 1) zone = "head";
    }
    return { t, c, zone, ty, s };
  }
  function pt(e) { const r = lanes.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  tc.addEventListener("contextmenu", e => {
    e.preventDefault(); const p = pt(e), h = hit(p.x, p.y);
    if (h.c && !V.clips.has(h.c.id)) { V.clips = new Set([h.c.id]); renderInspector(); dirty(); }
    const s = snap(h.s);
    const items = [["Split here", () => { V.ph = s; doSplit(); }, "S"]];
    if (hasRange()) items.push(["Cut", doCut, "Ctrl+X"], ["Copy", doCopy, "Ctrl+C"], ["Delete", () => doDelete(), "Del"], ["Silence", doSilence, "Ctrl+L"], ["Trim to selection", doTrim, "Ctrl+T"], ["Zoom to selection", () => zoomRange(V.sel.a, V.sel.b), "Ctrl+F"], ["Add region from selection", addRegion]);
    if (clipboard) items.push(["Paste here", () => { V.ph = s; doPaste(); }, "Ctrl+V"]);
    if (h.c) items.push(null, ["Select whole clip", () => setSel(h.c.start, cEnd(h.c), [h.t.id])], ["Duplicate clip", doDup, "Ctrl+D"], ["Rename clip…", () => { const n = prompt("Clip name", h.c.name); if (n) { h.c.name = n; commit("Rename clip"); } }], ["Fade in 0.5 s", () => { h.c.fi = Math.min(h.c.len, P.sr / 2); commit("Fade in"); }], ["Fade out 0.5 s", () => { h.c.fo = Math.min(h.c.len, P.sr / 2); commit("Fade out"); }], ["Normalize clip", () => { V.sel = null; applyFx(FXL.find(f => f.id === "normalize"), { db: -1, indep: false, dc: true }); }], ["Delete clip", () => { h.t.clips = h.t.clips.filter(c => c !== h.c); V.clips.delete(h.c.id); commit("Delete clip"); }]);
    items.push(null, ["Add marker here", () => addMarker(s), "M"]);
    menu(e.clientX, e.clientY, items);
  });
  tc.addEventListener("pointerdown", e => {
    if (e.button !== 0) return; tc.focus({ preventScroll: true });
    const p = pt(e), h = hit(p.x, p.y), s = h.s; tc.setPointerCapture(e.pointerId);
    if (h.t) { V.track = h.t.id; }
    if (V.tool === "zoom") { drag = { type: "zoom", x0: p.x, a: s, alt: e.altKey }; V.zoomDrag = { a: s, b: s }; return; }
    if (V.tool === "razor") { if (h.c && h.t) { const at = snap(s); if (splitAt(h.t, at)) commit("Split"); } return; }
    if (V.tool === "pencil") {
      if (!h.c) return;
      if (V.spp > 4) { toast("Zoom in further (press Z) to draw individual samples."); return; }
      const c = h.c, nb = cloneBuf(c.buf); peaks(nb); c.buf = nb;
      drag = { type: "pencil", c, t: h.t, ty: h.ty, last: null }; pencil(p); return;
    }
    if (h.c && (h.zone === "l" || h.zone === "r")) { drag = { type: h.zone, c: h.c, o: Object.assign({}, h.c) }; return; }
    if (h.c && (h.zone === "fi" || h.zone === "fo")) { drag = { type: h.zone, c: h.c }; return; }
    if (h.c && (h.zone === "head" || e.altKey)) {
      if (e.ctrlKey || e.metaKey || e.shiftKey) { if (V.clips.has(h.c.id)) V.clips.delete(h.c.id); else V.clips.add(h.c.id); }
      else if (!V.clips.has(h.c.id)) V.clips = new Set([h.c.id]);
      const items = []; P.tracks.forEach((t, ti) => t.clips.forEach(c => { if (V.clips.has(c.id)) items.push({ c, ti, s: c.start, t }); }));
      drag = { type: "move", items, s0: s, ti0: P.tracks.indexOf(h.t), moved: false, dup: e.altKey && !e.ctrlKey };
      renderInspector(); dirty(); return;
    }
    /* time selection */
    const a = e.shiftKey && V.sel ? (Math.abs(s - V.sel.a) < Math.abs(s - V.sel.b) ? V.sel.b : V.sel.a) : snap(s);
    drag = { type: "sel", a, t0: h.t ? P.tracks.indexOf(h.t) : 0, x0: p.x, clip: h.c, moved: e.shiftKey };
    if (!e.ctrlKey && !e.metaKey) V.clips.clear();
    if (e.shiftKey && V.sel) setSel(a, snap(s), [...V.sel.tracks]);
    renderHeads(); dirty();
  });
  tc.addEventListener("pointermove", e => {
    const p = pt(e);
    if (!drag) {
      const h = hit(p.x, p.y); V.hover = h.t ? h.s : -1; V.hoverClip = h.c ? h.c.id : null;
      tc.style.cursor = V.tool === "razor" ? "crosshair" : V.tool === "pencil" ? (h.c ? "crosshair" : "default") : V.tool === "zoom" ? "zoom-in" : !h.c ? "text" : h.zone === "l" || h.zone === "r" ? "ew-resize" : h.zone === "fi" || h.zone === "fo" ? "col-resize" : h.zone === "head" ? "grab" : "text";
      return;
    }
    const s = x2s(p.x);
    if (p.x > W - 10 || p.x < 10) { V.scroll = Math.max(0, V.scroll + (p.x > W - 10 ? 1 : -1) * 20 * V.spp); }
    if (drag.type === "sel") {
      if (Math.abs(p.x - drag.x0) < 3 && !drag.moved) return; drag.moved = true;
      const t1 = clamp(P.tracks.indexOf(trackAt(p.y)), 0, P.tracks.length - 1), ti = t1 < 0 ? drag.t0 : t1;
      const lo = Math.min(drag.t0, ti), hi2 = Math.max(drag.t0, ti);
      setSel(drag.a, snap(s), P.tracks.slice(lo, hi2 + 1).map(t => t.id));
    } else if (drag.type === "zoom") { V.zoomDrag.b = s; dirty(); }
    else if (drag.type === "pencil") pencil(p);
    else if (drag.type === "l") { const c = drag.c, o = drag.o; let ns = snap(s, new Set([c.id])); ns = clamp(ns, o.start - o.off, cEnd(o) - 1); const d = ns - o.start; c.start = ns; c.off = o.off + d; c.len = o.len - d; c.fi = Math.min(c.fi, c.len); dirty(); }
    else if (drag.type === "r") { const c = drag.c, o = drag.o; let ne = snap(s, new Set([c.id])); ne = clamp(ne, o.start + 1, o.start + blen(c.buf) - o.off); c.len = ne - o.start; c.fo = Math.min(c.fo, c.len); dirty(); }
    else if (drag.type === "fi") { const c = drag.c; c.fi = clamp(Math.round(s - c.start), 0, c.len - c.fo); dirty(); renderInspector(); }
    else if (drag.type === "fo") { const c = drag.c; c.fo = clamp(Math.round(cEnd(c) - s), 0, c.len - c.fi); dirty(); renderInspector(); }
    else if (drag.type === "move") {
      let ds = Math.round(s - drag.s0); const ign = new Set(drag.items.map(i => i.c.id));
      const lead = drag.items.reduce((m, i) => i.s < m.s ? i : m, drag.items[0]);
      const snapped = snap(lead.s + ds, ign), snappedEnd = snap(lead.s + lead.c.len + ds, ign);
      if (snapped !== Math.round(lead.s + ds)) ds = snapped - lead.s; else if (snappedEnd !== Math.round(lead.s + lead.c.len + ds)) ds = snappedEnd - lead.s - lead.c.len;
      const minS = Math.min(...drag.items.map(i => i.s)); if (minS + ds < 0) ds = -minS;
      const tAt = trackAt(p.y); let dt = tAt ? P.tracks.indexOf(tAt) - drag.ti0 : 0;
      const minT = Math.min(...drag.items.map(i => i.ti)), maxT = Math.max(...drag.items.map(i => i.ti)); dt = clamp(dt, -minT, P.tracks.length - 1 - maxT);
      drag.items.forEach(i => { i.c.start = i.s + ds; const nt = P.tracks[i.ti + dt]; if (nt !== i.t) { i.t.clips = i.t.clips.filter(c => c !== i.c); nt.clips.push(i.c); i.t = nt; } });
      drag.moved = true; dirty();
    }
  });
  tc.addEventListener("pointerleave", () => { V.hover = -1; });
  tc.addEventListener("pointerup", e => {
    if (!drag) return; const d = drag; drag = null; const p = pt(e);
    if (d.type === "sel" && !d.moved) {
      V.ph = Math.max(0, snap(x2s(p.x))); clearSel();
      if (d.clip && !e.ctrlKey && !e.metaKey) V.clips = new Set([d.clip.id]);
      else if (d.clip) V.clips.add(d.clip.id);
      renderInspector(); renderSelBox(); if (PB) play(V.ph, {}); dirty();
    } else if (d.type === "sel") { if (!PB) V.ph = V.sel.a; renderSelBox(); }
    else if (d.type === "zoom") { const a = Math.min(d.a, V.zoomDrag.b), b = Math.max(d.a, V.zoomDrag.b); V.zoomDrag = null; if (Math.abs(s2x(b) - s2x(a)) > 6) zoomRange(a, b); else setZoom(V.spp * (d.alt || e.altKey ? 2 : 0.5), p.x); }
    else if (d.type === "pencil") { commit("Draw samples"); }
    else if (d.type === "move") { if (d.moved) { P.tracks.forEach(sortClips); commit("Move clip"); } }
    else if (d.type === "l" || d.type === "r") commit("Trim clip edge");
    else if (d.type === "fi" || d.type === "fo") commit("Clip fade");
    dirty();
  });
  tc.addEventListener("dblclick", e => {
    const p = pt(e), h = hit(p.x, p.y);
    if (h.c) setSel(h.c.start, cEnd(h.c), [h.t.id]);
  });
  function pencil(p) {
    const d = drag, c = d.c, b = c.buf, nc = b.ch.length, wh = d.t.h - HEAD - 4, lh = wh / nc, top = d.ty + 1 + HEAD;
    const k = clamp(Math.floor((p.y - top) / lh), 0, nc - 1); if (d.k == null) d.k = k;
    const mid = top + lh * d.k + lh / 2, amp = (lh / 2 - 1) * V.vzoom * db2g(c.gain);
    const idx = clamp(Math.round(c.off + x2s(p.x) - c.start), c.off, c.off + c.len - 1), val = clamp((mid - p.y) / amp, -1, 1), ch = b.ch[d.k];
    if (d.last) { const [i0, v0] = d.last, n = Math.abs(idx - i0); for (let j = 0; j <= n; j++) { const ii = i0 + (idx > i0 ? j : -j); ch[ii] = n ? v0 + (val - v0) * j / n : val; } touchPeaks(b, Math.min(i0, idx), Math.max(i0, idx)); }
    else { ch[idx] = val; touchPeaks(b, idx, idx); }
    d.last = [idx, val]; dirty();
  }
  lanes.addEventListener("wheel", e => {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); const p = pt(e); setZoom(V.spp * Math.pow(1.0018, e.deltaY), p.x); }
    else if (e.altKey) { e.preventDefault(); const z = [1, 2, 4, 8, 16], i = clamp(z.indexOf(V.vzoom) + (e.deltaY < 0 ? 1 : -1), 0, 4); V.vzoom = z[i]; $("#vzoom").value = V.vzoom; dirty(); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { e.preventDefault(); V.scroll = Math.max(0, V.scroll + (e.shiftKey ? e.deltaY : e.deltaX) * V.spp); dirty(); }
  }, { passive: false });

  /* ruler: click / drag to seek, shift-drag to select, drag markers */
  ruler.addEventListener("pointerdown", e => {
    ruler.setPointerCapture(e.pointerId); const x = e.offsetX, s = x2s(x);
    const m = P.markers.find(m => Math.abs(s2x(m.s) - x) < 6 && e.offsetY > 12);
    if (m) { ruler._d = { type: "mk", m }; return; }
    ruler._d = { type: e.shiftKey ? "sel" : "seek", a: snap(s) };
    if (!e.shiftKey) { V.ph = Math.max(0, snap(s)); if (PB) play(V.ph, {}); renderSelBox(); }
  });
  ruler.addEventListener("pointermove", e => {
    const d = ruler._d; if (!d) return; const s = Math.max(0, x2s(e.offsetX));
    if (d.type === "mk") { const len = d.m.e ? d.m.e - d.m.s : 0; d.m.s = snap(s); if (len) d.m.e = d.m.s + len; d.moved = true; dirty(); }
    else if (d.type === "sel") setSel(d.a, snap(s));
    else { V.ph = snap(s); if (!PB) renderSelBox(); }
  });
  ruler.addEventListener("pointerup", () => { const d = ruler._d; ruler._d = null; if (d && d.type === "mk") { if (d.moved) commit("Move marker"); else { V.ph = d.m.s; if (d.m.e) setSel(d.m.s, d.m.e); } } else if (d && d.type === "seek" && PB) play(V.ph, {}); });
  ruler.addEventListener("dblclick", e => addMarker(snap(x2s(e.offsetX))));
  ruler.addEventListener("wheel", e => { e.preventDefault(); setZoom(V.spp * Math.pow(1.0018, e.deltaY), e.offsetX); }, { passive: false });

  /* ---------------- markers ---------------- */
  function addMarker(s, label) { s = s == null ? Math.round(curPos()) : s; P.markers.push({ id: nid("m"), s, label: label || "Marker " + (P.markers.length + 1) }); P.markers.sort((a, b) => a.s - b.s); commit("Add marker"); }
  function addRegion() { if (!needSel("make a region")) return; P.markers.push({ id: nid("m"), s: V.sel.a, e: V.sel.b, label: "Region " + (P.markers.filter(m => m.e).length + 1) }); P.markers.sort((a, b) => a.s - b.s); commit("Add region"); }
  function renderMarks() {
    const el = $("#marklist"); el.innerHTML = P.markers.length ? "" : '<p class="hint">No markers yet. Press M while playing to drop one, or double-click the ruler.</p>';
    P.markers.forEach(m => {
      const d = document.createElement("div"); d.className = "it";
      d.innerHTML = '<i style="background:' + (m.e ? "#ffb547" : "#ffd08a") + '"></i><button class="tm" title="Go there">' + fmt(m.s) + (m.e ? "→" : "") + '</button><input value="' + esc(m.label || "") + '" aria-label="Marker label"><button class="ib" title="Delete" style="width:22px;height:22px">✕</button>';
      $(".tm", d).onclick = () => { V.ph = m.s; if (m.e) setSel(m.s, m.e); ensureVisible(m.s); renderSelBox(); dirty(); };
      $("input", d).onchange = e => { m.label = e.target.value; commit("Rename marker"); };
      $(".ib", d).onclick = () => { P.markers = P.markers.filter(x => x !== m); commit("Delete marker"); };
      el.appendChild(d);
    });
  }
  $("#bMark").onclick = () => addMarker(); $("#bRegion").onclick = addRegion;
  $("#bMarkExp").onclick = () => { const txt = P.markers.map(m => (m.s / P.sr).toFixed(6) + "\t" + ((m.e || m.s) / P.sr).toFixed(6) + "\t" + (m.label || "")).join("\n"); download(new Blob([txt], { type: "text/plain" }), safeName(P.name) + " labels.txt"); };
  $("#bMarkImp").onclick = () => $("#labIn").click();
  $("#labIn").onchange = async e => { const f = e.target.files[0]; if (!f) return; const txt = await f.text(); let n = 0; txt.split(/\r?\n/).forEach(l => { const p = l.split("\t"); if (p.length >= 2 && !isNaN(+p[0])) { const a = Math.round(+p[0] * P.sr), b = Math.round(+p[1] * P.sr); P.markers.push({ id: nid("m"), s: a, e: b > a ? b : undefined, label: p[2] || "" }); n++; } }); P.markers.sort((a, b) => a.s - b.s); commit("Import labels"); toast(n + " labels imported"); e.target.value = ""; };
  function ensureVisible(s) { if (s < V.scroll || s > x2s(W)) { V.scroll = Math.max(0, s - W * V.spp * 0.3); dirty(); } }

  /* ---------------- effects panel ---------------- */
  function renderFxLib(q) {
    q = (q != null ? q : $("#fxq").value).toLowerCase().trim(); const el = $("#fxlib"); el.innerHTML = "";
    const key = document.createElement("div"); key.className = "fxg";
    key.innerHTML = '<button class="key" id="bProfile">' + (noiseProfile ? "✓ Noise profile captured – recapture" : "① Capture noise profile from selection") + '</button>';
    el.appendChild(key); $("#bProfile", el).onclick = captureProfile;
    const cats = {}; FXL.forEach(f => { if (q && !(f.name + " " + f.desc + " " + f.cat).toLowerCase().includes(q)) return; (cats[f.cat] = cats[f.cat] || []).push(f); });
    Object.keys(cats).forEach(c => {
      const h = document.createElement("h4"); h.textContent = c; el.appendChild(h);
      const g = document.createElement("div"); g.className = "fxg";
      cats[c].forEach(f => { const b = document.createElement("button"); b.textContent = f.name; b.title = f.desc; b.onclick = () => fxDialog(f); g.appendChild(b); });
      el.appendChild(g);
    });
    if (!Object.keys(cats).length) el.insertAdjacentHTML("beforeend", '<p class="hint">No effect matches “' + esc(q) + '”.</p>');
  }
  $("#fxq").oninput = () => renderFxLib();
  const lastParams = {};
  function buildForm(params, vals, fx) {
    const wrap = document.createElement("div"); const isEq = fx && fx.id === "geq"; let eq = null;
    params.forEach(p => {
      const v = vals[p.k] != null ? vals[p.k] : p.def;
      if (isEq && /^b\d+$/.test(p.k)) { if (!eq) { eq = document.createElement("div"); eq.className = "eqgrid"; wrap.appendChild(eq); } const l = document.createElement("label"); l.innerHTML = '<output>' + v + '</output><input type="range" data-k="' + p.k + '" min="' + p.min + '" max="' + p.max + '" step="' + p.step + '" value="' + v + '"><span>' + p.label.replace(" kHz", "k").replace(" Hz", "") + '</span>'; const i = $("input", l); i.oninput = () => { $("output", l).textContent = i.value; }; eq.appendChild(l); return; }
      const l = document.createElement("label"); l.className = p.type === "check" ? "chk" : "fld";
      if (p.type === "range") { l.innerHTML = '<span>' + esc(p.label) + '<output>' + v + p.unit + '</output></span><div style="display:grid;grid-template-columns:1fr 78px;gap:6px;align-items:center"><input type="range" data-k="' + p.k + '" min="' + p.min + '" max="' + p.max + '" step="' + p.step + '" value="' + v + '"><input type="number" class="tin" min="' + p.min + '" max="' + p.max + '" step="' + p.step + '" value="' + v + '"></div>'; const r = $("input[type=range]", l), n = $("input[type=number]", l), o = $("output", l); r.oninput = () => { n.value = r.value; o.textContent = r.value + p.unit; }; n.oninput = () => { r.value = n.value; o.textContent = n.value + p.unit; }; }
      else if (p.type === "select") l.innerHTML = '<span>' + esc(p.label) + '</span><select data-k="' + p.k + '">' + p.opts.map(o => '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? " selected" : "") + '>' + esc(o[1]) + '</option>').join("") + '</select>';
      else if (p.type === "check") l.innerHTML = '<input type="checkbox" data-k="' + p.k + '"' + (v ? " checked" : "") + '> ' + esc(p.label);
      else l.innerHTML = '<span>' + esc(p.label) + '</span><input type="text" data-k="' + p.k + '" value="' + esc(v) + '">';
      wrap.appendChild(l);
    });
    const get = () => { const o = {}; $$("[data-k]", wrap).forEach(i => { const p = params.find(x => x.k === i.dataset.k); o[i.dataset.k] = p.type === "check" ? i.checked : p.type === "range" ? +i.value : i.value; }); return o; };
    const set = (k, v) => { const i = $('[data-k="' + k + '"]', wrap); if (!i) return; i.value = v; i.dispatchEvent(new Event("input")); };
    return { el: wrap, get, set };
  }
  let prevSrc = null;
  function stopPreview() { if (prevSrc) { try { prevSrc.stop(); } catch (e) { } prevSrc = null; } }
  function fxDialog(fx) {
    const tg = targets();
    if (!tg.length && !fx.profile) { toast("First select a range (drag across a track) or click a clip, then choose the effect."); }
    if (fx.instant && tg.length) { applyFx(fx, {}); return; }
    const vals = Object.assign({}, lastParams[fx.id] || {});
    if (fx.lenParam && tg.length) vals[fx.lenParam] = +((tg[0].b - tg[0].a) / P.sr).toFixed(2);
    const form = buildForm(fx.params, vals, fx), body = document.createElement("div");
    body.innerHTML = '<p class="hint">' + esc(fx.desc) + (tg.length ? " Applies to " + (hasRange() ? fsec(V.sel.b - V.sel.a) + " on " + tg.length + " track(s)" : tg.length + " clip(s)") + "." : "") + '</p>';
    if (fx.profile) { const b = document.createElement("div"); b.className = "btns"; b.innerHTML = '<button class="btn small ghost">' + (noiseProfile ? "✓ Profile captured – recapture from selection" : "Capture noise profile from selection") + '</button>'; b.firstChild.onclick = () => { captureProfile(); b.firstChild.textContent = noiseProfile ? "✓ Profile captured – recapture from selection" : "Capture noise profile from selection"; }; body.appendChild(b); }
    body.appendChild(form.el);
    if (fx.presets) { const sel = $('[data-k="preset"]', form.el); if (sel) sel.addEventListener("change", () => { const pr = fx.presets[sel.value]; if (!pr) return; if (Array.isArray(pr)) [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000].forEach((f, i) => form.set("b" + f, pr[i])); else Object.keys(pr).forEach(k => form.set(k, pr[k])); }); }
    const preview = async () => {
      stopPreview(); const t = targets()[0]; if (!t) { toast("Select something to preview."); return; }
      const d = rangeData(t.t, t.a, t.b, P.sr * 8);
      try {
        const out = await fx.run(d, form.get(), { noiseProfile, progress: null, notes: [] }); ac();
        const ab = new AudioBuffer({ length: out.ch[0].length, numberOfChannels: out.ch.length, sampleRate: out.sr }); out.ch.forEach((c, i) => ab.copyToChannel(c, i));
        prevSrc = AC.createBufferSource(); prevSrc.buffer = ab; prevSrc.connect(MST.g); prevSrc.start(); toast("Previewing up to 8 s…");
      } catch (e) { toast(e.message, true); }
    };
    const btns = [{ label: "▶ Preview", cls: "ghost l", onClick: preview }, { label: "Reset", cls: "ghost", onClick: () => fx.params.forEach(p => form.set(p.k, p.def)) }, { label: "Cancel", cls: "ghost", onClick: closeDlg }, { label: "Apply", onClick: () => { const v = form.get(); lastParams[fx.id] = v; stopPreview(); closeDlg(); applyFx(fx, v); } }];
    openDlg(fx.name, body, btns, fx.id === "geq", stopPreview);
  }

  /* generators */
  function renderGen() {
    const el = $("#genlib"); el.innerHTML = "";
    SX.GEN.forEach(g => { const b = document.createElement("button"); b.className = "btn small ghost"; b.style.justifyContent = "flex-start"; b.textContent = g.name + "…"; b.onclick = () => genDialog(g); el.appendChild(b); });
    const b = document.createElement("button"); b.className = "btn small ghost"; b.style.justifyContent = "flex-start"; b.textContent = "Insert silence (push audio right)…"; b.onclick = () => { const f = buildForm([{ k: "sec", label: "Duration", type: "range", min: 0.01, max: 120, step: 0.01, def: 1, unit: " s" }], {}); openDlg("Insert silence at playhead", f.el, [{ label: "Cancel", cls: "ghost", onClick: closeDlg }, { label: "Insert", onClick: () => { closeDlg(); insertSilence(f.get().sec); } }]); }; el.appendChild(b);
  }
  function genDialog(g) {
    const f = buildForm(g.params, lastParams["g" + g.id] || {}), body = document.createElement("div");
    body.innerHTML = '<label class="fld"><span>Channels</span><select id="gnc"><option value="1">Mono</option><option value="2">Stereo</option></select></label>'; body.appendChild(f.el);
    openDlg("Generate " + g.name.toLowerCase(), body, [{ label: "Cancel", cls: "ghost", onClick: closeDlg }, { label: "Insert at playhead", onClick: () => {
      const p = f.get(); lastParams["g" + g.id] = p; const nc = +$("#gnc").value; closeDlg();
      const d = g.run(P.sr, nc, p); if (!d.ch[0].length) return;
      const buf = mkBuf(d.ch, P.sr, g.name); let t = V.track ? tById(V.track) : null; if (!t) t = newTrack(g.name);
      const c = newClip(buf, V.ph); if (V.ripple) { splitAt(t, V.ph); t.clips.forEach(x => { if (x.start >= V.ph) x.start += c.len; }); }
      t.clips.push(c); sortClips(t); setSel(c.start, cEnd(c), [t.id]); commit("Generate " + g.name);
    } }]);
  }

  /* ---------------- inspector / project / history ---------------- */
  function timeField(label, val, onset) { const l = document.createElement("label"); l.className = "fld"; l.innerHTML = '<span>' + label + '</span><input type="text" value="' + esc(fmt(val)) + '">'; $("input", l).onchange = e => { const v = parseT(e.target.value); if (!isNaN(v)) onset(v); else e.target.value = fmt(val); }; return l; }
  function slider(label, min, max, step, val, unit, oninput, onchange) { const l = document.createElement("label"); l.className = "fld"; l.innerHTML = '<span>' + label + '<output>' + val + unit + '</output></span><input type="range" min="' + min + '" max="' + max + '" step="' + step + '" value="' + val + '">'; const i = $("input", l); i.oninput = () => { $("output", l).textContent = (+i.value).toFixed(step < 1 ? 1 : 0) + unit; oninput(+i.value); }; i.onchange = onchange; return l; }
  function renderInspector() {
    const el = $("#insp"); el.innerHTML = "";
    const h2 = t => { const h = document.createElement("h2"); h.textContent = t; el.appendChild(h); };
    if (hasRange()) {
      h2("Selection");
      const s = V.sel; el.appendChild(timeField("Start", s.a, v => setSel(v, s.b, [...s.tracks]))); el.appendChild(timeField("End", s.b, v => setSel(s.a, v, [...s.tracks]))); el.appendChild(timeField("Length", s.b - s.a, v => setSel(s.a, s.a + v, [...s.tracks])));
      const dl = document.createElement("dl"); dl.className = "kv"; dl.innerHTML = "<dt>Samples</dt><dd>" + (s.b - s.a).toLocaleString() + "</dd><dt>Frames @" + P.fps + "</dt><dd>" + ((s.b - s.a) / frameS()).toFixed(2) + "</dd><dt>Tracks</dt><dd>" + s.tracks.size + "</dd>"; el.appendChild(dl);
      const b = document.createElement("div"); b.className = "btns"; b.innerHTML = '<button class="btn tiny ghost" data-a="play">▶ Play</button><button class="btn tiny ghost" data-a="zoom">Zoom</button><button class="btn tiny ghost" data-a="region">+ Region</button><button class="btn tiny ghost" data-a="clear">Clear</button>';
      b.onclick = e => { const a = e.target.dataset.a; if (a === "play") playSel(); if (a === "zoom") zoomRange(s.a, s.b); if (a === "region") addRegion(); if (a === "clear") clearSel(); }; el.appendChild(b);
    }
    const ids = [...V.clips]; const cc = ids.length === 1 ? clipById(ids[0]) : null;
    if (cc) {
      const { c, t } = cc; h2("Clip");
      const nm = document.createElement("label"); nm.className = "fld"; nm.innerHTML = '<span>Name</span><input type="text" value="' + esc(c.name) + '">'; $("input", nm).onchange = e => { c.name = e.target.value; commit("Rename clip"); }; el.appendChild(nm);
      el.appendChild(timeField("Position", c.start, v => { c.start = Math.max(0, v); sortClips(t); commit("Move clip"); }));
      el.appendChild(timeField("Length", c.len, v => { c.len = clamp(v, 1, blen(c.buf) - c.off); commit("Clip length"); }));
      el.appendChild(slider("Clip gain", -40, 24, 0.1, c.gain, " dB", v => { c.gain = v; dirty(); updateMixClipLater(); }, () => commit("Clip gain")));
      const r = document.createElement("div"); r.className = "row2";
      r.appendChild(timeField("Fade in", c.fi, v => { c.fi = clamp(v, 0, c.len - c.fo); commit("Fade in"); })); r.appendChild(timeField("Fade out", c.fo, v => { c.fo = clamp(v, 0, c.len - c.fi); commit("Fade out"); })); el.appendChild(r);
      const dl = document.createElement("dl"); dl.className = "kv"; dl.innerHTML = "<dt>Source</dt><dd>" + esc(c.buf.name) + "</dd><dt>Format</dt><dd>" + c.buf.sr + " Hz · " + (c.buf.ch.length > 1 ? "stereo" : "mono") + "</dd><dt>Offset in source</dt><dd>" + fmt(c.off) + "</dd><dt>Track</dt><dd>" + esc(t.name) + "</dd>"; el.appendChild(dl);
      const b = document.createElement("div"); b.className = "btns"; b.innerHTML = '<button class="btn tiny ghost" data-a="sel">Select</button><button class="btn tiny ghost" data-a="dup">Duplicate</button><button class="btn tiny ghost" data-a="norm">Normalize</button><button class="btn tiny ghost" data-a="rev">Reverse</button><button class="btn tiny ghost" data-a="del">Delete</button>';
      b.onclick = e => { const a = e.target.dataset.a; if (a === "sel") setSel(c.start, cEnd(c), [t.id]); if (a === "dup") doDup(); if (a === "norm") { V.sel = null; applyFx(FXL.find(f => f.id === "normalize"), { db: -1, indep: false, dc: true }); } if (a === "rev") { V.sel = null; applyFx(FXL.find(f => f.id === "reverse"), {}); } if (a === "del") { t.clips = t.clips.filter(x => x !== c); V.clips.clear(); commit("Delete clip"); } }; el.appendChild(b);
    } else if (ids.length > 1) { h2("Clips"); el.insertAdjacentHTML("beforeend", '<p class="hint">' + ids.length + " clips selected. Drag a title bar to move them together; effects apply to each.</p>"); }
    const t = V.track && tById(V.track);
    if (t) {
      h2("Track – " + t.name);
      el.appendChild(slider("Volume", -60, 12, 0.5, t.gain, " dB", v => { t.gain = v; updateMix(); }, () => commit("Track volume")));
      el.appendChild(slider("Pan", -100, 100, 1, t.pan, "", v => { t.pan = v; updateMix(); }, () => commit("Track pan")));
      const b = document.createElement("div"); b.className = "btns"; b.innerHTML = '<button class="btn tiny ghost" data-a="view">' + (t.view === "spec" ? "Waveform view" : "Spectrogram view") + '</button><button class="btn tiny ghost" data-a="mix">Mix down</button><button class="btn tiny ghost" data-a="menu">More…</button>';
      b.onclick = e => { const a = e.target.dataset.a; if (a === "view") { t.view = t.view === "spec" ? "wave" : "spec"; commit("Track view"); } if (a === "mix") mixTrackDown(t); if (a === "menu") trackMenu(t, e.clientX, e.clientY); }; el.appendChild(b);
    }
    if (!el.children.length) el.innerHTML = '<p class="hint">Click a clip or drag across a track to select audio. Its details and quick actions appear here.</p><h2>Tips</h2><p class="hint">• Drag a clip by its coloured title bar to move it (also between tracks). Drag its edges to trim, and the white squares to fade.<br>• Press <b>Z</b> to zoom to sample level, then use the Pencil (3) to redraw the waveform.<br>• ← / → steps one video frame, Alt + ← / → one sample.<br>• Right-click anywhere for more.</p>';
    renderSelBox();
  }
  let mixT = null; function updateMixClipLater() { clearTimeout(mixT); mixT = setTimeout(() => { if (PB) play(curPos(), PB.opts); }, 250); }
  function renderHist() {
    const el = $("#hist"); el.innerHTML = "";
    HIST.forEach((h, i) => { const li = document.createElement("li"); li.className = i === hi ? "cur" : i > hi ? "fut" : ""; li.innerHTML = "<span>" + esc(h.label) + "</span><span style='color:var(--muted);font-size:.72rem'>" + h.time.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) + "</span>"; li.onclick = () => restore(i); el.appendChild(li); });
    const cur = $("li.cur", el); if (cur && !$("[data-pane=hist]").hidden) cur.scrollIntoView({ block: "nearest" });
  }
  function renderProject() {
    const el = $("#projpane"); el.innerHTML = "";
    const bufs = usedBufs(), mem = bufs.reduce((a, b) => a + b.ch.length * blen(b) * 4, 0);
    el.innerHTML = '<h2>Project settings</h2>' +
      '<label class="fld"><span>Sample rate</span><select id="psr">' + [8000, 16000, 22050, 32000, 44100, 48000, 88200, 96000, 176400, 192000].map(r => '<option' + (r === P.sr ? " selected" : "") + '>' + r + '</option>').join("") + '</select></label>' +
      '<label class="fld"><span>Frame rate (for frame stepping & SMPTE)</span><select id="pfps">' + [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 75, 100].map(r => '<option' + (r === P.fps ? " selected" : "") + '>' + r + '</option>').join("") + '</select></label>' +
      '<div class="row2"><label class="fld"><span>Tempo (BPM)</span><input type="number" id="pbpm" min="20" max="400" step="0.01" value="' + P.bpm + '"></label><label class="fld"><span>Beats per bar</span><input type="number" id="pbeats" min="1" max="16" value="' + P.beats + '"></label></div>' +
      '<dl class="kv"><dt>Length</dt><dd>' + fmt(projEnd(), "hms") + '</dd><dt>Tracks / clips</dt><dd>' + P.tracks.length + " / " + P.tracks.reduce((a, t) => a + t.clips.length, 0) + '</dd><dt>Audio in memory</dt><dd>' + (mem / 1048576).toFixed(1) + ' MB</dd><dt>Undo steps</dt><dd>' + HIST.length + '</dd></dl>' +
      '<div class="btns"><button class="btn small ghost" id="pNew">New project</button></div><p class="hint">Your work is auto-saved in this browser. Use Save to keep a .daftaraudio file you can open anywhere.</p>';
    $("#psr").onchange = e => { const r = +e.target.value; if (r === P.sr) return; changeRate(r); };
    $("#pfps").onchange = e => { P.fps = +e.target.value; dirty(); renderInspector(); autosave(); };
    $("#pbpm").onchange = e => { P.bpm = clamp(+e.target.value || 120, 20, 400); dirty(); autosave(); };
    $("#pbeats").onchange = e => { P.beats = clamp(+e.target.value || 4, 1, 16); dirty(); autosave(); };
    $("#pNew").onclick = () => { if (!confirm("Start a new empty project? (Save first if you want to keep this one.)")) return; stop(); P.tracks = []; P.markers = []; BIN.length = 0; $("#bin").innerHTML = '<p class="hint">Imported files appear here.</p>'; P.name = "Untitled project"; $("#pname").value = P.name; V.sel = null; V.clips.clear(); V.ph = 0; V.scroll = 0; HIST.length = 0; hi = -1; commit("New project"); renderProject(); };
  }
  async function changeRate(r) {
    stop(); await busy("Resampling to " + r + " Hz…", async prog => {
      const bufs = usedBufs(), map = new Map(), f = r / P.sr;
      bufs.forEach((b, i) => { const d = AK.resample(b, b.sr, r); const nb = mkBuf(d.ch, r, b.name); map.set(b.id, nb); prog((i + 1) / bufs.length); });
      P.tracks.forEach(t => t.clips.forEach(c => { c.buf = map.get(c.buf.id); c.start = Math.round(c.start * f); c.off = Math.round(c.off * f); c.len = Math.min(blen(c.buf) - c.off, Math.round(c.len * f)); c.fi = Math.round(c.fi * f); c.fo = Math.round(c.fo * f); }));
      BIN.forEach(x => x.buf = map.get(x.buf.id)); P.markers.forEach(m => { m.s = Math.round(m.s * f); if (m.e) m.e = Math.round(m.e * f); });
      V.ph = Math.round(V.ph * f); V.scroll *= f; V.spp *= f; V.sel = null; P.sr = r; if (AC) { AC.close(); AC = null; }
      HIST.length = 0; hi = -1; commit("Sample rate " + r + " Hz"); renderBin(); toast("Project is now " + r + " Hz.");
    });
  }

  /* ---------------- analysis ---------------- */
  async function analyze() {
    const has = hasRange(), a = has ? V.sel.a : 0, b = has ? V.sel.b : projEnd();
    if (b <= a) { toast("Nothing to analyze."); return; }
    await busy("Analyzing…", async () => {
      const d = await mixdown(a, Math.min(b, a + P.sr * 600), { nc: 2 }), st = await SX.stats(d), sp = SX.avgSpectrum(d, 4096);
      const f = v => isFinite(v) ? v.toFixed(1) : "−∞";
      $("#stats").innerHTML = '<dl class="kv"><dt>Range</dt><dd>' + fmt(a) + " – " + fmt(b) + '</dd><dt>Length</dt><dd>' + fsec(b - a) + '</dd><dt>Peak L / R</dt><dd>' + f(st.peak[0]) + " / " + f(st.peak[1]) + ' dBFS</dd><dt>RMS L / R</dt><dd>' + f(st.rms[0]) + " / " + f(st.rms[1]) + ' dBFS</dd><dt>Integrated loudness</dt><dd>' + f(st.lufs) + ' LUFS</dd><dt>Crest factor</dt><dd>' + f(Math.max(...st.peak) - Math.max(...st.rms)) + ' dB</dd><dt>DC offset</dt><dd>' + st.dc.map(x => x.toFixed(3) + "%").join(" / ") + '</dd><dt>Clipped samples</dt><dd style="color:' + (st.clip ? "var(--danger)" : "inherit") + '">' + st.clip.toLocaleString() + '</dd></dl><p class="hint">Mix of all audible tracks' + (has ? " in the selection" : "") + ', after volume, pan and master.</p>';
      const cv = $("#spec"), w = cv.clientWidth, h = cv.clientHeight; cv.width = w * DPR; cv.height = h * DPR; const c = cv.getContext("2d"); c.setTransform(DPR, 0, 0, DPR, 0, 0); c.clearRect(0, 0, w, h);
      const nyq = P.sr / 2, N = sp.length; let mx = -200; const dbs = []; for (let x = 0; x < w; x++) { const fr = 20 * Math.pow(nyq / 20, x / w), bi = clamp(Math.round(fr / nyq * N), 1, N - 1); const v = 20 * Math.log10(sp[bi] / N * 4 + 1e-12); dbs.push(v); if (v > mx) mx = v; }
      c.strokeStyle = "#ffffff14"; c.fillStyle = "#9a9ca4"; c.font = "9px system-ui"; [100, 1000, 10000].forEach(fr => { const x = Math.log(fr / 20) / Math.log(nyq / 20) * w; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, h); c.stroke(); c.fillText(fr >= 1000 ? fr / 1000 + "k" : fr, x + 2, h - 3); });
      const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, "#4f8cffcc"); g.addColorStop(1, "#4f8cff10"); c.fillStyle = g; c.beginPath(); c.moveTo(0, h);
      dbs.forEach((v, x) => c.lineTo(x, h - clamp((v - mx + 90) / 90, 0, 1) * (h - 6))); c.lineTo(w, h); c.fill();
    });
  }
  function markClipping() {
    let n = 0; P.tracks.forEach(t => t.clips.forEach(c => { let run = -1; for (let i = c.off; i < c.off + c.len; i++) { let pk = 0; for (const d of c.buf.ch) pk = Math.max(pk, Math.abs(d[i])); if (pk >= 0.999) { if (run < 0) run = i; } else if (run >= 0) { if (n < 200) P.markers.push({ id: nid("m"), s: c.start + run - c.off, label: "Clip " + t.name, color: "#ff5d5d" }); n++; run = -1; } } }));
    P.markers.sort((a, b) => a.s - b.s); if (n) commit("Mark clipping"); toast(n ? n + " clipped spot" + (n > 1 ? "s" : "") + " marked" + (n > 200 ? " (first 200)" : "") : "No clipping found 👍");
  }
  $("#bAnalyze").onclick = analyze; $("#bClipFind").onclick = markClipping;

  /* ---------------- meters & live spectrum ---------------- */
  const mtr = $("#mtr"), mx = mtr.getContext("2d"); const hold = [{ v: -100, t: 0 }, { v: -100, t: 0 }]; let clipLit = false;
  mtr.onclick = () => { clipLit = false; hold.forEach(h => h.v = -100); };
  const tbuf = new Float32Array(2048);
  function drawMeters() {
    const w = mtr.clientWidth, h = mtr.clientHeight; if (mtr.width !== w * DPR) { mtr.width = w * DPR; mtr.height = h * DPR; }
    const c = mx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.fillStyle = "#0b0c0e"; c.fillRect(0, 0, w, h);
    const lw = w - 34, now = performance.now(), toX = db => clamp((db + 60) / 60, 0, 1) * lw;
    [MST && MST.aL, MST && MST.aR].forEach((an, k) => {
      let pk = -100, rms = -100;
      if (an && PB) { an.getFloatTimeDomainData(tbuf); let p = 0, s = 0; for (let i = 0; i < tbuf.length; i++) { const a = Math.abs(tbuf[i]); if (a > p) p = a; s += tbuf[i] * tbuf[i]; } pk = g2db(p); rms = g2db(Math.sqrt(s / tbuf.length)); if (p >= 0.999) clipLit = true; }
      if (pk > hold[k].v || now - hold[k].t > 1500) { hold[k].v = pk; hold[k].t = now; }
      const y = 3 + k * 11, g = c.createLinearGradient(0, 0, lw, 0); g.addColorStop(0, "#3ecf8e"); g.addColorStop(0.75, "#3ecf8e"); g.addColorStop(0.9, "#ffb547"); g.addColorStop(1, "#ff5d5d");
      c.fillStyle = "#1d1f24"; c.fillRect(0, y, lw, 9); c.fillStyle = g; c.globalAlpha = 0.45; c.fillRect(0, y, toX(pk), 9); c.globalAlpha = 1; c.fillRect(0, y, toX(rms), 9);
      if (hold[k].v > -60) { c.fillStyle = "#fff"; c.fillRect(toX(hold[k].v) - 1, y, 2, 9); }
    });
    c.fillStyle = clipLit ? "#ff5d5d" : "#2b2d33"; c.fillRect(lw + 3, 3, 8, 20);
    c.fillStyle = "#9a9ca4"; c.font = "9px system-ui"; c.fillText(hold[0].v > -60 ? Math.max(hold[0].v, hold[1].v).toFixed(1) : "-∞", lw + 13, 16);
    if (PB) P.tracks.forEach(t => { const n = PB.tracks[t.id], m = $(".th[data-id='" + t.id + "'] .tmeter i"); if (!n || !m) return; const b = new Float32Array(n.an.fftSize); n.an.getFloatTimeDomainData(b); let p = 0; for (let i = 0; i < b.length; i++) p = Math.max(p, Math.abs(b[i])); m.style.width = clamp((g2db(p) + 60) / 60 * 100, 0, 100) + "%"; });
  }
  const live = $("#live"), lx = live.getContext("2d"); let fbuf = null;
  function drawLive() {
    if ($("[data-pane=ana]").hidden || !MST) return; const w = live.clientWidth, h = live.clientHeight; if (!w) return; if (live.width !== w * DPR) { live.width = w * DPR; live.height = h * DPR; }
    const c = lx; c.setTransform(DPR, 0, 0, DPR, 0, 0); c.fillStyle = "#0b0c0e"; c.fillRect(0, 0, w, h); if (!PB) return;
    if (!fbuf) fbuf = new Float32Array(MST.aS.frequencyBinCount); MST.aS.getFloatFrequencyData(fbuf);
    const nyq = AC.sampleRate / 2, N = fbuf.length, bars = Math.floor(w / 4);
    for (let i = 0; i < bars; i++) { const f0 = 20 * Math.pow(nyq / 20, i / bars), f1 = 20 * Math.pow(nyq / 20, (i + 1) / bars); let m = -140; for (let b = Math.floor(f0 / nyq * N); b <= Math.ceil(f1 / nyq * N) && b < N; b++) m = Math.max(m, fbuf[b]); const v = clamp((m + 100) / 90, 0, 1); c.fillStyle = "hsl(" + (220 - v * 200) + ",80%,60%)"; c.fillRect(i * 4, h - v * h, 3, v * h); }
  }

  /* ---------------- main loop ---------------- */
  let lastPh = -1, lastClock = "";
  function frame() {
    if (PB) {
      let p = curPos(); const o = PB.opts;
      const lpA = o.loop && hasRange() ? V.sel.a : null, lpB = o.loop && hasRange() ? V.sel.b : null;
      if (lpB != null && p >= lpB) { play(lpA, o); p = lpA; }
      else if (o.until != null && p >= o.until && !o.loop) { stop(true); }
      else if (!REC && p >= projEnd() && o.until == null) { stop(false); V.ph = projEnd(); }
      if (PB && V.follow) { const x = s2x(p); if (x > W * 0.92 || x < 0) { V.scroll = Math.max(0, p - W * 0.08 * V.spp); dirty(); } }
    }
    if (need) { need = false; draw(); }
    const ph = curPos(); drawOverlay(); drawRuler();
    if (Math.round(ph) !== lastPh) { lastPh = Math.round(ph); const s = fmt(ph); if (s !== lastClock) { $("#clock").textContent = s; lastClock = s; } }
    drawMeters(); drawLive();
    requestAnimationFrame(frame);
  }

  /* ---------------- transport & toolbar wiring ---------------- */
  const step = (n, unit) => { const d = unit === "sample" ? n : unit === "sec" ? n * P.sr : n * frameS(); let p = Math.max(0, Math.round((unit === "frame" ? Math.round(V.ph / frameS()) * frameS() : V.ph) + d)); if (PB) stop(); V.ph = p; ensureVisible(p); renderSelBox(); dirty(); };
  $("#tPlay").onclick = togglePlay; $("#tStop").onclick = () => { if (REC) stopRec(); else stop(true); };
  $("#tHome").onclick = () => { V.ph = 0; V.scroll = 0; if (PB) play(0, PB.opts); dirty(); renderSelBox(); };
  $("#tEnd").onclick = () => { if (PB) stop(); V.ph = projEnd(); ensureVisible(V.ph); renderSelBox(); };
  $("#tBack").onclick = () => step(-1, "frame"); $("#tFwd").onclick = () => step(1, "frame");
  $("#tRec").onclick = startRec; $("#bRecTrack").onclick = startRec;
  $("#tLoop").onclick = () => { V.loop = !V.loop; $("#tLoop").setAttribute("aria-pressed", V.loop); if (PB && V.loop && hasRange()) play(V.sel.a, { loop: true }); toast(V.loop ? "Loop on – playback repeats the selection" : "Loop off"); };
  $("#tFollow").onclick = () => { V.follow = !V.follow; $("#tFollow").setAttribute("aria-pressed", V.follow); };
  const FMTS = ["hms", "smpte", "frames", "samples", "sec", "bars"];
  $("#tfmt").onchange = e => { V.fmt = e.target.value; renderInspector(); renderMarks(); dirty(); lastClock = ""; };
  $("#clock").onclick = () => { V.fmt = FMTS[(FMTS.indexOf(V.fmt) + 1) % FMTS.length]; $("#tfmt").value = V.fmt; renderInspector(); renderMarks(); dirty(); lastClock = ""; };
  $("#trate").onchange = e => { V.rate = +e.target.value; if (PB) play(curPos(), PB.opts); };
  $("#mvol").oninput = e => { P.master = +e.target.value; $("#mvolo").textContent = (P.master > 0 ? "+" : "") + P.master + " dB"; if (MST) MST.g.gain.setTargetAtTime(db2g(P.master), AC.currentTime, 0.01); };
  $("#mvol").ondblclick = e => { e.target.value = 0; e.target.dispatchEvent(new Event("input")); };
  $("#bUndo").onclick = undo; $("#bRedo").onclick = redo;
  function setTool(t) { V.tool = t; $$("[data-tool]").forEach(b => b.setAttribute("aria-pressed", b.dataset.tool === t)); if (t === "pencil" && V.spp > 4) toast("Pencil: zoom to sample level (Z) and draw on a clip."); }
  $$("[data-tool]").forEach(b => b.onclick = () => setTool(b.dataset.tool));
  $("#bSnap").onclick = () => { V.snap = !V.snap; $("#bSnap").setAttribute("aria-pressed", V.snap); };
  $("#snapTo").innerHTML = '<option value="edges">Snap: edges & markers</option><option value="frames">Snap: frames</option><option value="sec">Snap: ruler ticks</option><option value="beats">Snap: beats</option>';
  $("#snapTo").onchange = e => { V.snapTo = e.target.value; V.snap = true; $("#bSnap").setAttribute("aria-pressed", "true"); dirty(); };
  $("#bRipple").onclick = () => { V.ripple = !V.ripple; $("#bRipple").setAttribute("aria-pressed", V.ripple); toast(V.ripple ? "Ripple on – deleting closes the gap" : "Ripple off – deleting leaves a gap"); };
  $("#vzoom").onchange = e => { V.vzoom = +e.target.value; dirty(); }; $("#vscale").onchange = e => { V.vscale = e.target.value; dirty(); };
  $("#bSplit").onclick = doSplit; $("#bCut").onclick = doCut; $("#bCopy").onclick = doCopy; $("#bPaste").onclick = doPaste; $("#bDel").onclick = () => doDelete(); $("#bTrim").onclick = doTrim; $("#bSilence").onclick = doSilence; $("#bDup").onclick = doDup;
  $("#bZin").onclick = () => setZoom(V.spp / 2); $("#bZout").onclick = () => setZoom(V.spp * 2); $("#bZfit").onclick = zoomFit; $("#bZsel").onclick = () => hasRange() ? zoomRange(V.sel.a, V.sel.b) : toast("Select a range first.");
  $("#bZsmp").onclick = () => setZoom(1 / 24);
  $("#bAddTrack").onclick = $("#bNewTrack").onclick = () => { const t = newTrack(); V.track = t.id; commit("Add track"); };
  $("#pname").onchange = e => { P.name = e.target.value || "Untitled project"; autosave(); };
  $("#bKeys").onclick = keysDlg;

  function keysDlg() {
    const K = [["Playback"], ["Space", "Play / pause"], ["Shift + Space", "Play selection"], ["L", "Loop selection on/off"], ["Shift + R", "Record"], ["Home / End", "Go to start / end"], ["Esc", "Stop & clear selection"],
      ["Navigation"], ["← / →", "Step one frame"], ["Alt + ← / →", "Step one sample"], ["Ctrl + ← / →", "Step one second"], ["Shift + ← / →", "Extend selection by a frame"], [", / .", "Previous / next clip edge or marker"], ["[ / ]", "Set selection start / end at playhead"],
      ["Zoom"], ["Ctrl + wheel", "Zoom around the mouse"], ["Ctrl + = / −", "Zoom in / out"], ["Z", "Zoom to single samples"], ["F", "Fit project"], ["Ctrl + F", "Zoom to selection"], ["Alt + wheel", "Waveform height"],
      ["Editing"], ["1 / 2 / 3 / 4", "Select / Razor / Pencil / Zoom tool"], ["S", "Split at playhead"], ["Ctrl + X / C / V", "Cut / copy / paste"], ["Del", "Delete (ripple follows the toggle)"], ["Shift + Del", "Delete with the opposite ripple setting"], ["Ctrl + D", "Duplicate"], ["Ctrl + T", "Trim to selection"], ["Ctrl + L", "Silence selection"], ["Ctrl + A", "Select all"], ["Ctrl + Z / Y", "Undo / redo"], ["N", "Snap on/off"], ["R", "Ripple on/off"], ["M", "Add marker"], ["Ctrl + Shift + N", "New track"],
      ["Files"], ["Ctrl + I", "Import"], ["Ctrl + S", "Save project"], ["Ctrl + O", "Open project"], ["Ctrl + E", "Export"]];
    openDlg("Keyboard shortcuts", '<div class="keys">' + K.map(k => k.length === 1 ? "<h4>" + k[0] + "</h4>" : "<kbd>" + k[0] + "</kbd><span>" + k[1] + "</span>").join("") + "</div>", [{ label: "Close", onClick: closeDlg }], true);
  }
  function edges() { const e = new Set([0]); P.tracks.forEach(t => t.clips.forEach(c => { e.add(c.start); e.add(cEnd(c)); })); P.markers.forEach(m => { e.add(m.s); if (m.e) e.add(m.e); }); return [...e].sort((a, b) => a - b); }

  document.addEventListener("keydown", e => {
    if (e.target.closest && e.target.closest("input,select,textarea") && e.key !== "Escape") return;
    if (!dlg.hidden) { if (e.key === "Escape") closeDlg(); return; }
    const k = e.key, ctrl = e.ctrlKey || e.metaKey, lk = k.toLowerCase();
    const go = fn => { e.preventDefault(); fn(); };
    if (ctrl) {
      if (lk === "z" && !e.shiftKey) return go(undo); if (lk === "y" || (lk === "z" && e.shiftKey)) return go(redo);
      if (lk === "x") return go(doCut); if (lk === "c") return go(doCopy); if (lk === "v") return go(doPaste); if (lk === "d") return go(doDup);
      if (lk === "t") return go(doTrim); if (lk === "l") return go(doSilence); if (lk === "a") return go(selectAll); if (lk === "i") return go(() => $("#fileIn").click());
      if (lk === "s") return go(saveProject); if (lk === "o") return go(() => $("#projIn").click()); if (lk === "e") return go(exportDlg); if (lk === "f") return go(() => hasRange() && zoomRange(V.sel.a, V.sel.b));
      if (k === "=" || k === "+") return go(() => setZoom(V.spp / 2)); if (k === "-") return go(() => setZoom(V.spp * 2));
      if (lk === "n" && e.shiftKey) return go(() => $("#bAddTrack").click());
      if (k === "ArrowLeft") return go(() => step(-1, "sec")); if (k === "ArrowRight") return go(() => step(1, "sec"));
      return;
    }
    if (k === " ") return go(() => e.shiftKey ? playSel() : togglePlay());
    if (k === "ArrowLeft" || k === "ArrowRight") {
      const dir = k === "ArrowLeft" ? -1 : 1;
      if (e.shiftKey) return go(() => { const s = V.sel || { a: V.ph, b: V.ph, tracks: new Set(selTracks().map(t => t.id)) }; const nb = Math.max(0, s.b + dir * Math.round(frameS())); setSel(s.a, nb, [...s.tracks]); });
      return go(() => step(dir, e.altKey ? "sample" : "frame"));
    }
    if (k === "Home") return go(() => $("#tHome").click()); if (k === "End") return go(() => $("#tEnd").click());
    if (k === "Delete" || k === "Backspace") return go(() => doDelete(e.shiftKey));
    if (k === "Escape") return go(() => { if (REC) stopRec(); else if (PB) stop(true); clearSel(); V.clips.clear(); renderInspector(); });
    if (k === "," || k === ".") return go(() => { const E = edges(), p = Math.round(V.ph); const n = k === "," ? E.filter(x => x < p).pop() : E.find(x => x > p); if (n != null) { if (PB) stop(); V.ph = n; ensureVisible(n); renderSelBox(); } });
    if (k === "[" || k === "]") return go(() => { const s = V.sel || { a: V.ph, b: V.ph, tracks: new Set(selTracks().map(t => t.id)) }; if (k === "[") setSel(Math.round(curPos()), Math.max(s.b, Math.round(curPos())), [...s.tracks]); else setSel(Math.min(s.a, Math.round(curPos())), Math.round(curPos()), [...s.tracks]); });
    if (k === "?") return go(keysDlg);
    if (e.shiftKey && lk === "r") return go(startRec);
    if (e.altKey) return;
    if (lk === "s") return go(doSplit); if (lk === "m") return go(() => addMarker()); if (lk === "l") return go(() => $("#tLoop").click());
    if (lk === "n") return go(() => $("#bSnap").click()); if (lk === "r") return go(() => $("#bRipple").click());
    if (lk === "z") return go(() => setZoom(1 / 24)); if (lk === "f") return go(zoomFit);
    if (k === "1") return go(() => setTool("select")); if (k === "2" || lk === "c") return go(() => setTool("razor")); if (k === "3" || lk === "d") return go(() => setTool("pencil")); if (k === "4") return go(() => setTool("zoom"));
  });
  window.addEventListener("beforeunload", e => { if (P.tracks.some(t => t.clips.length) && hi > 0) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------------- boot ---------------- */
  renderFxLib(); renderGen(); renderMarks();
  commit("New project");
  layout(); requestAnimationFrame(frame);
  setTimeout(() => { layout(); zoomFit(); V.spp = P.sr * 60 / W; dirty(); }, 50);
  tryRestore();
  window.__studio = { P, V, importFiles, applyFx, FXL, play, stop, mixdown, commit, setSel };
})();
