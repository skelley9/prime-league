/**
 * Wait until what was just said is on screen, before work that holds the page
 * up: on a slow phone the word and the work came at once, and the page looked
 * stuck. A tab out of sight draws nothing, so there a moment is enough.
 */
export const drawn = (): Promise<void> => new Promise((go) => {
  const late = window.setTimeout(go, 300);
  requestAnimationFrame(() => requestAnimationFrame(() => { window.clearTimeout(late); window.setTimeout(go, 0); }));
});
