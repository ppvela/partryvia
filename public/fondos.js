'use strict';
/* Fondos tiernos de las criaturitas: animados en canvas y estáticos.
   Se eligen al crear la sala; en pantalla central lucen en la TV.
   Los ids viejos de Halloween se traducen a su equivalente tierno. */
const FONDOS = [
  { id: 'nubes', nombre: '☁️ Nubes de algodón (animado)', animado: true },
  { id: 'burbujas', nombre: '🫧 Burbujas de colores (animado)', animado: true },
  { id: 'estrellas', nombre: '✨ Estrellas y destellos (animado)', animado: true },
  { id: 'arcoiris', nombre: '🌈 Arcoíris suave (animado)', animado: true },
  { id: 'confeti', nombre: '🎉 Confeti de fiesta (animado)', animado: true },
  { id: 'pradera', nombre: '🌼 Pradera con flores (estático)', animado: false },
  { id: 'cielo', nombre: '🩵 Cielo de tarde (estático)', animado: false },
  { id: 'dulce', nombre: '🍭 Mundo dulce (estático)', animado: false },
  { id: 'bosque', nombre: '🌲 Bosque amable (estático)', animado: false },
  { id: 'clasico', nombre: '✨ Clásico criaturitas (estático)', animado: false },
];
const FONDOS_VIEJOS = {
  murcielagos: 'estrellas', niebla: 'nubes', calabazas: 'confeti',
  pocion: 'burbujas', cripta: 'clasico', castillo: 'cielo',
  laboratorio: 'dulce',
};
function normalizarFondo(id) {
  if (FONDOS.some((f) => f.id === id)) return id;
  return FONDOS_VIEJOS[id] || 'nubes';
}

let fondoActual = null;
let fondoAnimacion = null;

