import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const { smoothstep, clamp } = THREE.MathUtils;
const arc = (u: number) => 4 * u * (1 - u);
export type Part = [number, THREE.BufferGeometry];

// Bake the small painted parts of each rigid miniature into one draw.
export function painted(parts: Part[]) {
  const xyz: number[] = [], colors: number[] = [];
  for (const [pigment, shape] of parts) {
    const { r, g, b } = new THREE.Color(pigment);
    const p = shape.getAttribute("position");
    for (let i = 0; i < (shape.index?.count ?? p.count); i++) {
      const j = shape.index?.getX(i) ?? i;
      xyz.push(p.getX(j), p.getY(j), p.getZ(j));
      colors.push(r, g, b);
    }
  }
  const model = new THREE.BufferGeometry();
  model.setAttribute("position", new THREE.Float32BufferAttribute(xyz, 3));
  model.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  model.computeVertexNormals();
  return model;
}

function rod(r: number, length: number, y: number) {
  return new THREE.CylinderGeometry(r, r, length, 8).translate(0, y, 0);
}

// The narrow, bright cutting edge and dark spine follow the same curved profile.
function tool(sickle: boolean) {
  const steel: number[] = [], edge: number[] = [];
  function profile(t: number, w: number) {
    if (!sickle) {
      const x = 2 * t - 1;
      return [.245 * x, .36 - .116 * x * x - .085 * w * (1 - .94 * x ** 4), .014 * w];
    }
    const angle = -1.34 + t * 3.83;
    const r = .181 - .069 * w * (1 - t ** 3);
    return [-.034 + r * Math.cos(angle), .132 + r * Math.sin(angle), .014 * w];
  }
  for (let i = 0; i < 16; i++) {
    const a = i / 16, b = (i + 1) / 16;
    for (const [j, strip] of [steel, edge].entries()) {
      const u = j === 0 ? 0 : .62, v = j === 0 ? .62 : 1;
      strip.push(...profile(a, u), ...profile(a, v), ...profile(b, u),
        ...profile(b, u), ...profile(a, v), ...profile(b, v));
    }
  }
  const surface = (p: number[]) => new THREE.BufferGeometry().setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  const base = sickle ? -.26 : -.054;
  const h = sickle ? .26 : .394;
  return painted([
    [0x874321, rod(.032, h, base + h / 2)], [0x482619, rod(.04, .11, base + .055)],
    [0xffb83b, rod(.042, .025, base + .01)], [0xffba37, rod(.044, .059, base + h - .018)],
    [0x355169, surface(steel)], [0xe2faff, surface(edge)],
    [0xffdc69, rod(.025, .045, 0).rotateX(Math.PI / 2).translate(0, base + h - .021, .03)],
  ]);
}

function sheaf() {
  const parts: Part[] = [];
  for (let i = -2; i <= 2; i++) {
    const tilt = i * -.26;
    parts.push([0xd07a13, rod(.021, .31, -.017).rotateZ(tilt)]);
    for (let j = 0; j < 5; j++) {
      const side = j === 4 ? 0 : j % 2 ? 1 : -1;
      const kernel = new THREE.IcosahedronGeometry(1).scale(.035, .06, .03)
        .rotateZ(-.58 * side).translate(.022 * side, .116 + .037 * j, .018).rotateZ(tilt);
      parts.push([j % 2 ? 0xe38a06 : 0xffeb67, kernel]);
    }
  }
  parts.push([0xbb3219, rod(.079, .072, 0)], [0xff7840, rod(.082, .018, .012)]);
  return painted(parts);
}

function geode() {
  const parts: Part[] = [];
  for (const i of [-1, 0, 1]) {
    const h = i ? .15 : .26;
    const tilt = i * -.7;
    parts.push(
      [i ? 0x129dd6 : 0x00d9e9, new THREE.CylinderGeometry(.077, .061, h, 5).translate(0, h / 2, 0).rotateZ(tilt)],
      [0x94fff8, new THREE.ConeGeometry(.077, .116, 5).translate(0, h + .058, 0).rotateZ(tilt)],
    );
  }
  return painted(parts);
}

