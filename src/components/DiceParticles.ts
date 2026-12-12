import { AdditiveBlending, BufferAttribute, BufferGeometry, Points, ShaderMaterial } from "three";
import type { Vector3 } from "three";

// A bounded pool of glints. Each mote follows a ballistic arc in board space,
// so the dice can occlude it. The fragment shader paints the glints directly.
const count = 144;
export function diceParticles() {
  const geo = new BufferGeometry();
  const xyz = new BufferAttribute(new Float32Array(count * 3), 3);
  const light = new BufferAttribute(new Float32Array(count * 3), 3);
  geo.setAttribute("position", xyz);
  geo.setAttribute("glint", light);
  const material = new ShaderMaterial({
    uniforms: { unit: { value: 1 } },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    vertexShader: `
      uniform float unit;
      attribute vec3 glint;
      varying vec2 glow;
      void main() {
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        gl_PointSize = max(1., unit * glint.y);
        glow = glint.xz;
      }`,
    fragmentShader: `
      varying vec2 glow;
      void main() {
        vec2 d = abs(gl_PointCoord * 2. - 1.);
        float r = length(d);
        float rays = exp(-min(d.x, d.y) * 26.) * max(0., 1. - r);
        float core = exp(-r * r * 45.);
        vec3 tint = mix(vec3(.34,.88,1.), vec3(1.,.63,.18), glow.y);
        gl_FragColor = vec4(tint + core * .36, (core + rays * .55 + .18 * exp(-r*r*5.)) * glow.x);
      }`,
  });
  const points = new Points(geo, material);
  points.frustumCulled = false;
  points.visible = false;
  const pool = Array.from({ length: count }, () =>
    ({ born: -Infinity, life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, warm: 0 }));
  let next = 0;
  function emit(now: number, at: Vector3, height: number, amount: number, warm: boolean) {
    for (let i = 0; i < amount; i++) {
      const p = pool[next];
      next = (next + 1) % count;
      const angle = Math.PI * 2 * (i + Math.random()) / amount;
      const speed = (.3 + Math.random()) * (amount > 5 ? 2.1 : .95);
      const x = Math.cos(angle), z = Math.sin(angle);
      p.born = now;
      p.life = .24 + .24 * Math.random();
      p.x = at.x + .56 * x;
      p.z = at.z + .56 * z;
      p.y = height;
      p.vx = speed * x;
      p.vz = speed * z;
      p.vy = .8 + Math.random() * 1.55;
      p.size = .046 + Math.random() ** 3 * .112;
      p.warm = warm || Math.random() > .56 ? 1 : 0;
    }
  }
  function advance(now: number, pixelsPerUnit: number) {
    let alive = 0;
    for (const p of pool) {
      const t = (now - p.born) / 1000;
      if (t < 0 || t >= p.life) continue;
      const y = p.y + t * (p.vy - t * 5.5);
      if (y < 0) continue;
      xyz.setXYZ(alive, p.x + t * p.vx, y, p.z + t * p.vz);
      const fade = 1 - t / p.life;
      light.setXYZ(alive++, fade, p.size * (.6 + .4 * fade), p.warm);
    }
    points.visible = alive > 0;
    geo.setDrawRange(0, alive);
    material.uniforms.unit.value = pixelsPerUnit;
    xyz.needsUpdate = light.needsUpdate = true;
  }
  function clear() {
    for (const p of pool) p.born = -Infinity;
    points.visible = false;
  }
  function dispose() {
    geo.dispose();
    material.dispose();
  }
  return { points, emit, advance, clear, dispose };
}
