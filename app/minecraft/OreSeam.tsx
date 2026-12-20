"use client";

// A band of real blocks between two sections. Every one can be mined, and ore
// drops go in the visitor's inventory.
import { useEffect, useRef } from "react";

import { useGame, type Loot } from "./game";
import styles from "./minecraft.module.css";
import { texture, useReducedMotion } from "./ui";
import { hash } from "./world/terrain";

const DROPS: Record<string, Loot> = {
  coal_ore: "coal",
  iron_ore: "iron_ingot",
  gold_ore: "gold_ingot",
  redstone_ore: "redstone",
  lapis_ore: "lapis_lazuli",
  emerald_ore: "emerald",
  diamond_ore: "diamond",
};

type Layer = "surface" | "stone" | "deep" | "bedrock";
const ROWS = 3;

function blockFor(layer: Layer, column: number, row: number): string {
  const n = hash(column, row, layer.length * 7);
  if (layer === "surface") return row === 0 ? "grass_block_side" : row === 2 && n > 0.75 ? "stone" : "dirt";
  if (layer === "stone") {
    if (row === 0 && n < 0.45) return "dirt";
    return n > 0.93 ? "gold_ore" : n > 0.86 ? "redstone_ore" : n > 0.76 ? "iron_ore" : n > 0.62 ? "coal_ore" : "stone";
  }
  if (layer === "deep") {
    if (row === 2 && n < 0.5) return "blackstone";
    return n > 0.94 ? "diamond_ore" : n > 0.87 ? "emerald_ore" : n > 0.78 ? "lapis_ore" : n > 0.71 ? "gold_ore" : "stone";
  }
  return row === 0 ? (n > 0.5 ? "blackstone" : "bedrock") : row === 1 && n > 0.85 ? "obsidian" : "bedrock";
}

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  image: HTMLImageElement;
  sx: number;
  sy: number;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function load(name: string) {
  let image = images.get(name);
  if (!image) {
    const element = new Image();
    element.src = texture(name);
    image = element.decode().then(() => element);
    images.set(name, image);
  }
  return image;
}

export default function OreSeam({ layer }: { layer: Layer }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const { collect, sfx } = useGame();
  const reduced = useReducedMotion();

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");
    if (!element || !context) return;
    const loaded = new Map<string, HTMLImageElement>();
    const damage = new Map<string, number>();
    let bits: Bit[] = [];
    let hover = "";
    let size = 64;
    let columns = 0;
    let offset = 0;
    let frame = 0;
    let last = 0;
    let stopped = false;

    const draw = () => {
      context.clearRect(0, 0, element.clientWidth, element.clientHeight);
      context.imageSmoothingEnabled = false;
      for (let row = 0; row < ROWS; row++) {
        for (let column = 0; column < columns; column++) {
          const at = `${column},${row}`;
          const hits = damage.get(at) ?? 0;
          if (hits > 1) continue;
          const x = offset + column * size;
          const y = row * size;
          const image = loaded.get(blockFor(layer, column, row));
          if (image) context.drawImage(image, 0, 0, 16, 16, x, y, size, size);
          const crack = hits === 1 && loaded.get("destroy_stage_5");
          if (crack) context.drawImage(crack, x, y, size, size);
          if (hover === at) {
            context.fillStyle = "rgba(255,255,255,0.18)";
            context.fillRect(x, y, size, size);
            context.strokeStyle = "#000";
            context.lineWidth = 3;
            context.strokeRect(x + 1.5, y + 1.5, size - 3, size - 3);
          }
        }
      }
      for (const bit of bits) {
        context.drawImage(bit.image, bit.sx, bit.sy, 3, 3, bit.x, bit.y, bit.size, bit.size);
      }
    };

    const animate = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      bits = bits.filter((bit) => (bit.life -= dt) > 0);
      for (const bit of bits) {
        bit.vy += 1100 * dt;
        bit.x += bit.vx * dt;
        bit.y += bit.vy * dt;
      }
      draw();
      frame = bits.length ? requestAnimationFrame(animate) : 0;
    };

    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio, 2);
      size = element.clientHeight / ROWS;
      columns = Math.ceil(element.clientWidth / size) + 1;
      offset = -((columns * size - element.clientWidth) / 2);
      element.width = element.clientWidth * ratio;
      element.height = element.clientHeight * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    };

    const cellAt = (event: MouseEvent) => {
      const box = element.getBoundingClientRect();
      const column = Math.floor((event.clientX - box.left - offset) / size);
      const row = Math.floor((event.clientY - box.top) / size);
      if (row < 0 || row >= ROWS || column < 0 || column >= columns) return null;
      return (damage.get(`${column},${row}`) ?? 0) > 1 ? null : { column, row };
    };

    const onClick = (event: MouseEvent) => {
      const cell = cellAt(event);
      if (!cell) return;
      const name = blockFor(layer, cell.column, cell.row);
      const image = loaded.get(name);
      const at = `${cell.column},${cell.row}`;
      const bedrock = name === "bedrock";
      const hits = (damage.get(at) ?? 0) + 1;
      if (!bedrock) damage.set(at, hits);
      const broken = !bedrock && hits > 1;
      sfx(broken ? "break" : "hit", name);
      if (broken && DROPS[name]) collect(DROPS[name]);
      if (image && !reduced) {
        for (let i = 0; i < (broken ? 22 : 6); i++) {
          bits.push({
            image,
            x: offset + (cell.column + Math.random()) * size,
            y: (cell.row + Math.random()) * size,
            vx: (Math.random() - 0.5) * 320,
            vy: -Math.random() * 340,
            life: 0.4 + Math.random() * 0.4,
            size: size * (0.09 + Math.random() * 0.1),
            sx: Math.floor(Math.random() * 13),
            sy: Math.floor(Math.random() * 13),
          });
        }
      }
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(animate);
      }
    };
    const onMove = (event: PointerEvent) => {
      const cell = event.pointerType === "mouse" ? cellAt(event) : null;
      const next = cell ? `${cell.column},${cell.row}` : "";
      if (next === hover) return;
      hover = next;
      element.style.cursor = cell ? "pointer" : "default";
      draw();
    };
    const onLeave = () => {
      hover = "";
      draw();
    };

    const names = ["destroy_stage_5"];
    for (let row = 0; row < ROWS; row++) {
      for (let column = 0; column < 120; column++) names.push(blockFor(layer, column, row));
    }
    void Promise.all(
      [...new Set(names)].map(async (name) => {
        const image = await load(name).catch(() => null);
        if (image) loaded.set(name, image);
      })
    ).then(() => !stopped && draw());

    const observer = new ResizeObserver(resize);
    observer.observe(element);
    element.addEventListener("click", onClick);
    element.addEventListener("pointermove", onMove);
    element.addEventListener("pointerleave", onLeave);
    return () => {
      stopped = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      element.removeEventListener("click", onClick);
      element.removeEventListener("pointermove", onMove);
      element.removeEventListener("pointerleave", onLeave);
    };
  }, [layer, collect, sfx, reduced]);

  return (
    <div className={`${styles.seam} ${styles[`seam_${layer}`]}`}>
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
