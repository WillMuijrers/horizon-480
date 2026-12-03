// Grote neon toerenteller (canvas 2D) met schakellampjes.

const MAX = 9000;
const A0 = Math.PI * 0.75;
const SWEEP = Math.PI * 1.5;
const ang = (r) => A0 + SWEEP * Math.min(Math.max(r, 0), MAX) / MAX;

export function drawTach(cv, rpm, gear, time, redline) {
  const g = cv.getContext('2d');
  const W = cv.width;
  const cx = W / 2, cy = W / 2 + 14, R = W * 0.4;
  g.clearRect(0, 0, W, W);
  g.lineCap = 'butt';

  // achtergrond
  g.save();
  const bg = g.createRadialGradient(cx, cy, R * 0.1, cx, cy, R + 24);
  bg.addColorStop(0, 'rgba(60,0,90,.85)');
  bg.addColorStop(1, 'rgba(10,0,30,.55)');
  g.beginPath(); g.arc(cx, cy, R + 24, 0, Math.PI * 2);
  g.fillStyle = bg; g.fill();
  g.lineWidth = 3; g.strokeStyle = '#21f6ff'; g.shadowColor = '#21f6ff'; g.shadowBlur = 16; g.stroke();
  g.restore();

  const band = (r0, r1, col, w, rad, blur = 0) => {
    g.save();
    g.beginPath(); g.arc(cx, cy, rad, ang(r0), ang(r1));
    g.strokeStyle = col; g.lineWidth = w; g.shadowColor = col; g.shadowBlur = blur; g.stroke();
    g.restore();
  };
  band(0, MAX, 'rgba(255,255,255,.07)', 20, R - 8);
  band(redline, MAX, 'rgba(255,30,80,.45)', 20, R - 8);

  // live vulling
  const hot = rpm > redline - 400;
  const fillCol = hot ? '#ff2a6d' : rpm > 6000 ? '#ff2fd0' : '#21f6ff';
  const grad = g.createLinearGradient(cx - R, cy, cx + R, cy - R);
  grad.addColorStop(0, '#21f6ff'); grad.addColorStop(0.6, '#b04dff'); grad.addColorStop(1, fillCol);
  band(0, rpm, grad, 20, R - 8, 18);

  // streepjes
  for (let r = 0; r <= MAX; r += 250) {
    const a = ang(r);
    const major = r % 1000 === 0, mid = r % 500 === 0;
    const len = major ? 24 : mid ? 14 : 7;
    const r1 = R - 22, r0 = r1 - len;
    g.save();
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    const red = r >= redline;
    g.strokeStyle = red ? '#ff3b6b' : '#e9d7ff';
    g.lineWidth = major ? 4 : 2;
    g.shadowColor = red ? '#ff2050' : '#ff2fd0'; g.shadowBlur = major ? 10 : 0;
    g.stroke();
    g.restore();
  }

  // cijfers
  g.save();
  g.font = `900 ${Math.round(W * 0.062)}px Orbitron, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= 9; i++) {
    const a = ang(i * 1000), rr = R - 66;
    g.fillStyle = i * 1000 >= redline ? '#ff4d7a' : '#ffffff';
    g.shadowColor = '#ff2fd0'; g.shadowBlur = 8;
    g.fillText(String(i), cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.font = `700 ${Math.round(W * 0.03)}px Orbitron, sans-serif`;
  g.fillStyle = '#21f6ff'; g.shadowColor = '#21f6ff';
  g.fillText('×1000 r/min', cx, cy + R * 0.62);
  g.restore();

  // schakellampjes
  const flash = rpm >= redline - 350;
  const blink = Math.floor(time * 14) % 2 === 0;
  const n = 10, ly = cy - R * 0.44, spread = R * 0.95;
  for (let i = 0; i < n; i++) {
    const thr = 5000 + i * ((redline - 450 - 5000) / (n - 1));
    const on = rpm >= thr;
    let col = i < 4 ? '#39ff88' : i < 7 ? '#ffe45e' : '#ff2a55';
    if (flash) col = blink ? '#21f6ff' : '#ffffff';
    const x = cx - spread / 2 + (spread / (n - 1)) * i;
    g.save();
    g.beginPath(); g.arc(x, ly, W * 0.016, 0, Math.PI * 2);
    g.fillStyle = on || (flash && blink) ? col : 'rgba(255,255,255,.12)';
    if (on) { g.shadowColor = col; g.shadowBlur = 16; }
    g.fill();
    g.restore();
  }

  // naald
  const a = ang(rpm);
  g.save();
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(cx - Math.cos(a) * 22, cy - Math.sin(a) * 22);
  g.lineTo(cx + Math.cos(a) * (R - 14), cy + Math.sin(a) * (R - 14));
  g.strokeStyle = '#ffe45e'; g.lineWidth = 6; g.shadowColor = '#ffb800'; g.shadowBlur = 20;
  g.stroke();
  g.beginPath(); g.arc(cx, cy, 16, 0, Math.PI * 2);
  g.fillStyle = '#1a0033'; g.fill();
  g.lineWidth = 3; g.strokeStyle = '#ff2fd0'; g.stroke();
  g.restore();

  // versnelling
  g.save();
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 italic ${Math.round(W * 0.24)}px Orbitron, sans-serif`;
  const gg = g.createLinearGradient(0, cy - W * 0.05, 0, cy + W * 0.25);
  gg.addColorStop(0, '#ffffff'); gg.addColorStop(0.4, '#ffe45e'); gg.addColorStop(1, '#ff2fd0');
  g.fillStyle = gg; g.shadowColor = '#ff2fd0'; g.shadowBlur = 24;
  g.fillText(String(gear), cx, cy + W * 0.14);
  g.font = `700 ${Math.round(W * 0.028)}px Orbitron, sans-serif`;
  g.fillStyle = '#21f6ff'; g.shadowColor = '#21f6ff'; g.shadowBlur = 8;
  g.fillText('ＧＥＡＲ', cx, cy + W * 0.03);
  if (flash) {
    g.font = `900 ${Math.round(W * 0.05)}px Orbitron, sans-serif`;
    g.fillStyle = blink ? '#21f6ff' : '#ffffff';
    g.shadowColor = '#21f6ff'; g.shadowBlur = 20;
    g.fillText('▲ SHIFT', cx, cy - R * 0.22);
  }
  g.restore();
}