export function createHarvestProps(kind: "grain" | "ore" | "brick") {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .61, side: THREE.DoubleSide });
  const grain = kind === "grain";
  const bricks = kind === "brick";
  const shade = new THREE.Mesh(new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x341d21, transparent: true, depthWrite: false }));
  shade.position.set(bricks ? .22 : grain ? .43 : -.23, .021, bricks ? .55 : grain ? .42 : .5);
  shade.scale.set(.24, 1, .135);
  group.add(shade);

  const implement = bricks ? null : new THREE.Mesh(tool(grain), material);
  if (implement) group.add(implement);
  const brick = () => painted([
    [0xd8401f, new RoundedBoxGeometry(.212, .114, .154, 1, .014)],
    ...[-.05, .05].map<Part>(x => [0x822113, rod(.028, .006, .057).translate(x, 0, 0)]),
  ]);
  const goods = new THREE.InstancedMesh(bricks ? brick() : grain ? sheaf() : geode(), material, bricks ? 5 : 1);
  if (bricks) {
    for (let i = 0; i < goods.count; i++) goods.setColorAt(i, new THREE.Color(i % 2 ? 0xffb995 : 0xffffff));
  }
  const dust = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1), material, 32);
  // Instanced colors multiply the material's base color. The shards use white vertices.
  dust.geometry.setAttribute("color", new THREE.Float32BufferAttribute(
    new Float32Array(dust.geometry.getAttribute("position").count * 3).fill(1), 3));
  goods.frustumCulled = dust.frustumCulled = false;
  group.add(goods, dust);
  const palette = bricks ? [0xffcd74, 0xb44320] : grain ? [0xfff9b2, 0xfbad06] : [0x94ffff, 0x1ac7f8];
  for (let i = 0; i < 32; i++) dust.setColorAt(i, new THREE.Color(palette[i % 2]));
  const pose = new THREE.Object3D();

  function scatter(t: number, x: number, z: number, n: number, y = .12) {
    if (t < 0 || t >= .24) return;
    for (let i = 0; i < n; i++) {
      const u = Math.min(1, t / (.17 + .03 * (i % 3)));
      const r = u * (.16 + .08 * (i % 3)), a = i * 2.4;
      pose.position.set(x + r * Math.cos(a), y * (1 - u) + arc(u) * (.14 + .12 * (i % 3)), z + r * Math.sin(a));
      pose.rotation.set(a, 0, 9 * u + a);
      pose.scale.set(.026, grain ? .062 : .041, .027).multiplyScalar(1 - u * u);
      pose.updateMatrix();
      dust.setMatrixAt(dust.count++, pose.matrix);
    }
  }

  function update(t: number) {
    dust.count = 0;
    const fade = 1 - smoothstep(t, .83, .99);
    shade.material.opacity = .32 * smoothstep(t, bricks ? .18 : .44, bricks ? .3 : .64) * fade;
    if (implement) {
      implement.scale.setScalar(smoothstep(t, 0, .1) * (1 - smoothstep(t, .46, .56)));
      if (grain) {
        const sweep = clamp((t - .2) / .26, -.1, 1.06);
        implement.position.set(-.435 + .875 * sweep, .213, .32 + .36 * arc(sweep) - .46 * sweep ** 4);
        implement.rotation.set(-.94, 0, -1.13 + 2.1 * sweep);
        scatter(t - .2, -.435, .193, 10);
        scatter(t - .33, -.09, .56, 10);
        scatter(t - .46, .44, -.26, 10);
      } else {
        const hit = (at: number) => smoothstep(t, at - .115, at) - smoothstep(t, at, at + .105);
        implement.position.set(.16, .074, .57);
        implement.rotation.set(-.94, 0, -.79 + 1.27 * (hit(.24) + hit(.46)));
        scatter(t - .24, -.15, .46, 12);
        scatter(t - .46, -.15, .46, 16);
      }
      const pop = smoothstep(t, .45, .63) + .17 * Math.sin(smoothstep(t, .56, .74) * Math.PI);
      pose.scale.setScalar(fade * pop);
      pose.position.copy(shade.position);
      if (grain) pose.position.y += .19 * pop;
      pose.rotation.set(grain ? -.76 : -.23, .35 * (t - .6), (grain ? -.42 : .47) + .1 * Math.sin(24 * t));
      pose.updateMatrix();
      goods.setMatrixAt(0, pose.matrix);
    } else {
      for (let i = 0; i < goods.count; i++) {
        const at = .22 + .116 * i;
        const u = clamp(1 + (t - at) / .21, 0, 1);
        const row = Math.floor(i / 2);
        const x = .22 + (i === 4 ? 0 : i % 2 ? .111 : -.111);
        const y = .074 + .116 * row;
        pose.position.set(x + (.59 - x) * (1 - u), .018 + (y - .018) * fade + .18 * (1 - u) + .14 * arc(u),
          .55 - .19 * (1 - u));
        pose.rotation.set(0, (1 - u) * 2, .65 * (1 - u));
        pose.scale.setScalar(smoothstep(u, 0, .29) * fade);
        pose.updateMatrix();
        goods.setMatrixAt(i, pose.matrix);
        scatter(t - at, x, .55, 7, y);
      }
    }
    goods.instanceMatrix.needsUpdate = dust.instanceMatrix.needsUpdate = true;
  }

  function dispose() {
    implement?.geometry.dispose();
    for (const mesh of [goods, dust]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    shade.geometry.dispose();
    shade.material.dispose();
    material.dispose();
  }
  update(0);
  return { group, update, dispose };
}
