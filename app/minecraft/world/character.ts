// Minecraft players wearing real skins: drag to turn, click to move.
import * as THREE from "three";

import { hasHat } from "../skin";

export type Move = "wave" | "jump" | "dance";
export interface Character {
  play(move: Move): void;
  setRunning(running: boolean): void;
  dispose(): void;
}

type Limb = "head" | "body" | "rightArm" | "leftArm" | "rightLeg" | "leftLeg";
type Vec = [number, number, number];

/// Wraps a box in the part of the skin that starts at (u, v).
export function skinBox([w, h, d]: Vec, u: number, v: number, sheetHeight: number, grow: number, mirror: boolean) {
  const geometry = new THREE.BoxGeometry(w + grow, h + grow, d + grow);
  const right = [u, v + d, d, h];
  const left = [u + d + w, v + d, d, h];
  const faces = [
    mirror ? right : left,
    mirror ? left : right,
    [u + d, v, w, d],
    [u + d + w, v, w, d],
    [u + d, v + d, w, h],
    [u + d * 2 + w, v + d, w, h],
  ];
  const uv = geometry.getAttribute("uv");
  faces.forEach(([x, y, width, height], face) => {
    const [a, b] = mirror ? [x + width, x] : [x, x + width];
    [[a, y], [b, y], [a, y + height], [b, y + height]].forEach(([px, py], corner) =>
      uv.setXY(face * 4 + corner, px / 64, 1 - py / sheetHeight)
    );
  });
  return geometry;
}

const DURATION: Record<Move, number> = { wave: 2.2, jump: 0.7, dance: 4 };
const CLICK_SLOP = 6;

/// Left alone, a player tilts this far each way, in radians.
const SWAY = 0.3;
const SWAY_SPEED = 0.7;
/// How far a neck turns, and how far in front of the page, in pixels, the
/// cursor counts as being.
const NECK = { x: 0.6, y: 1.1 };
const LOOK_DEPTH = 320;

type Skin = HTMLImageElement | HTMLCanvasElement;

