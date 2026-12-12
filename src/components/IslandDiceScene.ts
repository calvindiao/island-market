import {
  CanvasTexture, DirectionalLight, EquirectangularReflectionMapping, FrontSide, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry,
  Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { diceParticles } from "./DiceParticles";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { faceNormals, type DiceFaces, type DiceMotion } from "./DiceMotion";

export interface DiceScene {
  present: (stage: HTMLElement | null) => void;
  settle: (faces: DiceFaces) => void;
  draw: (motion: DiceMotion, now: number) => void;
  dispose: () => void;
}

const up = new Vector3(0, 1, 0);

function texture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const map = new CanvasTexture(canvas);
  map.colorSpace = SRGBColorSpace;
  return map;
}

// Broad studio reflections follow the glazed shoulders and the rings around each pip.
function studio() {
  const map = texture(512, 256, ctx => {
    const horizon = ctx.createLinearGradient(0, 0, 0, 256);
    horizon.addColorStop(0, "#beb8a7");
    horizon.addColorStop(.4, "#475469");
    horizon.addColorStop(.64, "#183b43");
    horizon.addColorStop(1, "#0b242d");
    ctx.fillStyle = horizon;
    ctx.fillRect(0, 0, 512, 256);
    ctx.fillStyle = "#fff4d8";
    ctx.fillRect(35, 40, 112, 76);
    ctx.fillRect(277, 55, 70, 40);
    ctx.fillStyle = "#e5f7ff";
    ctx.fillRect(205, 57, 12, 98);
    ctx.fillRect(410, 30, 70, 24);
  });
  map.mapping = EquirectangularReflectionMapping;
  return map;
}

function shadowMap(blur: number) {
  return texture(256, 256, ctx => {
    ctx.filter = `blur(${blur}px)`;
    ctx.fillStyle = "#00141e";
    ctx.beginPath();
    ctx.roundRect(60, 60, 136, 136, 22);
    ctx.fill();
  });
}

const rotation = new Quaternion();
const localUp = new Vector3();
const inverse = new Quaternion();
function floorHeight(q: Quaternion) {
  // The die is a 0.72-unit cube rounded by 0.14 on every edge.
  localUp.copy(up).applyQuaternion(inverse.copy(q).invert());
  return .14 + .36 * (Math.abs(localUp.x) + Math.abs(localUp.y) + Math.abs(localUp.z));
}

