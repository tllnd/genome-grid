import { clamp } from "./reference.mjs";

const rad = Math.PI / 180;

// Project gravity into screen axes first. Subtracting raw Euler angles makes
// the direction flip at the portrait/landscape seam and near vertical.
export function screenTilt(beta, gamma, angle) {
  if (![beta, gamma, angle].every(Number.isFinite)) return null;
  const right = Math.sin(gamma * rad) * Math.cos(beta * rad);
  const down = Math.sin(beta * rad);
  const front = Math.cos(gamma * rad) * Math.cos(beta * rad);
  const sin = Math.sin(angle * rad), cos = Math.cos(angle * rad);
  const x = right * cos - down * sin;
  const y = right * sin + down * cos;
  return {
    x: Math.atan2(x, Math.hypot(y, front)) / rad,
    y: Math.atan2(y, front) / rad,
  };
}

// A small resting zone absorbs hand tremor. Ease into motion and reach full
// speed at 22 degrees, independently of the sensor reporting frequency.
export function tiltAxis(value, neutral) {
  const delta = (value - neutral + 540) % 360 - 180;
  const amount = clamp((Math.abs(delta) - 4) / 18, 0, 1);
  return amount ? Math.sign(delta) * amount ** 1.5 : 0;
}

export function tiltNavigation(scene, pan) {
  const controls = document.getElementById("motion");
  const toggle = document.getElementById("tilt");
  const recenter = document.getElementById("recenter");
  const status = document.getElementById("tilt-status");
  if (navigator.maxTouchPoints || matchMedia("(any-pointer: coarse)").matches)
    controls.hidden = false;

  let session = 0, active = false, inView = true, timer;
  let current, neutral, angle, frame, lastTime, dx = 0, dy = 0;
  const reset = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    dx = dy = 0;
    neutral = current;
  };
  function disable(message = "") {
    session++;
    active = false;
    clearTimeout(timer);
    window.removeEventListener("deviceorientation", read);
    current = null;
    reset();
    toggle.setAttribute("aria-pressed", "false");
    toggle.textContent = "Tilt to pan";
    recenter.hidden = true;
    status.textContent = message;
  }
  function step(time) {
    frame = 0;
    const seconds = clamp(time - lastTime, 0, 50) / 1000;
    lastTime = time;
    const ease = 1 - Math.exp(-seconds / 0.085);
    const x = tiltAxis(current.x, neutral.x);
    const y = tiltAxis(current.y, neutral.y);
    dx = x ? dx + (x - dx) * ease : 0;
    dy = y ? dy + (y - dy) * ease : 0;
    if (!x && !y) return;
    pan(dx * seconds, dy * seconds);
    frame = requestAnimationFrame(step);
  }
  function read(event) {
    const nextAngle = screen.orientation?.angle ?? window.orientation ?? 0;
    const tilt = screenTilt(event.beta, event.gamma, nextAngle);
    if (!tilt) {
      if (current) disable("Tilt readings stopped. You can still drag to pan.");
      return;
    }
    current = tilt;
    if (!neutral || angle !== nextAngle || !inView) {
      clearTimeout(timer);
      angle = nextAngle;
      reset();
      recenter.hidden = false;
      status.textContent = "Tip to move. Return to this angle to stop.";
      return;
    }
    if (!frame && (tiltAxis(tilt.x, neutral.x) || tiltAxis(tilt.y, neutral.y))) {
      lastTime = performance.now();
      frame = requestAnimationFrame(step);
    }
  }

  toggle.onclick = async () => {
    if (active) return disable();
    if (!window.isSecureContext) return disable("Open the viewer over HTTPS to use tilt.");
    const sensor = window.DeviceOrientationEvent;
    if (!sensor) return disable("Tilt is unavailable in this browser. Drag to pan.");
    const ticket = ++session;
    active = true;
    toggle.setAttribute("aria-pressed", "true");
    toggle.textContent = "Stop tilt";
    status.textContent = "Hold your phone at a comfortable angle.";
    try {
      if (sensor.requestPermission && await sensor.requestPermission() !== "granted") {
        if (session === ticket) disable("Motion access denied. Drag to pan.");
        return;
      }
    } catch {
      if (session === ticket) disable("Unable to access motion sensors. Drag to pan.");
      return;
    }
    if (session !== ticket) return;
    window.addEventListener("deviceorientation", read);
    timer = setTimeout(() => disable("No tilt readings received. Drag to pan."), 4000);
  };
  recenter.onclick = reset;
  new IntersectionObserver(([entry]) => {
    inView = entry.intersectionRatio >= 0.45;
    if (!inView) reset();
  }, { threshold: 0.45 }).observe(scene);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) disable();
  });
  window.addEventListener("pagehide", () => disable());
  return { disable, reset };
}
