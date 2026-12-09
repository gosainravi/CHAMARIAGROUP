/* Check-out during office (shift) time asks for confirmation first. */
(function () {
  const base = doPunch;
  doPunch = async function (type) {
    if (type === "OUT") {
      const me = API.me(), day = dayKey(Date.now()), sh = typeof shiftFor === "function" ? shiftFor(me, day) : null;
      const d = new Date(), hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
      const inShift = sh && sh !== "OFF" && !API.holiday?.(day) && (sh.start <= sh.end ? hm >= sh.start && hm < sh.end : hm >= sh.start || hm < sh.end);
      if (inShift && !confirm(`⚠️ Abhi office timing hai (shift ${sh.start}–${sh.end}).\n\nDo you really want to check out in office timing?`)) return;
    }
    return base.apply(this, arguments);
  };
})();