/// One player: the model, and everything it can do.
function createActor(skin: Skin, still: boolean, onMove: () => void) {
  const texture = new THREE.Texture(skin);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  const inner = new THREE.MeshLambertMaterial({ map: texture });
  const outer = new THREE.MeshLambertMaterial({ map: texture, alphaTest: 0.5, side: THREE.DoubleSide });

  const modern = skin.height >= 64;
  const arm = modern && isSlim(skin) ? 3 : 4;
  const player = new THREE.Group();
  const limbs = {} as Record<Limb, THREE.Group>;
  // Each limb turns about its joint: position of the joint, and of the box below it.
  const add = (
    name: Limb, size: Vec, joint: Vec, offset: Vec, uv: [number, number], over: [number, number] | null, mirror = false
  ) => {
    const group = new THREE.Group();
    group.position.set(...joint);
    for (const [at, material, grow] of [[uv, inner, 0], [over, outer, name === "head" ? 1 : 0.5]] as const) {
      if (!at) continue;
      const mesh = new THREE.Mesh(skinBox(size, at[0], at[1], skin.height, grow, mirror), material);
      mesh.position.set(...offset);
      mesh.userData.limb = name;
      group.add(mesh);
    }
    limbs[name] = group;
    player.add(group);
  };
  const side = 4 + arm / 2;
  add("head", [8, 8, 8], [0, 24, 0], [0, 4, 0], [0, 0], hasHat(skin) ? [32, 0] : null);
  add("body", [8, 12, 4], [0, 12, 0], [0, 6, 0], [16, 16], modern ? [16, 32] : null);
  add("rightArm", [arm, 12, 4], [-side, 22, 0], [0, -4, 0], [40, 16], modern ? [40, 32] : null);
  add("leftArm", [arm, 12, 4], [side, 22, 0], [0, -4, 0], modern ? [32, 48] : [40, 16], modern ? [48, 48] : null, !modern);
  add("rightLeg", [4, 12, 4], [-2, 12, 0], [0, -6, 0], [0, 16], modern ? [0, 32] : null);
  add("leftLeg", [4, 12, 4], [2, 12, 0], [0, -6, 0], modern ? [16, 48] : [0, 16], modern ? [0, 48] : null, !modern);

  let rest = 0;
  let yaw = 0;
  let spin = 0;
  let touched = false;
  let clock = 0;
  let move: { name: Move; at: number } | null = null;
  const raised = { rightArm: false, leftArm: false };
  const lift = { rightArm: 0, leftArm: 0 };
  /// The direction from the head to the cursor, or null with nothing to look at.
  let look: { yaw: number; pitch: number } | null = null;

  function play(name: Move) {
    move = { name, at: clock };
    onMove();
  }
  function click(limb: Limb) {
    if (limb === "rightArm" || limb === "leftArm") {
      raised[limb] = !raised[limb];
      onMove();
    } else if (limb === "rightLeg" || limb === "leftLeg") play("jump");
    else play("wave");
  }
  function turn(by: number) {
    touched = true;
    spin = by;
    yaw += by;
  }
  function update(dt: number, held: boolean) {
    clock += dt;
    if (!held) {
      if (Math.abs(spin) > 0.0005) yaw += spin;
      spin *= Math.pow(0.04, dt);
      if (!touched) yaw = rest + (still ? 0 : Math.sin(clock * SWAY_SPEED) * SWAY);
    }
    player.rotation.y = yaw;

    const t = move ? clock - move.at : 0;
    if (move && t > DURATION[move.name]) move = null;
    const name = move?.name;
    const breath = still ? 0 : Math.sin(clock * 1.6) * 0.04;
    for (const limb of ["rightArm", "leftArm"] as const) {
      lift[limb] += ((raised[limb] ? 1 : 0) - lift[limb]) * (1 - Math.exp(-dt * 9));
    }
    let rightSwing = -lift.rightArm * 3;
    let leftSwing = -lift.leftArm * 3;
    let rightOut = -0.06 - breath;
    let leftOut = 0.06 + breath;
    let legs = 0;
    let y = 0;
    if (name === "wave") {
      const ease = Math.min(1, t * 5, (DURATION.wave - t) * 5);
      rightSwing = rightSwing * (1 - ease);
      rightOut = -0.06 - ease * (2.5 + Math.sin(t * 12) * 0.32);
    } else if (name === "jump") {
      const arc = Math.sin((t / DURATION.jump) * Math.PI);
      y = arc * 7;
      rightOut -= arc * 0.9;
      leftOut += arc * 0.9;
      legs = arc * 0.35;
    } else if (name === "dance") {
      const beat = t * 9;
      rightSwing = -1.5 + Math.sin(beat) * 1.3;
      leftSwing = -1.5 - Math.sin(beat) * 1.3;
      legs = Math.sin(beat) * 0.5;
      y = Math.abs(Math.sin(beat)) * 1.6;
      player.rotation.y = yaw + Math.sin(beat / 2) * 0.5;
    }
    limbs.rightArm.rotation.set(rightSwing, 0, rightOut);
    limbs.leftArm.rotation.set(leftSwing, 0, leftOut);
    limbs.rightLeg.rotation.x = legs;
    limbs.leftLeg.rotation.x = -legs;
    player.position.y = y;
    let headYaw = 0;
    let headPitch = 0;
    if (look && !still) {
      // The shortest way round from the body. Behind them, they give up.
      const turn = Math.atan2(Math.sin(look.yaw - player.rotation.y), Math.cos(look.yaw - player.rotation.y));
      if (Math.abs(turn) < 2) {
        headYaw = THREE.MathUtils.clamp(turn, -NECK.y, NECK.y);
        headPitch = THREE.MathUtils.clamp(look.pitch, -NECK.x, NECK.x);
      }
    }
    const head = limbs.head.rotation;
    // Turn, then nod, so the head never leans over sideways.
    head.order = "YXZ";
    head.y += (headYaw - head.y) * (1 - Math.exp(-dt * 8));
    head.x += (headPitch - head.x) * (1 - Math.exp(-dt * 8));
  }
  return {
    player,
    play,
    click,
    turn,
    face(angle: number) {
      rest = yaw = angle;
    },
    lookAt(direction: typeof look) {
      look = direction;
    },
    update,
    dispose() {
      player.traverse((object) => object instanceof THREE.Mesh && object.geometry.dispose());
      inner.dispose();
      outer.dispose();
      texture.dispose();
    },
  };
}
type Actor = ReturnType<typeof createActor>;

