// Touch controls: a floating virtual joystick on the left half of the screen.
// Put a thumb down anywhere on the left half and drag; the stick appears under the thumb.
// A quick tap without dragging (anywhere) still means "walk to here".

const MAX_R = 56; // px the knob can travel from the base
const DEAD = 0.18; // ignore tiny drags

export const stick = { dx: 0, dy: 0, active: false };

export function initJoystick(canvas: HTMLCanvasElement, onTap: (x: number, y: number) => void, enabled: () => boolean): void {
  const base = document.getElementById("stick")!;
  const knob = document.getElementById("stick-knob")!;
  let id = -1;
  let ox = 0;
  let oy = 0;
  let t0 = 0;
  let moved = 0;

  const place = (x: number, y: number) => {
    base.style.left = `${x}px`;
    base.style.top = `${y}px`;
  };
  const rest = () => {
    // resting spot: bottom-left, where the thumb usually is
    base.classList.remove("live");
    knob.style.transform = "translate(-50%, -50%)";
    base.style.left = "";
    base.style.top = "";
  };

  canvas.addEventListener("pointerdown", (e) => {
    if (!enabled()) return;
    if (e.pointerType !== "touch" && e.pointerType !== "pen") {
      onTap(e.clientX, e.clientY);
      return;
    }
    if (id !== -1) return; // one stick at a time; the other thumb uses buttons
    if (e.clientX > innerWidth * 0.5) {
      onTap(e.clientX, e.clientY);
      return;
    }
    id = e.pointerId;
    ox = e.clientX;
    oy = e.clientY;
    t0 = performance.now();
    moved = 0;
    place(ox, oy);
    base.classList.add("live");
    try { canvas.setPointerCapture(id); } catch { /* not supported */ }
    e.preventDefault();
  });

  canvas.addEventListener("pointermove", (e) => {
    if (e.pointerId !== id) return;
    let vx = e.clientX - ox;
    let vy = e.clientY - oy;
    const d = Math.hypot(vx, vy);
    moved = Math.max(moved, d);
    if (d > MAX_R) { vx = (vx / d) * MAX_R; vy = (vy / d) * MAX_R; }
    knob.style.transform = `translate(calc(-50% + ${vx}px), calc(-50% + ${vy}px))`;
    const m = Math.min(1, d / MAX_R);
    if (m < DEAD) { stick.dx = 0; stick.dy = 0; stick.active = false; return; }
    stick.dx = vx / Math.max(1, Math.hypot(vx, vy)) * Math.min(1, (m - DEAD) / (1 - DEAD) * 1.25);
    stick.dy = vy / Math.max(1, Math.hypot(vx, vy)) * Math.min(1, (m - DEAD) / (1 - DEAD) * 1.25);
    stick.active = true;
  });

  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    const tap = moved < 10 && performance.now() - t0 < 300;
    id = -1;
    stick.dx = 0;
    stick.dy = 0;
    stick.active = false;
    rest();
    if (tap) onTap(ox, oy);
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
}
