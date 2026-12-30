// The studio's haze: a little dust and moisture in the air, so a hard light's beam shows in it. Analytic single scattering
// along each pixel's view ray through each spot light's cone, in the post pass (no volume, no raymarch of a grid):
// the light from a point source of intensity I scattered toward the lens over a ray o + v t is
//   sigma I integral( cone(x) phase(x) / |x - p|^2 dt ),
// and with s = t + b (b = v . (o - p), h the ray's closest distance to the lamp) and s = h tan(theta), dt / |x - p|^2 is
// dtheta / h: in theta the integrand is only the cone and the phase, so a few evenly spaced theta samples integrate it
// well (Sun, Ramamoorthi, Narasimhan and Nayar 2005 give the closed form without the cone). No extinction (the haze is
// light), no shadows in the air (the beams pass through the stands). The ray ends at the depth buffer.
//
//   const haze = createHaze({ camera, depthNode, spots, density })   -> { node (vec3, scene-linear), density (uniform) }
// spots: three SpotLights (position, target, angle, penumbra, colour, intensity in candela), all static.
import { Fn, vec3, vec4, float, uniform, screenUV, getViewPosition, normalize, dot, sqrt, atan, tan, smoothstep, max, min, Loop } from 'three/tsl';

export function createHaze({ camera, depthNode, spots, density = 0.006, g = 0.35, samples = 6, far = 60 }) {
  const uDensity = uniform(density), uEye = uniform(camera.position), uProjInv = uniform(camera.projectionMatrixInverse), uWorld = uniform(camera.matrixWorld);
  const lamps = spots.map(l => {
    const p = l.position.clone(), axis = l.target.position.clone().sub(p).normalize();
    const cosO = Math.cos(l.angle), cosI = Math.cos(l.angle * (1 - l.penumbra));
    const c = l.color.clone().multiplyScalar(l.intensity);
    return { p: vec3(p.x, p.y, p.z), axis: vec3(axis.x, axis.y, axis.z), cosO, cosI, c: vec3(c.r, c.g, c.b) };
  });
  const k = (1 - g * g) / (4 * Math.PI);
  const node = Fn(() => {
    const vp = getViewPosition(screenUV, depthNode, uProjInv);
    const tMax = min(vp.length(), float(far));
    const v = normalize(uWorld.mul(vec4(vp, 0)).xyz), o = uEye;
    const sum = vec3(0).toVar();
    for (const L of lamps) {
      const d = o.sub(L.p), b = dot(v, d), h2 = max(dot(d, d).sub(b.mul(b)), 1e-4), h = sqrt(h2);
      const th0 = atan(b.div(h)), th1 = atan(tMax.add(b).div(h)), acc = float(0).toVar();
      Loop(samples, ({ i }) => {
        const th = th0.add(th1.sub(th0).mul(float(i).add(0.5).div(samples)));
        const t = h.mul(tan(th)).sub(b), x = o.add(v.mul(t)), l = normalize(x.sub(L.p));
        const cone = smoothstep(L.cosO, L.cosI, dot(l, L.axis));
        const cosS = dot(l, v).negate();   // (the angle between the light's way, l, and the way to the lens, -v)
        const phase = float(k).div(float(1 + g * g).sub(cosS.mul(2 * g)).max(1e-3).pow(1.5));
        acc.addAssign(cone.mul(phase));
      });
      sum.addAssign(L.c.mul(acc.mul(th1.sub(th0)).div(h.mul(samples))));
    }
    return sum.mul(uDensity);
  })();
  return { node, density: uDensity };
}