/// The canvas, light, pointer and loop around some actors.
function stage(canvas: HTMLCanvasElement, actors: Actor[], camera: THREE.Camera, place: (renderer: THREE.WebGLRenderer) => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9a9a9a, 2.6));
  const sun = new THREE.DirectionalLight(0xffffff, 1.3);
  sun.position.set(20, 40, 60);
  scene.add(sun);
  // The holder says where somebody stands; the model inside it moves.
  for (const actor of actors) scene.add(actor.player.parent ?? actor.player);

  const observer = new ResizeObserver(() => place(renderer));
  observer.observe(canvas);

  const raycaster = new THREE.Raycaster();
  let press: { x: number; y: number; last: number; moved: boolean; actor?: Actor; limb?: Limb } | null = null;
  function pointAt(event: PointerEvent) {
    const box = canvas.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * 2 - 1, y: ((event.clientY - box.top) / box.height) * 2 - 1 };
  }
  function pick(event: PointerEvent) {
    const at = pointAt(event);
    raycaster.setFromCamera(new THREE.Vector2(at.x, -at.y), camera);
    for (const hit of raycaster.intersectObjects(scene.children, true)) {
      const limb = hit.object.userData.limb as Limb | undefined;
      const actor = actors.find(({ player }) => player === hit.object.parent?.parent);
      if (limb && actor) return { actor, limb };
    }
    return null;
  }
  const down = (event: PointerEvent) => {
    if (event.button !== 0) return;
    const hit = pick(event);
    // Alone on stage, dragging anywhere turns them.
    press = {
      x: event.clientX, y: event.clientY, last: event.clientX, moved: false,
      actor: hit?.actor ?? (actors.length === 1 ? actors[0] : undefined), limb: hit?.limb,
    };
  };
  const drag = (event: PointerEvent) => {
    if (!press) {
      if (event.pointerType === "mouse") canvas.style.cursor = actors.length === 1 ? "" : pick(event) ? "pointer" : "default";
      return;
    }
    if (!press.actor) return;
    if (!press.moved) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP) return;
      press.moved = true;
      canvas.setPointerCapture(event.pointerId);
    }
    press.actor.turn((event.clientX - press.last) * 0.012);
    press.last = event.clientX;
  };
  const up = () => {
    if (press && !press.moved && press.limb) press.actor?.click(press.limb);
    press = null;
  };
  const cancel = () => {
    press = null;
  };
  const listeners = { pointerdown: down, pointermove: drag, pointerup: up, pointercancel: cancel, pointerleave: cancel };
  // Anywhere on the page, not only over the canvas.
  let cursor: { x: number; y: number } | null = null;
  const follow = (event: PointerEvent) => {
    cursor = { x: event.clientX, y: event.clientY };
  };
  // A finger that lifts, or a mouse that leaves the window, is gone.
  const lose = (event: PointerEvent) => {
    if (event.type === "pointerleave" || event.pointerType !== "mouse") cursor = null;
  };
  window.addEventListener("pointermove", follow);
  window.addEventListener("pointerup", lose);
  window.addEventListener("pointercancel", lose);
  document.documentElement.addEventListener("pointerleave", lose);
  const eyes = new THREE.Vector3();
  function aim() {
    // Every frame, because scrolling moves them under a cursor that's still.
    const box = cursor && canvas.getBoundingClientRect();
    for (const { player, lookAt } of actors) {
      if (!cursor || !box) {
        lookAt(null);
        continue;
      }
      eyes.set(player.parent?.position.x ?? 0, 28, 0).project(camera);
      const x = cursor.x - (box.left + ((eyes.x + 1) / 2) * box.width);
      const y = cursor.y - (box.top + ((1 - eyes.y) / 2) * box.height);
      lookAt({ yaw: Math.atan2(x, LOOK_DEPTH), pitch: Math.atan2(y, Math.hypot(x, LOOK_DEPTH)) });
    }
  }
  for (const [name, listener] of Object.entries(listeners)) canvas.addEventListener(name, listener as EventListener);

  let frame = 0;
  let last = 0;
  function tick(now: number) {
    frame = requestAnimationFrame(tick);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    aim();
    for (const actor of actors) actor.update(dt, press?.actor === actor);
    renderer.render(scene, camera);
  }
  function setRunning(running: boolean) {
    cancelAnimationFrame(frame);
    if (!running) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  place(renderer);
  setRunning(true);
  return {
    setRunning,
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      for (const [name, listener] of Object.entries(listeners)) canvas.removeEventListener(name, listener as EventListener);
      window.removeEventListener("pointermove", follow);
      window.removeEventListener("pointerup", lose);
      window.removeEventListener("pointercancel", lose);
      document.documentElement.removeEventListener("pointerleave", lose);
      for (const actor of actors) actor.dispose();
      renderer.dispose();
    },
  };
}

