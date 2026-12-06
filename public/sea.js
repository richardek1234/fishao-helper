// Animované pozadie: more, do ktorého sa pri scrollovaní "ponáraš" –
// hore svetlejšia voda so slnečnými lúčmi, dole tma so svetielkujúcim planktónom. Všade bublinky.
const canvas = document.createElement('canvas');
canvas.id = 'sea';
canvas.setAttribute('aria-hidden', 'true');
document.body.prepend(canvas);
const ctx = canvas.getContext('2d');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

// farba vody podľa hĺbky 0 (hladina) … 1 (dno)
const STOPS = [
  [0, [26, 120, 170]],
  [0.22, [13, 84, 134]],
  [0.5, [7, 48, 86]],
  [0.78, [4, 24, 48]],
  [1, [2, 8, 18]],
];
function water(d) {
  d = Math.min(1, Math.max(0, d));
  let i = 1;
  while (i < STOPS.length - 1 && STOPS[i][0] < d) i++;
  const [d0, a] = STOPS[i - 1];
  const [d1, b] = STOPS[i];
  const t = (d - d0) / (d1 - d0);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(',')})`;
}

let W = 0, H = 0, dpr = 1;
const rand = (a, b) => a + Math.random() * (b - a);
const bubbles = Array.from({ length: 46 }, () => ({ x: Math.random(), y: Math.random(), r: rand(1.5, 8), v: rand(0.02, 0.07), phase: rand(0, 6.28), sway: rand(4, 18) }));
const glows = Array.from({ length: 16 }, () => ({ x: Math.random(), y: Math.random(), r: rand(30, 110), vx: rand(-0.004, 0.004), vy: rand(-0.006, -0.001), hue: rand(190, 215), phase: rand(0, 6.28) }));
const rays = Array.from({ length: 7 }, (_, i) => ({ x: 0.05 + i * 0.15 + rand(-0.04, 0.04), w: rand(0.03, 0.09), phase: rand(0, 6.28) }));

function resize() {
  dpr = Math.min(1.5, devicePixelRatio || 1);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Ako hlboko sme: 0 hore na stránke, 1 úplne dole. Krátke stránky ostávajú plytko. */
function depth() {
  const max = document.documentElement.scrollHeight - H;
  return max > 40 ? Math.min(1, scrollY / Math.max(max, 1800)) : 0;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const t = now / 1000;
  const d = depth();

  // voda: okno ukazuje výrez hĺbky d … d + 0.35
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, water(d * 0.8));
  g.addColorStop(0.55, water(d * 0.8 + 0.2));
  g.addColorStop(1, water(d * 0.8 + 0.38));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // slnečné lúče – len pri hladine
  const sun = Math.max(0, 1 - d * 2.6);
  if (sun > 0.01) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const r of rays) {
      const x = (r.x + Math.sin(t * 0.12 + r.phase) * 0.02) * W;
      const w = r.w * W;
      const lg = ctx.createLinearGradient(0, 0, 0, H * 0.9);
      lg.addColorStop(0, `rgba(150, 225, 255, ${0.13 * sun * (0.7 + 0.3 * Math.sin(t * 0.5 + r.phase))})`);
      lg.addColorStop(1, 'rgba(150, 225, 255, 0)');
      ctx.fillStyle = lg;
      ctx.beginPath();
      ctx.moveTo(x - w * 0.3, -10);
      ctx.lineTo(x + w * 0.7, -10);
      ctx.lineTo(x + w * 1.6 - W * 0.12, H * 0.9);
      ctx.lineTo(x - w * 1.2 - W * 0.12, H * 0.9);
      ctx.fill();
    }
    ctx.restore();
  }

  // svetielkujúci planktón – čím hlbšie, tým výraznejší
  const glowA = 0.05 + d * 0.22;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of glows) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.y < -0.2) { p.y = 1.2; p.x = Math.random(); }
    if (p.x < -0.2) p.x = 1.2; else if (p.x > 1.2) p.x = -0.2;
    const a = glowA * (0.6 + 0.4 * Math.sin(t * 0.4 + p.phase));
    const x = p.x * W, y = p.y * H;
    const rg = ctx.createRadialGradient(x, y, 0, x, y, p.r);
    rg.addColorStop(0, `hsla(${p.hue}, 95%, 62%, ${a})`);
    rg.addColorStop(1, `hsla(${p.hue}, 95%, 62%, 0)`);
    ctx.fillStyle = rg;
    ctx.fillRect(x - p.r, y - p.r, p.r * 2, p.r * 2);
  }
  ctx.restore();

  // bublinky
  ctx.lineWidth = 1;
  for (const b of bubbles) {
    b.y -= b.v * dt * (0.6 + b.r / 8);
    if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
    const x = b.x * W + Math.sin(t * 0.9 + b.phase) * b.sway;
    const y = b.y * H;
    const a = 0.16 + (b.r / 8) * 0.22;
    ctx.beginPath();
    ctx.arc(x, y, b.r, 0, 6.283);
    ctx.fillStyle = `rgba(190, 235, 255, ${a * 0.22})`;
    ctx.fill();
    ctx.strokeStyle = `rgba(200, 240, 255, ${a})`;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x - b.r * 0.35, y - b.r * 0.35, Math.max(0.6, b.r * 0.22), 0, 6.283);
    ctx.fillStyle = `rgba(255, 255, 255, ${a * 1.3})`;
    ctx.fill();
  }

  if (!still && !document.hidden) requestAnimationFrame(frame);
}

const kick = () => requestAnimationFrame((n) => { last = n; frame(n); });
addEventListener('resize', () => { resize(); if (still) kick(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !still) kick(); });
if (still) addEventListener('scroll', kick, { passive: true });
resize();
kick();
