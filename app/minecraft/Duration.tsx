"use client";

// How long a friend is whitelisted for: a number with its own up and down
// buttons, and an hours or days menu. The browser's own versions can't be
// made to match the page.
import { KeyboardEvent, useEffect, useRef, useState } from "react";

import { MAX_GUEST_DAYS, MAX_GUEST_HOURS } from "@/lib/minecraft/guests";
import styles from "./minecraft.module.css";

const UNITS = ["hours", "days"] as const;
export type Unit = (typeof UNITS)[number];
const MAX: Record<Unit, number> = { hours: MAX_GUEST_HOURS, days: MAX_GUEST_DAYS };

export default function Duration({
  id,
  amount,
  unit,
  disabled,
  onChange,
}: {
  id: string;
  amount: string;
  unit: Unit;
  disabled: boolean;
  onChange(amount: string, unit: Unit): void;
}) {
  const max = MAX[unit];
  const value = Number(amount);
  const step = (by: number) =>
    onChange(String(Math.min(max, Math.max(1, Math.round(value || 0) + by))), unit);

  return (
    <div className={styles.duration}>
      <div className={styles.stepper}>
        <input
          id={id}
          type="number"
          inputMode="numeric"
          min={1}
          max={max}
          step={1}
          required
          value={amount}
          onChange={(event) => onChange(event.target.value, unit)}
          disabled={disabled}
        />
        {/* Out of the tab order: the arrow keys already do this in the box. */}
        <button type="button" tabIndex={-1} aria-label="More" disabled={disabled || value >= max} onClick={() => step(1)}>
          <span aria-hidden="true" className={styles.arrowUp} />
        </button>
        <button type="button" tabIndex={-1} aria-label="Less" disabled={disabled || value <= 1} onClick={() => step(-1)}>
          <span aria-hidden="true" className={styles.arrowDown} />
        </button>
      </div>
      <UnitMenu
        id={`${id}-unit`}
        unit={unit}
        disabled={disabled}
        // 100 hours has no meaning as 100 days.
        onPick={(next) => onChange(value > MAX[next] ? String(MAX[next]) : amount, next)}
      />
    </div>
  );
}

function UnitMenu({
  id,
  unit,
  disabled,
  onPick,
}: {
  id: string;
  unit: Unit;
  disabled: boolean;
  onPick(unit: Unit): void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [marked, setMarked] = useState(0);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function show() {
    setMarked(UNITS.indexOf(unit));
    setOpen(true);
  }

  function pick(index: number) {
    onPick(UNITS[index]);
    setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent) {
    const { key } = event;
    if (key === "Tab") return setOpen(false);
    if (!["ArrowUp", "ArrowDown", "Home", "End", "Enter", " ", "Escape"].includes(key)) return;
    if (key === "Escape" && !open) return;
    event.preventDefault();
    if (key === "Escape") setOpen(false);
    else if (!open) show();
    else if (key === "Enter" || key === " ") pick(marked);
    else if (key === "ArrowUp" || key === "Home") setMarked(key === "Home" ? 0 : Math.max(0, marked - 1));
    else setMarked(key === "End" ? UNITS.length - 1 : Math.min(UNITS.length - 1, marked + 1));
  }

  return (
    <div ref={root} className={styles.unitMenu}>
      <button
        type="button"
        role="combobox"
        aria-label="Hours or days"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${UNITS[marked]}` : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        onBlur={() => setOpen(false)}
      >
        {unit}
        <span aria-hidden="true" className={styles.arrowDown} />
      </button>
      <ul id={`${id}-list`} role="listbox" aria-label="Hours or days" hidden={!open}>
        {UNITS.map((option, index) => (
          <li
            key={option}
            id={`${id}-${option}`}
            role="option"
            aria-selected={option === unit}
            data-marked={index === marked}
            onPointerEnter={() => setMarked(index)}
            // Keeps focus on the button, so its blur doesn't close the menu first.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(index)}
          >
            {option}
          </li>
        ))}
      </ul>
    </div>
  );
}
