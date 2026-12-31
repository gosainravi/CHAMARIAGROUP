/* Sign-in and online saving for the Daily IT report. Load it before the page's own script.
   The pages keep reading and writing this browser as before; this file keeps that copy the same
   as the shared one in the IT portal's database. Rules are in sync-core.js. */
"use strict";
(() => {
  const URL_ = "https://bnaoylezumflyvfdmsnm.supabase.co";
  // Public key: it only identifies the project. The database gives nothing without an approved sign-in.
  const PUB = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJuYW95bGV6dW1mbHl2ZmRtc25tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODU0OTk3NTIsImV4cCI6MjEwMTA3NTc1Mn0.MG8UmI7d7TrqWnwgAPp5dv3sEdTrNv5vuyV3lZDwYEI";
  const LIB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js", SRI = "sha384-GFr3yTh5lJznCbZfpTtXnwboFsxqtTQoeTZCRHhE0579KrRmlCzen5AA8ohaB5ug";
  const BASE = "dailyItSync", LOCAL = "dailyItLocalOnly", BACK = "dailyItReturn", VER = 2, TABLE = "daily_it_records", C = SyncCore;
  // These pages read the saved data again before every change; the dashboard keeps its own copy.
  const isWork = /(work|report)\.html/.test(location.pathname);
  const rawGet = k => localStorage.getItem(k), setItem = Storage.prototype.setItem, removeItem = Storage.prototype.removeItem;
  const rawSet = (k, v) => setItem.call(localStorage, k, v);
  const readAll = () => Object.fromEntries(C.KEYS.map(k => [k, C.parse(rawGet(k))]));
  let db = null, me = null, state = "off", note = "", stale = false, busy = null, again = false, timer = 0, lastOk = 0, leaving = false;

  /* ---------- The dashboard keeps its own copy in memory: save only what it changed ---------- */
  const seen = isWork ? {} : readAll();
  Storage.prototype.setItem = function (k, v) {
    if (this !== localStorage || !C.KEYS.includes(k)) return setItem.call(this, k, v);
    if (!isWork && k in seen) {
      const next = C.parse(v), merged = C.mergeWrite(k, seen[k], next, C.parse(rawGet(k)));
      setItem.call(this, k, JSON.stringify(merged)); seen[k] = next;
    } else setItem.call(this, k, v);
    soon();
  };
  Storage.prototype.removeItem = function (k) { removeItem.call(this, k); if (this === localStorage && C.KEYS.includes(k)) { if (k in seen) seen[k] = null; soon(); } };

  /* ---------- Bar and sign-in box ---------- */
  const css = document.createElement("style");
  css.textContent = `.dsync{display:flex;gap:10px;align-items:center;justify-content:flex-end;flex-wrap:wrap;padding:7px 18px;font:14px/1.4 system-ui,"Segoe UI",sans-serif;background:#eef3fa;color:#1c2b3f;border-bottom:1px solid #cfdae8}
.dsync .m{display:flex;align-items:center;gap:7px}.dsync .m::before{content:"";width:9px;height:9px;border-radius:50%;background:#8a94a3;flex:none}
.dsync[data-s=ok] .m::before{background:#15803d}.dsync[data-s=busy] .m::before{background:#1d4ed8}.dsync[data-s=bad] .m::before{background:#c62828}.dsync[data-s=off]{background:#fff4d6;border-color:#eccf83}.dsync[data-s=off] .m::before{background:#b45309}
.dsync button,.dsignin button{font:inherit;border:1px solid #9fb0c6;border-radius:7px;background:#fff;color:#1c2b3f;padding:5px 11px;cursor:pointer;width:auto}
.dsync button.p,.dsignin button.p{background:#1d4c8f;border-color:#1d4c8f;color:#fff;font-weight:600}
.dsync button:focus-visible,.dsignin :focus-visible{outline:3px solid #8db4ec;outline-offset:1px}
.dsignin{border:0;border-radius:12px;padding:24px;width:min(400px,calc(100vw - 32px));box-sizing:border-box;color:#1c2b3f;background:#fff;font:15px/1.5 system-ui,"Segoe UI",sans-serif;box-shadow:0 20px 60px #0005}.dsignin::backdrop{background:#0f1c2ecc}
.dsignin h2{margin:0 0 6px;font-size:20px;color:#1c2b3f}.dsignin p{margin:0 0 14px;color:#46556a;font-size:14px}.dsignin label{display:block;margin:0 0 12px;font-size:14px;font-weight:600;color:#1c2b3f}
.dsignin input{display:block;width:100%;box-sizing:border-box;margin-top:4px;padding:10px;font:inherit;font-weight:400;border:1px solid #9fb0c6;border-radius:7px;background:#fff;color:#1c2b3f}
.dsignin .err{color:#b3261e;min-height:1.5em;margin:0 0 8px}.dsignin .row{display:flex;flex-direction:column;gap:9px}.dsignin .row button{padding:10px}
@media print{.dsync,.dsignin{display:none!important}}`;
  document.head.append(css);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const msg = el("span", {className:"m"}); msg.setAttribute("role", "status");
  const btnNew = el("button", {type:"button", className:"p", textContent:"Show new data", hidden:true}), btnTry = el("button", {type:"button", textContent:"Try again", hidden:true}),
    btnIn = el("button", {type:"button", className:"p", textContent:"Sign in", hidden:true}), btnOut = el("button", {type:"button", textContent:"Sign out", hidden:true});
  const bar = el("div", {className:"dsync noprint"}, msg, btnNew, btnTry, btnIn, btnOut);
  document.body.prepend(bar);
  const email = el("input", {type:"email", autocomplete:"username", required:true}), pass = el("input", {type:"password", autocomplete:"current-password", required:true});
  const err = el("p", {className:"err"}); err.setAttribute("role", "alert");
  const go = el("button", {type:"submit", className:"p", textContent:"Sign in"}), skip = el("button", {type:"button", textContent:"Use on this computer only"});
  const head = el("h2", {id:"dsyncH", textContent:"Sign in to the Daily IT report"});
  const form = el("form", {}, head, el("p", {textContent:"Use your IT Asset Management portal email and password. Your entries are then saved online and show on every computer."}),
    el("label", {}, "Email", email), el("label", {}, "Password", pass), err, el("div", {className:"row"}, go, skip));
  const box = el("dialog", {className:"dsignin"}, form); box.setAttribute("aria-labelledby", "dsyncH");
  document.body.append(box);

  function show(s, text) {
    state = s; note = text; bar.dataset.s = s; msg.textContent = text;
    btnIn.hidden = !!me; btnOut.hidden = !me; btnTry.hidden = s !== "bad" || !me; btnNew.hidden = !stale;
  }
  const clock = () => new Date().toLocaleTimeString("en-IN", {hour:"numeric", minute:"2-digit"});
  const offline = () => show("off", "Not signed in. Entries are saved on this computer only.");

  /* ---------- Database ---------- */
  const library = () => window.supabase ? Promise.resolve() : new Promise((ok, no) => {
    const s = el("script", {src:LIB, integrity:SRI, crossOrigin:"anonymous", onload:ok, onerror:() => { s.remove(); no(new Error("net")); }}); document.head.append(s);
  });
  async function client() {
    if (db) return db;
    await library();
    // Its own place for the sign-in, so other portal pages on this site do not sign this one out.
    return db = window.supabase.createClient(URL_, PUB, {auth:{storageKey:"dailyItAuth", detectSessionInUrl:false}});
  }
  async function whoAmI() {
    const {data:{session}} = await (await client()).auth.getSession();
    if (!session) return null;
    const {data, error} = await db.from("profiles").select("id,tenant_id,role,approved,full_name,email").eq("id", session.user.id).maybeSingle();
    if (error) throw error;
    if (!data || !data.approved || !["owner", "admin", "it_staff"].includes(data.role)) {
      await db.auth.signOut({scope:"local"});
      throw Object.assign(new Error("role"), {role:true});
    }
    return data;
  }
  async function pull(since) {
    const rows = [];
    for (let from = 0; ; from += 1000) {
      let q = db.from(TABLE).select("k,item,value,deleted,seq,updated_at").eq("tenant_id", me.tenant_id);
      // Read a little of the past again, for changes that were still being written last time.
      if (since) q = q.gt("updated_at", new Date(Date.parse(since) - 60000).toISOString());
      const {data, error} = await q.order("seq").range(from, from + 999); if (error) throw error;
      rows.push(...data); if (data.length < 1000) return rows;
    }
  }

  /* ---------- One round ---------- */
  async function round() {
    let base = C.parse(rawGet(BASE));
    if (base && (base.tenant !== me.tenant_id || C.wasCleared(readAll(), base))) base = null;
    // A page that knew fewer kinds of data may have passed over some rows, so read all of them once.
    const rows = await pull(base && base.v === VER && base.at);
    // From here to the save below nothing waits, so an entry made meanwhile is never missed.
    const data = readAll(), r = C.plan(data, base, rows), at = rows.reduce((m, x) => x.updated_at > m ? x.updated_at : m, base ? base.at : "");
    const next = {v:VER, tenant:me.tenant_id, at, h:r.base.h}, keys = Object.keys(r.write).filter(k => C.canon(r.write[k] ?? null) !== C.canon(data[k]));
    if (r.conflicts.length) try { rawSet("dailyItBeforeOnline-" + Date.now(), JSON.stringify(data)); } catch (e) { /* only a spare copy */ }
    keys.forEach(k => r.write[k] === undefined ? removeItem.call(localStorage, k) : rawSet(k, JSON.stringify(r.write[k])));
    rawSet(BASE, JSON.stringify(next));
    for (let i = 0; i < r.send.length; i += 200) {
      const part = r.send.slice(i, i + 200);
      const {error} = await db.from(TABLE).upsert(part.map(x => ({tenant_id:me.tenant_id, k:x.k, item:x.item, value:x.value, deleted:x.deleted})), {onConflict:"tenant_id,k,item"});
      if (error) throw error;
      part.forEach(x => next.h[x.n] = x.lh); rawSet(BASE, JSON.stringify(next));
    }
    if (keys.length) fresh(keys);
    return r.send.length;
  }
  function sync() {
    if (!me) return Promise.resolve(false);
    if (busy) { again = true; return busy; }
    clearTimeout(timer);
    if (state !== "ok") show("busy", "Saving online…");
    const run = () => navigator.locks ? navigator.locks.request("dailyItSync", round) : round();
    busy = (async () => {
      try {
        do { again = false; await run(); } while (again);
        lastOk = Date.now(); show("ok", "Saved online at " + clock() + " · " + (me.full_name || me.email)); return true;
      } catch (e) {
        console.error("Online save failed", e);
        const {data} = await db.auth.getSession().catch(() => ({data:{}}));
        if (data && data.session === null && navigator.onLine) { me = null; show("off", "Your sign-in has ended. Sign in again to save online; entries are kept on this computer."); }
        else show("bad", navigator.onLine ? "Not saved online yet. Your entries are kept on this computer." : "No internet. Your entries are kept on this computer and will be sent later.");
        return false;
      } finally { busy = null; }
    })();
    return busy;
  }
  function soon() { if (!me) return; if (state === "ok") show("busy", "Saving online…"); if (busy) again = true; clearTimeout(timer); timer = setTimeout(sync, 800); }

  /* ---------- Showing what arrived ---------- */
  // Fields of an unsent form that a person has typed in. Fields outside a form save by themselves.
  const typed = new Set();
  addEventListener("input", e => { if (e.target.form && e.target.matches("input:not([type=file]),textarea")) typed.add(e.target); }, true);
  ["submit", "reset"].forEach(n => addEventListener(n, e => typed.forEach(x => x.form === e.target && typed.delete(x)), true));
  function typing() {
    const a = document.activeElement;
    if (document.querySelector("dialog[open]")) return true;
    if (a && a.matches("input:not([type=file]):not([type=checkbox]):not([type=date]),textarea")) return true;
    try { if (dirty) return true; } catch (e) { /* only the dashboard has unsaved weekly notes */ }
    return [...typed].some(x => x.isConnected && x.offsetParent && x.value);
  }
  function fresh(keys) {
    if (isWork) { keys.forEach(key => dispatchEvent(Object.assign(new StorageEvent("storage", {key}), {fromSync:true}))); return; }
    stale = true; if (!typing()) reload(); else show(state, note);
  }
  function reload() {
    leaving = true;
    const tab = document.querySelector("nav button.primary"), d = document.getElementById("date");
    try { sessionStorage.setItem(BACK, JSON.stringify({tab:tab && tab.id, date:d && d.value, y:scrollY})); } catch (e) { /* opens on the first tab */ }
    location.reload();
  }
  if (!isWork) {
    addEventListener("storage", e => { if (C.KEYS.includes(e.key)) { stale = true; if (!typing()) reload(); else show(state, note); } });
    addEventListener("load", () => {
      let b; try { b = JSON.parse(sessionStorage.getItem(BACK)); sessionStorage.removeItem(BACK); } catch (e) { return; }
      if (!b) return;
      const d = document.getElementById("date"), t = b.tab && document.getElementById(b.tab);
      if (d && b.date && b.date !== d.value) { d.value = b.date; d.onchange(); }
      if (t) t.click(); scrollTo(0, b.y);
    });
  }

  /* ---------- Sign in and out ---------- */
  async function start() {
    try { me = await whoAmI(); } catch (e) {
      if (e.role) throw e;
      // No internet at opening: say so, and try again later.
      const kept = rawGet("dailyItAuth"); show(kept ? "bad" : "off", kept ? "No connection to the online copy. Your entries are kept on this computer." : "Not signed in. Entries are saved on this computer only.");
      if (kept) { btnIn.hidden = true; btnTry.hidden = false; } throw e;
    }
    if (!me) { offline(); return false; }
    removeItem.call(localStorage, LOCAL); ready(); await sync(); return true;
  }
  const ready = () => document.dispatchEvent(new CustomEvent("dwsync-ready"));
  const ask = () => { err.textContent = ""; if (!box.open) box.showModal(); };
  box.addEventListener("cancel", e => e.preventDefault());
  btnIn.onclick = ask;
  btnTry.onclick = () => me ? sync() : start().catch(() => {});
  btnNew.onclick = reload;
  skip.onclick = () => { rawSet(LOCAL, "1"); pass.value = ""; box.close(); };
  form.onsubmit = async e => {
    e.preventDefault(); err.textContent = ""; go.disabled = true; go.textContent = "Signing in…";
    try {
      const {error} = await (await client()).auth.signInWithPassword({email:email.value.trim(), password:pass.value});
      if (error) throw error;
      pass.value = ""; me = await whoAmI(); box.close(); if (document.activeElement) document.activeElement.blur(); removeItem.call(localStorage, LOCAL); ready(); await sync();
    } catch (x) {
      err.textContent = x.role ? "This account does not have access yet. Ask the portal owner to approve it with the IT staff role."
        : x.status === 400 || /invalid/i.test(x.message) ? "The email or password is not correct." : "Could not connect. Check the internet and try again.";
    }
    go.disabled = false; go.textContent = "Sign in";
  };
  btnOut.onclick = async () => {
    if (!confirm("Sign out? The report's data stays online and is removed from this browser.")) return;
    if (!await sync()) return alert("Some entries are not saved online yet, so you are still signed in. Connect to the internet and try again.");
    const who = me; me = null;
    await db.auth.signOut({scope:"local"});
    [...C.KEYS, BASE, "itCheckDashboardMe"].forEach(k => removeItem.call(localStorage, k));
    if (!who) return; location.reload();
  };

  /* ---------- For the pages ---------- */
  window.DWSync = {
    online:() => !!me,
    refresh:() => sync(),
    user:() => me ? me.full_name || me.email : "",
    // Whether the signed-in account may comment on reports and give work.
    manager:() => !!me && ["owner", "admin"].includes(me.role),
    // Daily readings the IT portal's collector has stored. Null when not signed in.
    async readings(sources, from, to, items) {
      if (!me) return null;
      const out = [];
      for (let at = 0; ; at += 1000) {
        const {data, error} = await db.from("health_telemetry").select("source,collected_at,status,summary,metrics" + (items ? ",items" : "")).eq("tenant_id", me.tenant_id).in("source", sources)
          .neq("status", "error").gte("collected_at", from).lte("collected_at", to).order("collected_at").range(at, at + 999);
        if (error) throw error;
        out.push(...data); if (data.length < 1000) return out;
      }
    },
    // Time on the report. The database adds it to the signed-in account's own row for today and allows no more than the time that has passed.
    async active(fill, read) { if (!me) return false; const {error} = await db.rpc("daily_it_active", {p_fill:fill, p_read:read}); if (error) throw error; return true; },
    async activity(from, to) {
      if (!me) return null;
      const {data, error} = await db.from("daily_it_activity").select("user_id,day,who,fill_s,read_s,first_at,last_at").eq("tenant_id", me.tenant_id).gte("day", from).lte("day", to).order("day").limit(1000);
      if (error) throw error; return data;
    },
    // Adds a backup to the shared data: same entries are replaced, nothing else is removed.
    async merge(backup) {
      const now = readAll();
      C.KEYS.forEach(k => {
        let mine = typeof backup[k] === "string" ? C.parse(backup[k]) : backup[k]; if (mine === null || mine === undefined) return;
        if (k === C.WORK) mine = C.matchNames(mine, now[k]);
        rawSet(k, JSON.stringify(C.apply(k, now[k], [...C.flatten(k, mine)])));
      });
      await sync(); leaving = true; location.reload();
    }
  };

  setInterval(() => { if (!document.hidden && me && !busy) sync(); }, 60000);
  document.addEventListener("visibilitychange", () => { if (!document.hidden && me && Date.now() - lastOk > 5000) sync(); });
  addEventListener("online", () => me ? sync() : rawGet("dailyItAuth") && start().catch(() => {}));
  addEventListener("focusout", () => setTimeout(() => { if (stale && !typing() && !isWork) reload(); }, 1500));
  addEventListener("beforeunload", e => { if (me && !leaving && state === "busy") { e.preventDefault(); } });
  show("busy", "Connecting…"); btnIn.hidden = true;
  addEventListener("load", () => start().then(ok => { if (!ok && !rawGet(LOCAL)) ask(); }).catch(e => { if (e.role) { offline(); ask(); err.textContent = "This account does not have access yet. Ask the portal owner to approve it with the IT staff role."; } else if (!rawGet("dailyItAuth") && !rawGet(LOCAL)) ask(); }));
})();
