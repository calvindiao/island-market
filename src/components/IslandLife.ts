import * as THREE from "three";
import type { Resource } from "../shared/model";
import type { ModelInstances } from "./IslandBoard3DModels";
import { createHarvest } from "./IslandHarvest";
import { HARVEST_MS } from "../shared/islandTiming";

export interface Plot {
  id: string;
  terrain: Resource;
  point: THREE.Vector3;
  angle: number;
  index: number;
}

const { smoothstep } = THREE.MathUtils;
const { sin, cos, PI } = Math;

// The terrain exporter leaves each part in tile coordinates. Rotate about
// its own hinge first, then apply this copy of the tile's position and yaw.
function rig(plot: Plot, batch: ModelInstances) {
  const root = new THREE.Matrix4().makeRotationY(plot.angle).setPosition(plot.point);
  const seed = plot.point.x * 3.3 + plot.point.z * 5.7;
  const parts = batch.joints.map(({ mesh, pivot, name }) => {
    const pose = new THREE.Object3D();
    pose.pivot = pivot;
    const [kind, n] = name.split("_");
    return { mesh, pose, kind, index: Number(n ?? 0) };
  });
  const matrix = new THREE.Matrix4();
  return function animate(seconds: number, harvest: number) {
    for (const { pose, mesh, kind, index } of parts) {
      const p = pose.pivot!;
      const phase = seed + index * 2.39;
      const gust = sin(seconds * 2.4 + plot.point.x + p.x * 1.9) * .065 + sin(seconds * 4.1 + phase) * .025;
      if (kind === "rotor") {
        // An extra half-turn leaves the four sails exactly in phase at the end.
        pose.rotation.z = -seconds * (1.1 + .15 * sin(seed)) - phase - PI * smoothstep(harvest, 0, .88);
      } else if (kind === "crop") {
        const cut = [.2, .46, .33][index];
        const amount = smoothstep(harvest, cut - .04, cut + .05) - smoothstep(harvest, .76, .96);
        pose.rotation.z = gust * 2;
        pose.scale.set(1, 1 - .96 * amount, 1 - .98 * amount);
      } else if (kind === "pine") {
        pose.rotation.set(.034 * cos(phase + seconds * 1.7), 0, gust);
        if (index === 0) {
          // Two axe blows, a topple into the clearing, then a new sapling.
          const fall = smoothstep(harvest, .35, .555);
          const sprout = smoothstep(harvest, .75, .965);
          pose.rotation.x += .15 * (sin(PI * smoothstep(harvest, .16, .24)) +
            sin(PI * smoothstep(harvest, .31, .385))) + 1.31 * fall * (1 - smoothstep(harvest, .69, .75));
          pose.position.y = .065 * fall * (1 - smoothstep(harvest, .61, .735));
          pose.scale.setScalar(1 - .999 * smoothstep(harvest, .56, .7) + .999 * sprout);
        }
      } else if (kind === "head" || kind === "sheep") {
        const facing = index === 1 ? -1 : 1;
        const grazing = smoothstep(sin(seconds * 1.55 + phase), -.3, .72);
        const alert = smoothstep(harvest, 0, .15) - smoothstep(harvest, .69, .92);
        pose.position.x = .028 * sin(.9 * seconds + phase);
        pose.position.z = .014 * sin(seconds + phase);
        if (kind === "head") {
          pose.position.y = .019 * alert - .046 * grazing * (1 - alert);
          pose.rotation.z = facing * (.25 * alert - .72 * grazing * (1 - alert));
          pose.rotation.y = .36 * sin(seconds * 1.3 + phase) - .48 * alert * facing;
        } else {
          pose.scale.y = 1 + .038 * cos(3.1 * seconds + phase);
        }
      }
      pose.updateMatrix();
      mesh.setMatrixAt(plot.index, matrix.multiplyMatrices(root, pose.matrix));
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

export function createIslandLife(scene: THREE.Scene, plots: Plot[], batches: Map<Resource, ModelInstances>) {
  const terrain = plots.map(plot => ({
    plot, pose: rig(plot, batches.get(plot.terrain)!),
    effect: undefined as ReturnType<typeof createHarvest> | undefined,
  }));
  function clear() {
    for (const tile of terrain) {
      if (!tile.effect) continue;
      tile.effect.group.removeFromParent();
      tile.effect.dispose();
      tile.effect = undefined;
    }
  }
  let lastStart: number | undefined;
  function update(now: number, started?: number, producing?: readonly string[]) {
    const t = started == null ? 0 : Math.max(0, (now - started) / HARVEST_MS);
    if (t >= 1) started = undefined;
    const changed = started !== lastStart;
    if (changed) {
      clear();
      lastStart = started;
      if (started != null) {
        for (const tile of terrain) {
          const { id, terrain: kind, angle, point } = tile.plot;
          if (!producing?.includes(id)) continue;
          const effect = tile.effect = createHarvest(kind, angle);
          effect.group.position.copy(point);
          effect.group.rotation.y = angle;
          scene.add(effect.group);
        }
      }
    }
    for (const { pose, effect } of terrain) {
      pose(now / 1000, effect ? t : 0);
      effect?.update(t);
    }
    return { harvesting: lastStart != null, changed };
  }
  return { update, dispose: clear };
}
