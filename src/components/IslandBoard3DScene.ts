import * as THREE from "three";
import { screenPoint, tileCenter, tileCorners } from "../shared/maps";
import type { GridPoint } from "../shared/maps";
import { RESOURCE_LABEL, SEAT_STYLES } from "../shared/model";
import type { Resource, Terrain, Tile } from "../shared/model";
import { ModelInstances, TERRAIN_MODELS } from "./IslandBoard3DModels";
import type { IslandModels, ModelName, Placement, TerrainAnchors } from "./IslandBoard3DModels";
import type { IslandBoard3DProps } from "./IslandBoard3D";
import { createIslandLife, type Plot } from "./IslandLife";
import { robberFlight } from "./RobberMove";

export type PickKind = "vertex" | "edge" | "tile";
export interface ScreenPoint { x: number; y: number }

interface Position {
  key: string;
  point: THREE.Vector3;
  label: string;
}

export interface PickTarget extends Position {
  kind: PickKind;
  id: string;
  points: THREE.Vector3[];
  buildingCenter?: THREE.Vector3;
}

export type BoardMark = Position & (
  | { kind: "number"; number: number }
  | { kind: "port"; ratio: number; resource: Resource | null }
  | { kind: "seat"; seat: number; piece: "building" | "road" }
  | { kind: "traveler" }
);

export interface BoardDisplay {
  marks: BoardMark[];
  targets: PickTarget[];
}

interface Land extends Tile {
  point: THREE.Vector3;
  corners: THREE.Vector3[];
  numberPoint: THREE.Vector3;
  robberPoint: THREE.Vector3;
}

interface Junction {
  point: THREE.Vector3;
  tileIds: string[];
}

interface Border {
  point: THREE.Vector3;
  ends: [string, string];
  tileIds: string[];
}

const TILT = Math.PI * 0.3;
const EYE = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT));
const SCREEN_UP = new THREE.Vector3(0, EYE.z, -EYE.y);
const SEAT_COLORS = SEAT_STYLES.map(({ color }) => new THREE.Color(color));
const UP = new THREE.Vector3(0, 1, 0);
const BUILDING_SCALE = 1.45;

export const probabilityDots = (number: number) => Math.max(0, 6 - Math.abs(number - 7));

function worldPoint(grid: GridPoint, height: number) {
  const [x, z] = screenPoint(grid);
  return new THREE.Vector3(x, height, z);
}

function isTerrain(value: string): value is Terrain {
  return Object.hasOwn(TERRAIN_MODELS, value);
}

function isResource(value: string | null): value is Resource {
  return value !== null && Object.hasOwn(RESOURCE_LABEL, value);
}

function landName(tile: Tile) {
  const name = tile.terrain === "desert" ? "沙漠" : RESOURCE_LABEL[tile.terrain];
  return tile.number === null ? name : `${name} ${tile.number}`;
}

function positionAbove(point: THREE.Vector3, dy: number) {
  return point.clone().add(new THREE.Vector3(0, dy, 0));
}

