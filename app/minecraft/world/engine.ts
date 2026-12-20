// The island itself: camera, mining, building, TNT, night and day.
// Plain three.js with no React in it; WorldCanvas.tsx owns its lifetime.
import * as THREE from "three";
import { BLOCKS, block, type BlockId, type Tool } from "./blocks";
import { loadMaterials, WATER_FRAMES } from "./materials";
import { meshGrid } from "./mesher";
import { buildIsland, hash, key, type Grid } from "./terrain";

export type WorldEvent =
  | { type: "break"; block: BlockId }
  | { type: "place"; block: BlockId }
  | { type: "explode" };

export interface World {
  setTool(tool: Tool): void;
  setNight(night: boolean): void;
  setRunning(running: boolean): void;
  reset(): void;
  dispose(): void;
}

interface Options {
  still: boolean;
  onEvent(event: WorldEvent): void;
  onReady(): void;
}

const DAY = new THREE.Color(1, 1, 1);
const NIGHT = new THREE.Color(0.2, 0.25, 0.46);
const FUSE_MS = 1400;
const BLAST = 3.1;
const PARTICLES = 420;
/// Further than this between press and release is a drag, not a click.
const CLICK_SLOP = 7;

interface Particle {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  size: number;
}

function findWaterSources(grid: Grid): Set<string> {
  return new Set(
    [...grid].flatMap(([at, id]) => {
      const y = Number(at.split(",")[1]);
      return id === "water" && y === 0 ? [at] : [];
    })
  );
}

