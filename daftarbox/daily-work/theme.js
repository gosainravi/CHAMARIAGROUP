/* Daily IT Report: the same six themes as the IT Asset Management page. Both pages keep the choice under one name
   in this browser, so a theme picked on either page shows on both. Loaded in <head>, so the page never flashes. */
"use strict";
(() => {
  const KEY = "portal-theme", ALL = [["midnight", "Midnight", "#4C7FFF,#8B5CF6"], ["graphite", "Graphite", "#5B8DEF,#8FA3BF"], ["ocean", "Ocean", "#2DD4BF,#38BDF8"], ["violet", "Violet", "#A78BFA,#F472B6"], ["forest", "Forest", "#34D399,#A3E635"], ["frost", "Frost", "#E9E4FF,#FCEBF4"]];
  const root = document.documentElement, saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const use = id => { root.dataset.look = ALL.some(t => t[0] === id) ? id : "midnight"; document.querySelectorAll("#looks [data-id]").forEach(b => b.setAttribute("aria-checked", b.dataset.id === root.dataset.look)); };
  use(saved());
  addEventListener("storage", e => { if (e.key === KEY || e.key === null) use(saved()); });
  addEventListener("DOMContentLoaded", () => {
    // sync.js puts its "saved online" line above the page. Here it belongs inside the card.
    const line = document.querySelector("body > .dsync"), shell = document.querySelector(".shell"); if (line && shell) shell.prepend(line);
    const btn = document.getElementById("look"), menu = document.getElementById("looks"); if (!btn) return;
    menu.innerHTML = `<div class="lk-h">Appearance</div>` + ALL.map(([id, name, c]) => `<button type="button" role="menuitemradio" data-id="${id}"><i style="background:linear-gradient(135deg,${c})"></i>${name}</button>`).join("");
    const show = on => { menu.hidden = !on; btn.setAttribute("aria-expanded", on); if (on) (menu.querySelector("[aria-checked=true]") || menu.querySelector("button")).focus(); };
    use(root.dataset.look);
    btn.onclick = () => show(menu.hidden);
    menu.onclick = e => { const b = e.target.closest("[data-id]"); if (!b) return; try { localStorage.setItem(KEY, b.dataset.id); } catch {} use(b.dataset.id); show(false); btn.focus(); };
    menu.onkeydown = e => { const l = [...menu.querySelectorAll("button")], i = l.indexOf(document.activeElement), d = {ArrowDown:1, ArrowUp:-1}[e.key]; if (d) { e.preventDefault(); l[(i + d + l.length) % l.length].focus(); } };
    addEventListener("keydown", e => { if (e.key === "Escape" && !menu.hidden) { show(false); btn.focus(); } });
    addEventListener("click", e => { if (!e.target.closest(".look")) menu.hidden || show(false); });
    // The printed report keeps its own font, which nothing on the screen uses any more, so it is fetched here.
    if (document.fonts) document.fonts.load("700 16px Archivo").catch(() => {});
  });
})();
