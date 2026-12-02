/* Daftarbox Audio Studio – effects, generators and analysis.
   Every effect takes {sr, ch:[Float32Array]} and returns a new one (never mutates input). */
(function (root) {
  "use strict";
  var AK = root.AK;
  var SX = {};
  var db2g = function (d) { return Math.pow(10, d / 20); };
  var g2db = function (g) { return g > 1e-12 ? 20 * Math.log10(g) : -240; };
  var len = function (d) { return d.ch[0].length; };
  var mk = function (nc, L, sr) { var c = []; for (var i = 0; i < nc; i++) c.push(new Float32Array(L)); return { sr: sr, ch: c }; };
  var map = function (d, fn) { return { sr: d.sr, ch: d.ch.map(function (x, k) { var o = new Float32Array(x.length); fn(x, o, k); return o; }) }; };
  var yieldNow = function () { return new Promise(function (r) { setTimeout(r, 0); }); };
  SX.db2g = db2g; SX.g2db = g2db; SX.mk = mk;

  /* Run a Web Audio graph offline over the data. build(ctx, srcNode) returns the last node. */
  async function offline(d, build, outCh) {
    var L = len(d), nc = outCh || d.ch.length;
    var oc = new OfflineAudioContext(nc, Math.max(1, L), d.sr);
    var ab = oc.createBuffer(d.ch.length, Math.max(1, L), d.sr);
    d.ch.forEach(function (c, i) { ab.copyToChannel(c, i); });
    var src = oc.createBufferSource(); src.buffer = ab;
    var last = build(oc, src); last.connect(oc.destination); src.start();
    var r = await oc.startRendering(), ch = [];
    for (var i = 0; i < nc; i++) ch.push(r.getChannelData(i).slice(0, L));
    return { sr: d.sr, ch: ch };
  }
  SX.offline = offline;
  function biquadChain(ctx, src, list) {
    var n = src;
    list.forEach(function (b) {
      var f = ctx.createBiquadFilter(); f.type = b.type; f.frequency.value = Math.min(b.f, ctx.sampleRate / 2 - 10);
      if (b.q != null) f.Q.value = b.q; if (b.g != null) f.gain.value = b.g;
      n.connect(f); n = f;
    });
    return n;
  }

  /* ---------- FFT (radix-2, in place) ---------- */
  function fft(re, im, inv) {
    var n = re.length, i, j = 0, k, t;
    for (i = 1; i < n; i++) { var bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
    for (var size = 2; size <= n; size <<= 1) {
      var ang = (inv ? 2 : -2) * Math.PI / size, wr = Math.cos(ang), wi = Math.sin(ang), half = size >> 1;
      for (i = 0; i < n; i += size) {
        var cr = 1, ci = 0;
        for (k = 0; k < half; k++) {
          var a = i + k, b = a + half, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
    if (inv) for (i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  SX.fft = fft;
  var hannCache = {};
  function hann(N) { if (!hannCache[N]) { var w = new Float32Array(N); for (var i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N); hannCache[N] = w; } return hannCache[N]; }
  SX.hann = hann;

  /* Average magnitude spectrum (used for noise profile and the spectrum plot). */
  SX.avgSpectrum = function (d, N) {
    N = N || 2048; var L = len(d), w = hann(N), hop = N / 4, mag = new Float64Array(N / 2), cnt = 0;
    var re = new Float32Array(N), im = new Float32Array(N);
    for (var s = 0; s + N <= Math.max(L, N); s += hop) {
      for (var k = 0; k < d.ch.length; k++) {
        var x = d.ch[k]; for (var i = 0; i < N; i++) { re[i] = (x[s + i] || 0) * w[i]; im[i] = 0; }
        fft(re, im, false); for (i = 0; i < N / 2; i++) mag[i] += Math.hypot(re[i], im[i]); cnt++;
      }
      if (s + N >= L) break;
    }
    for (var j = 0; j < N / 2; j++) mag[j] /= Math.max(1, cnt);
    return mag;
  };

  /* Spectral noise reduction (two-step, like the classic desktop editors). */
  SX.denoise = async function (d, profile, p, prog) {
    var N = 2048, hop = N / 4, w = hann(N), L = len(d), red = db2g(-p.reduce), sens = p.sens, smooth = Math.max(0, Math.round(p.bands));
    var out = mk(d.ch.length, L, d.sr), norm = new Float32Array(L + N);
    var re = new Float32Array(N), im = new Float32Array(N), gain = new Float32Array(N / 2), prev = new Float32Array(N / 2).fill(1), tmp = new Float32Array(N / 2);
    var thr = new Float32Array(N / 2); for (var b = 0; b < N / 2; b++) thr[b] = profile[b] * sens;
    var attack = 1 - Math.exp(-hop / (d.sr * 0.02)), release = 1 - Math.exp(-hop / (d.sr * (p.release || 100) / 1000));
    var last = Date.now();
    for (var k = 0; k < d.ch.length; k++) {
      var x = d.ch[k], o = out.ch[k]; prev.fill(1);
      for (var s = -N + hop; s < L; s += hop) {
        for (var i = 0; i < N; i++) { var v = s + i >= 0 && s + i < L ? x[s + i] : 0; re[i] = v * w[i]; im[i] = 0; }
        fft(re, im, false);
        for (b = 0; b < N / 2; b++) { var m = Math.hypot(re[b], im[b]); tmp[b] = m > thr[b] ? 1 : red; }
        for (b = 0; b < N / 2; b++) { var acc = 0, c = 0; for (var q = b - smooth; q <= b + smooth; q++) if (q >= 0 && q < N / 2) { acc += tmp[q]; c++; } gain[b] = acc / c; }
        for (b = 0; b < N / 2; b++) { var g = gain[b]; prev[b] += (g - prev[b]) * (g > prev[b] ? attack : release); gain[b] = prev[b]; }
        for (b = 0; b < N / 2; b++) { re[b] *= gain[b]; im[b] *= gain[b]; if (b) { re[N - b] *= gain[b]; im[N - b] *= gain[b]; } }
        re[N / 2] *= gain[N / 2 - 1]; im[N / 2] *= gain[N / 2 - 1];
        fft(re, im, true);
        for (i = 0; i < N; i++) { var t = s + i; if (t >= 0 && t < L) { o[t] += re[i] * w[i]; if (k === 0) norm[t] += w[i] * w[i]; } }
        if (Date.now() - last > 50) { last = Date.now(); if (prog) prog((k + (s + N) / (L + N)) / d.ch.length); await yieldNow(); }
      }
    }
    out.ch.forEach(function (o) { for (var i = 0; i < L; i++) if (norm[i] > 1e-6) o[i] /= norm[i]; });
    return out;
  };

  /* Loudness (approx. ITU-R BS.1770 integrated, K-weighted, gated). */
  SX.lufs = async function (d) {
    if (len(d) < d.sr * 0.4) return -Infinity;
    var k = await offline(d, function (c, s) { return biquadChain(c, s, [{ type: "highshelf", f: 1681, g: 4 }, { type: "highpass", f: 38, q: 0.5 }]); });
    var B = Math.round(d.sr * 0.4), H = Math.round(d.sr * 0.1), L = len(k), blocks = [];
    for (var s = 0; s + B <= L; s += H) {
      var sum = 0; for (var c = 0; c < k.ch.length; c++) { var x = k.ch[c]; for (var i = s; i < s + B; i++) sum += x[i] * x[i]; }
      blocks.push(sum / B);
    }
    var lk = function (z) { return -0.691 + 10 * Math.log10(z); };
    var abs = blocks.filter(function (z) { return lk(z) > -70; }); if (!abs.length) return -Infinity;
    var mean = abs.reduce(function (a, b) { return a + b; }, 0) / abs.length, rel = lk(mean) - 10;
    var gated = abs.filter(function (z) { return lk(z) > rel; }); if (!gated.length) return lk(mean);
    return lk(gated.reduce(function (a, b) { return a + b; }, 0) / gated.length);
  };

  SX.stats = async function (d) {
    var L = len(d), r = { len: L, sr: d.sr, nc: d.ch.length, peak: [], rms: [], dc: [], clip: 0 };
    d.ch.forEach(function (x) {
      var pk = 0, sq = 0, sum = 0, cl = 0;
      for (var i = 0; i < L; i++) { var v = x[i], a = v < 0 ? -v : v; if (a > pk) pk = a; sq += v * v; sum += v; if (a >= 0.999) cl++; }
      r.peak.push(g2db(pk)); r.rms.push(g2db(Math.sqrt(sq / Math.max(1, L)))); r.dc.push(sum / Math.max(1, L) * 100); r.clip += cl;
    });
    r.lufs = await SX.lufs(d);
    return r;
  };

  /* Modulated delay line used by chorus / flanger / vibrato. */
  function modDelay(d, p) {
    var sr = d.sr, base = p.delay / 1000 * sr, depth = p.depth / 1000 * sr, rate = p.rate, fb = p.feedback || 0, mix = p.mix, size = Math.ceil(base + depth + 4);
    return map(d, function (x, o, k) {
      var buf = new Float32Array(size), w = 0, ph = k * (p.spread || 0) * Math.PI;
      for (var i = 0; i < x.length; i++) {
        var dl = base + depth * (0.5 + 0.5 * Math.sin(2 * Math.PI * rate * i / sr + ph));
        var rp = w - dl; while (rp < 0) rp += size;
        var j = Math.floor(rp), f = rp - j, y = buf[j % size] * (1 - f) + buf[(j + 1) % size] * f;
        buf[w] = x[i] + y * fb; w = (w + 1) % size;
        o[i] = x[i] * (1 - mix) + y * mix;
      }
    });
  }

  function makeIR(sr, secs, decay, damp, nc, pre) {
    var L = Math.round(sr * secs), P = Math.round(sr * pre / 1000), ir = mk(nc, L + P, sr);
    ir.ch.forEach(function (c) {
      var lp = 0;
      for (var i = 0; i < L; i++) {
        var t = i / L, a = 1 - damp * t * 0.95; var n = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
        lp = lp + a * (n - lp); c[i + P] = lp;
      }
    });
    return ir;
  }

  /* ---------- Effects catalogue ---------- */
  var R = function (k, label, min, max, step, def, unit) { return { k: k, label: label, type: "range", min: min, max: max, step: step, def: def, unit: unit || "" }; };
  var S = function (k, label, opts, def) { return { k: k, label: label, type: "select", opts: opts, def: def }; };
  var C = function (k, label, def) { return { k: k, label: label, type: "check", def: !!def }; };
  var FX = [];
  var add = function (cat, id, name, desc, params, run, extra) { var e = { cat: cat, id: id, name: name, desc: desc, params: params || [], run: run }; if (extra) for (var z in extra) e[z] = extra[z]; FX.push(e); };

  /* Volume & dynamics */
  add("Volume & dynamics", "amplify", "Amplify", "Raise or lower the level.", [R("db", "Gain", -48, 24, 0.1, 3, " dB"), C("noclip", "Stop clipping (limit at 0 dBFS)", true)], function (d, p) {
    var g = db2g(p.db), o = map(d, function (x, y) { for (var i = 0; i < x.length; i++) y[i] = x[i] * g; });
    return p.noclip ? AK.limit(o, 0.999, 2, 60) : o;
  });
  add("Volume & dynamics", "normalize", "Normalize (peak)", "Make the loudest peak hit a target.", [R("db", "Peak target", -24, 0, 0.1, -1, " dBFS"), C("indep", "Each channel on its own", false), C("dc", "Remove DC offset first", true)], function (d, p) {
    if (p.dc) d = SX.dcFix(d);
    var tgt = db2g(p.db), pk = function (x) { var m = 0; for (var i = 0; i < x.length; i++) { var a = Math.abs(x[i]); if (a > m) m = a; } return m; };
    var all = Math.max.apply(null, d.ch.map(pk));
    return map(d, function (x, o) { var m = p.indep ? pk(x) : all, g = m > 0 ? tgt / m : 1; for (var i = 0; i < x.length; i++) o[i] = x[i] * g; });
  });
  add("Volume & dynamics", "loudness", "Loudness normalize (LUFS)", "Broadcast / podcast / streaming loudness.", [S("preset", "Target", [["-14", "Spotify / YouTube  −14 LUFS"], ["-16", "Podcast / Apple  −16 LUFS"], ["-19", "Podcast mono  −19 LUFS"], ["-23", "Broadcast EBU R128  −23 LUFS"], ["-24", "Broadcast ATSC  −24 LUFS"]], "-16"), R("tp", "Peak ceiling", -6, 0, 0.1, -1, " dBFS")], async function (d, p) {
    var cur = await SX.lufs(d); if (!isFinite(cur)) return d;
    var g = db2g(+p.preset - cur), o = map(d, function (x, y) { for (var i = 0; i < x.length; i++) y[i] = x[i] * g; });
    return AK.limit(o, db2g(p.tp), 3, 120);
  });
  add("Volume & dynamics", "compressor", "Compressor", "Even out loud and quiet parts.", [R("thr", "Threshold", -60, 0, 0.5, -20, " dB"), R("ratio", "Ratio", 1, 20, 0.1, 4, ":1"), R("knee", "Knee", 0, 40, 1, 6, " dB"), R("att", "Attack", 0, 200, 0.5, 5, " ms"), R("rel", "Release", 10, 1000, 5, 150, " ms"), R("makeup", "Make-up gain", 0, 24, 0.5, 4, " dB")], function (d, p) {
    return offline(d, function (c, s) {
      var k = c.createDynamicsCompressor(); k.threshold.value = p.thr; k.ratio.value = p.ratio; k.knee.value = p.knee; k.attack.value = p.att / 1000; k.release.value = p.rel / 1000;
      var g = c.createGain(); g.gain.value = db2g(p.makeup); s.connect(k); k.connect(g); return g;
    });
  });
  add("Volume & dynamics", "limiter", "Limiter", "Brick-wall peak limiter.", [R("ceil", "Ceiling", -12, 0, 0.1, -0.3, " dBFS"), R("pre", "Input gain", 0, 24, 0.5, 0, " dB"), R("att", "Look-ahead", 1, 20, 0.5, 5, " ms"), R("rel", "Release", 10, 1000, 5, 120, " ms")], function (d, p) {
    var g = db2g(p.pre); if (g !== 1) d = map(d, function (x, o) { for (var i = 0; i < x.length; i++) o[i] = x[i] * g; });
    return AK.limit(d, db2g(p.ceil), p.att, p.rel);
  });
  add("Volume & dynamics", "gate", "Noise gate", "Silence the gaps between words or notes.", [R("thr", "Threshold", -80, 0, 0.5, -40, " dB"), R("red", "Reduce by", -90, 0, 1, -30, " dB"), R("hold", "Hold", 0, 500, 5, 80, " ms"), R("rel", "Release", 5, 1000, 5, 150, " ms")], function (d, p) {
    return AK.gate(d, p.thr, p.red, { holdMs: p.hold, releaseMs: p.rel });
  });
  add("Volume & dynamics", "fadein", "Fade in", "Ramp up from silence.", [S("curve", "Curve", [["lin", "Linear"], ["exp", "Exponential"], ["log", "Logarithmic"], ["s", "S-curve"], ["eq", "Equal power"]], "s")], function (d, p) { return SX.fade(d, true, p.curve); });
  add("Volume & dynamics", "fadeout", "Fade out", "Ramp down to silence.", [S("curve", "Curve", [["lin", "Linear"], ["exp", "Exponential"], ["log", "Logarithmic"], ["s", "S-curve"], ["eq", "Equal power"]], "s")], function (d, p) { return SX.fade(d, false, p.curve); });
  add("Volume & dynamics", "envelope", "Volume ramp", "Change level smoothly from start to end.", [R("a", "Start level", -60, 12, 0.5, 0, " dB"), R("b", "End level", -60, 12, 0.5, -12, " dB")], function (d, p) {
    var L = len(d); return map(d, function (x, o) { for (var i = 0; i < L; i++) o[i] = x[i] * db2g(p.a + (p.b - p.a) * i / Math.max(1, L - 1)); });
  });
  add("Volume & dynamics", "silence", "Silence", "Replace with digital silence (keeps length).", [], function (d) { return mk(d.ch.length, len(d), d.sr); }, { instant: true });

  /* EQ & filters */
  var BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  add("EQ & filters", "geq", "Graphic EQ (10-band)", "Shape the tone band by band.", [S("preset", "Preset", [["", "Flat / custom"], ["voice", "Voice clarity"], ["bass", "Bass boost"], ["treble", "Treble boost"], ["radio", "Radio"], ["warm", "Warm"], ["loud", "Loudness (smile)"], ["deep", "Cut rumble"]], "")].concat(BANDS.map(function (f) { return R("b" + f, f >= 1000 ? f / 1000 + " kHz" : f + " Hz", -18, 18, 0.5, 0, " dB"); })), function (d, p) {
    return offline(d, function (c, s) { return biquadChain(c, s, BANDS.map(function (f, i) { return { type: i === 0 ? "lowshelf" : i === 9 ? "highshelf" : "peaking", f: f, q: 1.41, g: p["b" + f] }; })); });
  }, { presets: { voice: [-6, -4, -2, 0, 1, 2, 4, 4, 2, 0], bass: [8, 7, 5, 2, 0, 0, 0, 0, 0, 0], treble: [0, 0, 0, 0, 0, 1, 3, 5, 7, 8], radio: [-18, -18, -10, 0, 4, 6, 4, -4, -18, -18], warm: [3, 3, 2, 1, 0, -1, -2, -2, -3, -4], loud: [6, 5, 2, 0, -2, -2, 0, 3, 5, 6], deep: [-18, -10, -2, 0, 0, 0, 0, 0, 0, 0] } });
  add("EQ & filters", "peq", "Parametric EQ", "One precise band: frequency, width and gain.", [S("type", "Type", [["peaking", "Bell"], ["lowshelf", "Low shelf"], ["highshelf", "High shelf"], ["notch", "Notch"]], "peaking"), R("f", "Frequency", 20, 20000, 1, 1000, " Hz"), R("q", "Q (width)", 0.1, 30, 0.1, 1, ""), R("g", "Gain", -24, 24, 0.5, 6, " dB")], function (d, p) {
    return offline(d, function (c, s) { return biquadChain(c, s, [{ type: p.type, f: p.f, q: p.q, g: p.g }]); });
  });
  add("EQ & filters", "filter", "Low / high / band-pass", "Cut frequencies above or below a point.", [S("type", "Type", [["highpass", "High-pass (cut lows)"], ["lowpass", "Low-pass (cut highs)"], ["bandpass", "Band-pass"]], "highpass"), R("f", "Cutoff", 20, 20000, 1, 100, " Hz"), R("q", "Resonance (Q)", 0.1, 20, 0.1, 0.707, ""), S("slope", "Slope", [["1", "12 dB/oct"], ["2", "24 dB/oct"], ["3", "36 dB/oct"], ["4", "48 dB/oct"]], "2")], function (d, p) {
    var l = []; for (var i = 0; i < +p.slope; i++) l.push({ type: p.type, f: p.f, q: p.q }); return offline(d, function (c, s) { return biquadChain(c, s, l); });
  });
  add("EQ & filters", "bass", "Bass & treble", "Quick tone controls.", [R("bass", "Bass (100 Hz)", -18, 18, 0.5, 6, " dB"), R("treble", "Treble (8 kHz)", -18, 18, 0.5, 0, " dB")], function (d, p) {
    return offline(d, function (c, s) { return biquadChain(c, s, [{ type: "lowshelf", f: 100, g: p.bass }, { type: "highshelf", f: 8000, g: p.treble }]); });
  });
  add("EQ & filters", "phone", "Telephone / radio voice", "Narrow band, lo-fi voice.", [R("lo", "Low cut", 100, 1000, 10, 300, " Hz"), R("hi", "High cut", 1500, 8000, 50, 3400, " Hz"), R("drive", "Grit", 0, 1, 0.01, 0.2, "")], async function (d, p) {
    var o = await offline(d, function (c, s) { return biquadChain(c, s, [{ type: "highpass", f: p.lo, q: 0.7 }, { type: "highpass", f: p.lo, q: 0.7 }, { type: "lowpass", f: p.hi, q: 0.7 }, { type: "lowpass", f: p.hi, q: 0.7 }, { type: "peaking", f: 1500, q: 1, g: 6 }]); });
    var k = 1 + p.drive * 10; return map(o, function (x, y) { for (var i = 0; i < x.length; i++) y[i] = Math.tanh(x[i] * k) / Math.tanh(k); });
  });

  /* Restoration */
  add("Restoration", "denoise", "Noise reduction", "Step 1: select only noise and click ‘Capture noise profile’. Step 2: select the audio and apply.", [R("reduce", "Reduction", 0, 48, 1, 12, " dB"), R("sens", "Sensitivity", 1, 4, 0.05, 1.5, "×"), R("bands", "Frequency smoothing", 0, 12, 1, 3, " bands"), R("release", "Release", 10, 500, 5, 100, " ms")], function (d, p, x) {
    if (!x.noiseProfile) throw new Error("Capture a noise profile first: select a few seconds of pure background noise, then press ‘Capture noise profile’.");
    return SX.denoise(d, x.noiseProfile, p, x.progress);
  }, { profile: true });
  add("Restoration", "declick", "Click & pop removal", "Finds sharp clicks and repairs them.", [R("thr", "Sensitivity", 2, 30, 0.5, 8, ""), R("w", "Max click width", 0.2, 10, 0.1, 2, " ms")], function (d, p) {
    var W = Math.max(2, Math.round(d.sr * p.w / 1000)), fixed = 0;
    var o = map(d, function (x, y) {
      y.set(x); var L = x.length, win = 512, sd = 0;
      for (var i = 2; i < L - 2; i++) {
        if (i % win === 2) { var s = 0, n = 0; for (var j = i; j < Math.min(L - 1, i + win); j++) { var e = x[j + 1] - 2 * x[j] + x[j - 1]; s += e * e; n++; } sd = Math.sqrt(s / Math.max(1, n)) + 1e-6; }
        var e2 = y[i + 1] - 2 * y[i] + y[i - 1];
        if (Math.abs(e2) > p.thr * sd * 3) {
          var a = Math.max(1, i - 2), b = Math.min(L - 2, i + W);
          while (b < L - 2 && Math.abs(x[b + 1] - 2 * x[b] + x[b - 1]) > p.thr * sd) b++;
          if (b - a > W * 2) continue;
          var ya = y[a - 1], yb = y[b + 1], ma = y[a] - y[a - 1], mb = y[b + 1] - y[b], n2 = b - a + 1;
          for (var t = 1; t <= n2; t++) { var u = t / (n2 + 1), h1 = 2 * u * u * u - 3 * u * u + 1, h2 = u * u * u - 2 * u * u + u, h3 = -2 * u * u * u + 3 * u * u, h4 = u * u * u - u * u; y[a - 1 + t] = h1 * ya + h2 * ma * n2 + h3 * yb + h4 * mb * n2; }
          fixed++; i = b;
        }
      }
    });
    o.note = fixed + " click" + (fixed === 1 ? "" : "s") + " repaired"; return o;
  });
  add("Restoration", "declip", "Clipping repair", "Rebuild flattened peaks.", [R("thr", "Clip level", 50, 100, 1, 95, " % of peak")], function (d, p) {
    var fixed = 0;
    var o = map(d, function (x, y) {
      y.set(x); var L = x.length, pk = 0; for (var i = 0; i < L; i++) pk = Math.max(pk, Math.abs(x[i])); var t = pk * p.thr / 100;
      for (i = 1; i < L - 1; i++) {
        if (Math.abs(x[i]) < t) continue;
        var a = i; while (i < L - 1 && Math.abs(x[i]) >= t && Math.sign(x[i]) === Math.sign(x[a])) i++;
        var b = i - 1, n = b - a + 1; if (n < 2 || a < 2 || b > L - 3) continue;
        var ya = x[a - 1], yb = x[b + 1], ma = (x[a - 1] - x[a - 2]) * (n + 1), mb = (x[b + 2] - x[b + 1]) * (n + 1);
        for (var k = 0; k < n; k++) { var u = (k + 1) / (n + 1), h1 = 2 * u * u * u - 3 * u * u + 1, h2 = u * u * u - 2 * u * u + u, h3 = -2 * u * u * u + 3 * u * u, h4 = u * u * u - u * u; y[a + k] = h1 * ya + h2 * ma + h3 * yb + h4 * mb; }
        fixed++;
      }
    });
    var m = 0; o.ch.forEach(function (c) { for (var i = 0; i < c.length; i++) m = Math.max(m, Math.abs(c[i])); });
    if (m > 0.999) o = map(o, function (x, y) { for (var i = 0; i < x.length; i++) y[i] = x[i] * 0.999 / m; });
    o.note = fixed + " clipped run" + (fixed === 1 ? "" : "s") + " rebuilt"; return o;
  });
  add("Restoration", "hum", "Hum removal", "Notches out mains hum and its harmonics.", [S("f", "Mains frequency", [["50", "50 Hz (India, Europe…)"], ["60", "60 Hz (Americas)"]], "50"), R("n", "Harmonics", 1, 12, 1, 6, ""), R("q", "Notch width (Q)", 5, 100, 1, 30, "")], function (d, p) {
    var l = []; for (var i = 1; i <= p.n; i++) l.push({ type: "notch", f: +p.f * i, q: p.q }); return offline(d, function (c, s) { return biquadChain(c, s, l); });
  });
  add("Restoration", "deess", "De-esser", "Tames harsh ‘s’ and ‘sh’ sounds.", [R("f", "Frequency", 3000, 10000, 100, 6000, " Hz"), R("thr", "Threshold", -60, 0, 0.5, -30, " dB"), R("red", "Max reduction", 0, 24, 0.5, 8, " dB")], async function (d, p) {
    var hp = await offline(d, function (c, s) { return biquadChain(c, s, [{ type: "highpass", f: p.f, q: 0.7 }, { type: "highpass", f: p.f, q: 0.7 }]); });
    var L = len(d), env = 0, rel = Math.exp(-1 / (d.sr * 0.03)), thr = db2g(p.thr), maxR = db2g(-p.red), gains = new Float32Array(L);
    for (var i = 0; i < L; i++) { var m = 0; for (var k = 0; k < hp.ch.length; k++) m = Math.max(m, Math.abs(hp.ch[k][i])); env = m > env ? m : env * rel; gains[i] = env > thr ? Math.max(maxR, thr / env) : 1; }
    return map(d, function (x, o, k) { var h = hp.ch[k]; for (var i = 0; i < L; i++) o[i] = x[i] - h[i] * (1 - gains[i]); });
  });
  add("Restoration", "dc", "Remove DC offset", "Centres the waveform on zero.", [], function (d) { return SX.dcFix(d); }, { instant: true });
  add("Restoration", "trunc", "Truncate silence", "Shortens long pauses automatically.", [R("thr", "Silence below", -80, -10, 1, -45, " dB"), R("min", "Pauses longer than", 50, 5000, 10, 600, " ms"), R("keep", "Shorten them to", 0, 2000, 10, 250, " ms")], function (d, p) {
    var sr = d.sr, L = len(d), W = Math.round(sr * 0.01), thr = db2g(p.thr), minN = Math.round(sr * p.min / 1000), keepN = Math.round(sr * p.keep / 1000), quiet = [];
    for (var s = 0; s < L; s += W) { var m = 0; for (var k = 0; k < d.ch.length; k++) for (var i = s; i < Math.min(L, s + W); i++) m = Math.max(m, Math.abs(d.ch[k][i])); quiet.push(m < thr); }
    var cuts = [], st = -1;
    for (var b = 0; b <= quiet.length; b++) { if (b < quiet.length && quiet[b]) { if (st < 0) st = b; } else if (st >= 0) { var a0 = st * W, a1 = Math.min(L, b * W); if (a1 - a0 > minN) { var mid = keepN / 2; cuts.push([Math.round(a0 + mid), Math.round(a1 - mid)]); } st = -1; } }
    var keep = [], pos = 0; cuts.forEach(function (c) { if (c[1] > c[0]) { keep.push([pos, c[0]]); pos = c[1]; } }); keep.push([pos, L]);
    var total = keep.reduce(function (a, k) { return a + k[1] - k[0]; }, 0), o = mk(d.ch.length, total, sr), F = Math.min(64, keepN / 2 | 0);
    d.ch.forEach(function (x, k) { var w = 0; keep.forEach(function (r) { for (var i = r[0]; i < r[1]; i++) { var g = 1; if (F > 0) { var dA = i - r[0], dB = r[1] - 1 - i; if (r[0] > 0 && dA < F) g = dA / F; if (r[1] < L && dB < F) g = Math.min(g, dB / F); } o.ch[k][w++] = x[i] * g; } }); });
    o.note = cuts.length + " pause" + (cuts.length === 1 ? "" : "s") + " shortened, " + ((L - total) / sr).toFixed(2) + " s removed"; return o;
  }, { changesLength: true });

  /* Time & pitch */
  add("Time & pitch", "speed", "Change speed", "Faster/slower with pitch (like tape).", [R("pct", "Speed", 25, 400, 1, 110, " %")], function (d, p) { return AK.resample(d, d.sr * p.pct / 100, d.sr); }, { changesLength: true });
  add("Time & pitch", "tempo", "Change tempo", "Faster/slower, keep the pitch.", [R("pct", "Tempo", 25, 400, 1, 110, " %")], function (d, p, x) { return AK.timeStretch(d, p.pct / 100, x.progress); }, { changesLength: true });
  add("Time & pitch", "pitch", "Change pitch", "Higher/lower, keep the length.", [R("semi", "Semitones", -12, 12, 0.1, 2, " st"), R("cents", "Fine", -100, 100, 1, 0, " cents")], function (d, p, x) { return AK.pitchShift(d, p.semi + p.cents / 100, x.progress); });
  add("Time & pitch", "reverse", "Reverse", "Play backwards.", [], function (d) { return { sr: d.sr, ch: d.ch.map(function (c) { return c.slice().reverse(); }) }; }, { instant: true });
  add("Time & pitch", "stretch", "Stretch to length", "Fit the selection to an exact duration.", [R("sec", "New length", 0.1, 600, 0.01, 10, " s"), C("keep", "Keep pitch", true)], function (d, p, x) {
    var rate = len(d) / d.sr / p.sec; return p.keep ? AK.timeStretch(d, rate, x.progress) : AK.resample(d, d.sr * rate, d.sr);
  }, { changesLength: true, lenParam: "sec" });

  /* Creative */
  add("Creative effects", "reverb", "Reverb", "Room, hall or plate ambience.", [S("preset", "Space", [["", "Custom"], ["room", "Small room"], ["hall", "Concert hall"], ["plate", "Plate"], ["cathedral", "Cathedral"]], "room"), R("size", "Decay time", 0.1, 8, 0.05, 1.2, " s"), R("damp", "Damping", 0, 1, 0.01, 0.5, ""), R("pre", "Pre-delay", 0, 200, 1, 15, " ms"), R("wet", "Wet", 0, 1, 0.01, 0.3, ""), R("dry", "Dry", 0, 1, 0.01, 0.9, "")], function (d, p) {
    var nc = Math.max(2, d.ch.length);
    return offline(d, function (c, s) {
      var ir = makeIR(d.sr, p.size, 3, p.damp, 2, p.pre), ab = c.createBuffer(2, len(ir), d.sr); ab.copyToChannel(ir.ch[0], 0); ab.copyToChannel(ir.ch[1], 1);
      var cv = c.createConvolver(); cv.buffer = ab; var w = c.createGain(); w.gain.value = p.wet; var dr = c.createGain(); dr.gain.value = p.dry; var sum = c.createGain();
      s.connect(cv); cv.connect(w); w.connect(sum); s.connect(dr); dr.connect(sum); return sum;
    }, nc);
  }, { presets: { room: { size: 0.6, damp: 0.6, pre: 8, wet: 0.25 }, hall: { size: 2.6, damp: 0.4, pre: 30, wet: 0.35 }, plate: { size: 1.6, damp: 0.15, pre: 0, wet: 0.35 }, cathedral: { size: 6, damp: 0.3, pre: 60, wet: 0.45 } } });
  add("Creative effects", "echo", "Echo / delay", "Repeating echoes.", [R("ms", "Delay", 10, 2000, 1, 350, " ms"), R("fb", "Feedback", 0, 0.95, 0.01, 0.4, ""), R("mix", "Mix", 0, 1, 0.01, 0.35, ""), C("pp", "Ping-pong (stereo)", false)], function (d, p) {
    var D = Math.round(d.sr * p.ms / 1000); if (p.pp && d.ch.length === 1) d = { sr: d.sr, ch: [d.ch[0], d.ch[0].slice()] };
    var L = len(d), nc = d.ch.length, bufs = d.ch.map(function () { return new Float32Array(L); }), out = mk(nc, L, d.sr), y = new Float32Array(nc);
    for (var i = 0; i < L; i++) {
      for (var k = 0; k < nc; k++) y[k] = i >= D ? bufs[k][i - D] : 0;
      if (p.pp) { bufs[0][i] = (d.ch[0][i] + d.ch[1][i]) / 2 + y[1] * p.fb; bufs[1][i] = y[0] * p.fb; }
      else for (k = 0; k < nc; k++) bufs[k][i] = d.ch[k][i] + y[k] * p.fb;
      for (k = 0; k < nc; k++) out.ch[k][i] = d.ch[k][i] * (1 - p.mix * 0.5) + y[k] * p.mix;
    }
    return out;
  });
  add("Creative effects", "chorus", "Chorus", "Thicker, doubled sound.", [R("rate", "Rate", 0.05, 5, 0.01, 0.8, " Hz"), R("depth", "Depth", 0.1, 10, 0.1, 3, " ms"), R("delay", "Base delay", 5, 40, 0.5, 18, " ms"), R("mix", "Mix", 0, 1, 0.01, 0.45, "")], function (d, p) { p.spread = 0.5; return modDelay(d, p); });
  add("Creative effects", "flanger", "Flanger", "Swooshing jet sound.", [R("rate", "Rate", 0.05, 5, 0.01, 0.25, " Hz"), R("depth", "Depth", 0.1, 5, 0.1, 2, " ms"), R("delay", "Base delay", 0.2, 10, 0.1, 1, " ms"), R("feedback", "Feedback", 0, 0.9, 0.01, 0.6, ""), R("mix", "Mix", 0, 1, 0.01, 0.5, "")], function (d, p) { return modDelay(d, p); });
  add("Creative effects", "vibrato", "Vibrato", "Pitch wobble.", [R("rate", "Rate", 0.5, 12, 0.1, 5, " Hz"), R("depth", "Depth", 0.1, 5, 0.1, 1, " ms")], function (d, p) { p.delay = p.depth + 0.5; p.mix = 1; return modDelay(d, p); });
  add("Creative effects", "phaser", "Phaser", "Sweeping notches.", [R("rate", "Rate", 0.05, 5, 0.01, 0.5, " Hz"), R("stages", "Stages", 2, 12, 2, 6, ""), R("fb", "Feedback", 0, 0.9, 0.01, 0.5, ""), R("mix", "Mix", 0, 1, 0.01, 0.5, "")], function (d, p) {
    var sr = d.sr; return map(d, function (x, o, k) {
      var st = new Float32Array(p.stages), last = 0;
      for (var i = 0; i < x.length; i++) {
        var f = 300 + 2700 * (0.5 + 0.5 * Math.sin(2 * Math.PI * p.rate * i / sr + k * 1.2)), t = Math.tan(Math.PI * f / sr), a = (t - 1) / (t + 1), y = x[i] + last * p.fb;
        for (var s = 0; s < p.stages; s++) { var v = a * y + st[s]; st[s] = y - a * v; y = v; }
        last = y; o[i] = x[i] * (1 - p.mix) + y * p.mix;
      }
    });
  });
  add("Creative effects", "tremolo", "Tremolo", "Pulsing volume.", [R("rate", "Rate", 0.1, 20, 0.1, 5, " Hz"), R("depth", "Depth", 0, 1, 0.01, 0.5, ""), S("shape", "Shape", [["sine", "Sine"], ["square", "Square"], ["tri", "Triangle"]], "sine")], function (d, p) {
    return map(d, function (x, o) { for (var i = 0; i < x.length; i++) { var ph = (p.rate * i / d.sr) % 1, l = p.shape === "square" ? (ph < 0.5 ? 1 : 0) : p.shape === "tri" ? 1 - Math.abs(ph * 2 - 1) : 0.5 + 0.5 * Math.sin(2 * Math.PI * ph); o[i] = x[i] * (1 - p.depth * (1 - l)); } });
  });
  add("Creative effects", "distort", "Distortion / overdrive", "Warm saturation to heavy fuzz.", [R("drive", "Drive", 0, 40, 0.5, 12, " dB"), S("type", "Type", [["soft", "Soft (tube)"], ["hard", "Hard clip"], ["fuzz", "Fuzz"]], "soft"), R("tone", "Tone", 500, 16000, 50, 6000, " Hz"), R("mix", "Mix", 0, 1, 0.01, 1, ""), R("out", "Output", -24, 6, 0.5, -6, " dB")], async function (d, p) {
    var g = db2g(p.drive), og = db2g(p.out);
    var o = map(d, function (x, y) { for (var i = 0; i < x.length; i++) { var v = x[i] * g, s = p.type === "hard" ? Math.max(-1, Math.min(1, v)) : p.type === "fuzz" ? Math.sign(v) * (1 - Math.exp(-Math.abs(v) * 2)) : Math.tanh(v); y[i] = (x[i] * (1 - p.mix) + s * p.mix) * og; } });
    return offline(o, function (c, s) { return biquadChain(c, s, [{ type: "lowpass", f: p.tone, q: 0.7 }]); });
  });
  add("Creative effects", "crush", "Bitcrusher", "Lo-fi, 8-bit video game sound.", [R("bits", "Bit depth", 1, 16, 1, 8, " bits"), R("down", "Sample-rate reduce", 1, 40, 1, 4, "×")], function (d, p) {
    var q = Math.pow(2, p.bits - 1); return map(d, function (x, o) { var h = 0; for (var i = 0; i < x.length; i++) { if (i % p.down === 0) h = Math.round(x[i] * q) / q; o[i] = h; } });
  });
  add("Creative effects", "robot", "Robot voice", "Metallic ring-modulated voice.", [R("f", "Frequency", 20, 400, 1, 90, " Hz"), R("mix", "Mix", 0, 1, 0.01, 0.8, "")], function (d, p) {
    return map(d, function (x, o) { for (var i = 0; i < x.length; i++) o[i] = x[i] * (1 - p.mix) + x[i] * Math.sin(2 * Math.PI * p.f * i / d.sr) * p.mix; });
  });

  /* Stereo & channels */
  add("Stereo & channels", "mono", "Mix to mono", "Both channels become their average.", [], function (d) {
    if (d.ch.length < 2) return d; var L = len(d), m = new Float32Array(L); d.ch.forEach(function (c) { for (var i = 0; i < L; i++) m[i] += c[i] / d.ch.length; }); return { sr: d.sr, ch: d.ch.map(function () { return m.slice(); }) };
  }, { instant: true });
  add("Stereo & channels", "swap", "Swap left / right", "", [], function (d) { return d.ch.length < 2 ? d : { sr: d.sr, ch: [d.ch[1].slice(), d.ch[0].slice()] }; }, { instant: true });
  add("Stereo & channels", "invert", "Invert polarity", "Flip the waveform upside down.", [S("which", "Channels", [["all", "All"], ["0", "Left only"], ["1", "Right only"]], "all")], function (d, p) {
    return map(d, function (x, o, k) { var f = p.which === "all" || +p.which === k ? -1 : 1; for (var i = 0; i < x.length; i++) o[i] = x[i] * f; });
  });
  add("Stereo & channels", "width", "Stereo width", "Narrow (0%) to extra-wide (200%).", [R("w", "Width", 0, 200, 1, 140, " %")], function (d, p) {
    if (d.ch.length < 2) throw new Error("Stereo width needs a stereo clip."); var w = p.w / 100, L = len(d), l = new Float32Array(L), r = new Float32Array(L);
    for (var i = 0; i < L; i++) { var m = (d.ch[0][i] + d.ch[1][i]) / 2, s = (d.ch[0][i] - d.ch[1][i]) / 2 * w; l[i] = m + s; r[i] = m - s; } return { sr: d.sr, ch: [l, r] };
  });
  add("Stereo & channels", "pan", "Pan / balance", "Move the sound left or right.", [R("pan", "Pan", -100, 100, 1, -30, "")], function (d, p) {
    var src = d.ch.length < 2 ? [d.ch[0], d.ch[0]] : d.ch, a = (p.pan / 100 + 1) * Math.PI / 4, gl = Math.cos(a) * Math.SQRT2, gr = Math.sin(a) * Math.SQRT2;
    return { sr: d.sr, ch: [src[0].map(function (v) { return v * Math.min(1, gl); }), src[1].map(function (v) { return v * Math.min(1, gr); })] };
  });
  add("Stereo & channels", "karaoke", "Vocal remover (karaoke)", "Cancels centre-panned vocals.", [R("keep", "Keep bass below", 0, 400, 5, 150, " Hz"), R("str", "Strength", 0, 1, 0.01, 1, "")], async function (d, p) {
    if (d.ch.length < 2) throw new Error("Vocal removal needs a stereo song.");
    var L = len(d), side = new Float32Array(L), mid = new Float32Array(L);
    for (var i = 0; i < L; i++) { side[i] = (d.ch[0][i] - d.ch[1][i]) / 2; mid[i] = (d.ch[0][i] + d.ch[1][i]) / 2; }
    var lowMid = p.keep > 0 ? (await offline({ sr: d.sr, ch: [mid] }, function (c, s) { return biquadChain(c, s, [{ type: "lowpass", f: p.keep, q: 0.7 }, { type: "lowpass", f: p.keep, q: 0.7 }]); })).ch[0] : new Float32Array(L);
    var l = new Float32Array(L), r = new Float32Array(L);
    for (i = 0; i < L; i++) { var m = mid[i] * (1 - p.str) + lowMid[i] * p.str; l[i] = m + side[i]; r[i] = m - side[i]; }
    return { sr: d.sr, ch: [l, r] };
  });
  add("Stereo & channels", "isolate", "Vocal isolate (centre)", "Keeps the centre, reduces the sides.", [R("lo", "Low cut", 20, 400, 5, 120, " Hz"), R("hi", "High cut", 3000, 16000, 100, 9000, " Hz")], async function (d, p) {
    if (d.ch.length < 2) throw new Error("Vocal isolate needs a stereo song.");
    var L = len(d), mid = new Float32Array(L); for (var i = 0; i < L; i++) mid[i] = (d.ch[0][i] + d.ch[1][i]) / 2;
    var m = (await offline({ sr: d.sr, ch: [mid] }, function (c, s) { return biquadChain(c, s, [{ type: "highpass", f: p.lo, q: 0.7 }, { type: "lowpass", f: p.hi, q: 0.7 }]); })).ch[0];
    return { sr: d.sr, ch: [m, m.slice()] };
  });

  SX.FX = FX;
  SX.dcFix = function (d) { return map(d, function (x, o) { var s = 0; for (var i = 0; i < x.length; i++) s += x[i]; var m = s / Math.max(1, x.length); for (i = 0; i < x.length; i++) o[i] = x[i] - m; }); };
  SX.fade = function (d, up, curve) {
    var L = len(d); return map(d, function (x, o) {
      for (var i = 0; i < L; i++) {
        var t = L > 1 ? i / (L - 1) : 1; if (!up) t = 1 - t;
        var g = curve === "exp" ? t * t * t : curve === "log" ? Math.sqrt(t) : curve === "s" ? 0.5 - 0.5 * Math.cos(Math.PI * t) : curve === "eq" ? Math.sin(t * Math.PI / 2) : t;
        o[i] = x[i] * g;
      }
    });
  };

  /* ---------- Generators ---------- */
  SX.GEN = [
    { id: "tone", name: "Tone", params: [S("wave", "Waveform", [["sine", "Sine"], ["square", "Square"], ["saw", "Sawtooth"], ["tri", "Triangle"]], "sine"), R("f", "Frequency", 20, 20000, 1, 440, " Hz"), R("f2", "End frequency (chirp)", 20, 20000, 1, 440, " Hz"), R("amp", "Amplitude", -60, 0, 0.5, -12, " dBFS"), R("sec", "Duration", 0.01, 600, 0.01, 2, " s")],
      run: function (sr, nc, p) { var L = Math.round(p.sec * sr), a = db2g(p.amp), ph = 0, o = mk(nc, L, sr); for (var i = 0; i < L; i++) { var f = p.f + (p.f2 - p.f) * i / L; ph = (ph + f / sr) % 1; var v = p.wave === "square" ? (ph < 0.5 ? 1 : -1) : p.wave === "saw" ? 2 * ph - 1 : p.wave === "tri" ? 1 - 4 * Math.abs(ph - 0.5) : Math.sin(2 * Math.PI * ph); for (var k = 0; k < nc; k++) o.ch[k][i] = v * a; } return o; } },
    { id: "noise", name: "Noise", params: [S("color", "Colour", [["white", "White"], ["pink", "Pink"], ["brown", "Brown"]], "pink"), R("amp", "Amplitude", -60, 0, 0.5, -18, " dBFS"), R("sec", "Duration", 0.01, 600, 0.01, 5, " s")],
      run: function (sr, nc, p) { var L = Math.round(p.sec * sr), a = db2g(p.amp), o = mk(nc, L, sr); o.ch.forEach(function (c) { var b0 = 0, b1 = 0, b2 = 0, br = 0; for (var i = 0; i < L; i++) { var w = Math.random() * 2 - 1, v = w; if (p.color === "pink") { b0 = 0.99765 * b0 + w * 0.099046; b1 = 0.963 * b1 + w * 0.2965164; b2 = 0.57 * b2 + w * 1.0526913; v = (b0 + b1 + b2 + w * 0.1848) * 0.2; } else if (p.color === "brown") { br = (br + 0.02 * w) / 1.02; v = br * 3.5; } c[i] = Math.max(-1, Math.min(1, v)) * a; } }); return o; } },
    { id: "silence", name: "Silence", params: [R("sec", "Duration", 0.01, 600, 0.01, 1, " s")], run: function (sr, nc, p) { return mk(nc, Math.round(p.sec * sr), sr); } },
    { id: "click", name: "Click track (metronome)", params: [R("bpm", "Tempo", 30, 300, 1, 120, " BPM"), R("beats", "Beats per bar", 1, 12, 1, 4, ""), R("bars", "Bars", 1, 200, 1, 8, ""), R("amp", "Level", -40, 0, 0.5, -6, " dBFS")],
      run: function (sr, nc, p) { var per = 60 / p.bpm, n = p.beats * p.bars, L = Math.round(n * per * sr), o = mk(nc, L, sr), a = db2g(p.amp), CL = Math.round(sr * 0.03); for (var b = 0; b < n; b++) { var s0 = Math.round(b * per * sr), f = b % p.beats === 0 ? 1600 : 1000; for (var i = 0; i < CL && s0 + i < L; i++) { var v = Math.sin(2 * Math.PI * f * i / sr) * Math.exp(-i / (CL / 5)) * a; for (var k = 0; k < nc; k++) o.ch[k][s0 + i] = v; } } return o; } },
    { id: "dtmf", name: "DTMF phone tones", params: [{ k: "digits", label: "Digits", type: "text", def: "0123456789" }, R("tone", "Tone length", 40, 500, 5, 100, " ms"), R("gap", "Gap", 20, 500, 5, 60, " ms"), R("amp", "Level", -40, 0, 0.5, -10, " dBFS")],
      run: function (sr, nc, p) { var T = { "1": [697, 1209], "2": [697, 1336], "3": [697, 1477], "A": [697, 1633], "4": [770, 1209], "5": [770, 1336], "6": [770, 1477], "B": [770, 1633], "7": [852, 1209], "8": [852, 1336], "9": [852, 1477], "C": [852, 1633], "*": [941, 1209], "0": [941, 1336], "#": [941, 1477], "D": [941, 1633] }; var ds = String(p.digits).toUpperCase().split("").filter(function (c) { return T[c]; }); var tn = Math.round(sr * p.tone / 1000), gn = Math.round(sr * p.gap / 1000), o = mk(nc, Math.max(1, ds.length * (tn + gn)), sr), a = db2g(p.amp) / 2; ds.forEach(function (c, j) { var s0 = j * (tn + gn); for (var i = 0; i < tn; i++) { var v = (Math.sin(2 * Math.PI * T[c][0] * i / sr) + Math.sin(2 * Math.PI * T[c][1] * i / sr)) * a; for (var k = 0; k < nc; k++) o.ch[k][s0 + i] = v; } }); return o; } }
  ];

  root.SX = SX;
})(window);
