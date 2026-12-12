import * as THREE from "three";
import type { Resource } from "../shared/model";
import { createHarvestProps, painted, type Part } from "./HarvestProps";

const { PI, sin, cos } = Math;
const { smoothstep, clamp } = THREE.MathUtils;
const interval = (t: number, a: number, b: number) => clamp((t - a) / (b - a), 0, 1);
const hop = (t: number) => 4 * t * (1 - t);

function lamb(angle: number) {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .84 });
  const puff = (x: number, y: number, z: number, r: number) =>
    new THREE.DodecahedronGeometry(r).translate(x, y, z);
  const fleece: Part[] = [[0xfff9eb, new THREE.IcosahedronGeometry(1, 1).scale(.142, .106, .105).translate(0, .15, 0)]];
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      fleece.push([0x4b2a23, new THREE.CylinderGeometry(.022, .016, .087, 6).translate(.083 * i, .047, .051 * j)]);
      fleece.push([0xffffff, puff(.061 * i, .183, .052 * j, .079)]);
    }
  }
  fleece.push([0xfffefa, puff(-.141, .17, 0, .049)]);
  const face: Part[] = [[0x4a3030, new THREE.IcosahedronGeometry(1, 1).scale(.084, .089, .082)]];
  for (const side of [-1, 1]) {
    face.push([0x623e36, new THREE.DodecahedronGeometry(1).scale(.036, .028, .067).translate(0, .035, side * .085)]);
    face.push([0xffffff, puff(.065, .012, side * .043, .017)]);
    face.push([0x241821, puff(.075, .015, side * .045, .011)]);
  }
  face.push([0xffffff, puff(0, .075, 0, .058)]);
  const body = new THREE.Mesh(painted(fleece), material);
  const head = new THREE.Mesh(painted(face), material);
  head.position.set(.127, .178, 0);
  body.add(head);
  const heart = new THREE.Shape();
  heart.moveTo(0, -.098);
  heart.bezierCurveTo(-.22, .05, -.067, .15, 0, .056);
  heart.bezierCurveTo(.067, .15, .22, .05, 0, -.098);
  const love = new THREE.Mesh(new THREE.ExtrudeGeometry(heart, {
    depth: .015, bevelSegments: 1, bevelSize: .009, bevelThickness: .008, curveSegments: 9,
  }), new THREE.MeshStandardMaterial({ color: 0xff3851, emissive: 0x9c0615 }));
  love.rotation.set(-PI * .3, -angle, 0, "YXZ");
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(1, 16).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x324712, transparent: true, depthWrite: false }));
  group.add(body, love, shadow);

  function update(t: number) {
    // Two bounds from the ewe into the wildflowers. The heart faces the camera
    // even on pastures rotated by a sixth-turn in either direction.
    const first = interval(t, .075, .37), second = interval(t, .41, .68);
    const jump = hop(first) + .75 * hop(second);
    const x = -.185 + first * .34 + second * (angle < 0 ? .105 : .29);
    const z = .42 + .09 * first - (angle < 0 ? 0 : .27) * second + (angle === 0 ? .155 * hop(first) : 0);
    const size = smoothstep(t, .065, .165) * (1 - smoothstep(t, .865, .99));
    body.position.set(x, .024 + (angle === 0 ? .175 : .225) * jump, z);
    body.scale.setScalar(size * (.715 + .138 * jump));
    body.rotation.set(0, -angle - .62 - smoothstep(t, .65, .85) * 1.28, .34 * (sin(first * 2 * PI) + sin(second * 2 * PI)));
    head.rotation.set(0, -.25 * sin(t * 16), .28 * sin(t * 24));
    shadow.position.set(x, .023, z);
    shadow.scale.set(.15, 1, .083).multiplyScalar(size * (1 - .29 * jump));
    shadow.material.opacity = .36 - .19 * jump;
    love.position.set(x, .4 + .26 * smoothstep(t, .54, .95), z);
    love.scale.setScalar(smoothstep(t, .53, .65) * (1 - smoothstep(t, .79, .945)) * (.9 + .125 * sin(t * 54)));
  }
  function dispose() {
    for (const mesh of [head, body, love, shadow]) mesh.geometry.dispose();
    for (const m of [material, love.material, shadow.material]) m.dispose();
  }
  return { group, update, dispose };
}

