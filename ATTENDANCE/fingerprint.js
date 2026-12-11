/* Fingerprint check-in / check-out (11 Dec 2026).
 * On the camera screen, next to "📷 CHECK IN" there is a second button "👆 CHECK IN" (same for CHECK OUT). It opens the
 * phone's own fingerprint / screen-lock prompt (WebAuthn, the phone's built-in authenticator). The GPS rule set for the
 * employee still applies to both buttons (office geo-fence, or "anywhere" if Admin allowed it) – while the green dot is
 * red, both buttons stay off.
 *  - Admin → Settings → "Ways to check in / check out": Camera and / or Phone lock. Shown only when the phone has a
 *    fingerprint / screen lock. Only phone lock chosen → the camera is not opened (a phone without a lock still gets it).
 *  - First use on a phone: the phone saves a key for this employee (one fingerprint). After that every punch is one
 *    fingerprint. The key never leaves the phone's lock; the portal keeps only its id and public key.
 *  - A fingerprint punch needs no face match. If the camera shows a usable picture it is still saved with the punch.
 *  - Chrome cannot limit the prompt to fingerprints only: a phone may offer its PIN / pattern instead.
 *  - Android app: the WebView has no WebAuthn. APK 1.0.3+ has a native "PhoneLock" plugin (Android Keystore key that signs
 *    only after the phone's fingerprint / PIN / pattern prompt); the page checks the signature the same way. An older APK
 *    keeps working: the 👆 button stays and asks the person to update the app. */