export async function createDiceScene(
  inline: HTMLElement, signal: AbortSignal, onContextLost: () => void,
): Promise<DiceScene> {
  const res = await fetch("/assets/island/glb/harbor_die.glb", { signal });
  if (!res.ok) throw new Error("Dice model unavailable");
  const die = await new GLTFLoader().parseAsync(await res.arrayBuffer(), "");
  signal.throwIfAborted();
  const renderer = new WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
  const canvas = renderer.domElement;
  canvas.className = "island-dice__canvas";
  canvas.setAttribute("aria-hidden", "true");
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.setClearColor(0, 0);
  const scene = new Scene();
  scene.environment = studio();
  scene.environmentIntensity = .78;
  const camera = new OrthographicCamera(-1, 1, 1, -1, .05, 22);
  const key = new DirectionalLight(0xffe6c8, 2.05);
  key.position.set(-4, 7, -3);
  const rim = new DirectionalLight(0xaddfff, 1.45);
  rim.position.set(3, 2, -4);
  scene.add(key, rim, new HemisphereLight(0xfff9e9, 0x416c7a, 1.15));

  const ground = new PlaneGeometry(1.88, 1.88);
  const contactMap = shadowMap(7);
  const castMap = shadowMap(20);
  function shadow(map: CanvasTexture) {
    const plane = new Mesh(ground, new MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    plane.rotation.x = -Math.PI / 2;
    return plane;
  }
  const dice = [die.scene, die.scene.clone(true)].map((body, index) => {
    body.traverse(object => {
      if (!(object instanceof Mesh) || !(object.material instanceof MeshStandardMaterial)) return;
      if (index === 1) {
        object.material = object.material.clone();
        if (object.material.name === "porcelain") {
          object.material.color.setRGB(.007, .075, .117);
          object.material.metalness = .16;
          object.material.roughness = .24;
        }
        if (object.material.name === "enamel") object.material.color.setRGB(.99, .85, .60);
      }
      object.material.side = FrontSide;
    });
    const root = new Group();
    const contact = shadow(contactMap);
    const cast = shadow(castMap);
    root.add(body, cast, contact);
    scene.add(root);
    return { root, body, contact, cast, side: index ? 1 : -1 };
  });

  let visible = false;
  let disposed = false;
  let full = false;
  let faces: DiceFaces = [1, 1];
  let motion: DiceMotion | null = null;
  const sparks = diceParticles();
  scene.add(sparks.points);
  let lastSpark = 0;

  function render(now: number) {
    if (disposed || !visible) return;
    const live = full ? motion : null;
    const shed = live && now - lastSpark > 54;
    if (shed) lastSpark = now;
    for (const [i, { side, root, body, contact, cast }] of dice.entries()) {
      const state = live?.dice[i];
      const height = state?.p.y ?? 0;
      if (state) {
        root.position.set(state.p.x, 0, state.p.z);
        body.quaternion.copy(state.q);
        if (shed && height > .22 && state.v.lengthSq() > 2) sparks.emit(now, root.position, height + .38, 2, !i);
        if (state.impact) sparks.emit(now, root.position, height + .05, Math.ceil(22 * state.impact), !i);
      } else {
        root.position.set(side * .73, 0, 0);
        body.quaternion.setFromUnitVectors(faceNormals[faces[i] - 1], up)
          .premultiply(rotation.setFromAxisAngle(up, side * .18));
      }
      body.position.y = floorHeight(body.quaternion) + height;
      contact.rotation.z = cast.rotation.z = state ? body.rotation.y : side * .18;
      contact.material.opacity = .86 * Math.exp(-height * 6);
      cast.material.opacity = .62 / (1 + height * 1.5);
      cast.scale.setScalar(1.14 + height * .52);
      cast.position.set(.105 + height * .18, .001, .15 + height * .27);
    }
    if (live) sparks.advance(now, canvas.height / (camera.top - camera.bottom));
    renderer.render(scene, camera);
  }

  function draw(current: DiceMotion, now: number) {
    motion = current;
    if (camera.top !== current.halfHeight) resize();
    else render(now);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    visible = width > 0 && height > 0;
    if (!visible || disposed) return;
    const aspect = width / height;
    const halfHeight = full && motion ? motion.halfHeight : Math.max(.85, 1.56 / aspect);
    const aim = full ? .78 : .5;
    camera.position.set(0, 8, full ? 2.85 : 3.7);
    camera.lookAt(0, aim, 0);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
    camera.updateProjectionMatrix();
    const ratio = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2_000_000 / (width * height)));
    const pixelsX = Math.round(width * ratio);
    const pixelsY = Math.round(height * ratio);
    if (pixelsX !== canvas.width || pixelsY !== canvas.height) renderer.setSize(pixelsX, pixelsY, false);
    render(performance.now());
  }
  const observer = new ResizeObserver(resize);
  function present(stage: HTMLElement | null) {
    const host = stage ?? inline;
    if (canvas.parentElement === host) return;
    full = !!stage;
    observer.disconnect();
    host.appendChild(canvas);
    observer.observe(host);
    resize();
  }
  function settle(next: DiceFaces) {
    motion = null;
    faces = next;
    sparks.clear();
    render(performance.now());
  }
  function lost(event: Event) {
    event.preventDefault();
    onContextLost();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    observer.disconnect();
    canvas.removeEventListener("webglcontextlost", lost);
    canvas.remove();
    signal.removeEventListener("abort", dispose);
    scene.traverse(object => {
      if (object instanceof Mesh) {
        object.geometry.dispose();
        object.material.dispose();
      }
    });
    sparks.dispose();
    scene.environment?.dispose();
    contactMap.dispose();
    castMap.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
  canvas.addEventListener("webglcontextlost", lost);
  signal.addEventListener("abort", dispose, { once: true });
  // The phone tray usually starts closed. Prepare materials before the first quick roll.
  if (!inline.clientWidth) {
    renderer.setSize(8, 8, false);
    visible = true;
    render(performance.now());
  }
  present(null);
  return { present, settle, draw, dispose };
}