function aplicarFondo(id) {
  id = normalizarFondo(id);
  if (id === fondoActual) return;
  fondoActual = id;
  document.body.dataset.fondo = id;
  const canvas = document.getElementById('fondo-canvas');
  if (fondoAnimacion) cancelAnimationFrame(fondoAnimacion);
  fondoAnimacion = null;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const tema = FONDOS.find((f) => f.id === id);
  if (!tema.animado) { ctx.clearRect(0, 0, canvas.width, canvas.height); return; }

  const ajustar = () => { canvas.width = innerWidth; canvas.height = innerHeight; };
  ajustar();
  const azar = (min, max) => min + Math.random() * (max - min);
  const PASTEL = ['#ffb3d1', '#7fd4ff', '#ffd93d', '#8fe388', '#cdbcf5', '#ff9a8a'];
  const destellos = Array.from({ length: 70 }, () => ({
    x: Math.random(), y: Math.random(), r: azar(1, 3.2),
    fase: azar(0, 6.28), color: PASTEL[Math.floor(Math.random() * PASTEL.length)],
  }));
  const nubes = Array.from({ length: 12 }, () => ({
    x: Math.random(), y: azar(0.02, 0.9), v: azar(0.00008, 0.0003),
    tam: azar(46, 120), alfa: azar(0.10, 0.24),
  }));
  const burbujas = Array.from({ length: 46 }, () => ({
    x: Math.random(), y: Math.random(), r: azar(6, 30),
    v: azar(0.0004, 0.0014), fase: azar(0, 6.28),
    color: PASTEL[Math.floor(Math.random() * PASTEL.length)],
  }));
  const confetis = Array.from({ length: 80 }, () => ({
    x: Math.random(), y: Math.random(), v: azar(0.0007, 0.0018),
    tam: azar(6, 13), fase: azar(0, 6.28),
    color: PASTEL[Math.floor(Math.random() * PASTEL.length)],
  }));
  let fugaz = null;

  const dibujarNube = (x, y, tam, alfa) => {
    ctx.save();
    ctx.fillStyle = `rgba(255,244,252,${alfa})`;
    for (const [dx, dy, r] of [[-0.55, 0.12, 0.42], [0, -0.14, 0.58], [0.55, 0.12, 0.44], [0, 0.22, 0.5]]) {
      ctx.beginPath();
      ctx.arc(x + dx * tam, y + dy * tam, r * tam, 0, 6.29);
      ctx.fill();
    }
    ctx.restore();
  };
  const dibujarDestellos = (t, W, H) => {
    for (const p of destellos) {
      const brillo = 0.3 + 0.7 * Math.abs(Math.sin(t / 900 + p.fase));
      ctx.save();
      ctx.globalAlpha = brillo;
      ctx.fillStyle = p.color;
      ctx.beginPath(); ctx.arc(p.x * W, p.y * H, p.r, 0, 6.29); ctx.fill();
      ctx.restore();
    }
  };

  const paso = (t) => {
    if (fondoActual !== id) return;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    if (id === 'nubes' || id === 'arcoiris') {
      for (const n of nubes) {
        n.x += n.v;
        if (n.x > 1.25) { n.x = -0.25; n.y = azar(0.02, 0.9); }
        dibujarNube(n.x * W, n.y * H, n.tam, n.alfa);
      }
    }
    if (id === 'arcoiris') {
      const cx = W * 0.5, cy = H * 1.02;
      const colores = ['rgba(255,120,150,.30)', 'rgba(255,180,92,.30)',
        'rgba(255,217,61,.30)', 'rgba(143,227,136,.30)',
        'rgba(127,212,255,.30)', 'rgba(205,188,245,.30)'];
      colores.forEach((color, i) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.min(W, H) * 0.045;
        ctx.beginPath();
        ctx.arc(cx, cy, Math.min(W, H) * (0.78 - i * 0.048), Math.PI, 2 * Math.PI);
        ctx.stroke();
      });
      dibujarDestellos(t, W, H);
    } else if (id === 'burbujas') {
      for (const b of burbujas) {
        b.y -= b.v;
        b.x += Math.sin(t / 900 + b.fase) * 0.00035;
        if (b.y < -0.05) { b.y = 1.05; b.x = Math.random(); }
        const x = b.x * W, y = b.y * H;
        ctx.save();
        ctx.strokeStyle = b.color;
        ctx.globalAlpha = 0.55;
        ctx.lineWidth = 2;
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.beginPath(); ctx.arc(x, y, b.r, 0, 6.29); ctx.fill(); ctx.stroke();
        ctx.globalAlpha = 0.85;
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(x - b.r * 0.35, y - b.r * 0.35, b.r * 0.18, 0, 6.29); ctx.fill();
        ctx.restore();
      }
    } else if (id === 'estrellas') {
      dibujarDestellos(t, W, H);
      // luna sonriente
      const lx = W * 0.84, ly = H * 0.17, lr = Math.min(W, H) * 0.085;
      ctx.save();
      const halo = ctx.createRadialGradient(lx, ly, lr * 0.4, lx, ly, lr * 2.8);
      halo.addColorStop(0, 'rgba(255,240,190,0.45)');
      halo.addColorStop(1, 'rgba(255,240,190,0)');
      ctx.fillStyle = halo;
      ctx.beginPath(); ctx.arc(lx, ly, lr * 2.8, 0, 6.29); ctx.fill();
      ctx.fillStyle = '#ffeec2';
      ctx.beginPath(); ctx.arc(lx, ly, lr, 0, 6.29); ctx.fill();
      ctx.strokeStyle = '#8a6d3b'; ctx.lineWidth = 3; ctx.lineCap = 'round';
      for (const lado of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(lx + lado * lr * 0.34, ly - lr * 0.08, lr * 0.16, Math.PI * 1.1, Math.PI * 1.9);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(lx, ly + lr * 0.12, lr * 0.3, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,159,184,0.8)';
      for (const lado of [-1, 1]) {
        ctx.beginPath();
        ctx.arc(lx + lado * lr * 0.58, ly + lr * 0.28, lr * 0.16, 0, 6.29);
        ctx.fill();
      }
      ctx.restore();
      if (!fugaz && Math.random() < 0.008) {
        fugaz = { x: azar(0.2, 0.95), y: azar(0.02, 0.3), v: azar(0.008, 0.014) };
      }
      if (fugaz) {
        fugaz.x -= fugaz.v; fugaz.y += fugaz.v * 0.55;
        const grad = ctx.createLinearGradient(fugaz.x * W, fugaz.y * H,
          (fugaz.x + 0.14) * W, (fugaz.y - 0.077) * H);
        grad.addColorStop(0, 'rgba(255,255,255,0.95)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = grad; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(fugaz.x * W, fugaz.y * H);
        ctx.lineTo((fugaz.x + 0.14) * W, (fugaz.y - 0.077) * H); ctx.stroke();
        if (fugaz.x < -0.15 || fugaz.y > 0.75) fugaz = null;
      }
    } else if (id === 'confeti') {
      for (const c of confetis) {
        c.y += c.v;
        c.x += Math.sin(t / 700 + c.fase) * 0.0006;
        if (c.y > 1.05) { c.y = -0.05; c.x = Math.random(); }
        ctx.save();
        ctx.translate(c.x * W, c.y * H);
        ctx.rotate(t / 600 + c.fase);
        ctx.globalAlpha = 0.75;
        ctx.fillStyle = c.color;
        ctx.fillRect(-c.tam / 2, -c.tam / 4, c.tam, c.tam / 2);
        ctx.restore();
      }
    }
    fondoAnimacion = requestAnimationFrame(paso);
  };
  fondoAnimacion = requestAnimationFrame(paso);
  addEventListener('resize', ajustar);
}
