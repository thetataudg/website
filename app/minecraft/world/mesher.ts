// Turns the block grid into one mesh per texture. Hidden faces are skipped and
// corners are darkened, which is what gives blocks their depth.
import * as THREE from "three";
import type { BlockDef } from "./blocks";
import { key } from "./terrain";

type Vec = [number, number, number];
interface Face {
  dir: Vec;
  shade: number;
  part: "top" | "side" | "bottom";
  corners: [number, number, number, number, number][];
}

const FACES: Face[] = [
  { dir: [-1, 0, 0], shade: 0.7, part: "side", corners: [[0, 1, 0, 0, 1], [0, 0, 0, 0, 0], [0, 1, 1, 1, 1], [0, 0, 1, 1, 0]] },
  { dir: [1, 0, 0], shade: 0.7, part: "side", corners: [[1, 1, 1, 0, 1], [1, 0, 1, 0, 0], [1, 1, 0, 1, 1], [1, 0, 0, 1, 0]] },
  { dir: [0, -1, 0], shade: 0.5, part: "bottom", corners: [[1, 0, 1, 1, 0], [0, 0, 1, 0, 0], [1, 0, 0, 1, 1], [0, 0, 0, 0, 1]] },
  { dir: [0, 1, 0], shade: 1, part: "top", corners: [[0, 1, 1, 1, 1], [1, 1, 1, 0, 1], [0, 1, 0, 1, 0], [1, 1, 0, 0, 0]] },
  { dir: [0, 0, -1], shade: 0.85, part: "side", corners: [[1, 0, 0, 0, 0], [0, 0, 0, 1, 0], [1, 1, 0, 0, 1], [0, 1, 0, 1, 1]] },
  { dir: [0, 0, 1], shade: 0.85, part: "side", corners: [[0, 0, 1, 0, 0], [1, 0, 1, 1, 0], [0, 1, 1, 0, 1], [1, 1, 1, 1, 1]] },
];
const AO = [0.45, 0.65, 0.82, 1];
const GLOW_REACH = 9;

class Buffer {
  position: number[] = [];
  uv: number[] = [];
  tint: number[] = [];
  /// Face shade, daylight, and light from glowing blocks.
  light: number[] = [];
  index: number[] = [];

