/**
 * Sideways scrollers (wide stat tables, the phone menu's day strip, a strip of
 * tabs) fade the edge that has more past it, so a cut-off column reads as
 * "scroll for more". One listener for the whole app: scroll events (captured),
 * resizes and DOM changes mark every one with data-more="left|right|both".
 */
const SEL = ".scroll,.viewtabs";

function mark(el: HTMLElement) {
  const left = el.scrollLeft > 4, right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
  const v = left && right ? "both" : left ? "left" : right ? "right" : "";
  if ((el.dataset.more ?? "") !== v) {
    if (v) el.dataset.more = v;
    else delete el.dataset.more;
  }
}

export function installScrollHints() {
  let queued = false;
  const all = () => {
    queued = false;
    document.querySelectorAll<HTMLElement>(SEL).forEach(mark);
  };
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(all); } };
  document.addEventListener("scroll", (e) => { const t = e.target; if (t instanceof HTMLElement && t.matches(SEL)) mark(t); }, { capture: true, passive: true });
  window.addEventListener("resize", later);
  new MutationObserver(later).observe(document.body, { childList: true, subtree: true });
  later();
}