function createBeach(edges: Border[], vertices: Map<string, Junction>, tiles: Map<string, Land>) {
  // Each coastal vertex has two incident shores. Offset their common corner
  // along the angle bisector, so the same beach fits coves and headlands.
  const corners = new Map<string, THREE.Vector3>();
  for (const edge of edges) {
    const tile = tiles.get(edge.tileIds[0])!;
    const normal = edge.point.clone().sub(tile.point).setY(0).normalize();
    for (const id of edge.ends) {
      const other = corners.get(id);
      if (other) {
        other.add(normal);
        other.divideScalar(other.dot(normal));
      } else corners.set(id, normal.clone());
    }
  }
  const strips = [
    { width: 0, height: .083, color: "#ac8054", alpha: 1 },
    { width: .086, height: .057, color: "#edc48b", alpha: 1 },
    { width: .158, height: .018, color: "#e5c798", alpha: 1 },
    { width: .162, height: .016, color: "#fbf7da", alpha: 1 },
    { width: .182, height: .014, color: "#dcf5dd", alpha: 1 },
    { width: .21, height: .005, color: "#32b9b4", alpha: .85 },
    { width: .32, height: -.012, color: "#2194a5", alpha: .64 },
    { width: .55, height: -.026, color: "#096782", alpha: 0 },
  ].map(strip => ({ ...strip, rgb: new THREE.Color(strip.color) }));
  const colors: number[] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const waves: { index: number; x: number; z: number; phase: number }[] = [];
  for (const { ends: [a, b] } of edges) {
    const start = vertices.get(a)!.point;
    const end = vertices.get(b)!.point;
    for (let step = 0; step <= 12; step++) {
      const t = step / 12;
      const point = start.clone().lerp(end, t);
      const direction = corners.get(a)!.clone().lerp(corners.get(b)!, t);
      const swell = .032 * Math.sin(8 * point.x + 5 * point.z) + .016 * Math.sin(17 * point.x - 13 * point.z);
      for (const [row, { width, height, rgb, alpha }] of strips.entries()) {
        const i = positions.length / 3;
        const offset = width + swell * Math.min(1, width * 6);
        if (row >= 2 && row <= 6) {
          // The shared endpoints of adjacent shores must move together.
          const weight = [.018, .018, .028, .034, .039][row - 2];
          waves.push({ index: i, x: direction.x * weight, z: direction.z * weight, phase: point.x * 4 + point.z * 2.8 });
        }
        positions.push(point.x + direction.x * offset, height, point.z + direction.z * offset);
        colors.push(rgb.r, rgb.g, rgb.b, alpha);
        if (!step || !row) continue;
        const previous = i - strips.length;
        indices.push(previous - 1, previous, i, previous - 1, i, i - 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const surface = new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute("position", surface);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, toneMapped: false, transparent: true, forceSinglePass: true,
  }));
  function tide(seconds: number) {
    for (const { index, x, z, phase } of waves) {
      const amount = Math.sin(seconds * 2.5 + phase) + .32 * Math.sin(seconds * 4.6 - phase);
      surface.setX(index, positions[index * 3] + amount * x);
      surface.setZ(index, positions[index * 3 + 2] + amount * z);
    }
    surface.needsUpdate = true;
  }
  return { mesh, tide };
}

export class IslandBoardView {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
  private readonly bounds = new THREE.Box2();
  private readonly center = new THREE.Vector2();
  private readonly pan = new THREE.Vector2();
  private readonly scratch = new THREE.Vector3();
  private baseScale = 1;
  private zoom = 1;
  width = 1;
  height = 1;

  constructor(points: THREE.Vector3[]) {
    for (const point of points) {
      this.bounds.expandByPoint(new THREE.Vector2(point.x, point.dot(SCREEN_UP)));
    }
    this.bounds.getCenter(this.center);
  }

  get scale() { return this.baseScale * this.zoom; }
  get magnification() { return this.zoom; }

  // With a fixed orthographic viewing angle, camera pan and zoom are a 2D affine transform.
  get canvasTransform() {
    const x = (1 - this.zoom) * this.width / 2 - this.pan.x * this.scale;
    const y = (1 - this.zoom) * this.height / 2 + this.pan.y * this.scale;
    return `translate3d(${x}px, ${y}px, 0) scale(${this.zoom})`;
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    const size = this.bounds.getSize(new THREE.Vector2());
    const padding = Math.min(20, width * 0.042);
    this.baseScale = Math.min((width - 2 * padding) / size.x, (height - 2 * padding) / size.y);
    this.update();
  }

  panBy(dx: number, dy: number) {
    this.pan.x -= dx / this.scale;
    this.pan.y += dy / this.scale;
    this.update();
  }

  zoomAt(multiplier: number, { x, y }: ScreenPoint) {
    const oldScale = this.scale;
    this.zoom = THREE.MathUtils.clamp(this.zoom * multiplier, 1, 3.4);
    const shift = 1 / oldScale - 1 / this.scale;
    this.pan.x += (x - this.width / 2) * shift;
    this.pan.y += (this.height / 2 - y) * shift;
    this.update();
  }

  reset() {
    this.zoom = 1;
    this.pan.set(0, 0);
    this.update();
  }

  project(point: THREE.Vector3): ScreenPoint {
    this.scratch.copy(point).project(this.camera);
    return { x: (this.scratch.x + 1) * this.width / 2, y: (1 - this.scratch.y) * this.height / 2 };
  }

  get panBounds() {
    const size = this.bounds.getSize(new THREE.Vector2());
    return {
      x: -this.pan.x * this.scale, y: this.pan.y * this.scale,
      limitX: this.zoom === 1 ? 0 : Math.max(0, (size.x * this.scale - this.width * .9) / 2),
      limitY: this.zoom === 1 ? 0 : Math.max(0, (size.y * this.scale - this.height * .9) / 2),
    };
  }

  // The gesture controller applies edge resistance in screen coordinates.
  dragTo(x: number, y: number) {
    this.pan.set(-x / this.scale, y / this.scale);
    this.update(true);
  }

  private update(dragging = false) {
    const halfWidth = this.width / this.scale / 2;
    const halfHeight = this.height / this.scale / 2;
    if (!dragging) {
      const { limitX, limitY } = this.panBounds;
      this.pan.x = THREE.MathUtils.clamp(this.pan.x, -limitX / this.scale, limitX / this.scale);
      this.pan.y = THREE.MathUtils.clamp(this.pan.y, -limitY / this.scale, limitY / this.scale);
    }
    const ground = new THREE.Vector3(this.center.x + this.pan.x, 0, -(this.center.y + this.pan.y) / EYE.y);
    this.camera.position.copy(ground).addScaledVector(EYE, 24);
    this.camera.lookAt(ground);
    this.camera.left = -halfWidth;
    this.camera.right = halfWidth;
    this.camera.top = halfHeight;
    this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix();
    this.camera.updateMatrixWorld();
  }
}

function insidePolygon(point: ScreenPoint, corners: ScreenPoint[]) {
  return corners.every((a, index) => {
    const b = corners[(index + 1) % corners.length];
    return (b.x - a.x) * (point.y - a.y) >= (b.y - a.y) * (point.x - a.x);
  });
}

export function targetsAt(view: IslandBoardView, targets: PickTarget[], point: ScreenPoint, touch: boolean) {
  const radius = touch ? 25 : 15;
  const nearby = targets.flatMap((target) => {
    const center = view.project(target.point);
    const visible = center.x >= 0 && center.x <= view.width && center.y >= 0 && center.y <= view.height;
    const distance = Math.hypot(center.x - point.x, center.y - point.y);
    // At high zoom the house can be much wider than the upgrade button.
    if (target.buildingCenter) {
      const house = view.project(target.buildingCenter);
      if (Math.hypot(house.x - point.x, house.y - point.y) <= view.scale * BUILDING_SCALE * .18) {
        return [{ target, distance: 0 }];
      }
    }
    const insideTile = target.kind === "tile" && insidePolygon(point, target.points.map((corner) => view.project(corner)));
    const hit = insideTile || (visible && distance <= (target.kind === "tile" ? 11 : radius));
    return hit ? [{ target, distance }] : [];
  }).sort((a, b) => a.distance - b.distance);

  const [first, second] = nearby;
  if (!first) return [];
  if (!second || (first.distance <= 9 && second.distance - first.distance >= 5)) return [first.target];
  return nearby.filter(({ distance }) => distance <= first.distance + 10).map(({ target }) => target);
}

export function createIslandBoardScene(map: IslandBoard3DProps["map"], models: IslandModels, anchors: TerrainAnchors) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b6080");
  const batches: ModelInstances[] = [];
  const staticMarks: BoardMark[] = [];
  const placements = new Map<ModelName, Placement[]>();
  const plots: Plot[] = [];
  const tiles = new Map<string, Land>();
  const vertices = new Map<string, Junction>();
  const edges = new Map<string, Border>();
  const fit: THREE.Vector3[] = [];
  const baseY = anchors.terrainBaseY;
  const pathY = baseY + 0.012;

  function model(name: ModelName) {
    const result = models.get(name);
    if (!result) throw new Error(`Missing island model ${name}`);
    return result;
  }

  function add(name: ModelName, point: THREE.Vector3, angle = 0) {
    const list = placements.get(name) ?? [];
    list.push({ point, angle });
    placements.set(name, list);
    return list.length - 1;
  }

  function anchor(name: ModelName, node: string) {
    const target = model(name).getObjectByName(node);
    if (!target) throw new Error(`Missing ${name} anchor ${node}`);
    return target.getWorldPosition(new THREE.Vector3());
  }

  for (const tile of map.tiles) {
    if (!isTerrain(tile.terrain)) throw new Error(`Invalid island terrain ${tile.terrain}`);
    const point = worldPoint(tileCenter(tile), baseY);
    const grid = tileCorners({ ...tile, terrain: tile.terrain });
    const corners = grid.map((corner) => worldPoint(corner, pathY));
    const { token_center, robber_anchor } = anchors.terrains[tile.terrain];
    // Keep the windmill facing the camera and the tallest peaks clear of roads.
    const turns = tile.terrain === "grain" || tile.terrain === "ore"
      ? 0 : THREE.MathUtils.euclideanModulo(tile.q - tile.r + 1, 3) - 1;
    const angle = turns * Math.PI / 3;
    const numberPoint = point.clone().add(new THREE.Vector3(...token_center).applyAxisAngle(UP, angle));
    const robberPoint = point.clone().add(new THREE.Vector3(...robber_anchor).applyAxisAngle(UP, angle));
    const land = { ...tile, terrain: tile.terrain, point, corners, numberPoint, robberPoint };
    tiles.set(tile.id, land);

    for (const [side, a] of grid.entries()) {
      const b = grid[(side + 1) % grid.length];
      const vertexId = `v:${a.join(",")}`;
      const vertex = vertices.get(vertexId) ?? { point: corners[side], tileIds: [] };
      vertex.tileIds.push(tile.id);
      vertices.set(vertexId, vertex);

      const ordered = (a[0] - b[0] || a[1] - b[1]) < 0 ? [a, b] : [b, a];
      const edgeId = `e:${ordered[0].join(",")}/${ordered[1].join(",")}`;
      const edge: Border = edges.get(edgeId) ?? {
        point: worldPoint(a, pathY).lerp(worldPoint(b, pathY), 0.5),
        ends: [`v:${ordered[0].join(",")}`, `v:${ordered[1].join(",")}`], tileIds: [],
      };
      edge.tileIds.push(tile.id);
      edges.set(edgeId, edge);
    }
    add("hex_base", worldPoint(tileCenter(tile), 0));
    const index = add(TERRAIN_MODELS[tile.terrain], point, angle);
    if (tile.terrain !== "desert") plots.push({ id: tile.id, terrain: tile.terrain, point, angle, index });
    if (tile.number !== null) {
      add("number_token", numberPoint);
      staticMarks.push({
        key: `number:${tile.id}`, kind: "number", point: numberPoint.clone().add(anchor("number_token", "number_overlay")),
        label: `${landName(land)}，${probabilityDots(tile.number)} 个概率点`, number: tile.number,
      });
    }
  }

  if (!tiles.size) throw new Error("Island board has no land");
  for (const { point } of vertices.values()) fit.push(point, positionAbove(point, 0.48));

  const coast = [...edges.values()].filter(edge => edge.tileIds.length === 1);
  const { mesh: beach, tide } = createBeach(coast, vertices, tiles);
  scene.add(beach);
  for (const edge of coast) {
    const tile = tiles.get(edge.tileIds[0])!;
    const outward = edge.point.clone().sub(tile.point);
    add("shore_edge", tile.point, -Math.atan2(outward.z, outward.x));
  }

  const ropeSegments: number[] = [];
  const portMarkPoints: THREE.Vector3[] = [];
  for (const port of map.ports) {
    const tile = tiles.get(port.tileId);
    const a = tile?.corners[port.side];
    const b = tile?.corners[(port.side + 1) % 6];
    if (!tile || !a || !b) throw new Error(`Invalid island port on ${port.tileId}`);
    const mid = a.clone().lerp(b, 0.5);
    const outward = mid.clone().sub(tile.point).setY(0).normalize();
    const harbor = mid.clone().addScaledVector(outward, 0.43).setY(0.013);
    const angle = Math.atan2(-outward.x, -outward.z);
    add("harbor", harbor, angle);
    for (const id of port.vertexIds) {
      const beneficiary = vertices.get(id);
      if (!beneficiary) throw new Error(`Unknown island port vertex ${id}`);
      const to = positionAbove(beneficiary.point, 0.057);
      const from = harbor.clone().lerp(to, 0.18).setY(0.207);
      ropeSegments.push(from.x, from.y, from.z, to.x, to.y, to.z);
      portMarkPoints.push(to);
    }
    const flag = harbor.clone().addScaledVector(outward, 0.43).setY(0.185);
    fit.push(flag.clone().add(new THREE.Vector3(0.38, 0.12, 0.33)), flag.clone().sub(new THREE.Vector3(0.38, 0.12, 0.33)));
    const resource = isResource(port.resource) ? port.resource : null;
    staticMarks.push({
      key: `port:${port.tileId}:${port.side}`, kind: "port", point: flag, resource, ratio: port.ratio,
      label: `${resource ? RESOURCE_LABEL[resource] : "通用"}港 ${port.ratio} 比 1，连线两端的路口受益`,
    });
  }

  const sea = model("sea_surface").clone(true);
  let water: THREE.Texture | undefined;
  sea.position.y = -0.03;
  sea.scale.set(6, 1, 6);
  sea.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
    object.receiveShadow = true;
    const texture = object.material.map;
    if (texture) {
      water = texture;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.repeat.set(6, 6);
    }
    object.material.color.set("#55b0ef");
  });
  scene.add(sea);

  const ropeGeometry = new THREE.BufferGeometry();
  ropeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(ropeSegments, 3));
  const ropeMaterial = new THREE.LineBasicMaterial({ color: "#fff0c6", toneMapped: false });
  scene.add(new THREE.LineSegments(ropeGeometry, ropeMaterial));
  const fastenerGeometry = new THREE.CircleGeometry(0.045, 10).rotateX(-Math.PI / 2);
  const fastenerMaterial = new THREE.MeshBasicMaterial({ color: "#e1b96b" });
  const fasteners = new THREE.InstancedMesh(fastenerGeometry, fastenerMaterial, portMarkPoints.length);
  const transform = new THREE.Matrix4();
  portMarkPoints.forEach((point, index) => fasteners.setMatrixAt(index, transform.makeTranslation(point.x, point.y, point.z)));
  scene.add(fasteners);

  // Highlight the whole legal tile as well as its projected pick button.
  const tileOutlineGeometry = new THREE.BufferGeometry();
  const tileOutlinePositions = new THREE.BufferAttribute(new Float32Array(36 * tiles.size), 3);
  tileOutlinePositions.setUsage(THREE.DynamicDrawUsage);
  tileOutlineGeometry.setAttribute("position", tileOutlinePositions);
  tileOutlineGeometry.setDrawRange(0, 0);
  const tileOutlineMaterial = new THREE.LineBasicMaterial({ color: "#ffe5a2", toneMapped: false });
  const tileOutlines = new THREE.LineSegments(tileOutlineGeometry, tileOutlineMaterial);
  tileOutlines.frustumCulled = false;
  scene.add(tileOutlines);

  function makeBatch(name: ModelName, size: number, dynamic: boolean) {
    const batch = new ModelInstances(scene, model(name), size, dynamic);
    batches.push(batch);
    return batch;
  }

  const terrainBatches = new Map<Resource, ModelInstances>();
  for (const [name, list] of placements) {
    const batch = makeBatch(name, list.length, false);
    batch.set(list);
    const terrain = plots.find(plot => TERRAIN_MODELS[plot.terrain] === name)?.terrain;
    if (terrain) terrainBatches.set(terrain, batch);
  }
  const life = createIslandLife(scene, plots, terrainBatches);
  function animateIsland(now: number, started?: number, producing?: readonly string[]) {
    const seconds = now / 1000;
    water?.offset.set(seconds * .005, seconds * .012 + .003 * Math.sin(seconds * 2));
    tide(seconds);
    return life.update(now, started, producing);
  }
  const villages = makeBatch("village", vertices.size, true);
  const cities = makeBatch("city", vertices.size, true);
  const roads = makeBatch("road", edges.size, true);
  const traveler = makeBatch("traveler", 1, true);
  const ripple = new THREE.Mesh(
    new THREE.RingGeometry(.88, 1, 36).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#fff5a3", toneMapped: false, transparent: true, depthWrite: false }),
  );
  ripple.visible = false;
  scene.add(ripple);
  let jump: { from: THREE.Vector3; to: THREE.Vector3; mark: THREE.Vector3; started: number } | undefined;
  const foot = new THREE.Vector3();

  function animateTraveler(now: number) {
    if (!jump) return;
    const { from, to, mark, started } = jump;
    const { travel, height, landing } = robberFlight(started, now);
    foot.lerpVectors(from, to, travel);
    foot.y += height * 1.13;
    const scale = 1 + height * .85;
    traveler.setOne(0, { point: foot, scale, angle: Math.sign(to.x - from.x) * height * .72 });
    mark.copy(foot);
    mark.y += .36 * scale;
    ripple.visible = landing > 0 && landing < 1;
    if (ripple.visible) {
      ripple.position.copy(to);
      ripple.position.y += .014;
      ripple.scale.setScalar(.18 + .42 * landing);
      ripple.material.opacity = 1 - landing;
    }
    if (landing === 1) jump = undefined;
    return { mark, height, wait: started - now };
  }
  const seatAnchors = { settlement: anchor("village", "seat_badge"), city: anchor("city", "seat_badge") };
  // Pin each crest and its upgrade ring to the roof edge, leaving the
  // entrance and any road behind the building visible at every zoom.
  function crest(point: THREE.Vector3, kind: keyof typeof seatAnchors) {
    const badge = point.clone().addScaledVector(seatAnchors[kind], BUILDING_SCALE * (kind === "city" ? .6 : .76));
    if (kind === "settlement") badge.x -= .1;
    return badge;
  }

  const worldBounds = new THREE.Box3().setFromPoints(fit);
  const worldCenter = worldBounds.getCenter(new THREE.Vector3());
  const span = worldBounds.getSize(new THREE.Vector3()).length() / 2 + 1;
  const sun = new THREE.DirectionalLight("#fff1d9", 2.44);
  sun.position.copy(worldCenter).add(new THREE.Vector3(-7, 10, 4));
  sun.target.position.copy(worldCenter);
  sun.castShadow = true;
  sun.shadow.camera.left = sun.shadow.camera.bottom = -span;
  sun.shadow.camera.right = sun.shadow.camera.top = span;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 28;
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.009;
  sun.shadow.bias = -0.0001;
  sun.shadow.radius = 2;
  sun.shadow.intensity = 0.7;
  scene.add(new THREE.HemisphereLight("#fff7ea", "#99b0c6", 1.23), sun, sun.target);

  let arrival: { batch: ModelInstances; index: number; placement: Placement; started: number; road: boolean } | undefined;
  function animatePiece(now: number) {
    if (!arrival) return false;
    const { batch, index, placement, started, road } = arrival;
    const remaining = 1 - Math.min(1, Math.max(0, (now - started) / 400));
    const ease = remaining * remaining;
    batch.setOne(index, placement, road ? 1 - ease : 1, road ? 0 : .46 * ease, road ? -.4 * ease : 0);
    if (!remaining) arrival = undefined;
    return remaining > 0;
  }

  function setState({ buildings, roads: ownedRoads, robberTileId, robberMove, choices, onPick, piece }: IslandBoard3DProps): BoardDisplay {
    arrival = undefined;
    const arrivingId = piece && !matchMedia("(prefers-reduced-motion: reduce)").matches ? piece.id : undefined;
    const marks = [...staticMarks];
    const villagePlacements: Placement[] = [];
    const cityPlacements: Placement[] = [];
    const roadPlacements: Placement[] = [];
    for (const [id, { seat, kind }] of Object.entries(buildings)) {
      const junction = vertices.get(id);
      if (!junction || !SEAT_COLORS[seat]) continue;
      const list = kind === "settlement" ? villagePlacements : cityPlacements;
      list.push({ point: junction.point, color: SEAT_COLORS[seat], scale: BUILDING_SCALE });
      if (id === arrivingId && piece) arrival = { batch: kind === "settlement" ? villages : cities,
        index: list.length - 1, placement: list[list.length - 1], started: piece.started, road: false };
      marks.push({ key: `seat:${id}`, point: crest(junction.point, kind), kind: "seat", seat, piece: "building",
        label: `第 ${seat + 1} 席的${kind === "settlement" ? "村庄" : "城市"}，${SEAT_STYLES[seat].name}` });
    }
    for (const [id, seat] of Object.entries(ownedRoads)) {
      const edge = edges.get(id);
      if (!edge || !SEAT_COLORS[seat]) continue;
      const [a, b] = edge.ends.map((end) => vertices.get(end)!.point);
      const angle = -Math.atan2(b.z - a.z, b.x - a.x);
      roadPlacements.push({ point: edge.point, color: SEAT_COLORS[seat], angle });
      if (id === arrivingId && piece) arrival = { batch: roads, index: roadPlacements.length - 1,
        placement: roadPlacements[roadPlacements.length - 1], started: piece.started, road: true };
      marks.push({ key: `seat:${id}`, point: positionAbove(edge.point, .076), kind: "seat", seat, piece: "road",
        label: `第 ${seat + 1} 席的道路，${SEAT_STYLES[seat].name}` });
    }
    villages.set(villagePlacements);
    cities.set(cityPlacements);
    roads.set(roadPlacements);
    const robber = tiles.get(robberTileId);
    jump = undefined;
    ripple.visible = false;
    traveler.set(robber ? [{ point: robber.robberPoint }] : []);
    if (robber) {
      const point = positionAbove(robber.robberPoint, .36);
      marks.push({ key: "traveler", point, kind: "traveler", label: `盗贼位于${landName(robber)}` });
      if (robberMove?.to === robberTileId && robberMove.from !== robberTileId) {
        const from = tiles.get(robberMove.from)?.robberPoint;
        if (from) jump = { from, to: robber.robberPoint, mark: point, started: robberMove.started };
      }
    }

    const targets: PickTarget[] = [];
    let outlineCount = 0;
    const describe = (tileIds: string[]) => tileIds.map((id) => landName(tiles.get(id)!)).join("、");
    if (onPick && choices) {
      for (const id of new Set(choices.vertices)) {
        const vertex = vertices.get(id);
        if (!vertex) continue;
        const building = buildings[id];
        const point = building && SEAT_COLORS[building.seat]
          ? crest(vertex.point, building.kind)
          : positionAbove(vertex.point, 0.035);
        targets.push({ key: `pick:${id}`, kind: "vertex", id, point, points: [],
          buildingCenter: building ? positionAbove(vertex.point, .06) : undefined,
          label: `${describe(vertex.tileIds)}旁的路口` });
      }
      for (const id of new Set(choices.edges)) {
        const edge = edges.get(id);
        if (!edge) continue;
        targets.push({ key: `pick:${id}`, kind: "edge", id, point: positionAbove(edge.point, 0.045),
          points: edge.ends.map((end) => vertices.get(end)!.point), label: `${describe(edge.tileIds)}旁的道路` });
      }
      for (const id of new Set(choices.tiles)) {
        const tile = tiles.get(id);
        if (!tile) continue;
        const base = tile.number !== null ? tile.numberPoint : tile.point;
        targets.push({ key: `pick:${id}`, kind: "tile", id, point: positionAbove(base, 0.053), points: tile.corners, label: landName(tile) });
        const corners = tile.corners.map((corner) => tile.point.clone().lerp(corner, 0.93).setY(pathY + 0.045));
        for (const [index, a] of corners.entries()) {
          const b = corners[(index + 1) % corners.length];
          tileOutlinePositions.setXYZ(outlineCount++, a.x, a.y, a.z);
          tileOutlinePositions.setXYZ(outlineCount++, b.x, b.y, b.z);
        }
      }
    }
    tileOutlineGeometry.setDrawRange(0, outlineCount);
    tileOutlinePositions.needsUpdate = true;
    return { marks, targets };
  }

  function dispose() {
    life.dispose();
    for (const batch of batches) batch.dispose();
    beach.geometry.dispose();
    beach.material.dispose();
    ropeGeometry.dispose();
    ropeMaterial.dispose();
    fasteners.dispose();
    fastenerGeometry.dispose();
    fastenerMaterial.dispose();
    tileOutlineGeometry.dispose();
    tileOutlineMaterial.dispose();
    ripple.geometry.dispose();
    ripple.material.dispose();
    sun.shadow.dispose();
    scene.clear();
  }

  const coastline = coast.flatMap(edge => [edge.point, vertices.get(edge.ends[0])!.point, vertices.get(edge.ends[1])!.point]);
  const ports = staticMarks.filter(mark => mark.kind === "port").map(mark => mark.point);
  return { scene, view: new IslandBoardView(fit), fullView: new IslandBoardView(fit), coastline, ports, setState, animatePiece, animateTraveler, animateIsland, dispose };
}

export type IslandBoardScene = ReturnType<typeof createIslandBoardScene>;
