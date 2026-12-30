/* Rules for sharing the Daily IT report between computers. No page or network code here.
   Saved data is cut into small items (one check, one backup entry, one job report), so two
   people working at the same time do not overwrite each other's work. */
"use strict";
const SyncCore = (() => {
  const D = "itCheckDashboard", W = "daftarbox-dailywork", R = "dailyItReport";
  // How many levels each saved key is cut into. The selected user (…Me) stays on each computer.
  const DEPTH = {[D]:3, [D + "Tasks"]:1, [D + "Statuses"]:1, [D + "Fields"]:1, [D + "Lists"]:1, [D + "General"]:1, [D + "Users"]:1, [D + "Weekly"]:1,
    [D + "Backups"]:1, [D + "BackupCfg"]:2, [D + "Logo"]:0, [D + "Branches"]:1, [D + "JobReports"]:1, [W]:2, [R]:4};
  const KEYS = Object.keys(DEPTH), SEP = "\u001f";
  const idOf = x => x && typeof x === "object" ? (typeof x.id === "string" && x.id) || (typeof x.email === "string" && x.email) || "" : "";
  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  const parse = raw => { try { return raw == null ? null : JSON.parse(raw); } catch (e) { return null; } };
  // The database does not keep the order of names inside an object, so compare with names sorted.
  const canon = v => JSON.stringify(v, (k, x) => isObj(x) ? Object.fromEntries(Object.keys(x).sort().map(n => [n, x[n]])) : x);
  function hash(v) { // cyrb53
    const s = canon(v); let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36) + s.length.toString(36);
  }

  // {path: value}. A path step is ".name" inside an object or "@id" inside a list.
  function flatten(key, value) {
    const out = new Map();
    const walk = (v, path, left) => {
      if (left && isObj(v)) return Object.keys(v).forEach(n => v[n] !== undefined && walk(v[n], [...path, "." + n], left - 1));
      if (left && Array.isArray(v) && v.every(idOf)) return v.forEach(x => walk(x, [...path, "@" + idOf(x)], 0));
      out.set(path.join(SEP), v);
    };
    if (value !== null && value !== undefined) walk(value, [], DEPTH[key]);
    return out;
  }

  // changes: [path, value] pairs; an undefined value deletes the item.
  function apply(key, value, changes) {
    let root = value === null || value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    for (const [path, v] of changes) {
      if (path === "") { root = v; continue; }
      const steps = path.split(SEP), make = s => s[0] === "@" ? [] : {}, fits = (c, s) => s[0] === "@" ? Array.isArray(c) : isObj(c);
      if (!fits(root, steps[0])) { if (v === undefined) continue; root = make(steps[0]); }
      let at = root, lost = false;
      steps.slice(0, -1).forEach((s, i) => {
        if (lost) return;
        const n = s.slice(1);
        if (!fits(at[n], steps[i + 1])) { if (v === undefined) { lost = true; return; } Object.defineProperty(at, n, {value:make(steps[i + 1]), writable:true, enumerable:true, configurable:true}); }
        at = at[n];
      });
      if (lost) continue;
      const last = steps[steps.length - 1], n = last.slice(1);
      if (last[0] === "@") { const i = at.findIndex(x => idOf(x) === n); if (v === undefined) { if (i >= 0) at.splice(i, 1); } else if (i >= 0) at[i] = v; else at.push(v); }
      else if (v === undefined) delete at[n];
      else Object.defineProperty(at, n, {value:v, writable:true, enumerable:true, configurable:true});
    }
    return root === undefined ? undefined : complete(key, root);
  }
  // Empty parts are not stored as items, so put back the ones the pages expect.
  function complete(key, v) {
    if (key === D && isObj(v)) Object.values(v).forEach(d => { if (isObj(d)) { d.items = d.items || {}; d.by = d.by || ""; } });
    if (key === W && isObj(v)) { v.app = "daily-work"; v.company = v.company || ""; ["staff", "branches", "cats", "receivers", "jobs"].forEach(n => { if (!Array.isArray(v[n])) v[n] = []; }); if (!isObj(v.checks)) v.checks = {}; }
    if (key === R && isObj(v)) { if (!isObj(v.days)) v.days = {}; if (isObj(v.cfg)) { v.cfg.rooms = v.cfg.rooms || []; v.cfg.lines = v.cfg.lines || []; } }
    if (key === D + "BackupCfg" && isObj(v)) { v.sets = v.sets || []; v.dests = v.dests || []; }
    return v;
  }

  // What turned "before" into "after", as changes for apply().
  function diff(key, before, after) {
    const a = flatten(key, before), b = flatten(key, after), out = [];
    b.forEach((v, p) => { if (!a.has(p) || canon(a.get(p)) !== canon(v)) out.push([p, v]); });
    a.forEach((v, p) => { if (!b.has(p)) out.push([p, undefined]); });
    return out;
  }

  // A page writes its whole copy. Put only what the page changed onto the newest saved data.
  const mergeWrite = (key, seen, next, now) => canon(seen) === canon(now) ? next : apply(key, now, diff(key, seen, next));

  // Real records, not just the settings every new browser starts with.
  const hasRecords = data => [D, D + "Backups", D + "Weekly", D + "JobReports", W].some(k => flatten(k, data[k]).size > 0) || flatten(R, {days:(data[R] || {}).days}).size > 0;

  // Work Entry gives staff, branches and categories random ids, so the same name typed on two
  // computers has two ids. Use the id that is already shared.
  function matchNames(mine, shared) {
    if (!isObj(mine) || !isObj(shared)) return mine;
    const out = JSON.parse(JSON.stringify(mine));
    [["staff", "staff"], ["branches", "branch"], ["cats", "cat"]].forEach(([list, field]) => {
      const theirs = shared[list] || [], swap = {}, norm = s => String(s).trim().toLowerCase();
      (out[list] || []).forEach(x => { if (theirs.some(t => t.id === x.id)) return; const t = theirs.find(t => norm(t.name) === norm(x.name)); if (t) swap[x.id] = t; });
      out[list] = (out[list] || []).map(x => swap[x.id] ? {...swap[x.id]} : x);
      (out.jobs || []).forEach(j => { if (swap[j[field]]) j[field] = swap[j[field]].id; });
    });
    return out;
  }

  /* One round. data: saved values by key. base: null on a computer's first round, else {h:{id:hash}}.
     rows: [{k, item, value, deleted}] from the database, oldest first.
     Returns the keys to write here, the rows to send, and the new base (sent rows are added by the caller). */
  function plan(data, base, rows) {
    const first = !base, h = first ? {} : {...base.h}, write = {}, conflicts = [];
    rows = rows.filter(r => r.k in DEPTH);
    if (first && data[W]) {
      const shared = apply(W, null, rows.filter(r => r.k === W && !r.deleted).map(r => [r.item, r.value]));
      const m = matchNames(data[W], shared);
      if (canon(m) !== canon(data[W])) { data = {...data, [W]:m}; write[W] = m; }
    }
    const seeded = first && !hasRecords(data);
    const cur = {}; KEYS.forEach(k => cur[k] = flatten(k, data[k]));
    const id = (k, p) => k + "\n" + p, now = (k, p) => cur[k].has(p) ? hash(cur[k].get(p)) : "";
    const changes = {};
    rows.forEach(r => {
      const n = id(r.k, r.item), rh = r.deleted ? "" : hash(r.value), lh = now(r.k, r.item), bh = h[n] || "";
      if (rh === lh) { h[n] = rh; return; }
      if (!first && lh !== bh) { h[n] = rh; return; } // changed here too: this computer's change is sent below
      if (first && lh && !seeded) conflicts.push(n);
      (changes[r.k] = changes[r.k] || []).push([r.item, r.deleted ? undefined : r.value]); h[n] = rh;
      if (r.deleted) cur[r.k].delete(r.item); else cur[r.k].set(r.item, r.value);
    });
    Object.keys(changes).forEach(k => write[k] = apply(k, data[k], changes[k]));
    const send = [];
    KEYS.forEach(k => cur[k].forEach((v, p) => {
      const n = id(k, p), lh = hash(v); if (h[n] === lh) return;
      if (seeded && !(n in h)) { h[n] = lh; return; } // a new browser's starting settings are not anyone's work
      send.push({k, item:p, value:v, deleted:false, n, lh});
    }));
    if (!first) Object.keys(h).forEach(n => { const i = n.indexOf("\n"), k = n.slice(0, i), p = n.slice(i + 1); if (h[n] && cur[k] && !cur[k].has(p)) send.push({k, item:p, value:null, deleted:true, n, lh:""}); });
    return {write, send, base:{h}, conflicts};
  }
  // A key that vanished whole was cleared by the browser, not deleted by a person.
  const wasCleared = (data, base) => !!base && Object.keys(base.h).some(n => { const k = n.slice(0, n.indexOf("\n")); return base.h[n] && k !== D + "Logo" && k in DEPTH && (data[k] === null || data[k] === undefined); });

  return {KEYS, WORK:W, SEP, parse, canon, hash, flatten, apply, diff, mergeWrite, hasRecords, matchNames, plan, wasCleared};
})();
if (typeof module !== "undefined") module.exports = SyncCore;
