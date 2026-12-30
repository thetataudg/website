// Minecraft's world loading map, for while a skin loads: chunks fill in from
// the middle, going from gray to blue to green to white.
import styles from "./minecraft.module.css";

const SIZE = 9;
const MIDDLE = (SIZE - 1) / 2;
const CHUNKS = Array.from({ length: SIZE * SIZE }, (_, i) => {
  const x = i % SIZE;
  const y = Math.floor(i / SIZE);
  // Uneven edges, the same every time so the server and browser agree.
  const uneven = ((x * 7 + y * 13 + x * y * 5) % 6) * 0.05;
  return { x, y, delay: Math.hypot(x - MIDDLE, y - MIDDLE) * 0.13 + uneven };
});

/// `tall` gives it the shape of a whole player, with the map in the middle.
export default function Chunks({ tall = false }: { tall?: boolean }) {
  return (
    <svg
      viewBox={tall ? "-3.5 -11.5 16 32" : `0 0 ${SIZE} ${SIZE}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={styles.chunks}
    >
      {CHUNKS.map(({ x, y, delay }) => (
        <rect key={`${x} ${y}`} x={x} y={y} width="1" height="1" style={{ animationDelay: `${delay.toFixed(2)}s` }} />
      ))}
    </svg>
  );
}
