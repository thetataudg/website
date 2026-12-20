// Recorded block and interface sounds (public/minecraft/sounds, see the
// license notes in that directory). UI sounds are the real recordings linked
// from Minecraft Wiki's UI sounds catalog; none are synthesized here.
export type Sound =
  | "break"
  | "place"
  | "hit"
  | "explode"
  | "fuse"
  | "doorOpen"
  | "doorClose"
  | "challengeComplete"
  | "click"
  | "drawerClose"
  | "drawerOpen"
  | "hudBubble"
  | "toastIn"
  | "modalHide"
  | "toastOut"
  | "release"
  | "select1"
  | "select2"
  | "select3"
  | "select4"
  | "select5"
  | "snesPop"
  | "toast";

export type UiSound = Exclude<Sound, "break" | "place" | "hit" | "explode" | "fuse" | "doorOpen" | "doorClose">;

type Material = "stone" | "wood" | "grass" | "gravel" | "sand" | "wool" | "glass";
const MATERIALS: [RegExp, Material][] = [
  [/glass|glow|shroom|lantern|ice/i, "glass"],
  [/wool/i, "wool"],
  [/sand/i, "sand"],
  [/dirt|mud|gravel/i, "gravel"],
  [/leaves|grass|fern|flower|poppy|dandelion|mushroom|moss|bamboo|lily|tnt/i, "grass"],
  [/log|plank|wood|book|craft|stairs|fence|door|sign|button|lectern|suppl|started|torch/i, "wood"],
];
const materialOf = (block = "") => MATERIALS.find(([match]) => match.test(block))?.[1] ?? "stone";
const DIG_TAKES: Record<Exclude<Material, "glass">, number> = {
  stone: 4,
  wood: 4,
  grass: 4,
  gravel: 4,
  sand: 4,
  wool: 4,
};
const STEP_TAKES: Record<Exclude<Material, "glass">, number> = {
  stone: 6,
  wood: 6,
  grass: 6,
  gravel: 4,
  sand: 5,
  wool: 4,
};
const familyName = (material: Exclude<Material, "glass">) => material === "wool" ? "cloth" : material;

let context: AudioContext | null = null;
const clips = new Map<string, Promise<AudioBuffer>>();

const UI: Record<UiSound, [file: string, volume: number]> = {
  challengeComplete: ["ui/challenge-complete.ogg", 0.62],
  click: ["ui/click-stereo.ogg", 0.5],
  drawerClose: ["ui/drawer-close.wav", 0.58],
  drawerOpen: ["ui/drawer-open.wav", 0.58],
  hudBubble: ["ui/hud-bubble.wav", 0.5],
  toastIn: ["ui/toast-in.ogg", 0.68],
  modalHide: ["ui/modal-hide.ogg", 0.56],
  toastOut: ["ui/toast-out.ogg", 0.68],
  release: ["ui/release.ogg", 0.52],
  select1: ["ui/select-1.ogg", 0.48],
  select2: ["ui/select-2.ogg", 0.48],
  select3: ["ui/select-3.ogg", 0.48],
  select4: ["ui/select-4.ogg", 0.48],
  select5: ["ui/select-5.ogg", 0.48],
  snesPop: ["ui/snes-pop.ogg", 0.5],
  toast: ["ui/toast.ogg", 0.62],
};

function clip(name: string) {
  let buffer = clips.get(name);
  if (!buffer) {
    buffer = fetch(`/minecraft/sounds/${name}`)
      .then((res) => res.arrayBuffer())
      .then((data) => context!.decodeAudioData(data));
    buffer.catch(() => clips.delete(name));
    clips.set(name, buffer);
  }
  return buffer;
}

async function playClip(name: string, volume: number, rate = 1) {
  const buffer = await clip(name);
  const source = context!.createBufferSource();
  const gain = context!.createGain();
  source.buffer = buffer;
  source.playbackRate.value = rate;
  gain.gain.value = volume;
  source.connect(gain).connect(context!.destination);
  source.start();
}

export function play(sound: Sound, block?: string) {
  context ??= new AudioContext();
  void context.resume();
  if (sound in UI) {
    const [name, volume] = UI[sound as UiSound];
    void playClip(name, volume).catch(() => {
      /* a blocked or unsupported sound must never block the control */
    });
    return;
  }
  const material = materialOf(block);
  let name: string;
  let volume: number;
  if (sound === "explode") {
    name = `block/use/explode${1 + Math.floor(Math.random() * 4)}.ogg`;
    volume = 0.9;
  } else if (sound === "fuse") {
    name = "block/use/fuse.ogg";
    volume = 0.48;
  } else if (sound === "doorOpen" || sound === "doorClose") {
    name = `block/use/door-${sound === "doorOpen" ? "open" : "close"}.ogg`;
    volume = 0.8;
  } else if (sound === "hit") {
    const family = material === "glass" ? "stone" : material;
    const take = 1 + Math.floor(Math.random() * STEP_TAKES[family]);
    name = `block/step/${familyName(family)}${take}.ogg`;
    volume = 0.55;
  } else if (material === "glass" && sound === "break") {
    name = `block/random/glass${1 + Math.floor(Math.random() * 3)}.ogg`;
    volume = 0.9;
  } else {
    // Vanilla glass placement intentionally reuses stone's dig sounds.
    const family = material === "glass" ? "stone" : material;
    const take = 1 + Math.floor(Math.random() * DIG_TAKES[family]);
    name = `block/dig/${familyName(family)}${take}.ogg`;
    volume = sound === "place" ? 0.78 : 0.9;
  }
  playClip(name as string, volume as number, 0.9 + Math.random() * 0.2).catch(() => {
    /* silence is fine */
  });
}