export function createCharacter(
  canvas: HTMLCanvasElement,
  /// Null for somebody in plain clothes.
  skin: HTMLImageElement | null,
  options: { still: boolean; onMove(): void }
): Character {
  const actor = createActor(skin ?? plainSkin(), options.still, options.onMove);
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 400);
  const scene = stage(canvas, [actor], camera, (renderer) => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Tall enough for raised arms, wide enough for a turn.
    const half = Math.tan(THREE.MathUtils.degToRad(14));
    const distance = Math.max(23 / half, 13 / (half * camera.aspect));
    camera.position.set(0, 24, distance);
    camera.lookAt(0, 18.5, 0);
    camera.updateProjectionMatrix();
  });
  return { ...scene, play: actor.play };
}

/// Everybody who is online, side by side. `centers` gives where each one
/// stands, in pixels from the left of the canvas.
export function createLineup(
  canvas: HTMLCanvasElement,
  skins: (HTMLImageElement | null)[],
  options: { still: boolean; onMove(): void; centers(): number[] }
): Omit<Character, "play"> {
  const actors = skins.map((skin, i) => {
    const actor = createActor(skin ?? plainSkin(), options.still, options.onMove);
    actor.face(-0.25 + ((i * 0.37) % 1) * 0.5);
    new THREE.Group().add(actor.player);
    return actor;
  });
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 400);
  return stage(canvas, actors, camera, (renderer) => {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    // Four pixels to each skin pixel, feet on the bottom edge.
    const scale = 1 / LINEUP_SCALE;
    camera.left = (-width / 2) * scale;
    camera.right = (width / 2) * scale;
    camera.top = height * scale;
    camera.bottom = 0;
    camera.position.z = 100;
    camera.updateProjectionMatrix();
    options.centers().forEach((x, i) => actors[i]?.player.parent?.position.setX((x - width / 2) * scale));
  });
}
const LINEUP_SCALE = 3.6;

/// For somebody whose skin can't be loaded: hair, face, a shirt and jeans.
function plainSkin() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const fill = (color: string, ...boxes: [number, number, number, number][]) => {
    context.fillStyle = color;
    for (const box of boxes) context.fillRect(...box);
  };
  fill("#b98b6b", [0, 0, 32, 16], [40, 16, 16, 16], [32, 48, 16, 16]);
  fill("#46301f", [0, 8, 32, 2], [8, 0, 8, 8], [24, 8, 8, 6]);
  fill("#ffffff", [9, 12, 2, 1], [13, 12, 2, 1]);
  fill("#3b4a8c", [10, 12, 1, 1], [13, 12, 1, 1]);
  fill("#7d5540", [11, 14, 2, 1]);
  fill("#8f1f24", [16, 16, 24, 16], [40, 16, 16, 8], [32, 48, 16, 8]);
  fill("#37406b", [0, 16, 16, 16], [16, 48, 16, 16]);
  fill("#4a4a4a", [0, 29, 16, 3], [16, 61, 16, 3]);
  return canvas;
}

/// Slim skins leave the fourth column of each arm empty.
function isSlim(skin: Skin) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (!context) return false;
  context.drawImage(skin, 0, 0);
  return context.getImageData(54, 20, 1, 1).data[3] === 0;
}
