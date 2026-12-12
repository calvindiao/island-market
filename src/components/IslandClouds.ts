import type { IslandBoardScene } from "./IslandBoard3DScene";

// The same projections serve every map, zoom and device orientation.
let cache: Blob[] | undefined;

export function addClouds(host: HTMLElement, board: IslandBoardScene, signal: AbortSignal) {
  const images: HTMLImageElement[] = [];
  const durations = [22, 29, 26, 37];

  function resize() {
    if (!images.length) return;
    const view = board.fullView;
    const { width, height, scale } = view;
    const sea = Math.min(width, height);
    // Taller phone layouts leave a band of open water above and below the map.
    const positions = height > width * 1.2
      ? [[.18, .107, .43], [.932, .163, .245], [.81, .90, .4], [.13, .84, .27]]
      : [[.11, .102, .37], [.942, .135, .29], [.942, .895, .33], [.093, .856, .28]];
    const exclusion = board.coastline.map(point => ({
      ...view.project(point), xMargin: scale * .34, yMargin: scale * .52,
    }));
    for (const port of board.ports) {
      exclusion.push({ ...view.project(port), xMargin: Math.max(22, scale * .48), yMargin: Math.max(14, scale * .33) });
    }
    images.forEach((image, index) => {
      const [left, top, span] = positions[index];
      const x = left * width, y = top * height;
      let size = sea * span;
      // Reserve the entire swept area including its shadow, also at the
      // extreme positions of the drift. Never paint over a building or port.
      for (const point of exclusion) {
        const dx = (Math.abs(point.x - x) - point.xMargin) / .61;
        const dy = (Math.abs(point.y - y) - point.yMargin) / .28;
        size = Math.min(size, Math.max(dx, dy));
      }
      image.hidden = size < 36;
      image.style.width = Math.max(0, size) + "px";
      image.style.left = x - size / 2 + "px";
      image.style.top = y - size / 4 + "px";
    });
  }

  function display(blobs: Blob[]) {
    for (const [index, duration] of durations.entries()) {
      const image = new Image();
      image.className = "island-board3d__cloud";
      image.alt = "";
      image.draggable = false;
      image.src = URL.createObjectURL(blobs[index]);
      image.style.animationDuration = duration + "s";
      image.style.animationDelay = -8 * (index + 1) + "s";
      images.push(image);
    }
    resize();
    host.append(...images);
  }

  let worker: Worker | undefined;
  signal.addEventListener("abort", () => {
    worker?.terminate();
    images.forEach(image => {
      image.remove();
      URL.revokeObjectURL(image.src);
    });
  }, { once: true });
  if (cache) display(cache);
  else if (typeof OffscreenCanvas !== "undefined" && typeof Worker !== "undefined") {
    try {
      worker = new Worker(new URL("./IslandClouds.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Blob[] | null>) => {
        worker?.terminate();
        if (!data || signal.aborted) return;
        cache = data;
        display(data);
      };
      worker.onerror = () => worker?.terminate();
    } catch { /* Worker support is optional for the board. */ }
  }
  return resize;
}
