// The server's real spawn base, standing in its hills. The house comes from
// spawn-base.json (see scripts/minecraft-schematic.mjs).
import * as THREE from "three";
import { BIRCH_FOLIAGE, FOREST_BIOME, SPRUCE_FOLIAGE } from "./biome";
import { block, BLOCKS, type BlockDef, type BoxPart } from "./blocks";
import { buildHorizon, groundAt, NEAR, PLACES, type Place } from "./horizon";
import { loadMaterials } from "./materials";
import { meshGrid } from "./mesher";
import model from "./spawn-base.json";
import { hash, key } from "./terrain";

export type View = "base" | "world" | "miles" | "travel";
export type Found = { type: "door" | "lamp" | "supplies" | "block"; name: string };

export interface SpawnScene {
  show(view: View, place?: Place): void;
  setDoor(open: boolean): void;
  /// How many layers of the house are showing, from the floor up.
  setLayers(count: number): void;
  setNight(night: boolean): void;
  setReach(chunks: number): void;
  setRunning(running: boolean): void;
  dispose(): void;
}

interface State {
  name: string;
  cube?: string;
  ends?: [string, string];
  clear?: boolean;
  glow?: boolean;
  smoke?: boolean;
  tint?: [number, number, number];
  boxes?: BoxPart[];
  open?: BoxPart[];
  cross?: string;
  rise?: number;
}

const [WIDTH, , LENGTH] = model.size;
/// Schematic cell to world: the house sits centred on the hilltop, and its
/// foundation layer is the ground.
const SHIFT = [-12, -1, -9];
/// Layers of the house above the ground, including the tower.
export const LAYERS = 17;

const states = model.palette as State[];
const defs: Record<string, BlockDef> = {};
const define = (id: string, state: State, boxes = state.boxes) => {
  const texture = state.cube ?? "stone";
  const foliage = state.name.startsWith("Birch leaves")
    ? BIRCH_FOLIAGE
    : texture.endsWith("_leaves") && texture !== "cherry_leaves"
      ? FOREST_BIOME.foliage
      : state.tint
        ? new THREE.Color().setRGB(...state.tint, THREE.SRGBColorSpace).toArray() as [number, number, number]
        : undefined;
  defs[id] = {
    label: state.name,
    top: texture,
    side: texture,
    bottom: texture,
    clear: state.clear || !state.cube,
    glow: state.glow,
    tint: foliage,
    boxes,
    cross: state.cross,
    rise: state.rise,
    ends: state.ends,
  };
};
states.forEach((state, i) => {
  define(`s${i}`, state);
  if (state.open) define(`s${i}open`, state, state.open);
});
const extra = (id: string, name: string, cube: string, more: Partial<BlockDef> = {}) => {
  define(id, { name, cube });
  Object.assign(defs[id], more);
};
extra("spruce_log", "Spruce log", "spruce_log", { top: "spruce_log_top", bottom: "spruce_log_top" });
extra("spruce_leaves", "Spruce leaves", "spruce_leaves", { clear: true, tint: SPRUCE_FOLIAGE });
extra("cherry_log", "Cherry log", "cherry_log");
extra("cherry_leaves", "Cherry leaves", "cherry_leaves", { clear: true });
// Not in the schematic: what stands inside, by the door.
extra("supplies", "Starter supplies", "barrel_side", { top: "barrel_top" });
define("supplies_sign", {
  name: "To get you started",
  boxes: [{ box: [0, 4, 0, 16, 13, 2], texture: "mangrove_planks" }],
});
const lookup = (id: string): BlockDef => defs[id] ?? block(id as keyof typeof BLOCKS);

type SceneGrid = Map<string, string>;