export function createWorld(canvas: HTMLCanvasElement, options: Options): World {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 400);
  const island = new THREE.Group();
  scene.add(island);

  // Textures and one material per texture.
  const sky = { value: DAY.clone() };
  const names = new Set(
    Object.values(BLOCKS).flatMap((b) => [b.top, b.side, b.bottom, b.sideOverlay].filter(Boolean) as string[])
  );
  const { materials, averages, loaded, dispose: disposeMaterials } = loadMaterials(names, { sky });
  let disposed = false;
  let failed = false;

  // The grid, and the meshes drawn from it.
  let grid: Grid = buildIsland();
  let waterSources = findWaterSources(grid);
  let meshes: THREE.Mesh[] = [];
  function rebuild() {
    for (const mesh of meshes) {
      island.remove(mesh);
      mesh.geometry.dispose();
    }
    meshes = [...meshGrid(grid, block)].map(([texture, geometry]) => {
      const mesh = new THREE.Mesh(geometry, materials.get(texture));
      if (texture === "water_still") mesh.renderOrder = 1;
      island.add(mesh);
      return mesh;
    });
  }

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)),
    new THREE.LineBasicMaterial({ color: 0x000000 })
  );
  outline.visible = false;
  island.add(outline);

  // Debris.
  const debris = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial(),
    PARTICLES
  );
  debris.frustumCulled = false;
  const particles: Particle[] = Array.from({ length: PARTICLES }, (_, i) => {
    debris.setColorAt(i, DAY);
    return { position: new THREE.Vector3(), velocity: new THREE.Vector3(), life: 0, size: 0 };
  });
  let nextParticle = 0;
  island.add(debris);
  const scratch = new THREE.Object3D();
  const scratchColor = new THREE.Color();

  function burst(x: number, y: number, z: number, id: BlockId, count: number, force: number) {
    const def = block(id);
    const color = averages.get(def.side) ?? DAY;
    for (let i = 0; i < count; i++) {
      const slot = nextParticle++ % PARTICLES;
      const p = particles[slot];
      p.position.set(x + Math.random(), y + Math.random(), z + Math.random());
      p.velocity
        .set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5)
        .multiplyScalar(force);
      p.life = 0.5 + Math.random() * 0.6;
      p.size = 0.1 + Math.random() * 0.14;
      scratchColor.copy(color);
      if (def.tint && !def.tintTop) scratchColor.multiply(new THREE.Color(...def.tint));
      debris.setColorAt(slot, scratchColor.multiplyScalar(0.7 + Math.random() * 0.5));
    }
    if (debris.instanceColor) debris.instanceColor.needsUpdate = true;
  }

  // Clouds and stars.
  const cloudMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.85,
  });
  const clouds = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cloudMaterial, 40);
  clouds.frustumCulled = false;
  const scratchSpot = new THREE.Vector3();
  const puffs = Array.from({ length: 40 }, (_, i) => {
    const group = Math.floor(i / 5);
    return {
      x: hash(group, 1) * 130 - 65 + (hash(i, 2) - 0.5) * 14,
      y: 13 + hash(group, 3) * 10 - (group % 3 === 0 ? 34 : 0) + (hash(i, 8) > 0.7 ? 1.2 : 0),
      z: -32 - hash(group, 4) * 34 + (hash(i, 5) - 0.5) * 8,
      w: 5 + hash(i, 6) * 8,
      d: 4 + hash(i, 7) * 5,
    };
  });
  scene.add(clouds);
  const starPositions = Array.from({ length: 260 }, (_, i) => [
    (hash(i, 11) - 0.5) * 260,
    (hash(i, 12) - 0.35) * 130,
    -110 - hash(i, 13) * 30,
  ]).flat();
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute(
      "position",
      new THREE.Float32BufferAttribute(starPositions, 3)
    ),
    new THREE.PointsMaterial({ color: 0xffffff, size: 0.7, transparent: true, opacity: 0 })
  );
  // Stars and clouds belong to the sky, so they follow the camera around.
  const backdrop = new THREE.Group();
  backdrop.add(stars);
  scene.add(backdrop);

  // Camera: swings gently until somebody takes hold of it.
  const target = new THREE.Vector3(0.5, 0.2, 0);
  let yaw = 0.42;
  let pitch = 0.36;
  let spinYaw = 0;
  let distance = 50;
  let intro = options.still ? 1 : 0;
  let shake = 0;
  let touched = false;
  let clock = 0;
  let nightTarget = 0;
  let night = 0;

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    const wide = width >= 900;
    distance = wide ? Math.max(57, 92 / camera.aspect) : Math.max(54, 37 / camera.aspect);
    // Leave the left (or the top, on a phone) free for the title.
    if (wide) camera.setViewOffset(width, height, -width * 0.215, height * 0.03, width, height);
    else camera.setViewOffset(width, height, 0, -height * 0.2, width, height);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function placeCamera() {
    const eased = 1 - Math.pow(1 - intro, 3);
    const swing = touched || options.still ? 0 : Math.sin(clock * 0.35) * 0.3;
    const a = yaw + swing + (1 - eased) * 1.6;
    const r = distance + (1 - eased) * 45;
    camera.position.set(
      target.x + Math.sin(a) * Math.cos(pitch) * r,
      target.y + Math.sin(pitch) * r,
      target.z + Math.cos(a) * Math.cos(pitch) * r
    );
    camera.lookAt(target);
    if (shake > 0) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
    }
    backdrop.quaternion.copy(camera.quaternion);
    island.position.y = (options.still ? 0 : Math.sin(clock * 0.8) * 0.35) - (1 - eased) * 16;
  }

  // Which block is under the pointer: walk the ray cell by cell.
  const raycaster = new THREE.Raycaster();
  function pick(clientX: number, clientY: number) {
    const box = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - box.left) / box.width) * 2 - 1,
      -((clientY - box.top) / box.height) * 2 + 1
    );
    camera.updateMatrixWorld();
    raycaster.setFromCamera(ndc, camera);
    const origin = raycaster.ray.origin.clone().sub(island.position).toArray();
    const direction = raycaster.ray.direction.toArray();
    const cell = origin.map(Math.floor);
    const step = direction.map(Math.sign);
    const delta = direction.map((d) => (d ? Math.abs(1 / d) : Infinity));
    const next = origin.map((o, i) =>
      direction[i] ? (step[i] > 0 ? cell[i] + 1 - o : o - cell[i]) * delta[i] : Infinity
    );
    let before: number[] | null = null;
    for (let i = 0; i < 400; i++) {
      const id = grid.get(key(cell[0], cell[1], cell[2]));
      if (id && !block(id).liquid) return { cell: [...cell], before, id };
      before = [...cell];
      const axis = next.indexOf(Math.min(...next));
      cell[axis] += step[axis];
      next[axis] += delta[axis];
    }
    return null;
  }

  let tool: Tool = "pickaxe";
  const fuses = new Map<string, number>();

  function explode(at: string) {
    fuses.delete(at);
    if (grid.get(at) !== "tnt") return;
    const [x, y, z] = at.split(",").map(Number);
    grid.delete(at);
    const reach = Math.ceil(BLAST);
    for (let dx = -reach; dx <= reach; dx++) {
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dz = -reach; dz <= reach; dz++) {
          const away = Math.hypot(dx, dy, dz);
          const spot = key(x + dx, y + dy, z + dz);
          const id = grid.get(spot);
          if (!id || block(id).liquid || away > BLAST - hash(dx + x, dy + y, dz + z) * 0.9) continue;
          if (id === "tnt") {
            if (!fuses.has(spot) || fuses.get(spot)! > clock + 0.2) fuses.set(spot, clock + 0.2);
            continue;
          }
          grid.delete(spot);
          burst(x + dx, y + dy, z + dz, id, 4, 15);
        }
      }
    }
    if (!options.still) shake = 1.3;
    dropPlants();
    settleWater();
    rebuild();
    options.onEvent({ type: "explode" });
  }

  /// Flowers and torches don't float.
  function dropPlants() {
    for (const [at, id] of grid) {
      if (!block(id).plant) continue;
      const [x, y, z] = at.split(",").map(Number);
      if (!grid.has(key(x, y - 1, z))) grid.delete(at);
    }
  }

  // Rebuild flowing water from its source blocks after terrain changes. Water
  // falls first, then spreads up to seven blocks across a supported surface,
  // matching the useful part of Minecraft's water behaviour for this island.
  function settleWater() {
    for (const [at, id] of grid) {
      if (id === "water" && !waterSources.has(at)) grid.delete(at);
    }

    const queue = [...waterSources].map((at) => {
      const [x, y, z] = at.split(",").map(Number);
      return { x, y, z, level: 0 };
    });
    const seen = new Map<string, number>(queue.map(({ x, y, z }) => [key(x, y, z), 0]));
    const minimumY = -16;

    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      const below = key(current.x, current.y - 1, current.z);
      if (current.y > minimumY && !grid.has(below)) {
        grid.set(below, "water");
        if (!seen.has(below)) {
          seen.set(below, current.level);
          queue.push({ ...current, y: current.y - 1 });
        }
        continue;
      }
      if (current.y <= minimumY || current.level >= 7) continue;

      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const at = key(current.x + dx, current.y, current.z + dz);
        const nextLevel = current.level + 1;
        const existing = grid.get(at);
        if (existing && existing !== "water" && !block(existing).plant) continue;
        if ((seen.get(at) ?? Infinity) <= nextLevel) continue;
        if (existing && block(existing).plant) grid.delete(at);
        grid.set(at, "water");
        seen.set(at, nextLevel);
        queue.push({ x: current.x + dx, y: current.y, z: current.z + dz, level: nextLevel });
      }
    }
  }

  settleWater();

  function act(clientX: number, clientY: number) {
    const hit = pick(clientX, clientY);
    if (!hit) return;
    const [x, y, z] = hit.cell;
    if (tool === "pickaxe") {
      grid.delete(key(x, y, z));
      burst(x, y, z, hit.id, 22, 5);
      dropPlants();
      settleWater();
      rebuild();
      options.onEvent({ type: "break", block: hit.id });
    } else {
      // Building on a flower replaces it, the way the game does.
      const spot = block(hit.id).plant ? hit.cell : hit.before;
      if (!spot) return;
      const at = key(spot[0], spot[1], spot[2]);
      grid.set(at, tool);
      if (tool === "tnt") fuses.set(at, clock + FUSE_MS / 1000);
      dropPlants();
      settleWater();
      rebuild();
      options.onEvent({ type: "place", block: tool });
    }
    hover(clientX, clientY);
  }

  function hover(clientX: number, clientY: number) {
    const hit = pick(clientX, clientY);
    outline.visible = !!hit;
    if (hit) outline.position.set(hit.cell[0] + 0.5, hit.cell[1] + 0.5, hit.cell[2] + 0.5);
    canvas.style.cursor = hit ? "pointer" : "grab";
  }

  let press: { x: number; y: number; lastX: number; lastY: number; moved: boolean } | null = null;
  const down = (event: PointerEvent) => {
    if (event.button !== 0 || intro < 1) return;
    press = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
  };
  const move = (event: PointerEvent) => {
    if (!press) {
      if (event.pointerType === "mouse" && intro >= 1) hover(event.clientX, event.clientY);
      return;
    }
    if (!press.moved) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP) return;
      press.moved = true;
      canvas.setPointerCapture(event.pointerId);
      outline.visible = false;
      canvas.style.cursor = "grabbing";
    }
    if (!touched) {
      // Carry on from wherever the idle swing had got to.
      yaw += options.still ? 0 : Math.sin(clock * 0.35) * 0.3;
      touched = true;
    }
    spinYaw = -(event.clientX - press.lastX) * 0.006;
    yaw += spinYaw;
    pitch = THREE.MathUtils.clamp(pitch + (event.clientY - press.lastY) * 0.005, -0.5, 1.25);
    press.lastX = event.clientX;
    press.lastY = event.clientY;
  };
  const up = (event: PointerEvent) => {
    if (press && !press.moved) act(event.clientX, event.clientY);
    press = null;
    if (event.pointerType !== "mouse") outline.visible = false;
  };
  const cancel = () => {
    press = null;
    outline.visible = false;
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", cancel);
  canvas.addEventListener("pointerleave", cancel);

  let frame = 0;
  let last = 0;
  let running = true;
  let ready = false;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    clock += dt;
    intro = Math.min(1, intro + dt / 2.4);
    shake = Math.max(0, shake - dt * 2.6);
    if (!press && Math.abs(spinYaw) > 0.0002) {
      yaw += spinYaw;
      spinYaw *= Math.pow(0.02, dt);
    }

    night += (nightTarget - night) * Math.min(1, dt * 2.5);
    sky.value.lerpColors(DAY, NIGHT, night);
    cloudMaterial.color.lerpColors(DAY, NIGHT, night * 0.85);
    (stars.material as THREE.PointsMaterial).opacity = night;

    const water = materials.get("water_still");
    if (water) water.uniforms.frame.value.x = Math.floor(clock * 8) % WATER_FRAMES;

    for (const [at, when] of fuses) if (clock >= when) explode(at);

    particles.forEach((p, i) => {
      if (p.life > 0) {
        p.life -= dt;
        p.velocity.y -= 20 * dt;
        p.position.addScaledVector(p.velocity, dt);
      }
      scratch.position.copy(p.position);
      scratch.scale.setScalar(p.life > 0 ? p.size : 0);
      scratch.updateMatrix();
      debris.setMatrixAt(i, scratch.matrix);
    });
    debris.instanceMatrix.needsUpdate = true;

    puffs.forEach((puff, i) => {
      const drift = options.still ? 0 : clock * 0.6;
      scratch.position.set(((puff.x + drift + 75) % 150) - 75, puff.y, puff.z);
      // Clouds melt away before they get behind the title and buttons: on the
      // left of a wide screen, at the top of a tall one.
      scratchSpot.copy(scratch.position).project(camera);
      const clear = camera.aspect > 1
        ? THREE.MathUtils.smoothstep(scratchSpot.x, 0.1, 0.35)
        : 1 - THREE.MathUtils.smoothstep(scratchSpot.y, -0.2, 0);
      scratch.scale.set(puff.w * clear, 1.4 * clear, puff.d * clear);
      scratch.updateMatrix();
      clouds.setMatrixAt(i, scratch.matrix);
    });
    clouds.instanceMatrix.needsUpdate = true;

    placeCamera();
    renderer.render(scene, camera);
  }
  function setRunning(next: boolean) {
    running = next;
    cancelAnimationFrame(frame);
    if (!running || !ready || disposed) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }

  loaded
    .catch(() => {
      failed = true;
    })
    .then(() => {
      if (disposed || failed) return;
      resize();
      rebuild();
      ready = true;
      options.onReady();
      setRunning(running);
    });

  return {
    setTool(next) {
      tool = next;
    },
    setNight(next) {
      nightTarget = next ? 1 : 0;
      if (options.still) night = nightTarget;
    },
    setRunning,
    reset() {
      grid = buildIsland();
      waterSources = findWaterSources(grid);
      settleWater();
      fuses.clear();
      if (ready) rebuild();
    },
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("pointercancel", cancel);
      canvas.removeEventListener("pointerleave", cancel);
      for (const mesh of meshes) mesh.geometry.dispose();
      disposeMaterials();
      for (const object of [outline, debris, clouds, stars]) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
      renderer.dispose();
    },
  };
}