"use strict";
const FP = (() => {
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  let avail = null, natState = "";   // app: "ok" | "nolock" | "missing" (APK older than 1.0.3)
  const std = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  // ES256 DER signature → raw r|s (what WebCrypto checks)
  const derToRaw = der => { let i = 2; const part = () => { i++; const n = der[i++]; let v = der.slice(i, i + n); i += n; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
    const sig = new Uint8Array(64); sig.set(part(), 0); sig.set(part(), 32); return sig; };
  const checkSig = async (pk, sigDer, data) => {
    const pub = await crypto.subtle.importKey("spki", unb64(pk), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, derToRaw(sigDer), data);
  };
  // the app's own plugin (APK 1.0.3+); an older APK answers "not implemented"
  const nat = (m, o) => { const C = window.Capacitor; if (!C?.nativePromise) return Promise.reject(Object.assign(new Error("no bridge"), { code: "nobridge" }));
    return Promise.race([C.nativePromise("PhoneLock", m, o || {}), new Promise((_, rej) => setTimeout(() => rej(Object.assign(new Error("timeout"), { code: "timeout" })), m === "sign" ? 120000 : 4000))]); };
  const cancelled = () => { const e = new Error("cancelled"); e.name = "NotAllowedError"; return e; };
  // the Android app's WebView has no fingerprint service (APK gets its own later)
  const inApp = () => window.isNativeApp || !!window.androidBridge || !!window.Capacitor?.isNativePlatform?.() || /GeoAttendanceApp|; wv\)/.test(navigator.userAgent);
  const api = {
    // Admin choice: which ways employees may use. Default: both. (Chrome cannot tell fingerprint from PIN / pattern.)
    methods() { const m = (API.db.settings || {}).punchMethods || {}; return { camera: m.camera !== false, lock: m.lock !== false }; },
    on() { return this.methods().lock; },
    inApp,
    available() {
      if (inApp()) return (async () => {   // not cached: the app bridge may come after this file loads
        if (natState === "ok") return true;
        try { const r = await nat("isAvailable"); natState = r?.available ? "ok" : "nolock"; }
        catch (e) { natState = e?.code === "nobridge" || e?.code === "timeout" ? "" : "missing"; }
        return natState === "ok";
      })();
      if (avail) return avail;
      avail = (async () => {
        if (inApp() || !window.isSecureContext || !window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable) return false;
        try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
      })();
      return avail;
    },
    // this employee's key on this phone (id + public key), kept with the employee so Admin can reset it
    key(emp) { const app = inApp(); return (emp.fpKeys || []).find(k => k.phone === deviceId() && (k.kind === "app") === app) || null; },
    // APK: make the Keystore key, then one prompt to confirm it is this person
    async registerApp(emp) {
      const alias = "ga-" + emp.id;
      let r; try { r = await nat("createKey", { alias }); } catch (e) { throw new Error(e?.code === "nolock" ? "Set a screen lock (fingerprint / PIN / pattern) on this phone first" : (e?.message || "Could not set up the phone lock")); }
      const k = { id: alias, pk: r.publicKey, phone: deviceId(), at: Date.now(), kind: "app" };
      await this.signApp(k);   // throws if cancelled → key not saved, next tap starts again
      emp.fpKeys = [...(emp.fpKeys || []).filter(x => !(x.phone === deviceId() && x.kind === "app")), k];
      LocalServer.audit(emp.id, "fingerprint-registered", "in the app on this phone"); LocalServer.save();
      return true;
    },
    async signApp(k) {
      const challenge = rnd(32);
      let r; try { r = await nat("sign", { alias: k.id, challenge: std(challenge) }); }
      catch (e) { if (e?.code === "cancelled") throw cancelled(); if (e?.code === "nokey") { const x = new Error("nokey"); x.nokey = true; throw x; } throw new Error(e?.message || "Phone lock not confirmed."); }
      if (!(await checkSig(k.pk, unb64(r.signature), challenge))) throw new Error("Phone lock not confirmed.");
      return true;
    },
    async register(emp) {
      const cred = await navigator.credentials.create({ publicKey: {
        challenge: rnd(32), rp: { name: "Geo Attendance", id: location.hostname },
        user: { id: new TextEncoder().encode((emp.id + "|" + deviceId()).slice(0, 64)), name: emp.mobile || emp.id, displayName: emp.name },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required", residentKey: "discouraged" },
        attestation: "none", timeout: 60000 } });
      const pk = cred.response.getPublicKey?.();
      if (!pk) throw new Error("This phone cannot save a fingerprint key for attendance.");
      const k = { id: b64(cred.rawId), pk: b64(pk), phone: deviceId(), at: Date.now() };
      emp.fpKeys = [...(emp.fpKeys || []).filter(x => x.phone !== deviceId()), k];
      LocalServer.audit(emp.id, "fingerprint-registered", "on this phone"); LocalServer.save();
      return true;
    },
    // one fingerprint: registers the key the first time, otherwise checks the fingerprint and the key's signature
    async verify() {
      if (!(await this.available())) throw new Error(!inApp() ? "Fingerprint is not available here – use the camera"
        : natState === "nolock" ? "Set a screen lock (fingerprint / PIN / pattern) on this phone first – use the camera for now"
        : "Update the Geo Attendance app to use fingerprint – use the camera for now");
      const emp = API.me(); if (!emp) throw new Error("Not signed in.");
      const k = this.key(emp);
      if (inApp()) {
        if (!k) return this.registerApp(emp);
        try { return await this.signApp(k); }
        catch (e) { if (e.nokey) { emp.fpKeys = (emp.fpKeys || []).filter(x => x !== k); return this.registerApp(emp); } throw e; }   // phone lock changed → set up again
      }
      if (!k) return this.register(emp);
      const challenge = rnd(32);
      const a = await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, userVerification: "required", timeout: 60000,
        allowCredentials: [{ type: "public-key", id: unb64(k.id), transports: ["internal"] }] } });
      const r = a.response, auth = new Uint8Array(r.authenticatorData), cd = JSON.parse(new TextDecoder().decode(r.clientDataJSON));
      if (b64(a.rawId) !== k.id || cd.type !== "webauthn.get" || cd.challenge !== b64(challenge) || !(auth[32] & 4)) throw new Error("Fingerprint not confirmed.");
      // signature check with the saved public key
      const data = new Uint8Array([...auth, ...new Uint8Array(await crypto.subtle.digest("SHA-256", r.clientDataJSON))]);
      if (!(await checkSig(k.pk, new Uint8Array(r.signature), data))) throw new Error("Fingerprint not confirmed.");
      return true;
    },
    // C2 (11 Dec 2026): fingerprint impression + finger, pattern dots and PIN stars – one sign for every phone lock
    icon: `<svg class="fpi" viewBox="0 0 48 48" aria-hidden="true"><rect x="1.5" y="5" width="45" height="38" rx="8" fill="#fff" stroke="#374151" stroke-width="2"/><line x1="28" y1="10" x2="28" y2="38" stroke="#D1D5DB" stroke-width="1.4"/><g fill="none" stroke="#E53935" stroke-width="2.1" stroke-linecap="round"><path d="M5.5 18.5a10 10 0 0 1 17 0"/><path d="M7.5 26v-3a6.5 6.5 0 0 1 13 0v3"/><path d="M10.5 28v-5a3.5 3.5 0 0 1 7 0v4"/><path d="M14 23v6"/><path d="M4.5 24a10 10 0 0 1 .4-3"/></g><path d="M15 42.5v-9.5a4.2 4.2 0 0 1 8.4 0v9.5" fill="#fff" stroke="#374151" stroke-width="2" stroke-linejoin="round"/><path d="M17 33.5h4.4" stroke="#9CA3AF" stroke-width="1.3" stroke-linecap="round"/><polyline points="33,14 38,14 38,20 33,26 43,26" fill="none" stroke="#374151" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><g fill="#374151"><circle cx="33" cy="14" r="1.6"/><circle cx="38" cy="14" r="1.6"/><circle cx="43" cy="14" r="1.6"/><circle cx="33" cy="20" r="1.6"/><circle cx="38" cy="20" r="1.6"/><circle cx="43" cy="20" r="1.6"/><circle cx="33" cy="26" r="1.6"/><circle cx="38" cy="26" r="1.6"/><circle cx="43" cy="26" r="1.6"/></g><text x="38" y="37" text-anchor="middle" font-size="7" font-weight="700" fill="#374151" font-family="sans-serif">* * * *</text></svg>`
  };
  return api;
})();
window.FP = FP;

