// debugOverlay.js — draws the motion engine's PROJECTOR-space activity grid
// and detection points straight onto the stage. Used by the "Debug overlay on
// stage" setting and by the post-calibration check view, so you can wave at
// the wall and see whether the highlighted cells line up with your hand.

export function drawProjectorGrid(ctx, motion, w, h, { label = null } = {}) {
  const sig = motion.signal;
  const gw = sig.gridW;
  const gh = sig.gridH;
  const cw = w / gw;
  const ch = h / gh;

  ctx.save();
  ctx.globalCompositeOperation = 'source-over';

  // Active cells
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const v = sig.grid[gy * gw + gx];
      if (v < 0.04) continue;
      ctx.fillStyle = `rgba(255, 220, 90, ${Math.min(0.55, v * 0.7)})`;
      ctx.fillRect(gx * cw, gy * ch, cw, ch);
    }
  }

  // Grid lines + projection border
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let gx = 1; gx < gw; gx++) { ctx.moveTo(gx * cw, 0); ctx.lineTo(gx * cw, h); }
  for (let gy = 1; gy < gh; gy++) { ctx.moveTo(0, gy * ch); ctx.lineTo(w, gy * ch); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 230, 110, 0.9)';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);

  // Detection points
  ctx.font = 'bold 14px ui-monospace, monospace';
  ctx.textAlign = 'left';
  for (const p of sig.points) {
    if (!p.alive) continue;
    const x = p.x * w, y = p.y * h;
    ctx.strokeStyle = '#7bf0c8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x - 14, y); ctx.lineTo(x + 14, y);
    ctx.moveTo(x, y - 14); ctx.lineTo(x, y + 14);
    ctx.stroke();
    ctx.fillStyle = '#7bf0c8';
    ctx.fillText(`#${p.id}`, x + 10, y - 10);
  }

  // Centroid of all in-projection activity
  if (sig.level > 0.01) {
    ctx.fillStyle = 'rgba(255, 120, 200, 0.9)';
    ctx.beginPath();
    ctx.arc(sig.centroid.x * w, sig.centroid.y * h, 7, 0, Math.PI * 2);
    ctx.fill();
  }

  if (label) {
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.strokeText(label, w / 2, h - 40);
    ctx.fillStyle = '#fff';
    ctx.fillText(label, w / 2, h - 40);
  }
  ctx.restore();
}
