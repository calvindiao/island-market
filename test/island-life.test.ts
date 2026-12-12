import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Matrix4, Scene, Vector3 } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { createIslandLife } from "../src/components/IslandLife";
import { ModelInstances, TERRAIN_MODELS } from "../src/components/IslandBoard3DModels";
import { RESOURCES } from "../src/shared/model";
import { HARVEST_MS } from "../src/shared/islandTiming";
import { ROBBER_MOVE_MS, robberFlight } from "../src/components/RobberMove";

test("the robber waits for the dice, jumps, rebounds on the target and settles once", () => {
  const at = (t: number) => robberFlight(2000, 2000 + t * ROBBER_MOVE_MS);
  assert.deepEqual(at(-1), { travel: 0, height: 0, landing: 0 });
  assert.deepEqual(at(.375), { travel: .5, height: 1, landing: 0 });
  assert.deepEqual(at(.75), { travel: 1, height: 0, landing: 0 });
  assert.equal(at(.85).travel, 1);
  assert.ok(at(.85).height > 0 && at(.85).height < .1);
  assert.deepEqual(at(1), { travel: 1, height: 0, landing: 1 });
  assert.deepEqual(at(10), at(1));
});

test("animated terrain follows its pivots and only harvests the paid copy of a tile", async () => {
  const scene = new Scene();
  const loader = new GLTFLoader();
  const batches = new Map();
  for (const resource of RESOURCES) {
    const file = new URL(`../public/assets/island/glb/${TERRAIN_MODELS[resource]}.glb`, import.meta.url);
    const glb = await loader.parseAsync(Uint8Array.from(await readFile(file)).buffer, "");
    glb.scene.updateMatrixWorld(true);
    batches.set(resource, new ModelInstances(scene, glb.scene, 2, false));
  }
  const plots = RESOURCES.flatMap(terrain => [0, 1].map(index => ({
    terrain, id: terrain + index, index, point: new Vector3(index * 2, .1, 0), angle: Math.PI / 3,
  })));
  const life = createIslandLife(scene, plots, batches);
  const poses = (index: number) => {
    const result = new Map<string, number[]>();
    for (const batch of batches.values()) {
      for (const { name, mesh } of batch.joints) {
        const matrix = new Matrix4();
        mesh.getMatrixAt(index, matrix);
        assert(matrix.elements.every(Number.isFinite));
        result.set(name, matrix.elements);
      }
    }
    return result;
  };
  const size = scene.children.length;
  life.update(500);
  const idle = poses(0);
  life.update(1200);
  const later = poses(0), unpaid = poses(1);
  for (const key of ["pine_0", "head_2", "rotor", "crop_1"]) {
    assert.notDeepEqual(idle.get(key), later.get(key), key + " should move between turns");
  }
  const paid = RESOURCES.map(key => key + "0");
  life.update(1200, 0, paid);
  assert.equal(scene.children.length, size + 5);
  assert.deepEqual(poses(1), unpaid);
  assert.notDeepEqual(poses(0).get("pine_0"), later.get("pine_0"));
  assert.notDeepEqual(poses(0).get("crop_0"), later.get("crop_0"));
  const objects = scene.children.slice(size);
  life.update(1400, 0, [...paid]);
  assert(objects.every((object, index) => scene.children[size + index] === object));
  life.update(HARVEST_MS, 0, paid);
  assert.equal(scene.children.length, size);
  life.update(HARVEST_MS + 150, HARVEST_MS, paid);
  assert.equal(scene.children.length, size + 5);
  life.dispose();
  assert.equal(scene.children.length, size);
});
