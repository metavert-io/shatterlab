// A ball's stored track, read between its frames. A bake stores the ball as [x, y, z, vx, vy, vz] per frame, often only
// 500 or 1,000 frames a second after the impact; shown at the nearest frame, the ball held still and then hopped (83 mm a
// frame behind the plate, held for 30 screen frames and more in the slow motion). Between two frames it is the cubic
// through both frames' positions with their velocities (a cubic Hermite: exact for a ball in free flight, and continuous
// in position and velocity across every frame), its velocity the cubic's derivative.
//
//   trackAt(arr, n, x, h) -> { p, v }   arr: the track; n: its frames; x: the fractional frame (clamped to [0, n - 1]);
//                                       h: the seconds from frame floor(x) to the next
export function trackAt(arr, n, x, h) {
  const k = Math.max(0, Math.min(n - 1, Math.floor(x))), s = Math.min(1, Math.max(0, x - k));
  const i = k * 6;
  if (k >= n - 1 || s === 0 || !(h > 0)) return { p: [arr[i], arr[i + 1], arr[i + 2]], v: [arr[i + 3], arr[i + 4], arr[i + 5]] };
  const j = i + 6, s2 = s * s, s3 = s2 * s;
  const a = 2 * s3 - 3 * s2 + 1, b = (s3 - 2 * s2 + s) * h, c = 3 * s2 - 2 * s3, d = (s3 - s2) * h;
  const da = (6 * s2 - 6 * s) / h, db = 3 * s2 - 4 * s + 1, dc = (6 * s - 6 * s2) / h, dd = 3 * s2 - 2 * s;
  const p = [0, 0, 0], v = [0, 0, 0];
  for (let q = 0; q < 3; q++) {
    const p0 = arr[i + q], v0 = arr[i + 3 + q], p1 = arr[j + q], v1 = arr[j + 3 + q];
    p[q] = a * p0 + b * v0 + c * p1 + d * v1;
    v[q] = da * p0 + db * v0 + dc * p1 + dd * v1;
  }
  return { p, v };
}
