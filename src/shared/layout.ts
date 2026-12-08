/** Layout rules shared by the client and its tests. */

/**
 * What to do when the frame changes size. Toolbar-sized changes (width within 3%, height within 20%) keep the layout
 * exactly where it is; it only shrinks if the frame got shorter, so nothing is ever cut off. Bigger changes (rotating,
 * expanding) reload into the new shape when nothing would be lost, and otherwise refit once.
 */
export function resizeDecision(was: { w: number; h: number }, now: { w: number; h: number }, canReload: boolean): 'keep' | 'shrink' | 'reload' | 'refit' {
  const dw = Math.abs(now.w - was.w) / was.w,
    dh = (now.h - was.h) / was.h;
  if (dw < 0.03 && Math.abs(dh) < 0.2) return dh < -0.005 ? 'shrink' : 'keep';
  const shapeChanged = Math.abs(now.w / now.h - was.w / was.h) / (was.w / was.h) > 0.12;
  return canReload && shapeChanged ? 'reload' : 'refit';
}
