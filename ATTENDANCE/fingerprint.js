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
 *  - Not inside the Android app yet (the app's WebView has no WebAuthn); planned later with Android's own fingerprint. */
"use strict";
const FP = (() => {
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), c => c.charCodeAt(0));
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  let avail = null;
  const inApp = () => window.isNativeApp || !!window.androidBridge || /; wv\)/.test(navigator.userAgent);
  const api = {
    // Admin choice: which ways employees may use. Default: both. (Chrome cannot tell fingerprint from PIN / pattern.)
    methods() { const m = (API.db.settings || {}).punchMethods || {}; return { camera: m.camera !== false, lock: m.lock !== false }; },
    on() { return this.methods().lock; },
    available() {
      if (avail) return avail;
      avail = (async () => {
        if (inApp() || !window.isSecureContext || !window.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable) return false;
        try { return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable(); } catch (e) { return false; }
      })();
      return avail;
    },
    // this employee's key on this phone (id + public key), kept with the employee so Admin can reset it
    key(emp) { return (emp.fpKeys || []).find(k => k.phone === deviceId()) || null; },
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
      const emp = API.me(); if (!emp) throw new Error("Not signed in.");
      const k = this.key(emp);
      if (!k) return this.register(emp);
      const challenge = rnd(32);
      const a = await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, userVerification: "required", timeout: 60000,
        allowCredentials: [{ type: "public-key", id: unb64(k.id), transports: ["internal"] }] } });
      const r = a.response, auth = new Uint8Array(r.authenticatorData), cd = JSON.parse(new TextDecoder().decode(r.clientDataJSON));
      if (b64(a.rawId) !== k.id || cd.type !== "webauthn.get" || cd.challenge !== b64(challenge) || !(auth[32] & 4)) throw new Error("Fingerprint not confirmed.");
      // signature check with the saved public key (ES256: DER signature → raw r|s)
      const der = new Uint8Array(r.signature); let i = 2; const part = () => { i++; const n = der[i++]; let v = der.slice(i, i + n); i += n; while (v.length > 32 && v[0] === 0) v = v.slice(1); const o = new Uint8Array(32); o.set(v, 32 - v.length); return o; };
      const sig = new Uint8Array(64); sig.set(part(), 0); sig.set(part(), 32);
      const data = new Uint8Array([...auth, ...new Uint8Array(await crypto.subtle.digest("SHA-256", r.clientDataJSON))]);
      const pub = await crypto.subtle.importKey("spki", unb64(k.pk), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      if (!(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, sig, data))) throw new Error("Fingerprint not confirmed.");
      return true;
    },
    icon: `<svg class="fpi" viewBox="0 0 48 48" aria-hidden="true"><g fill="none" stroke="#E53935" stroke-width="2.2" stroke-linecap="round"><path d="M14 16a14 14 0 0 1 24 3"/><path d="M11 24a14 14 0 0 1 1-6"/><path d="M18 30a8 8 0 0 1-1-6 8 8 0 0 1 15-3"/><path d="M33 24c0 4 0 7-2 10"/><path d="M22 34c2-3 2-6 2-10"/><path d="M28 24c0 5-1 9-3 12"/></g><path d="M26 22c0-2 3-2 3 0v9l2-1c2-1 4 0 4 2v1c2-1 4 0 4 2v1c2-1 4 1 4 3v5c0 4-3 6-7 6h-5c-3 0-5-1-7-4l-5-6c-1-2 1-4 3-3l3 2z" fill="#fff" stroke="#374151" stroke-width="2" stroke-linejoin="round"/></svg>`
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
  .cam .fpi{width:36px;height:36px;flex:none}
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
