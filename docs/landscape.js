// A fixed seed keeps the sky still across redraws, replays and video frames.
function sky(ctx, w, h, horizon) {
  const night = ctx.createLinearGradient(0, 0, 0, horizon);
  night.addColorStop(0, "#030711");
  night.addColorStop(0.5, "#071222");
  night.addColorStop(0.85, "#092537");
  night.addColorStop(1, "#0b4b56");
  ctx.fillStyle = night;
  ctx.fillRect(0, 0, w, h);

  let seed = 827;
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  for (let i = 0; i < w * horizon / 1150; i++) {
    const x = Math.round(random() * w), y = Math.round(random() * horizon);
    const light = random() ** 3;
    ctx.fillStyle = "#b9edff";
    ctx.globalAlpha = 0.18 + light * 0.75;
    ctx.fillRect(x, y, 1, 1);
    if (light > 0.92) {
      ctx.globalAlpha = 0.38;
      ctx.fillRect(x - 1, y, 3, 1);
      ctx.fillRect(x, y - 1, 1, 3);
      if (light > 0.986) {
        ctx.globalAlpha = 0.2;
        ctx.fillRect(x - 3, y, 7, 1);
        ctx.fillRect(x, y - 3, 1, 7);
      }
    }
  }
  ctx.globalAlpha = 1;
}

// Draw the height field back to front. Each row occludes the grid behind it.
// The outer edges rise into ridges and the center opens onto the horizon.
function terrain(ctx, w, h, horizon) {
  const width = Math.max(w, h * 1.25);
  const columns = 90;
  const color = ctx.createLinearGradient(0, horizon, 0, h);
  color.addColorStop(0, "#0a3643");
  color.addColorStop(0.35, "#052030");
  color.addColorStop(1, "#040a15");
  const ridge = ctx.createLinearGradient(0, horizon - h * 0.15, 0, h);
  ridge.addColorStop(0, "#35ffe0");
  ridge.addColorStop(0.3, "#16bfc4");
  ridge.addColorStop(0.55, "#18829e");
  ridge.addColorStop(1, "#25558a");

  let last;
  for (let r = 0; r <= 54; r++) {
    const depth = 1 / (1 - r / 64);
    const t = (depth - 1) / 5.4;
    const y = horizon + t * (h - horizon + 2);
    const step = width / 160 * depth;
    const row = [];
    for (let i = -columns; i <= columns; i++) {
      const u = i * step / width;
      const x = w / 2 + u * width;
      const wave =
        0.59 + 0.23 * Math.sin(u * 24 + r * 0.19) +
        0.12 * Math.sin(u * 48 - r * 0.24) +
        0.06 * Math.cos(u * 85 + r * 0.12);
      const amplitude = Math.min(1, Math.abs(u) ** 2 * 5) * Math.max(0, 1 - t * 2.8);
      row.push([x, y - h * 0.196 * amplitude * wave]);
    }
    ctx.beginPath();
    for (const [x, y] of row) ctx.lineTo(x, y);
    ctx.lineTo(w * 2, h);
    ctx.lineTo(-w, h);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    for (const [x, y] of row) ctx.lineTo(x, y);
    ctx.lineWidth = r % 4 === 0 ? 1 : 0.7;
    ctx.strokeStyle = ridge;
    ctx.globalAlpha = r % 4 === 0 ? 0.68 : 0.33;
    ctx.stroke();
    if (last) {
      ctx.beginPath();
      for (let j = 0; j < row.length; j += 2) {
        ctx.moveTo(...last[j]);
        ctx.lineTo(...row[j]);
      }
      ctx.globalAlpha = 0.37;
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    last = row;
  }
  const light = ctx.createLinearGradient(0, horizon - h * 0.12, 0, horizon + h * 0.12);
  light.addColorStop(0, "#00e1ce00");
  light.addColorStop(0.46, "#00e1ce25");
  light.addColorStop(0.5, "#55ffe545");
  light.addColorStop(0.56, "#00e1ce20");
  light.addColorStop(1, "#00e1ce00");
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
}

const scenes = new WeakMap();
export function landscape(ctx, w, h, camera) {
  // The stationary launch screen needs no backing image.
  if (!camera) {
    const horizon = h * 0.8;
    sky(ctx, w, h, horizon);
    terrain(ctx, w, h, horizon);
    return;
  }
  // Overscan once, then pan in whole backing pixels to avoid filtering fine
  // lines. A 4K export uses the same geometry at twice the pixel density.
  const { width, height } = ctx.canvas;
  const padX = Math.ceil(width * 0.09), padY = Math.ceil(height * 0.06);
  let scene = scenes.get(ctx);
  if (!scene || scene.w !== w || scene.h !== h ||
      scene.width !== width || scene.height !== height) {
    const image = document.createElement("canvas");
    image.width = width + 2 * padX;
    image.height = height + 2 * padY;
    const layer = image.getContext("2d");
    layer.scale(width / w, height / h);
    const sw = image.width * w / width, sh = image.height * h / height;
    const horizon = h * 0.815 + padY * h / height;
    sky(layer, sw, sh, horizon);
    terrain(layer, sw, sh, horizon);
    scene = { image, w, h, width, height };
    scenes.set(ctx, scene);
  }
  const x = Math.round(padX * (1 + camera.yaw));
  const y = Math.round(padY * (1 - camera.pitch / 2));
  ctx.drawImage(scene.image, x, y, width, height, 0, 0, w, h);
}