  vertex(p: Vec, u: number, v: number, tint: Vec, light: Vec) {
    this.position.push(...p);
    this.uv.push(u, v);
    this.tint.push(...tint);
    this.light.push(...light);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.position, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    geometry.setAttribute("tint", new THREE.Float32BufferAttribute(this.tint, 3));
    geometry.setAttribute("light", new THREE.Float32BufferAttribute(this.light, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

const WHITE: Vec = [1, 1, 1];

/// Which way the texture runs across each side of a box.
function boxUv(face: Face, [x, y, z]: Vec, [cx, cy, cz]: Vec, rect?: number[]): [number, number] {
  const [dx, dy, dz] = face.dir;
  const along = (a: number, c: number) => (dx > 0 ? 1 - c : dx < 0 ? c : dz < 0 ? 1 - a : a);
  const across = (b: number, c: number) => (dy ? 1 - c : b);
  if (!rect) return [along(x, z), across(y, z)];
  const [u0, v0, u1, v1] = rect;
  return [(u0 + (u1 - u0) * along(cx, cz)) / 16, 1 - (v1 + (v0 - v1) * across(cy, cz)) / 16];
}

export function meshGrid<Id extends string>(
  grid: Map<string, Id>,
  block: (id: Id) => BlockDef
): Map<string, THREE.BufferGeometry> {
  const buffers = new Map<string, Buffer>();
  const roof = new Map<string, number>();
  const glows: Vec[] = [];
  const cells: [number, number, number, Id][] = [];

  for (const [at, id] of grid) {
    const [x, y, z] = at.split(",").map(Number);
    cells.push([x, y, z, id]);
    const def = block(id);
    if (def.glow) glows.push([x, y, z]);
    if (!def.plant && !def.liquid) {
      const column = `${x},${z}`;
      roof.set(column, Math.max(roof.get(column) ?? -Infinity, y));
    }
  }

  const solid = (x: number, y: number, z: number) => {
    const id = grid.get(key(x, y, z));
    return !!id && !block(id).clear;
  };
  const daylight = (x: number, y: number, z: number) =>
    y > (roof.get(`${x},${z}`) ?? -Infinity) ? 1 : 0.72;
  const glowAt = (x: number, y: number, z: number) => {
    let best = 0;
    for (const [gx, gy, gz] of glows) {
      const distance = Math.abs(gx - x) + Math.abs(gy - y) + Math.abs(gz - z);
      if (distance < GLOW_REACH) best = Math.max(best, 1 - distance / GLOW_REACH);
    }
    return best;
  };
  const bufferFor = (texture: string) => {
    let buffer = buffers.get(texture);
    if (!buffer) buffers.set(texture, (buffer = new Buffer()));
    return buffer;
  };

  for (const [x, y, z, id] of cells) {
    const def = block(id);

    for (const part of def.boxes ?? []) {
      const [x0, y0, z0, x1, y1, z1] = part.box.map((n) => n / 16);
      const buffer = bufferFor(part.texture);
      const sky = daylight(x, y, z);
      const glow = def.glow ? 1 : glowAt(x, y, z);
      for (const face of FACES) {
        const start = buffer.position.length / 3;
        for (const [cx, cy, cz] of face.corners) {
          const at: Vec = [cx ? x1 : x0, cy ? y1 : y0, cz ? z1 : z0];
          const [u, v] = boxUv(face, at, [cx, cy, cz], face.dir[1] ? part.uv?.end : part.uv?.side);
          buffer.vertex([x + at[0], y + at[1], z + at[2]], u, v, WHITE, [face.shade, sky, glow]);
        }
        buffer.index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
      }
    }
    if (def.boxes && !def.cross) continue;

    if (def.plant || def.cross) {
      const buffer = bufferFor(def.cross ?? def.side);
      const base = y + (def.rise ?? 0) / 16;
      const light: Vec = [1, daylight(x, y, z), def.glow ? 1 : glowAt(x, y, z)];
      for (const [ax, az, bx, bz] of [[0.1, 0.1, 0.9, 0.9], [0.1, 0.9, 0.9, 0.1]]) {
        const start = buffer.position.length / 3;
        buffer.vertex([x + ax, base, z + az], 0, 0, def.tint ?? WHITE, light);
        buffer.vertex([x + bx, base, z + bz], 1, 0, def.tint ?? WHITE, light);
        buffer.vertex([x + ax, base + 1, z + az], 0, 1, def.tint ?? WHITE, light);
        buffer.vertex([x + bx, base + 1, z + bz], 1, 1, def.tint ?? WHITE, light);
        buffer.index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
      }
      continue;
    }

    for (const face of FACES) {
      const [nx, ny, nz] = [x + face.dir[0], y + face.dir[1], z + face.dir[2]];
      if (solid(nx, ny, nz)) continue;
      // Panes of glass and runs of water read as one piece.
      if (!def.side.endsWith("_leaves") && def.clear && grid.get(key(nx, ny, nz)) === id) continue;

      const cut = def.ends && face.dir["xyz".indexOf(def.ends[1])] !== 0;
      const buffer = bufferFor(cut ? def.ends![0] : def[face.part]);
      const tint = def.tint && (!def.tintTop || face.part === "top") ? def.tint : WHITE;
      const sky = daylight(nx, ny, nz);
      const glow = def.glow ? 1 : glowAt(nx, ny, nz);
      const axis = face.dir.findIndex((d) => d !== 0);
      const [t1, t2] = [0, 1, 2].filter((i) => i !== axis);
      const surface = def.liquid && !grid.has(key(x, y + 1, z)) ? 0.86 : 1;

      const vertices = face.corners.map(([cx, cy, cz, u, v]) => {
        const corner = [cx, cy, cz];
        const a: Vec = [nx, ny, nz];
        const b: Vec = [nx, ny, nz];
        const c: Vec = [nx, ny, nz];
        a[t1] += corner[t1] * 2 - 1;
        b[t2] += corner[t2] * 2 - 1;
        c[t1] += corner[t1] * 2 - 1;
        c[t2] += corner[t2] * 2 - 1;
        const [sa, sb, sc] = [a, b, c].map((p) => Number(solid(...p)));
        const ao = sa && sb ? 0 : 3 - sa - sb - sc;
        const shade = def.glow ? 1 : face.shade * AO[ao];
        return {
          position: [x + cx, y + cy * surface, z + cz] as Vec,
          uv: [u, v] as [number, number],
          light: [shade, sky, glow] as Vec,
          ao,
        };
      });
      const emit = (target: Buffer, color: Vec, offset = 0) => {
        const start = target.position.length / 3;
        for (const vertex of vertices) {
          const position = vertex.position.map((value, axis) => value + face.dir[axis] * offset) as Vec;
          target.vertex(position, vertex.uv[0], vertex.uv[1], color, vertex.light);
        }
        // Split along the brighter diagonal, or the shading creases.
        if (vertices[0].ao + vertices[3].ao > vertices[1].ao + vertices[2].ao) {
          target.index.push(start, start + 1, start + 3, start, start + 3, start + 2);
        } else {
          target.index.push(start, start + 1, start + 2, start + 2, start + 1, start + 3);
        }
      };

      emit(buffer, tint);
      if (face.part === "side" && def.sideOverlay && def.tint) {
        emit(bufferFor(def.sideOverlay), def.tint, 0.001);
      }
    }
  }

  return new Map([...buffers].map(([texture, buffer]) => [texture, buffer.geometry()]));
}