function buildScene() {
  const grid: SceneGrid = new Map();
  const house: SceneGrid = new Map();
  let at = 0;
  for (let i = 0; i < model.runs.length; i += 2) {
    for (let n = 0; n < model.runs[i + 1]; n++, at++) {
      if (model.runs[i] < 0) continue;
      const x = at % WIDTH;
      const z = Math.floor(at / WIDTH) % LENGTH;
      const y = Math.floor(at / (WIDTH * LENGTH));
      house.set(key(x, y, z), `s${model.runs[i]}`);
    }
  }
  house.set(key(12, 2, 6), "supplies");
  house.set(key(12, 3, 6), "supplies_sign");

  // Foundation that pokes out past the walls is grass on the server.
  const outside = new Set<string>();
  const queue = [[0, 0]];
  while (queue.length) {
    const [x, z] = queue.pop()!;
    const spot = `${x},${z}`;
    if (x < 0 || z < 0 || x >= WIDTH || z >= LENGTH || outside.has(spot)) continue;
    const wall = house.get(key(x, 2, z));
    if (wall && defs[wall].side !== "stone") continue;
    if (wall && defs[wall].boxes && !/trapdoor|Bamboo|fern|grass/i.test(defs[wall].label)) continue;
    outside.add(spot);
    queue.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
  }
  const layerOf = new Map<string, number>();
  for (const [cell, id] of house) {
    const [x, y, z] = cell.split(",").map(Number);
    if (y < 1) continue;
    const spot = key(x + SHIFT[0], y + SHIFT[1], z + SHIFT[2]);
    if (y === 1 && defs[id].label === "Stone" && outside.has(`${x},${z}`)) continue;
    grid.set(spot, id);
    layerOf.set(spot, y - 1);
  }

  for (let x = -NEAR - 3; x <= NEAR + 3; x++) {
    for (let z = -NEAR - 3; z <= NEAR + 3; z++) {
      const r = Math.hypot(x, z);
      if (r > NEAR + 2) continue;
      const top = groundAt(x + 0.5, z + 0.5).y;
      const n = hash(x, z, 21);
      const rocky = r > 14 && hash(Math.floor(x / 3), Math.floor(z / 3), 22) > 0.74;
      for (let y = top; y > top - 7; y--) {
        const spot = key(x, y, z);
        if (!grid.has(spot)) grid.set(spot, rocky ? "stone" : y === top ? "grass" : "dirt");
      }
      const above = key(x, top + 1, z);
      if (rocky || grid.has(above) || r < 10) continue;
      if (n > 0.97) grid.set(above, "poppy");
      else if (n > 0.95) grid.set(above, "dandelion");
      else if (n > 0.74) grid.set(above, "tall_grass");
    }
  }

  const put = (x: number, y: number, z: number, id: string) => {
    const spot = key(x, y, z);
    if (!grid.has(spot) || grid.get(spot) === "tall_grass") grid.set(spot, id);
  };
  const spruce = (x: number, z: number, height: number) => {
    const base = groundAt(x + 0.5, z + 0.5).y + 1;
    for (let y = 0; y < height; y++) put(x, base + y, z, "spruce_log");
    for (let y = 2; y <= height + 1; y++) {
      const reach = y > height - 1 ? (y > height ? 0 : 1) : (height - y) % 2 ? 2 : 1;
      for (let dx = -reach; dx <= reach; dx++) {
        for (let dz = -reach; dz <= reach; dz++) {
          if (reach && Math.abs(dx) === reach && Math.abs(dz) === reach) continue;
          put(x + dx, base + y, z + dz, "spruce_leaves");
        }
      }
    }
  };
  const cherry = (x: number, z: number) => {
    const base = groundAt(x + 0.5, z + 0.5).y + 1;
    for (let y = 0; y < 5; y++) put(x, base + y, z, "cherry_log");
    for (let y = 4; y <= 7; y++) {
      const reach = [3.4, 3.8, 3, 1.6][y - 4];
      for (let dx = -4; dx <= 4; dx++) {
        for (let dz = -4; dz <= 4; dz++) {
          if (Math.hypot(dx, dz) <= reach + hash(x + dx, y, z + dz) * 0.5) put(x + dx, base + y, z + dz, "cherry_leaves");
        }
      }
    }
  };
  spruce(-20, -6, 9);
  spruce(-17, 12, 8);
  spruce(18, 13, 10);
  spruce(21, 2, 7);
  spruce(3, 21, 9);
  spruce(-13, -17, 6);
  cherry(-21, 5);
  cherry(16, -13);
  cherry(-8, 20);
  return { grid, layerOf };
}

interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  distance: number;
}
const FRONT = Math.PI;

