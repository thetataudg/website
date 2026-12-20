// The land around the spawn base, out to a kilometre. Blocks get coarser with
// distance, which is the same trick the server's Distant Horizons mod uses.
import * as THREE from "three";
import { FOREST_BIOME } from "./biome";
import { hash, noise } from "./terrain";

export const PLACES = {
  home: [0, 0],
  peaks: [-330, 400],
  canyon: [420, 170],
} as const;
export type Place = keyof typeof PLACES;

/// Inside this radius the spawn scene places real blocks instead.
export const NEAR = 25;
const SEA = -15;
const EXTENT = 1024;
const smooth = (a: number, b: number, n: number) => {
  const t = Math.min(1, Math.max(0, (n - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const closeness = (x: number, z: number, [px, pz]: readonly [number, number], reach: number) =>
  1 - smooth(0, reach, Math.hypot(x - px, z - pz));

interface Ground {
  y: number;
  kind: "water" | "sand" | "grass" | "cherry" | "stone" | "snow" | "canyon";
}

export function groundAt(x: number, z: number): Ground {
  const broad = noise(x, z, 260, 41) * 0.6 + noise(x, z, 96, 42) * 0.28 + noise(x, z, 30, 43) * 0.12;
  const cold = closeness(x, z, PLACES.peaks, 330);
  const dry = closeness(x, z, PLACES.canyon, 330);
  let y = -34 + broad * 62;
  const ridge = 1 - Math.abs(noise(x, z, 120, 44) * 2 - 1);
  y += smooth(0.2, 1, cold) * (50 + ridge * 100 + noise(x, z, 34, 45) * 26);
  const mesa = Math.round((noise(x, z, 88, 46) * 92) / 17) * 17;
  y += (mesa + 12 - y) * smooth(0.28, 0.55, dry);

  const r = Math.hypot(x, z);
  const rim = r < 15 ? 0 : -(r - 15) * 0.16 + (noise(x, z, 7, 47) - 0.5) * 2.4 * smooth(15, 21, r);
  const blend = smooth(22, 120, r);
  y = Math.round(y * blend + rim * (1 - blend));
  if (y <= SEA) return { y: SEA, kind: "water" };

  const patch = noise(x, z, 110, 48);
  const rough = noise(x, z, 9, 49) * 10;
  const kind = dry > 0.36 ? "canyon"
    : y + rough > 72 ? "snow"
    : y + rough > 46 ? "stone"
    : y < SEA + 3 ? "sand"
    : patch > 0.63 ? "cherry"
    : "grass";
  return { y, kind };
}

const VERTEX = `
  attribute vec3 color; attribute float shade; attribute float strata;
  varying vec3 vColor; varying vec3 vAt; varying float vShade; varying float vStrata; varying float vAway;
  void main() {
    vColor = color; vAt = position; vShade = shade; vStrata = strata;
    vec4 view = modelViewMatrix * vec4(position, 1.0);
    vAway = length(view.xyz);
    gl_Position = projectionMatrix * view;
  }`;
const FRAGMENT = `
  uniform vec3 sky; uniform vec3 haze; uniform float reach;
  varying vec3 vColor; varying vec3 vAt; varying float vShade; varying float vStrata; varying float vAway;
  float speckle(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  void main() {
    vec3 color = vColor;
    if (vStrata > 0.5) {
      float band = speckle(vec3(floor(vAt.y / 3.0 + 0.01), 4.0, 9.0));
      color = band > 0.8 ? vec3(0.62, 0.44, 0.3) : band > 0.6 ? vec3(0.36, 0.1, 0.04)
        : band > 0.35 ? vec3(0.5, 0.17, 0.06) : vec3(0.58, 0.25, 0.1);
    }
    bool leafy = vStrata > 0.2 && vStrata < 0.5;
    float near = 1.0 - smoothstep(60.0, 320.0, vAway);
    color *= 1.0 + (speckle(floor(vAt * (leafy ? 3.0 : 1.0) + 0.01)) - 0.5) * (leafy ? 0.5 : 0.2) * near;
    gl_FragColor = vec4(mix(color * sky * vShade, haze, smoothstep(reach * 0.6, reach, vAway)), 1.0);
    #include <colorspace_fragment>
  }`;

const srgb = (hex: number) => new THREE.Color(hex);
const COLORS = {
  water: new THREE.Color().fromArray(FOREST_BIOME.water),
  sand: srgb(0xd9cd96),
  stone: srgb(0x8d8a86),
  snow: srgb(0xf4f8fb),
  canyon: srgb(0xc9763b),
  soil: srgb(0x7a5a3d),
};
const CHERRY = [srgb(0xeeb0ca), srgb(0xe59cbc)];
const SPRUCE = [srgb(0x2f5235), srgb(0x3a6140)];
const TRUNK = srgb(0x4a3426);

export function buildHorizon(
  grass: THREE.Color,
  uniforms: Record<"sky" | "haze" | "reach", { value: any }>
) {
  const position: number[] = [];
  const color: number[] = [];
  const shade: number[] = [];
  const strata: number[] = [];
  const index: number[] = [];
  const quad = (points: number[][], tone: THREE.Color, light: number, banded = 0) => {
    const start = position.length / 3;
    for (const point of points) {
      position.push(...point);
      color.push(tone.r, tone.g, tone.b);
      shade.push(light);
      strata.push(banded);
    }
    index.push(start, start + 1, start + 2, start, start + 2, start + 3);
  };
  const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, top: THREE.Color, side: THREE.Color, banded = 0) => {
    // Strata show on cliffs, not on flat tops; leaves are speckled all over.
    quad([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], top, 1, banded < 1 ? banded : 0);
    quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], side, 0.85, banded);
    quad([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], side, 0.85, banded);
    quad([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], side, 0.7, banded);
    quad([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], side, 0.7, banded);
  };

  const LEAFY = 0.3;
  const tint = new THREE.Color();
  const spots = Object.values(PLACES);
  const cell = (x: number, z: number, size: number) => {
    const mx = x + size / 2;
    const mz = z + size / 2;
    const away = Math.min(...spots.map(([px, pz]) => Math.hypot(mx - px, mz - pz)));
    if (size > 2 && away < size * 13) {
      const half = size / 2;
      for (const dx of [0, half]) for (const dz of [0, half]) cell(x + dx, z + dz, half);
      return;
    }
    if (Math.hypot(mx, mz) < NEAR) return;
    const ground = groundAt(mx, mz);
    const top = ground.y + 1;
    const jitter = 0.94 + hash(mx, mz, 5) * 0.12;
    const base = ground.kind === "grass" || ground.kind === "cherry" ? grass : COLORS[ground.kind];
    tint.copy(base).multiplyScalar(ground.kind === "water" ? 1 : jitter);
    const banded = ground.kind === "canyon" ? 1 : 0;
    const side = ground.kind === "snow" || ground.kind === "stone" ? COLORS.stone : ground.kind === "sand" ? COLORS.sand : COLORS.soil;
    // Cliffs reach down past the lowest neighbour, so there is no gap to see through.
    const steep = banded || ground.kind === "snow" || ground.kind === "stone" ? 60 : 8;
    box(x, top - Math.max(steep, size * 2.2), z, x + size, top, z + size, tint, side, banded);

    const wooded = ground.kind === "cherry" ? 0.91 : ground.kind === "grass" ? 0.9 : 2;
    const seed = hash(mx, mz, 6);
    const each = size <= 2 ? 1 - (1 - wooded) * 0.3 : wooded;
    if (size > 16 || seed < each || Math.hypot(mx, mz) < NEAR + (mz < 0 ? 34 : 6)) return;
    const pick = Math.floor(hash(mx, mz, 7) * 2);
    const grow = 0.8 + hash(mx, mz, 8) * 0.6;
    if (ground.kind === "cherry") {
      const tone = CHERRY[pick];
      box(mx - 0.5, top, mz - 0.5, mx + 0.5, top + 5 * grow, mz + 0.5, TRUNK, TRUNK);
      box(mx - 4, top + 4 * grow, mz - 4, mx + 4, top + 7 * grow, mz + 4, tone, tone, LEAFY);
      box(mx - 2.5, top + 7 * grow, mz - 2.5, mx + 2.5, top + 8.6 * grow, mz + 2.5, tone, tone, LEAFY);
    } else {
      const tone = SPRUCE[pick];
      box(mx - 0.5, top, mz - 0.5, mx + 0.5, top + 3, mz + 0.5, TRUNK, TRUNK);
      for (const [reach, y0, y1] of [[3, 2, 5], [2, 5, 8], [1, 8, 11]]) {
        box(mx - reach, top + y0 * grow, mz - reach, mx + reach, top + y1 * grow, mz + reach, tone, tone, LEAFY);
      }
    }
  };
  for (let x = -EXTENT; x < EXTENT; x += 128) for (let z = -EXTENT; z < EXTENT; z += 128) cell(x, z, 128);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute("shade", new THREE.Float32BufferAttribute(shade, 1));
  geometry.setAttribute("strata", new THREE.Float32BufferAttribute(strata, 1));
  geometry.setIndex(index);
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return mesh;
}
