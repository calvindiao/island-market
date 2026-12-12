// The table camera has a fixed pitch. Integrate four small cloud volumes in
// camera space once, off the UI thread. Each step marches two voxels farther
// from the viewer. Only sunlight and accumulated RGBA need to survive a step.
const width = 224;
const height = 112;
const area = width * height;
const random = new Float32Array(32 ** 3);
let seed = 74012;
for (let i = 0; i < random.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  random[i] = seed / 4294967296 - .5;
}

function noise(x: number, y: number, z: number) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  x -= ix;
  y -= iy;
  z -= iz;
  x *= x * (3 - 2 * x);
  y *= y * (3 - 2 * y);
  z *= z * (3 - 2 * z);
  const a = ix & 31, b = (ix + 1) & 31;
  const c = (iy & 31) << 5, d = ((iy + 1) & 31) << 5;
  const e = (iz & 31) << 10, f = ((iz + 1) & 31) << 10;
  return (1 - z) * ((1 - y) * (random[a+c+e] * (1 - x) + random[b+c+e] * x)
    + y * (random[a+d+e] * (1 - x) + random[b+d+e] * x))
    + z * ((1 - y) * (random[a+c+f] * (1 - x) + random[b+c+f] * x)
    + y * (random[a+d+f] * (1 - x) + random[b+d+f] * x));
}

// Camera-space condensation centers (x, y, depth, horizontal, vertical and
// depth radii). The flatter lower layers catch light reflected by the sea.
const banks = [
  [[87,42,43,37,32,31], [131,47,40,33,26,19], [50,51,39,25,20,24],
   [97,59,18,26,16,12], [135,56,22,27,13,15], [156,54,33,23,13,12],
   [28,62,31,15,8,10], [181,63,38,16,5,7], [155,69,29,13,3,3]],
  [[52,51,47,35,15,18], [102,41,44,41,25,28], [133,38,36,29,26,26],
   [66,54,29,29,16,17], [145,55,25,33,17,17], [176,58,37,18,8,13]],
  [[36,57,36,17,9,15], [75,42,32,26,25,20], [108,51,29,31,20,23],
   [132,42,51,33,29,22], [64,59,19,25,12,13], [157,57,33,28,13,19]],
  [[52,50,44,36,11,10], [87,48,46,38,19,22], [116,51,48,21,14,14],
   [105,60,28,34,8,10], [145,58,32,16,6,6], [180,56,39,14,6,8]],
];

async function integrate(lobes: number[][], variant: number) {
  const pixels = new Float32Array(area * 4);
  const density = new Float32Array(area);
  let sun = new Float32Array(area).fill(1);
  let next = new Float32Array(area).fill(1);

  for (let depth = 0; depth < 80; depth += 2) {
    density.fill(0);
    for (const [cx, cy, cz, rx, ry, rz] of lobes) {
      const radius = 1.35 - ((depth - cz) / rz) ** 2;
      if (radius <= 0) continue;
      for (let y = Math.max(1, Math.floor(cy - 1.2 * ry)); y < height && y <= cy + 1.2 * ry; y++) {
        const cross = radius - ((y - cy) / ry) ** 2;
        if (cross <= 0) continue;
        for (let x = Math.max(2, Math.floor(cx - 1.2 * rx)); x < width && x <= cx + 1.2 * rx; x++) {
          const i = y * width + x;
          density[i] = Math.max(density[i], cross - ((x - cx) / rx) ** 2);
        }
      }
    }

    // The board sun projects towards upper left. Advance transmittance along
    // its ray by bilinear sampling of the previous slice (soft self-shadow).
    for (let i = width + 2; i < area; i++) {
      if (i % width < 2) continue; // fresh sunlight at the left boundary
      const light = .5 * (.66 * sun[i - 1] + .34 * sun[i - 2])
        + .5 * (.66 * sun[i - width - 1] + .34 * sun[i - width - 2]);
      next[i] = light;
      if (!density[i]) continue;
      const x = i % width, y = Math.floor(i / width);
      const u = x / 19 + 7 * variant, v = y / 19, w = depth / 19;
      const turbulence = noise(u, v, w) + .55 * noise(w * 2.2, u * 2.2, v * 2.2)
        + .31 * noise(v * 4.5, w * 4.5, u * 4.5) + .17 * noise(u * 9, v * 9, w * 9);
      const water = density[i] - .53 + .83 * turbulence;
      if (water <= 0) continue;
      const transmission = Math.exp(-water * .45);
      next[i] *= transmission * transmission;
      const j = 4 * i;
      const weight = (1 - pixels[j + 3]) * (1 - transmission);
      const sky = Math.max(0, 1.16 - y / 62);
      pixels[j] += weight * (94 + 120 * sky + 151 * light);
      pixels[j + 1] += weight * (146 + 83 * sky + 96 * light);
      pixels[j + 2] += weight * (180 + 53 * sky + 62 * light);
      pixels[j + 3] += weight;
    }
    [sun, next] = [next, sun];
  }

  // Keep the PNG bake on the CPU. Moving these tiny buffers through the GPU
  // would compete with the first WebGL draw and incur a readback per cloud.
  const volume = new OffscreenCanvas(width, height);
  const context = volume.getContext("2d", { willReadFrequently: true })!;
  const image = context.createImageData(width, height);
  for (let i = 0; i < pixels.length; i += 4) {
    const alpha = pixels[i + 3];
    if (!alpha) continue;
    for (let c = 0; c < 3; c++) image.data[i + c] = pixels[i + c] / alpha;
    image.data[i + 3] = 255 * alpha;
  }
  context.putImageData(image, 0, 0);
  // Bake a broad penumbra onto the sea below, away from the key light.
  const result = new OffscreenCanvas(width, height);
  const output = result.getContext("2d", { willReadFrequently: true })!;
  output.shadowColor = "rgba(1,28,58,.43)";
  output.shadowOffsetX = 19;
  output.shadowOffsetY = 25;
  output.shadowBlur = 10;
  output.drawImage(volume, 0, 0);
  return result.convertToBlob();
}

void Promise.all(banks.map(integrate)).then(blobs => postMessage(blobs), () => postMessage(null));