(function () {
  document.head.insertAdjacentHTML("beforeend", `<style>
  .cam .gline{display:flex;align-items:center;justify-content:center;gap:8px;color:#fff;font-size:.86rem;font-weight:600;margin:0 auto 10px;max-width:520px;text-align:center}
  .cam .gdot{flex:none;width:14px;height:14px;border-radius:50%;background:#DC2626;box-shadow:0 0 0 3px rgba(220,38,38,.35)}
  .cam.in .gdot{background:#16A34A;box-shadow:0 0 0 3px rgba(22,163,74,.35)}
  .cam .btn .gtxt{display:none}
  /* both ways shown: the two punch buttons side by side, Cancel below */
  /* fixed halves + fixed height: the changing face text ("Face matched", "No face seen…") can no longer push the buttons around */
  .cam.has-fp .btns{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}
  .cam.has-fp .btns [data-a="x"]{grid-column:1/-1;order:3}
  .cam.has-fp .btns [data-a="c"][hidden]+[data-a="f"],.cam.has-fp .btns [data-a="c"][hidden]~[data-a="f"]{grid-column:1/-1}
  .cam.has-fp .btns [data-a="c"],.cam.has-fp .btns [data-a="f"]{height:80px;min-width:0;padding:6px 8px!important;overflow:hidden;font-size:1.05rem!important;line-height:1.15;white-space:normal}
  .cam.has-fp .btns [data-a="x"]{height:52px}
  .cam.has-fp .btns .ftxt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;font-size:.7rem;line-height:1.2;max-width:100%;margin-top:3px;text-align:center}
  .cam .btn.fpb{background:#fff!important;color:#111827!important;display:inline-flex;align-items:center;justify-content:center;gap:6px}
  .cam .btn.fpb[disabled]{opacity:.45}
  .cam .fpi{width:40px;height:40px;flex:none}
  /* 11 Dec 2026 fix: .btn sets display, which beat the hidden attribute – a hidden button must stay hidden */
  .cam [hidden]{display:none!important}
  .cam .nocam{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:1.05rem;text-align:center;padding:24px;background:#111827}</style>`);
  // Admin → Settings: on / off
  if (typeof adSettings === "function") {
    const _s = adSettings;
    adSettings = function (p) {
      _s(p);
      const S = API.db.settings, card = p.querySelectorAll(".card")[1] || p.querySelector(".card");
      const M = FP.methods();
      card?.insertAdjacentHTML("beforeend", `<label>Ways to check in / check out</label>
        <div id="pmeth" style="display:flex;flex-direction:column;gap:6px;margin:4px 0">
          <label style="font-weight:500;display:flex;gap:10px;align-items:center;justify-content:flex-start;text-align:left;margin:0"><input type="checkbox" style="width:20px;height:20px;flex:none;margin:0" data-m="camera" ${M.camera ? "checked" : ""}> 📷 Camera – photo + face match</label>
          <label style="font-weight:500;display:flex;gap:10px;align-items:center;justify-content:flex-start;text-align:left;margin:0"><input type="checkbox" style="width:20px;height:20px;flex:none;margin:0" data-m="lock" ${M.lock ? "checked" : ""}> 👆 Phone lock – fingerprint / PIN / pattern (the phone decides which)</label></div>
        <p class="muted small">The office location rule applies to both. On the website the phone does not say whether the fingerprint or the PIN / pattern was used, so they are one switch here; the Android app will be able to allow fingerprint only. A phone without any screen lock always gets the camera.</p>`);
      p.querySelector("#pmeth")?.addEventListener("change", e => {
        API.requireAdmin();
        const boxes = [...p.querySelectorAll("#pmeth [data-m]")];
        if (!boxes.some(b => b.checked)) { e.target.checked = true; alert("Keep at least one way to check in / check out."); return; }
        S.punchMethods = Object.fromEntries(boxes.map(b => [b.dataset.m, b.checked]));
        LocalServer.audit(API.me().id, "settings", "check-in ways: " + boxes.filter(b => b.checked).map(b => b.dataset.m === "lock" ? "phone lock" : "camera").join(" + "));
        API.saveSettings ? API.saveSettings(S) : LocalServer.save();
      });
    };
    if (typeof ADMIN_PAGES !== "undefined" && ADMIN_PAGES.settings) ADMIN_PAGES.settings = q => adSettings(q);
  }
  FP.available();   // warm up, so the button shows at once
})();