function timber() {
  const group = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .57, side: THREE.DoubleSide });
  const blade = new THREE.Shape();
  blade.moveTo(-.084, .293);
  blade.lineTo(.034, .305);
  blade.lineTo(.151, .346);
  blade.quadraticCurveTo(.193, .221, .142, .134);
  blade.lineTo(.03, .196);
  blade.lineTo(-.084, .198);
  const axe = new THREE.Mesh(painted([
    [0xad5523, new THREE.CylinderGeometry(.026, .033, .452, 8).translate(0, .105, 0)],
    [0x582e1d, new THREE.CylinderGeometry(.035, .04, .128, 8).translate(0, -.058, 0)],
    [0xe6aa43, new THREE.CylinderGeometry(.034, .034, .035, 8).translate(0, .171, 0)],
    [0x485c71, new THREE.ExtrudeGeometry(blade, { depth: .046, bevelEnabled: false }).translate(0, 0, -.023)],
    [0xe9fbff, new THREE.CylinderGeometry(.026, .016, .206, 6).translate(.155, .242, .005)],
  ]), material);
  const wood = new THREE.Mesh(painted([
    [0x93411c, new THREE.CylinderGeometry(.069, .066, .32, 9)],
    ...[-1, 1].flatMap<Part>(i => [
      [0xffcf7c, new THREE.CylinderGeometry(.056, .056, .009, 9).translate(0, .161 * i, 0)],
      [0xb46929, new THREE.CylinderGeometry(.024, .024, .01, 8).translate(0, .162 * i, 0)],
    ]),
  ]), material);
  const logs = [wood, wood.clone(), wood.clone()];
  const chips = new THREE.InstancedMesh(new THREE.BoxGeometry(.032, .077, .022),
    new THREE.MeshStandardMaterial(), 14);
  chips.frustumCulled = false;
  for (let i = 0; i < chips.count; i++) chips.setColorAt(i, new THREE.Color(i % 2 ? 0xffd066 : 0xffefba));
  const pose = new THREE.Object3D();
  group.add(axe, ...logs, chips);
  function update(t: number) {
    const blow = (at: number) => smoothstep(t, at - .09, at) - smoothstep(t, at, at + .075);
    const impact = blow(.16) + blow(.32);
    axe.scale.setScalar(smoothstep(t, 0, .076) * (1 - smoothstep(t, .334, .45)));
    axe.position.set(-.465, .123, .077 - .112 * impact);
    // The blade sweeps in the vertical plane towards pine_0 at (-.53, -.31).
    axe.rotation.set(-.88, PI / 2, .45 - impact * 1.39, "YXZ");
    chips.count = 0;
    for (const at of [.16, .32, .55]) {
      const u = interval(t, at, at + .16);
      if (u <= 0 || u >= 1) continue;
      for (let i = 0; i < 14; i++) {
        const a = i * 2.4;
        pose.position.set(-.515 + u * .245 * cos(a), .09 + (.16 + .05 * (i % 4)) * hop(u),
          (at === .55 ? -.03 : -.27) + u * .24 * sin(a));
        pose.scale.setScalar(1 - u * u);
        pose.rotation.set(a + u * 5, u * 4, a);
        pose.updateMatrix();
        chips.setMatrixAt(chips.count++, pose.matrix);
      }
    }
    chips.instanceMatrix.needsUpdate = true;
    for (const [i, log] of logs.entries()) {
      const u = interval(t, .542 + .047 * i, .731 + .047 * i);
      const size = smoothstep(u, 0, .31) * (1 - smoothstep(t, .864, .987));
      log.position.set(-.5 + .143 * (i === 2 ? .5 : i) * u, .088 + .24 * hop(u) + (i === 2 ? .115 : 0) * u, -.145 + .211 * u);
      log.rotation.set(PI / 2, -.22 + (1 - u) * 2.12, 0, "YXZ");
      log.scale.setScalar(size);
    }
  }
  function dispose() {
    axe.geometry.dispose();
    wood.geometry.dispose();
    material.dispose();
    chips.geometry.dispose();
    chips.material.dispose();
    chips.dispose();
  }
  return { group, update, dispose };
}

export function createHarvest(resource: Resource, angle: number) {
  const action = resource === "wood" ? timber() : resource === "wool" ? lamb(angle) : createHarvestProps(resource);
  const { group } = action;
  const rim = new THREE.Mesh(new THREE.RingGeometry(.884, .978, 6, 1, PI / 6).rotateX(-PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffec78, transparent: true, toneMapped: false, depthWrite: false }));
  rim.position.y = .025;
  group.add(rim);
  return {
    group,
    update(t: number) {
      rim.material.opacity = smoothstep(t, 0, .05) * (1 - smoothstep(t, .77, 1)) * (.83 + .16 * sin(14 * t));
      action.update(t);
    },
    dispose() {
      rim.geometry.dispose();
      rim.material.dispose();
      action.dispose();
    },
  };
}
