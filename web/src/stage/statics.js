// What holds a target, as fixed boxes for a solver (browser-safe; the placeholders' bake and live run use it): a clamp's two
// jaws either side of the target (they do not overlap it), the table's top.
export function staticsFor(station) {
  const S = station.stand, c = station.centre, T = station.target, out = [];
  const tlo = [0, 1, 2].map(k => c[k] + T.min[k]), thi = [0, 1, 2].map(k => c[k] + T.max[k]);
  for (const b of S.clamps) {
    const lo = b.centre.map((x, k) => x - b.size[k] / 2), hi = b.centre.map((x, k) => x + b.size[k] / 2);
    const ax = S.kind === 'vise' ? 2 : 0;   // a vise grips across z; the others across x (the target's faces)
    const a = [...lo], bb = [...hi]; a[ax] = tlo[ax] - 0.012; bb[ax] = tlo[ax] - 0.0003; out.push({ min: a, max: bb });
    const a2 = [...lo], b2 = [...hi]; a2[ax] = thi[ax] + 0.0003; b2[ax] = thi[ax] + 0.012; out.push({ min: a2, max: b2 });
  }
  if (S.kind === 'table') out.push({ min: [c[0] - S.size[0] / 2, S.top - 0.012, c[2] - S.size[1] / 2], max: [c[0] + S.size[0] / 2, S.top - 0.0002, c[2] + S.size[1] / 2] });
  return out;
}