function poseFor(view: View, place: Place): Pose {
  if (view === "world") return { x: 20, y: 0, z: 110, yaw: FRONT + 0.1, pitch: 0.5, distance: 560 };
  // Low and from the far side, so the mountains stand behind the house.
  if (view === "miles") return { x: 0, y: 11, z: 0, yaw: FRONT - 0.62, pitch: 0.1, distance: 62 };
  if (view === "travel" && place !== "home") {
    const [x, z] = PLACES[place];
    return place === "peaks"
      ? { x, y: groundAt(x, z).y + 6, z, yaw: FRONT + 0.7, pitch: 0.3, distance: 130 }
      : { x, y: 40, z, yaw: FRONT + 0.4, pitch: 0.42, distance: 270 };
  }
  return { x: 0, y: 6, z: 0, yaw: FRONT + 0.36, pitch: 0.24, distance: 47 };
}

const DAY = new THREE.Color(1, 1, 1);
const NIGHT = new THREE.Color(0.2, 0.25, 0.46);
const DAY_SKY = new THREE.Color(0x9cc8ff);
const NIGHT_SKY = new THREE.Color(0x0e1430);
const CLICK_SLOP = 7;
const PUFFS = 22;
const CLOUDS = 46;

export function createSpawn(
  canvas: HTMLCanvasElement,
  options: { still: boolean; onReady(): void; onFound(found: Found): void }
): SpawnScene {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 3200);
  const atmosphere = { sky: { value: DAY.clone() }, haze: { value: DAY_SKY.clone() }, reach: { value: 900 } };
  scene.background = atmosphere.haze.value;

  const { grid, layerOf } = buildScene();
  const textures = new Set<string>();
  for (const id of new Set(grid.values())) {
    const def = lookup(id);
    const parts = [...(def.boxes ?? []), ...(defs[`${id}open`]?.boxes ?? [])].map((part) => part.texture);
    const whole = def.boxes && !def.cross ? [] : def.cross ? [def.cross] : [def.top, def.side, def.bottom];
    for (const name of [...parts, ...whole, ...(def.ends ? [def.ends[0]] : [])]) textures.add(name);
  }
  const { materials, averages, loaded, dispose: disposeMaterials } = loadMaterials(textures, atmosphere);

  let layers = LAYERS;
  let visible: SceneGrid = grid;
  let meshes: THREE.Mesh[] = [];
  function rebuild() {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
    }
    visible = new Map([...grid].filter(([spot]) => (layerOf.get(spot) ?? 0) <= layers));
    meshes = [...meshGrid(visible, lookup)].map(([texture, geometry]) => {
      const mesh = new THREE.Mesh(geometry, materials.get(texture));
      scene.add(mesh);
      return mesh;
    });
  }

  const outline = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(1.01, 1.01, 1.01)),
    new THREE.LineBasicMaterial({ color: 0x000000 })
  );
  outline.visible = false;
  scene.add(outline);

  const cubeGeometry = new THREE.BoxGeometry(1, 1, 1);
  const cloudMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8 });
  const clouds = new THREE.InstancedMesh(cubeGeometry, cloudMaterial, CLOUDS);
  const smokeMaterial = new THREE.MeshBasicMaterial({ color: 0x8c8c8c, transparent: true, opacity: 0.6 });
  const smoke = new THREE.InstancedMesh(cubeGeometry, smokeMaterial, PUFFS);
  clouds.frustumCulled = smoke.frustumCulled = false;
  scene.add(clouds, smoke);
  const chimney = [...grid].find(([, id]) => states[Number(id.slice(1))]?.smoke)?.[0];
  const scratch = new THREE.Object3D();
  let horizon: THREE.Mesh | null = null;

  let view: View = "base";
  /// Into the house from above once its top is off.
  function aimInside() {
    if (view !== "base" || layers >= LAYERS) return;
    goal.pitch = Math.max(goal.pitch, Math.min(0.95, 0.3 + (LAYERS - layers) * 0.07));
    goal.distance = 36;
    goal.y = 3;
  }

  let pose = poseFor("base", "home");
  let goal = { ...pose };
  let spin = 0;
  let idle = true;
  let clock = 0;
  let night = 0;
  let nightGoal = 0;
  let reachGoal = 900;

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Keep the house whole on a narrow screen.
    camera.fov = camera.aspect < 1.2 ? Math.min(62, 46 / camera.aspect) : 38;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);

  function placeCamera() {
    const sway = idle && !options.still ? Math.sin(clock * 0.25) * 0.16 : 0;
    const yaw = pose.yaw + sway;
    camera.position.set(
      pose.x + Math.sin(yaw) * Math.cos(pose.pitch) * pose.distance,
      pose.y + Math.sin(pose.pitch) * pose.distance,
      pose.z + Math.cos(yaw) * Math.cos(pose.pitch) * pose.distance
    );
    const floor = groundAt(camera.position.x, camera.position.z).y + 4;
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(pose.x, pose.y, pose.z);
  }

  const raycaster = new THREE.Raycaster();
  function pick(clientX: number, clientY: number) {
    const bounds = canvas.getBoundingClientRect();
    raycaster.setFromCamera(
      new THREE.Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        -((clientY - bounds.top) / bounds.height) * 2 + 1
      ),
      camera
    );
    // Against the drawn faces, so gaps in fences and doors can be seen through.
    const hit = raycaster.intersectObjects(meshes, false)[0];
    if (!hit || hit.distance > 140) return null;
    const inside = hit.point.clone().addScaledVector(raycaster.ray.direction, 0.02);
    const cell = [Math.floor(inside.x), Math.floor(inside.y), Math.floor(inside.z)];
    const id = visible.get(key(cell[0], cell[1], cell[2]));
    return id ? { cell, id } : null;
  }
  function hover(clientX: number, clientY: number) {
    const hit = pick(clientX, clientY);
    outline.visible = !!hit;
    if (hit) outline.position.set(hit.cell[0] + 0.5, hit.cell[1] + 0.5, hit.cell[2] + 0.5);
    canvas.style.cursor = hit ? "pointer" : "grab";
  }

  let press: { x: number; y: number; lastX: number; lastY: number; moved: boolean } | null = null;
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    press = { x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY, moved: false };
  };
  const move = (event: PointerEvent) => {
    if (!press) {
      if (event.pointerType === "mouse") hover(event.clientX, event.clientY);
      return;
    }
    if (!press.moved) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP) return;
      press.moved = true;
      canvas.setPointerCapture(event.pointerId);
      outline.visible = false;
      canvas.style.cursor = "grabbing";
      if (idle && !options.still) pose.yaw += Math.sin(clock * 0.25) * 0.16;
      idle = false;
      goal = { ...goal, yaw: pose.yaw, pitch: pose.pitch };
    }
    spin = -(event.clientX - press.lastX) * 0.006;
    goal.yaw += spin;
    pose.yaw = goal.yaw;
    goal.pitch = THREE.MathUtils.clamp(goal.pitch + (event.clientY - press.lastY) * 0.005, 0.04, 1.35);
    pose.pitch = goal.pitch;
    press.lastX = event.clientX;
    press.lastY = event.clientY;
  };
  const up = (event: PointerEvent) => {
    if (press && !press.moved) {
      const hit = pick(event.clientX, event.clientY);
      if (hit) {
        const def = lookup(hit.id);
        const state = states[Number(/^s(\d+)/.exec(hit.id)?.[1] ?? -1)];
        const type = state?.open ? "door" : hit.id.startsWith("supplies") ? "supplies" : def.glow ? "lamp" : "block";
        options.onFound({ type, name: def.label });
      }
    }
    press = null;
    if (event.pointerType !== "mouse") outline.visible = false;
  };
  const cancel = () => {
    press = null;
    outline.visible = false;
  };
  const listeners = { pointerdown: down, pointermove: move, pointerup: up, pointercancel: cancel, pointerleave: cancel };
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name, listener as EventListener);

  let frame = 0;
  let last = 0;
  let running = true;
  let ready = false;
  let disposed = false;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    clock += dt;
    if (!press && Math.abs(spin) > 0.0002) {
      goal.yaw += spin;
      pose.yaw += spin;
      spin *= Math.pow(0.02, dt);
    }
    const ease = 1 - Math.exp(-dt * 2.6);
    for (const part of ["x", "y", "z", "yaw", "pitch", "distance"] as const) pose[part] += (goal[part] - pose[part]) * ease;
    night += (nightGoal - night) * ease;
    atmosphere.reach.value += (reachGoal - atmosphere.reach.value) * ease;
    atmosphere.sky.value.lerpColors(DAY, NIGHT, night);
    atmosphere.haze.value.lerpColors(DAY_SKY, NIGHT_SKY, night);
    cloudMaterial.color.lerpColors(DAY, NIGHT, night);
    smokeMaterial.color.setScalar(0.3 - night * 0.2);

    for (let i = 0; i < CLOUDS; i++) {
      const drift = options.still ? 0 : clock * 2;
      scratch.position.set(((hash(i, 51) * 1900 + drift) % 1900) - 950, 240 + Math.floor(hash(i, 52) * 3) * 12, hash(i, 53) * 1900 - 950);
      scratch.scale.set(40 + Math.floor(hash(i, 54) * 8) * 12, 8, 30 + Math.floor(hash(i, 55) * 6) * 12);
      scratch.updateMatrix();
      clouds.setMatrixAt(i, scratch.matrix);
    }
    clouds.instanceMatrix.needsUpdate = true;
    // Seen from the ground only: from up high they would hide the land.
    clouds.visible = pose.distance < 100;

    const [sx, sy, sz] = (chimney ?? "0,0,0").split(",").map(Number);
    smoke.visible = !!chimney && visible.has(chimney);
    for (let i = 0; i < PUFFS; i++) {
      const t = ((options.still ? 3 : clock) * 0.16 + i / PUFFS) % 1;
      scratch.position.set(
        sx + 0.5 + Math.sin(i * 2.4 + t * 5) * 0.35 * (0.4 + t),
        sy + 0.8 + t * 11,
        sz + 0.5 + Math.cos(i * 1.7 + t * 4) * 0.35 * (0.4 + t)
      );
      scratch.scale.setScalar((0.35 + hash(i, 56) * 0.4) * (1 - t * 0.6));
      scratch.updateMatrix();
      smoke.setMatrixAt(i, scratch.matrix);
    }
    smoke.instanceMatrix.needsUpdate = true;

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
    .then(() => {
      if (disposed) return;
      const grass = averages.get("grass_block_top")!.clone();
      const [r, g, b] = BLOCKS.grass.tint!;
      horizon = buildHorizon(grass.setRGB(grass.r * r, grass.g * g, grass.b * b), atmosphere);
      scene.add(horizon);
      resize();
      rebuild();
      ready = true;
      options.onReady();
      setRunning(running);
    })
    .catch(() => {
      /* without textures the panel beside it still tells the story */
    });

  return {
    show(next, place = "home") {
      view = next;
      goal = poseFor(view, place);
      aimInside();
      spin = 0;
      idle = true;
      // Teleporting is instant. So is everything with reduced motion.
      if (options.still || view === "travel") pose = { ...goal };
    },
    setDoor(open) {
      let changed = false;
      for (const [spot, id] of grid) {
        const shut = id.replace(/open$/, "");
        const next = open ? `${shut}open` : shut;
        if (defs[`${shut}open`] && next !== id) {
          grid.set(spot, next);
          changed = true;
        }
      }
      if (changed && ready) rebuild();
    },
    setLayers(count) {
      if (count === layers) return;
      layers = count;
      if (view === "base") {
        if (layers >= LAYERS) goal = { ...poseFor("base", "home"), yaw: goal.yaw };
        else aimInside();
      }
      outline.visible = false;
      if (ready) rebuild();
    },
    setNight(next) {
      nightGoal = next ? 1 : 0;
    },
    setReach(chunks) {
      reachGoal = chunks * 16;
    },
    setRunning,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name, listener as EventListener);
      for (const mesh of [...meshes, ...(horizon ? [horizon] : [])]) mesh.geometry.dispose();
      (horizon?.material as THREE.Material | undefined)?.dispose();
      disposeMaterials();
      cubeGeometry.dispose();
      outline.geometry.dispose();
      for (const object of [outline, clouds, smoke]) (object.material as THREE.Material).dispose();
      renderer.dispose();
    },
  };
}
