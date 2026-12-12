import {
  CanvasTexture, DirectionalLight, EquirectangularReflectionMapping, Euler, FrontSide, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, OrthographicCamera, PlaneGeometry,
  Quaternion, Scene, SRGBColorSpace, Vector3, WebGLRenderer,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DICE_ROLL_MS, FINAL_TAP_MS, FIRST_LANDING_MS, SECOND_LANDING_MS, SHAKE_MS } from "./IslandDiceTiming";

export type DiceFaces = [number, number];
export interface DiceScene {
  present: (stage: HTMLElement | null) => void;
  settle: (faces: DiceFaces) => void;
  play: (faces: DiceFaces, start: number) => void;
  lift: (amount: number, x: number, y: number) => void;
  dispose: () => void;
}

const up = new Vector3(0, 1, 0);
// Harbor die is exported Y-up. Select the server's face before applying world-space tumble.
const faceUp = [
  up, new Vector3(1, 0, 0), new Vector3(0, 0, 1),
  new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, -1, 0),
].map(normal => new Quaternion().setFromUnitVectors(normal, up));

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

const rotation = new Euler();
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

  let frame = 0;
  let visible = false;
  let disposed = false;
  let full = false;
  let portrait = false;
  let faces: DiceFaces = [1, 1];
  let startTime: number | null = null;
  let dragX = 0, dragY = 0, liftAmount = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    startTime = null;
  };

  function render(now: number) {
    if (disposed || !visible) return;
    const ms = startTime === null ? DICE_ROLL_MS : Math.min(DICE_ROLL_MS, Math.max(0, now - startTime));
    const shake = Math.max(0, 1 - ms / SHAKE_MS);
    const swing = Math.sin(ms * .045) * Math.sqrt(shake);
    const rattle = Math.sin(ms * .067) * Math.sqrt(shake);
    const impact = (at: number) => ms < at ? 0 : Math.exp((at - ms) / 58) * Math.sin((ms - at) * .11);
    const jolt = impact(FIRST_LANDING_MS) + impact(SECOND_LANDING_MS) + .45 * impact(FINAL_TAP_MS);
    const cameraX = swing * .13 + jolt * .065;
    const cameraZ = rattle * .08 + jolt * .095;
    camera.position.set(cameraX, 8, 3.7 + cameraZ);
    camera.lookAt(cameraX, .5, cameraZ);
    camera.rotateZ(swing * .065 + .019 * jolt);
    camera.zoom = 1 + .07 * shake + .025 * jolt;
    camera.updateProjectionMatrix();

    for (const [i, { side, root, body, contact, cast }] of dice.entries()) {
      const first = i === 0 ? FIRST_LANDING_MS : SECOND_LANDING_MS;
      const release = SHAKE_MS - 60 + i * 35;
      const flight = Math.max(0, Math.min(1, (ms - release) / (first - release)));
      const rebound = Math.max(0, Math.min(1, (ms - first) / (FINAL_TAP_MS - first)));
      const rocking = Math.max(0, (DICE_ROLL_MS - Math.max(ms, FINAL_TAP_MS)) / (DICE_ROLL_MS - FINAL_TAP_MS));
      const hop = 4 * flight * (1 - flight);
      const bounce = 4 * rebound * (1 - rebound);
      const height = (.26 + .13 * rattle * side) * (1 - flight) + .91 * hop + .23 * bounce + liftAmount * .18;
      const yaw = side * (full ? .245 : .18);
      const spin = Math.max(0, 1 - ms / first);
      const roll = side * (Math.PI * (4.3 + i * .6) * spin + .82 * swing);
      const wobble = side * (.52 * bounce - .15 * Math.sin(rocking * Math.PI));
      rotation.set(roll + wobble + dragY * .48, yaw + side * spin * 7 + dragX * .36,
        spin * (i ? 9 : -11) + rattle * .72 - wobble * .56, "YXZ");
      body.quaternion.setFromEuler(rotation).multiply(faceUp[faces[i] - 1]);
      body.position.y = floorHeight(body.quaternion) + height;
      const spread = (1 - rebound) * .1 + hop * .08;
      const dx = portrait ? .28 : .73;
      const dz = portrait ? .78 : full ? .18 : 0;
      root.position.x = side * (dx + (portrait ? .05 : spread)) + swing * .27 + dragX * .2;
      root.position.z = side * (dz + (portrait ? spread : 0)) + rattle * .24 + dragY * .18 + .27 * hop;
      contact.rotation.z = cast.rotation.z = yaw + roll * .32;
      contact.material.opacity = .86 * Math.exp(-height * 6);
      cast.material.opacity = .62 / (1 + height * 1.5);
      cast.scale.setScalar(1.14 + height * .52);
      cast.position.set(.105 + height * .18, .001, .15 + height * .27);
    }
    renderer.render(scene, camera);
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    visible = width > 0 && height > 0;
    if (!visible || disposed) return;
    const aspect = width / height;
    portrait = full && aspect < .82;
    const halfHeight = !full ? Math.max(.85, 1.56 / aspect)
      : portrait ? Math.max(2.05, 1.09 / aspect) : Math.max(1.39, 1.68 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight;
    camera.bottom = -halfHeight;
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
  function lift(amount: number, x: number, y: number) {
    dragX = x;
    dragY = y;
    liftAmount = amount;
    render(performance.now());
  }
  function settle(next: DiceFaces) {
    stop();
    faces = next;
    lift(0, 0, 0);
  }
  function play(next: DiceFaces, start: number) {
    stop();
    faces = next;
    startTime = start;
    dragX = dragY = liftAmount = 0;
    function update(now: number) {
      if (disposed) return;
      render(now);
      if (now - start < DICE_ROLL_MS && !document.hidden) frame = requestAnimationFrame(update);
    }
    update(performance.now());
  }
  function lost(event: Event) {
    event.preventDefault();
    stop();
    onContextLost();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    stop();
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
  return { present, settle, play, lift, dispose };
}
