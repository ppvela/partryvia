'use strict';
const app = document.getElementById('app');
aplicarFondo(normalizarFondo(localStorage.getItem('trivia:fondo') || 'nubes'));
const aviso = document.getElementById('aviso');
const params = new URLSearchParams(location.search);
const socket = io();
const LETRAS = ['A', 'B', 'C', 'D'];

let estado = null;
let salaInfo = null;       // pantalla central: código, QR, enlaces
let yo = null;             // jugador: { jugadorId, esAnfitrion }
let avatarElegido = null;
let avatarApartado = null;
let uniendome = false;
let miRespuesta = null;
let temporizadorId = null;
let parejas = [null, null, null];
let izquierdaActiva = null;
let predicciones = {};
let claveRonda = '';
let tokenAnfitrionMovil = null;
let anfitrionId = localStorage.getItem('trivia:anfitrion-id');
if (!anfitrionId) {
  anfitrionId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());
  localStorage.setItem('trivia:anfitrion-id', anfitrionId);
}
let nicknameMovil = '';
let borradorEstimacion = '';   // lo que vas escribiendo: nunca se borra solo
let firmaVista = '';           // firma de lo ya dibujado (anti-parpadeo)
let firmaAvatares = '';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const avatarDe = (id) => (estado?.avatares || []).find((a) => a.id === id) || { emoji: '❓', nombre: id };
const imgAvatar = (a, clase = 'grande') => a.sprite
  ? `<span class="avatar-sprite avatar-${a.id} ${clase}" role="img" aria-label="${esc(a.nombre)}"
      style="background-image:url('${a.sprite}');animation-delay:${(a.id.length % 5) * 0.7}s"></span>`
  : a.imagen
    ? `<img class="avatar-img ${clase}" src="${a.imagen}" alt="${esc(a.nombre)}">`
    : `<span class="emoji">${a.emoji}</span>`;
const imgAvatarJugador = (j, clase = 'grande') => imgAvatar(avatarDe(j.avatar), clase);


/* ---------------- Sonidos sintetizados (sin archivos) ---------------- */
let audioCtx = null;
let sonidoActivo = localStorage.getItem('trivia:sonido') !== 'off';
function asegurarAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audioCtx = new AC();
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  return audioCtx;
}
document.addEventListener('pointerdown', asegurarAudio);
function tono(freq, dur = 0.15, tipo = 'sine', vol = 0.16, espera = 0, destino = null) {
  if (!sonidoActivo) return;
  const ctx = asegurarAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + espera;
  const osc = ctx.createOscillator();
  const gan = ctx.createGain();
  osc.type = tipo;
  osc.frequency.setValueAtTime(freq, t0);
  if (destino) osc.frequency.exponentialRampToValueAtTime(destino, t0 + dur);
  gan.gain.setValueAtTime(vol, t0);
  gan.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(gan).connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}
function ruido(dur = 0.12, vol = 0.12, espera = 0) {
  if (!sonidoActivo) return;
  const ctx = asegurarAudio();
  if (!ctx) return;
  const t0 = ctx.currentTime + espera;
  const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const datos = buffer.getChannelData(0);
  for (let i = 0; i < datos.length; i++) datos[i] = (Math.random() * 2 - 1) * (1 - i / datos.length);
  const fuente = ctx.createBufferSource();
  fuente.buffer = buffer;
  const gan = ctx.createGain();
  gan.gain.value = vol;
  fuente.connect(gan).connect(ctx.destination);
  fuente.start(t0);
}
const SONIDOS = {
  click: () => tono(660, 0.06, 'triangle', 0.08),
  pregunta: () => { tono(392, 0.12, 'triangle'); tono(523, 0.12, 'triangle', 0.16, 0.1); tono(659, 0.2, 'triangle', 0.16, 0.2); },
  acierto: () => { tono(523, 0.14, 'triangle'); tono(659, 0.14, 'triangle', 0.16, 0.11); tono(784, 0.3, 'triangle', 0.18, 0.22); },
  error: () => tono(220, 0.4, 'sawtooth', 0.1, 0, 130),
  tension: () => { tono(98, 0.7, 'sawtooth', 0.12); tono(104, 0.7, 'sawtooth', 0.1, 0.05); },
  muerte: () => { tono(392, 0.35, 'triangle', 0.16, 0, 370); tono(370, 0.35, 'triangle', 0.16, 0.32, 349); tono(349, 0.8, 'triangle', 0.16, 0.64, 311); },
  salvado: () => { tono(659, 0.15, 'triangle'); tono(880, 0.35, 'triangle', 0.18, 0.13); },
  fanfarria: () => [523, 523, 523, 659, 784, 1047].forEach((f, i) => tono(f, i === 5 ? 0.6 : 0.16, 'square', 0.07, i * 0.15)),
  tick: () => tono(1100, 0.05, 'square', 0.05),
  dado: () => { ruido(0.08, 0.14); ruido(0.08, 0.12, 0.13); ruido(0.1, 0.14, 0.27); },
  telefono: () => { tono(941, 0.09, 'sine', 0.1); tono(1336, 0.09, 'sine', 0.1); },
  llave: () => { tono(2093, 0.18, 'sine', 0.1); tono(1568, 0.25, 'sine', 0.1, 0.12); },
  copa: () => { tono(2637, 0.35, 'sine', 0.08); tono(3136, 0.4, 'sine', 0.06, 0.08); },
};
function sonar(nombre) { try { SONIDOS[nombre] && SONIDOS[nombre](); } catch { /* sin audio */ } }
document.addEventListener('click', (ev) => {
  if (ev.target.closest('button') && ev.target.id !== 'btn-sonido') sonar('click');
});
const btnSonido = document.createElement('button');
btnSonido.id = 'btn-sonido';
btnSonido.title = 'Sonido';
btnSonido.textContent = sonidoActivo ? '🔊' : '🔇';
btnSonido.addEventListener('click', () => {
  sonidoActivo = !sonidoActivo;
  localStorage.setItem('trivia:sonido', sonidoActivo ? 'on' : 'off');
  btnSonido.textContent = sonidoActivo ? '🔊' : '🔇';
  if (sonidoActivo) sonar('acierto');
});
document.body.appendChild(btnSonido);

let estadoAnterior = '';
let rondaAnterior = 0;
/* Vibración en eventos clave (donde el navegador lo permite). */
function vibrar(patron) {
  try { if (navigator.vibrate) navigator.vibrate(patron); } catch { /* sin vibración */ }
}

function sonidosDeTransicion(nuevo) {
  const clave = `${nuevo.estado}:${nuevo.eliminacion?.fase || ''}`;
  if (clave === estadoAnterior && nuevo.ronda === rondaAnterior) return;
  const previo = estadoAnterior;
  estadoAnterior = clave;
  rondaAnterior = nuevo.ronda;
  if (nuevo.estado === 'pregunta' && !previo.startsWith('pregunta')) { sonar('pregunta'); if (yo) vibrar(60); }
  if (nuevo.estado === 'revelacion') {
    if (yo) {
      const mio = nuevo.jugadores.find((j) => j.id === yo.jugadorId);
      const acerto = mio && mio.puntosRonda > 0;
      sonar(acerto ? 'acierto' : 'error');
      vibrar(acerto ? [60, 40, 60] : 200);
    } else sonar('acierto');
  }
  if (nuevo.estado === 'eliminacion' && !previo.startsWith('eliminacion')) {
    sonar('tension');
    if (yo && nuevo.eliminacion?.condenados.includes(yo.jugadorId)) vibrar([120, 60, 120, 60, 200]);
  }
  if (nuevo.estado === 'resultado_eliminacion') {
    const r = nuevo.eliminacion.resultado;
    if (yo && r.muertos.includes(yo.jugadorId)) { sonar('muerte'); vibrar(400); }
    else if (yo && r.salvados.includes(yo.jugadorId)) { sonar('salvado'); vibrar([80, 50, 80, 50, 160]); }
    else sonar(r.muertos.length ? 'muerte' : 'salvado');
  }
  if (nuevo.estado === 'final') { sonar('fanfarria'); if (yo) vibrar([100, 60, 100, 60, 250]); }
}

let temporizadorAviso = null;
function mostrarAviso(texto) {
  aviso.textContent = texto;
  aviso.classList.add('visible');
  clearTimeout(temporizadorAviso);
  temporizadorAviso = setTimeout(() => aviso.classList.remove('visible'), 3200);
}
function ocultarAviso() {
  clearTimeout(temporizadorAviso);
  aviso.classList.remove('visible');
}

function tarjetaJugador(j) {
  return `<div class="tarjeta ${j.conectado ? '' : 'desconectado'}" data-jugador="${j.id}">
    ${j.esAnfitrion ? '<span class="corona" title="Anfitrión">★</span>' : ''}
    ${imgAvatarJugador(j)}
    <div class="nombre">${esc(j.nickname)}${yo && j.id === yo.jugadorId ? ' (tú)' : ''}</div>
    ${estado.estado === 'lobby' ? '' : `<div class="puntos ${j.puntos < 0 ? 'negativo' : ''}">${j.puntos.toLocaleString('es-MX')} pts</div>`}
    <div class="listo" data-listo ${estado.estado === 'pregunta' && j.respondio ? '' : 'hidden'}>✔ respondió</div>
  </div>`;
}

const apodo = (id) => {
  const j = estado.jugadores.find((x) => x.id === id);
  return j ? j.nickname : '¿?';
};

/* Instrucciones breves: que nadie se quede sin entender la ronda. */
function instruccionPregunta(p) {
  if (p.tipo === 'quien') {
    return '🗳️ <strong>Vota por quien creas que la mayoría elegirá</strong> '
      + '(puedes votarte a ti). Si aciertas al más votado, ganas <strong>+500</strong>. '
      + 'Esta ronda <strong>no elimina a nadie</strong>.';
  }
  if (p.tipo === 'opcion_multiple') return '👆 Elige la respuesta correcta. Acertar da 1,000 puntos.';
  if (p.tipo === 'relacionar') return '';
  if (p.tipo === 'estimacion') return '🔢 Escribe tu estimación: el más cercano gana 1,000; el segundo, 500.';
  if (p.tipo === 'dilema' && p.fase === 'respuesta') return '🪞 Fase 1: responde Sí o No con sinceridad… o no. 😉';
  if (p.tipo === 'dilema') return '🪞 Fase 2: adivina qué respondió cada uno de los demás. 200 puntos por acierto.';
  return '';
}
const bannerInstrucciones = (html) => (html ? `<div class="instrucciones">${html}</div>` : '');

/* Resultado de la votación ¿quién?: votos ordenados y quién ganó el bono. */
function resultadoQuienHTML() {
  const p = estado.pregunta;
  const votos = p.votos || {};
  const ordenados = [...estado.jugadores]
    .sort((a, b) => (votos[b.id] || 0) - (votos[a.id] || 0));
  const maximo = Math.max(1, ...Object.values(votos));
  const ganadores = (estado.respuestas || []).filter((r) => r.puntos > 0)
    .map((r) => apodo(r.jugadorId));
  const masVotados = (p.masVotados || []).map(apodo).join(' y ');
  return `<div class="resultado-quien">
    <div class="instrucciones">🏆 Más votado: <strong>${esc(masVotados || 'nadie')}</strong>
      (${maximo === 1 && !Object.keys(votos).length ? 0 : maximo} voto${maximo === 1 ? '' : 's'}).
      ${ganadores.length
        ? `Ganaron <strong>+500</strong> por acertar: ${esc(ganadores.join(', '))}.`
        : 'Nadie acertó al más votado.'}
      Esta ronda no elimina a nadie.</div>
    <div class="posiciones">${ordenados.map((j) => `
      <div class="fila">${imgAvatarJugador(j, 'mini')}
        <span class="nombre">${esc(j.nickname)}${(p.masVotados || []).includes(j.id) ? ' 👑' : ''}</span>
        <span class="voto-barra"><div style="width:${((votos[j.id] || 0) / maximo) * 100}%"></div></span>
        <span class="votos">${votos[j.id] || 0} voto${(votos[j.id] || 0) === 1 ? '' : 's'}</span>
      </div>`).join('')}</div>
  </div>`;
}

/* Aviso al revelar: por qué sigue (o no) un juego de eliminación. */
function avisoTrasRevelacion() {
  if (!estado.config.eliminacion) return '';
  const condenados = estado.condenados || [];
  if (!condenados.length) return '';
  const enRiesgo = condenados.map(apodo).join(', ');
  return bannerInstrucciones(
    `⚠️ Sigue el <strong>juego de eliminación</strong>: ${esc(enRiesgo)} `
    + `${condenados.length === 1 ? 'falló y está' : 'fallaron y están'} en riesgo de perder `
    + '500 puntos. Quienes acertaron están a salvo.');
}

/* Ventana emergente al entrar a cada fase del minijuego: letras grandes,
   muy corta, se va sola a los ~10 s o al tocarla. Así la interfaz queda
   limpia y nadie se pierde la regla. */
let clavePopup = '';
let temporizadorPopup = null;
function textoPopupEliminacion() {
  const e = estado.eliminacion;
  const soyCondenado = yo && e.condenados.includes(yo.jugadorId);
  const soySeguro = yo && e.seguros.includes(yo.jugadorId);
  const observa = ['👀 Observa el minijuego', '¿Logrará salvarse?'];
  if (e.juego === 'copa') {
    if (soyCondenado) return ['🍹 Elige tu cóctel', 'Algunos tienen veneno ☠️', 'Si te salvas: +500 · Veneno o no elegir: −500'];
    if (soySeguro) return observa;
    return ['🍹 Cócteles sorpresa', 'Hay cócteles con veneno ☠️', 'Salvarse +500 · Caer −500'];
  }
  if (e.juego === 'llave') {
    if (soyCondenado) return ['🗝️ Reclama una llave', 'Solo una abre la puerta de escape 🚪', 'Abrir +500 · Otra o no elegir −500'];
    if (soySeguro) return observa;
    return ['🗝️ La llave traviesa', 'Solo una abre la puerta de escape 🚪', 'Abrir +500 · Caer −500'];
  }
  if (e.juego === 'dados') {
    if (e.condenados.length === 1) {
      if (soyCondenado) return ['🎲 Tira tus dados', 'Supera los 7 puntos para salvarte.', 'Si sumas 7 o menos: −500'];
      if (soySeguro) return observa;
      return ['🎲 Dados traviesos', 'Debe superar los 7 puntos para salvarse.'];
    }
    if (soyCondenado) return ['🎲 Tira tus dados', 'La suma más baja pierde −500.', 'Los demás: +300'];
    if (soySeguro) return observa;
    return ['🎲 Dados traviesos', 'La suma más baja pierde −500.'];
  }
  if (e.juego === 'llamada') {
    if (soyCondenado) return ['🔐 ¡Código de salvación!', `Hay ${Math.max(1, e.condenados.length - 1)} código(s) para ${e.condenados.length}.`, 'Escribe uno antes que los demás. Sin código: −500'];
    if (soySeguro) return observa;
    return ['🔐 Código de salvación', 'Quien se quede sin código pierde −500.'];
  }
  if (e.juego === 'ruleta') {
    if (soyCondenado) return ['🎡 La ruleta', 'Tu nombre está en la ruleta…', 'Si sale el tuyo: −500 · Si no: +300'];
    if (soySeguro) return observa;
    return ['🎡 La ruleta de los condenados', 'En quien caiga: −500.'];
  }
  return null;
}
function revisarPopupEliminacion() {
  if (!estado || estado.estado !== 'eliminacion' || !estado.eliminacion) {
    document.querySelector('.popup-eliminacion')?.remove();
    clavePopup = '';
    return;
  }
  const e = estado.eliminacion;
  const papel = yo ? (e.condenados.includes(yo.jugadorId) ? 'condenado'
    : e.seguros.includes(yo.jugadorId) ? 'seguro' : 'miron') : 'central';
  const clave = [estado.codigo, estado.ronda, e.juego, e.fase, papel].join(':');
  if (clave === clavePopup) return;
  clavePopup = clave;
  const texto = textoPopupEliminacion();
  if (!texto) return;
  document.querySelector('.popup-eliminacion')?.remove();
  clearTimeout(temporizadorPopup);
  const popup = document.createElement('div');
  popup.className = 'popup-eliminacion';
  popup.innerHTML = `<div class="popup-caja"><h1>${texto[0]}</h1>`
    + texto.slice(1).map((l) => `<p>${l}</p>`).join('')
    + '<small>Toca para cerrar</small></div>';
  const cerrar = () => { popup.remove(); clearTimeout(temporizadorPopup); };
  popup.addEventListener('click', cerrar);
  document.body.appendChild(popup);
  // En ruleta (8 s para predecir) y llamada (carrera por las líneas) la
  // ventana se va antes, para no comerse el tiempo de jugar.
  const duracion = e.juego === 'ruleta' ? 3000 : 6000;
  temporizadorPopup = setTimeout(cerrar, duracion);
}

function listaPosiciones(conSuma) {
  return `<div class="posiciones">${estado.posiciones.map((j, i) => `
    <div class="fila"><span class="lugar">${i + 1}</span>
      ${imgAvatarJugador(j, 'mini')}
      <span class="nombre">${esc(j.nickname)}${j.esAnfitrion ? ' <span class="estrella-anfitrion" title="Anfitrión">★</span>' : ''}</span>
      ${conSuma && j.puntosRonda ? `<span class="suma">+${j.puntosRonda.toLocaleString('es-MX')}</span>` : ''}
      <strong>${j.puntos.toLocaleString('es-MX')}</strong>
    </div>`).join('')}</div>`;
}

/* Posiciones parciales como gráfica de barras que crece: arriba de
   cada barra va el avatar, más arriba sus puntos y más arriba su
   nombre (inspiración Fall Guys, colores nuestros). */
const alturasPrevias = new Map();
function posicionesEscena() {
  const maximo = Math.max(500, ...estado.posiciones.map((j) => j.puntos));
  const minimo = Math.min(0, ...estado.posiciones.map((j) => j.puntos));
  const rango = Math.max(500, maximo - minimo);
  return `<div class="grafica-posiciones">${estado.posiciones.map((j, i) => {
    const altura = 36 + Math.round(((j.puntos - minimo) / rango) * 230);
    const desde = alturasPrevias.get(j.id) ?? 36;
    alturasPrevias.set(j.id, altura);
    const color = avatarDe(j.avatar).color || '#ffd166';
    return `<div class="columna-posicion">
      <div class="nombre-grafica">${i + 1}º ${esc(j.nickname)}${j.esAnfitrion ? ' <span class="estrella-anfitrion" title="Anfitrión">★</span>' : ''}</div>
      <div class="puntos-grafica ${j.puntos < 0 ? 'negativo' : ''}">🪙 ${j.puntos.toLocaleString('es-MX')}${j.puntosRonda ? ` <span class="suma">+${j.puntosRonda.toLocaleString('es-MX')}</span>` : ''}</div>
      ${imgAvatarJugador(j, 'grande')}
      <div class="barra-posicion ${j.puntos < 0 ? 'negativa' : ''}"
        style="--altura:${altura}px;--desde:${desde}px;background:linear-gradient(180deg,${color},${color}88);animation-delay:${i * 0.12}s"></div>
    </div>`;
  }).join('')}</div>`;
}

function podioFinal() {
  const [uno, dos, tres] = estado.posiciones;
  const puesto = (j, clase, medalla) => j ? `<div class="puesto ${clase}">
    ${imgAvatarJugador(j)}
    <div class="nombre">${medalla} ${esc(j.nickname)}</div>
    <div>${j.puntos.toLocaleString('es-MX')} pts</div></div>` : '';
  const colores = ['#f39c12', '#e74c3c', '#3498db', '#2ecc71', '#9b59b6', '#f1c40f'];
  const confeti = `<div class="confeti">${Array.from({ length: 60 }, (_, i) =>
    `<span style="left:${(i * 37) % 100}%;background:${colores[i % colores.length]};
      animation-duration:${2.6 + (i % 7) * 0.35}s;animation-delay:${(i % 11) * 0.22}s"></span>`).join('')}</div>`;
  const bono = '';
  return `${confeti}<div class="podio">${puesto(dos, 'dos', '🥈')}${puesto(uno, 'uno', '🥇')}${puesto(tres, 'tres', '🥉')}</div>
    ${bono}${listaPosiciones(false)}`;
}

function barraTiempo() {
  return `<div class="tiempo" role="timer" aria-label="Tiempo restante">
    <span class="reloj-arena" aria-hidden="true">⏳</span>
    <div class="temporizador"><div id="barra"></div>
      <span class="tiempo-texto">Tiempo restante · <b id="segundos-restantes"></b></span>
    </div>
  </div>`;
}
function arrancarReloj() {
  clearInterval(temporizadorId);
  const barra = document.getElementById('barra');
  const cuentaBomba = document.getElementById('cuenta-bomba');
  const fuente = estado.estado === 'eliminacion' ? estado.eliminacion : estado.pregunta;
  if ((!barra && !cuentaBomba) || !fuente) return;
  const total = fuente.segundos * 1000;
  let ultimoSegundo = null;
  const tick = () => {
    const restante = Math.max(0, fuente.cierraEn - Date.now());
    const segundosRestantes = Math.ceil(restante / 1000);
    if (segundosRestantes <= 5 && segundosRestantes > 0 && segundosRestantes !== ultimoSegundo) {
      ultimoSegundo = segundosRestantes;
      sonar('tick');
    }
    if (barra) barra.style.width = `${(restante / total) * 100}%`;
    if (cuentaBomba) cuentaBomba.textContent =
      `00:${String(segundosRestantes).padStart(2, '0')}`;
    const textoSegundos = document.getElementById('segundos-restantes');
    if (textoSegundos) textoSegundos.textContent = `${segundosRestantes} s`;
    if (barra) barra.classList.toggle('urgente', segundosRestantes <= 5);
    if (restante <= 0) clearInterval(temporizadorId);
  };
  tick();
  temporizadorId = setInterval(tick, 150);
}

/* ---------------- Pantalla central ---------------- */
const logoHTML = (clase = '') =>
  `<img class="logo-partryvia ${clase}" src="logo-partryvia.webp" alt="Partryvia">`;
function encabezadoJugador(mio) {
  if (!mio) return '';
  return `<header class="barra-nombre">${esc(mio.nickname)}${mio.esAnfitrion ? ' <span class="estrella-anfitrion" title="Anfitrión">★</span>' : ''}</header>`;
}

function pantallaInicio() {
  app.className = 'principal';
  app.innerHTML = `${logoHTML()}
    <h2>¿Cómo van a jugar?</h2>
    <div class="panel">
      <button id="modo-central">📺 Pantalla central (TV + teléfonos)</button>
      <button id="modo-movil">📱 Solo móvil (cada quien en su teléfono)</button>
      <button id="modo-unirse">🎮 Unirme con un código</button>
    </div>
    <p class="espera"><a href="/admin.html" style="color:var(--acento)">🗂️ Panel para importar preguntas</a></p>`;
  document.getElementById('modo-central').addEventListener('click', () => pantallaCrearSala('central'));
  document.getElementById('modo-movil').addEventListener('click', () => pantallaCrearSala('movil'));
  document.getElementById('modo-unirse').addEventListener('click', () => pantallaUnirse());
}

async function pantallaCrearSala(modo = 'central') {
  const categorias = await (await fetch('/api/categorias')).json();
  app.className = 'crear';
  app.innerHTML = `${logoHTML()}
    <h2>${modo === 'movil'
      ? 'Solo móvil · tú creas la sala y eres el anfitrión, sin QR'
      : 'Pantalla central · crea la sala y los jugadores entran con su teléfono'}</h2>
    <form class="panel panel-crear" id="crear">
      <div class="pestanas" role="tablist">
        <button type="button" class="pestana activa" data-pestana="partida">🎮 Partida</button>
        <button type="button" class="pestana" data-pestana="tipos">❓ Tipos</button>
        <button type="button" class="pestana" data-pestana="ambiente">🎨 Ambiente</button>
      </div>
      <div class="hoja activa" data-hoja="partida">
      ${modo === 'movil' ? `<label>Tu nickname (anfitrión)</label>
      <input id="nickname-movil" maxlength="16" placeholder="Ej. Jose" required>` : ''}
      <label>Categoría</label>
      <select id="categoria">${categorias.map((c) => `<option>${esc(c)}</option>`).join('')}</select>
      <label>Número de preguntas</label>
      <input id="rondas" type="number" min="1" max="50" value="10">
      <label>Segundos por pregunta</label>
      <input id="segundos" type="number" min="5" max="120" value="30">
      </div>
      <div class="hoja" data-hoja="tipos">
      <label>Tipos de pregunta incluidos</label>
      <div class="tipos">
        <label><input type="checkbox" name="tipo" value="opcion_multiple" checked> Opción múltiple</label>
        <label><input type="checkbox" name="tipo" value="relacionar" checked> Relacionar columnas</label>
        <label><input type="checkbox" name="tipo" value="estimacion" checked> Estimación numérica</label>
        <label><input type="checkbox" name="tipo" value="quien" checked> ¿Quién de los participantes…?</label>
        <label><input type="checkbox" name="tipo" value="dilema" checked> Dilema moral</label>
        <label><input type="checkbox" name="tipo" value="cable" checked> 💣 Corta el cable</label>
      </div>
      <label>Parejas en relacionar columnas</label>
      <div class="tipos">
        <label><input type="radio" name="parejas" value="3" checked> 3 parejas (más ágil)</label>
        <label><input type="radio" name="parejas" value="4"> 4 parejas</label>
      </div>
      </div>
      <div class="hoja" data-hoja="ambiente">
      <label>Fondo de la pantalla ${modo === 'movil' ? '(se ve en todos los teléfonos)' : 'central (TV)'}</label>
      <select id="fondo">${FONDOS.map((f) => `<option value="${f.id}">${f.nombre}</option>`).join('')}</select>
      <label>Eliminación tras fallar</label>
      <div class="tipos">
        <label><input type="checkbox" id="eliminacion"> Minijuegos tras fallar (cócteles con veneno, llave, dados, llamada y ruleta): salvarse +500, perder −500</label>
      </div>
      </div>
      <button class="boton-crear">Crear sala</button>
    </form>`;
  document.querySelectorAll('.pestana').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.pestana').forEach((x) =>
      x.classList.toggle('activa', x === b));
    document.querySelectorAll('.hoja').forEach((h) =>
      h.classList.toggle('activa', h.dataset.hoja === b.dataset.pestana));
  }));
  try {
    const tiposGuardados = JSON.parse(localStorage.getItem('trivia:tipos') || 'null');
    if (Array.isArray(tiposGuardados) && tiposGuardados.length) {
      document.querySelectorAll('input[name=tipo]').forEach((c) => {
        c.checked = tiposGuardados.includes(c.value);
      });
    }
  } catch { /* sin guardado */ }
  document.querySelectorAll('input[name=tipo]').forEach((c) =>
    c.addEventListener('change', () => {
      const marcados = [...document.querySelectorAll('input[name=tipo]:checked')]
        .map((x) => x.value);
      localStorage.setItem('trivia:tipos', JSON.stringify(marcados));
    }));
  const selectorFondo = document.getElementById('fondo');
  selectorFondo.value = normalizarFondo(localStorage.getItem('trivia:fondo') || 'nubes');
  aplicarFondo(selectorFondo.value);
  selectorFondo.addEventListener('change', () => {
    localStorage.setItem('trivia:fondo', selectorFondo.value);
    aplicarFondo(selectorFondo.value);
  });
  document.getElementById('crear').addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/salas', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categoria: document.getElementById('categoria').value,
        rondas: document.getElementById('rondas').value,
        segundos: document.getElementById('segundos').value,
        tipos: [...document.querySelectorAll('input[name=tipo]:checked')].map((c) => c.value),
        parejas: document.querySelector('input[name=parejas]:checked')?.value || 3,
        eliminacion: document.getElementById('eliminacion').checked,
        fondo: document.getElementById('fondo').value,
        modo,
        origen: location.origin,
      }),
    });
    const creada = await res.json();
    if (modo === 'movil') {
      codigoSala = creada.codigo;
      tokenAnfitrionMovil = creada.tokenAnfitrion;
      nicknameMovil = document.getElementById('nickname-movil').value;
      pantallaUnirse();
      return;
    }
    salaInfo = creada;
    socket.emit('sala:observar', { codigo: salaInfo.codigo }, (r) => {
      if (r.ok) { estado = r.estado; renderCentral(); }
    });
  });
}


function nombreJugador(id) {
  const j = estado.jugadores.find((x) => x.id === id);
  return j ? `${avatarDe(j.avatar).emoji} ${j.nickname}` : '¿?';
}

function tiraJugadoresTV() {
  return `<div class="tira-jugadores">${estado.jugadores.map((j) => `
    <div class="actor ${j.conectado ? '' : 'desconectado'}" data-jugador="${j.id}">
      ${imgAvatarJugador(j, 'grande')}
      <div class="actor-nombre">${esc(j.nickname)}${j.esAnfitrion ? ' <span class="estrella-anfitrion" title="Anfitrión">★</span>' : ''}</div>
      <div class="actor-puntos ${j.puntos < 0 ? 'negativo' : ''}">${j.puntos.toLocaleString('es-MX')} pts</div>
      <div class="listo" data-listo ${estado.estado === 'pregunta' && j.respondio ? '' : 'hidden'}>✔ respondió</div>
    </div>`).join('')}</div>`;
}

function contenidoCentral() {
  const p = estado.pregunta;
  const revelando = estado.estado === 'revelacion';
  const suspenso = estado.estado === 'suspenso';
  let interior = `<div class="categoria">Pregunta ${estado.ronda} de ${estado.config.rondas} · ${esc(p.categoria)}</div>
    <div class="pregunta">${esc(p.texto)}</div>`;
  if (p.tipo === 'opcion_multiple') {
    interior += `<div class="opciones">${p.opciones.map((op, i) => {
      let clase = '';
      if (revelando) clase = (i + 1 === p.correcta) ? 'correcta' : 'apagada';
      if (suspenso) clase = 'suspenso-opcion';
      return `<div class="opcion ${clase}"><span class="letra">${LETRAS[i]}</span><span>${esc(op)}</span>${revelando && i + 1 === p.correcta ? '<span class="paloma">✔</span>' : ''}</div>`;
    }).join('')}</div>`;
  } else if (p.tipo === 'cable') {
    interior = `<div class="categoria">Pregunta ${estado.ronda} de ${estado.config.rondas} · 💣 Corta el cable</div>`
      + bombaHTML(p, revelando ? p.correcta : null, revelando ? p.correcta : null);
  } else if (p.tipo === 'relacionar') {
    interior += `<div class="columnas">
      <div class="columna"><h3>Columna A–${LETRAS[p.izquierda.length - 1]}</h3>${p.izquierda.map((t, i) =>
        `<div class="pieza ${revelando ? 'correcta-pieza' : ''}"><strong>${LETRAS[i]}.</strong> ${esc(t)}${revelando ? `<span class="marca">→ ${p.parejasCorrectas[i] + 1} ✔</span>` : ''}</div>`).join('')}</div>
      <div class="columna"><h3>Columna 1–${p.derecha.length}</h3>${p.derecha.map((t, i) =>
        `<div class="pieza"><strong>${i + 1}.</strong> ${esc(t)}</div>`).join('')}</div>
    </div>`;
  } else if (p.tipo === 'estimacion') {
    interior += revelando
      ? `<div class="respuesta-grande">${Number(p.respuestaCorrecta).toLocaleString('es-MX')} ${esc(p.unidad)}</div>
         <div class="posiciones">${(estado.respuestas || []).filter((r) => r.valor != null)
           .sort((a, b) => Math.abs(a.valor - p.respuestaCorrecta) - Math.abs(b.valor - p.respuestaCorrecta))
           .map((r) => `<div class="fila"><span class="nombre">${esc(nombreJugador(r.jugadorId))}</span>
             <span>${Number(r.valor).toLocaleString('es-MX')}</span>
             <span class="suma">+${r.puntos.toLocaleString('es-MX')}</span></div>`).join('')}</div>`
      : `<p class="espera-pergamino">Cada quien escribe su estimación en su teléfono. El más cercano gana 1,000; el segundo, 500.</p>`;
  } else if (p.tipo === 'quien') {
    interior += revelando ? resultadoQuienHTML()
      : bannerInstrucciones(instruccionPregunta(p));
  } else if (p.tipo === 'dilema') {
    interior += revelando
      ? `<div class="posiciones">${estado.jugadores.map((j) => {
          const propia = p.respuestasPropias[j.id];
          return `<div class="fila">${imgAvatarJugador(j, 'mini')}
            <span class="nombre">${esc(j.nickname)}</span>
            <strong>${propia == null ? 'sin respuesta' : propia ? 'SÍ' : 'NO'}</strong></div>`;
        }).join('')}</div>`
      : `<p class="espera-pergamino">${p.fase === 'respuesta'
          ? 'Fase 1: cada quien responde Sí o No en su teléfono.'
          : 'Fase 2: adivinen qué respondió cada uno de los demás. 200 puntos por acierto.'}</p>`;
  }
  let cuerpo = p.tipo === 'cable'
    ? `<div class="escena-tv">${bombaHTML(p, revelando ? p.correcta : null,
        revelando ? p.correcta : null, suspenso)}</div>`
    : `<div class="escena-tv">
    ${revelando || suspenso ? '' : barraTiempo()}
    <div class="pergamino ${suspenso ? 'en-suspenso' : ''}">${interior}
      ${suspenso ? '<div class="suspenso-texto">⏳ Procesando respuestas…</div>' : ''}
    </div>
    <div class="letrero-trivia">✨ TRIVIA ✨</div>
  </div>`;
  if (!revelando && !suspenso) cuerpo += '<p class="contador-respuestas" data-contador></p>';
  if (revelando) cuerpo += avisoTrasRevelacion();
  return cuerpo;
}


/* ---------------- La barra de cócteles ----------------
   En lugar de copas iguales, la mesa es una barra de cócteles preparados:
   cada uno es una foto real y distinta, con su nombre y nunca se repite
   en la misma ronda — la mesa llega máximo a 12 y hay 12 cócteles.
   El orden se baraja con una semilla de la sala + ronda, así la TV y los
   teléfonos ven exactamente la misma barra y cambia en cada partida. */
const COCTELES = [
  { nombre: 'Mojito', imagen: 'cocteles/mojito.webp' },
  { nombre: 'Piña colada', imagen: 'cocteles/pina-colada.webp' },
  { nombre: 'Michelada con clamato', imagen: 'cocteles/michelada-clamato.webp' },
  { nombre: 'Whisky en las rocas', imagen: 'cocteles/whisky-rocas.webp' },
  { nombre: 'Margarita', imagen: 'cocteles/margarita.webp' },
  { nombre: 'Gin tonic', imagen: 'cocteles/gin-tonic.webp' },
  { nombre: 'Martini', imagen: 'cocteles/martini.webp' },
  { nombre: 'Cosmopolitan', imagen: 'cocteles/cosmopolitan.webp' },
  { nombre: 'Aperol spritz', imagen: 'cocteles/aperol-spritz.webp' },
  { nombre: 'Cuba libre', imagen: 'cocteles/cuba-libre.webp' },
  { nombre: 'Paloma', imagen: 'cocteles/paloma.webp' },
  { nombre: 'Daiquiri de fresa', imagen: 'cocteles/daiquiri-fresa.webp' },
];

function coctelesDeLaRonda(cantidad) {
  const semillaTexto = `${estado?.codigo || ''}:${estado?.ronda || 0}`;
  let semilla = 2166136261;
  for (const ch of semillaTexto) semilla = Math.imul(semilla ^ ch.charCodeAt(0), 16777619);
  const azar = () => {
    semilla = Math.imul(semilla ^ (semilla >>> 15), 2246822507);
    semilla = Math.imul(semilla ^ (semilla >>> 13), 3266489909);
    return ((semilla ^= semilla >>> 16) >>> 0) / 4294967296;
  };
  const baraja = [...COCTELES];
  for (let i = baraja.length - 1; i > 0; i--) {
    const j = Math.floor(azar() * (i + 1));
    [baraja[i], baraja[j]] = [baraja[j], baraja[i]];
  }
  return baraja.slice(0, cantidad);
}

/* Las llaves, de la más nueva a la más antigua y rara. En cada ronda se
   muestran n + 2 repartidas por toda la línea del tiempo, en ese orden:
   con pocos en riesgo igual se ve el salto de la llave de seguridad a la
   reliquia de cristal. */
const LLAVES = [
  { nombre: 'Llave de seguridad de puntos', imagen: 'llaves/seguridad-puntos.webp' },
  { nombre: 'Llave con corazón', imagen: 'llaves/corazon.webp' },
  { nombre: 'Llave de casa moderna', imagen: 'llaves/casa-moderna.webp' },
  { nombre: 'Llave de candado de latón', imagen: 'llaves/candado-laton.webp' },
  { nombre: 'Llave tubular de seguridad', imagen: 'llaves/tubular.webp' },
  { nombre: 'Llave de maleta vintage', imagen: 'llaves/maleta-vintage.webp' },
  { nombre: 'Llave esqueleto victoriana', imagen: 'llaves/esqueleto-victoriana.webp' },
  { nombre: 'Llave medieval de hierro', imagen: 'llaves/medieval-hierro.webp' },
  { nombre: 'Llave romana de bronce', imagen: 'llaves/romana-bronce.webp' },
  { nombre: 'Llave egipcia de madera', imagen: 'llaves/egipcia-madera.webp' },
  { nombre: 'Llave de marfil antigua', imagen: 'llaves/marfil-antigua.webp' },
  { nombre: 'Reliquia de cristal y rubíes', imagen: 'llaves/reliquia-cristal.webp' },
];

function llavesDeLaRonda(cantidad) {
  if (cantidad >= LLAVES.length) return [...LLAVES];
  if (cantidad <= 1) return [LLAVES[0]];
  return Array.from({ length: cantidad }, (_, i) =>
    LLAVES[Math.round((i * (LLAVES.length - 1)) / (cantidad - 1))]);
}

/* Ruleta de condenados: los nombres se repiten alternando para llenar
   las rebanadas (mínimo 12). Gira y cae en la rebanada que decidió la PC. */
const COLORES_RULETA = ['#e74c3c', '#3498db', '#2ecc71', '#f39c12', '#9b59b6',
  '#1abc9c', '#e67e22', '#fd79a8', '#00b894', '#6c5ce7'];
function ruletaHTML() {
  const e = estado.eliminacion;
  const n = e.condenados.length;
  const rebanadas = (e.resultado && e.resultado.ruletaRebanadas) || e.ruletaRebanadas || n;
  const indice = e.resultado ? e.resultado.ruletaIndice
    : (e.ruletaGirando ? e.ruletaIndice : null);
  const paso = 360 / rebanadas;
  const punto = (grados, radio) => {
    const rad = ((grados - 90) * Math.PI) / 180;
    return `${(150 + radio * Math.cos(rad)).toFixed(1)},${(150 + radio * Math.sin(rad)).toFixed(1)}`;
  };
  let partes = '';
  for (let i = 0; i < rebanadas; i++) {
    const id = e.condenados[i % n];
    const a0 = i * paso; const a1 = a0 + paso;
    partes += `<path d="M150,150 L${punto(a0, 148)} A148,148 0 0 1 ${punto(a1, 148)} Z"
      fill="${COLORES_RULETA[(i % n) % COLORES_RULETA.length]}" stroke="#171126" stroke-width="2"/>`;
    const medio = a0 + paso / 2;
    partes += `<text transform="rotate(${medio} 150 150)" x="150" y="34"
      text-anchor="middle" class="ruleta-nombre">${esc(apodo(id))}</text>`;
  }
  const giroFinal = indice == null ? 0 : 1800 - (indice + 0.5) * paso;
  const clase = e.resultado ? 'ruleta quieta' : (e.ruletaGirando ? 'ruleta girando' : 'ruleta');
  const estilo = e.resultado
    ? `transform:rotate(${giroFinal % 360}deg)`
    : (e.ruletaGirando ? `--giro-final:${giroFinal}deg` : '');
  return `<div class="ruleta-marco" data-objetos>
    <div class="ruleta-puntero">▼</div>
    <svg class="${clase}" style="${estilo}" viewBox="0 0 300 300" role="img"
      aria-label="Ruleta de los condenados">${partes}
      <circle cx="150" cy="150" r="26" fill="#171126"/>
      <text x="150" y="158" text-anchor="middle" class="ruleta-centro">🎡</text>
    </svg></div>`;
}

function objetosEliminacion(interactivo) {
  const e = estado.eliminacion;
  const resultado = e.resultado;
  if (e.juego === 'ruleta') return ruletaHTML();
  if (e.juego === 'copa') {
    const cocteles = coctelesDeLaRonda(e.copas);
    return `<div class="objetos" data-objetos>${cocteles.map((coctel, i) => {
      const picante = !!(resultado && resultado.copasEnvenenadas.includes(i)); // con veneno
      let clase = 'coctel';
      if (resultado) clase += picante ? ' venenosa' : ' segura';
      const bebedores = resultado
        ? Object.entries(resultado.elecciones).filter(([, c]) => c === i).map(([id]) => apodo(id))
        : [];
      const contenido = `<span class="coctel-marco"><img class="coctel-foto" src="${coctel.imagen}" alt="${esc(coctel.nombre)}" loading="lazy">${picante ? '<span class="coctel-chile">☠️</span>' : ''}</span><small class="coctel-nombre">${esc(coctel.nombre)}</small>`
        + (bebedores.length ? `<small>${esc(bebedores.join(', '))}</small>` : '')
        + (picante ? '<small class="coctel-picante">☠️ ¡Tenía veneno!</small>' : '');
      return interactivo
        ? `<button class="objeto ${clase}" data-objeto="${i}" title="${esc(coctel.nombre)}">${contenido}</button>`
        : `<div class="objeto ${clase}">${contenido}</div>`;
    }).join('')}</div>`;
  }
  if (e.juego === 'dados') {
    const caras = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
    const tiradas = (e.resultado && e.resultado.tiradas) || e.tiradas || {};
    return `<div class="objetos" data-objetos>${e.condenados.map((id) => {
      const t = tiradas[id];
      const clase = e.resultado && e.resultado.muertos.includes(id) ? 'venenosa' : '';
      return `<div class="objeto ${clase}">${t ? caras[t[0] - 1] + caras[t[1] - 1] : '🎲🎲'}
        <small>${esc(nombreJugador(id))}${t ? ' · suma ' + (t[0] + t[1]) : ' · sin tirar'}</small></div>`;
    }).join('')}</div>`;
  }
  if (e.juego === 'llamada') {
    return `<div class="codigos-salvacion">${(e.codigos || []).map((c) =>
      `<span class="${(e.codigosUsados || []).includes(c) ? 'usado' : ''}">${(e.codigosUsados || []).includes(c) ? '✔ usado' : '🔐 ' + c}</span>`).join('')}</div>
      <div class="objetos">${e.condenados.map((id) => {
        const clase = e.salvadosLlamada.includes(id) ? 'segura'
          : (e.resultado && e.resultado.muertos.includes(id) ? 'venenosa' : '');
        return `<div class="objeto ${clase}">${e.salvadosLlamada.includes(id) ? '✅' : '🔐'}
          <small>${esc(nombreJugador(id))}</small></div>`;
      }).join('')}</div>`;
  }
  const llaves = llavesDeLaRonda(e.llaves);
  return `<div class="objetos" data-objetos>${llaves.map((llave, i) => {
    const dueno = e.llavesTomadas[i];
    const buena = !!(resultado && i === resultado.llaveBuena);
    const falsa = !!(resultado && i !== resultado.llaveBuena);
    let clase = 'coctel';
    if (dueno) clase += ' tomada';
    if (resultado) clase += falsa ? ' venenosa' : ' segura';
    const contenido = `<span class="coctel-marco"><img class="coctel-foto" src="${llave.imagen}" alt="Llave" loading="lazy">${falsa ? '<span class="coctel-chile">❌</span>' : ''}${buena ? '<span class="coctel-chile">🚪</span>' : ''}</span>`
      + `<small data-dueno-llave>${dueno ? esc(apodo(dueno)) : ''}</small>`
      + (buena ? '<small class="coctel-picante">¡Abre la puerta de escape!</small>' : '');
    return interactivo && !dueno
      ? `<button class="objeto ${clase}" data-objeto="${i}" title="Llave">${contenido}</button>`
      : `<div class="objeto ${clase}">${contenido}</div>`;
  }).join('')}</div>`;
}

function tituloEliminacion() {
  const e = estado.eliminacion;
  if (e.juego === 'copa') {
return '🍹 Cócteles sorpresa: elige tu cóctel';
  }
  if (e.juego === 'dados') return '🎲 Dados traviesos';
  if (e.juego === 'ruleta') return '🎡 La ruleta de los condenados';
  if (e.juego === 'llamada') return '🔐 Código de salvación';
  return '🗝️ La llave traviesa';
}

function prediccionMuerte() {
  return '<p class="espera observa">👀 Observa el minijuego… ¿logrará salvarse?</p>';
}

function resumenResultadoEliminacion() {
  const e = estado.eliminacion;
  const r = e.resultado;
  const lineas = [];
  for (const id of r.muertos) {
    const sinElegir = (r.sinElegir || []).includes(id);
    lineas.push(`💔 ${esc(nombreJugador(id))} pierde 500 puntos${sinElegir ? ' (no eligió a tiempo ⏰)' : ''}`);
  }
  for (const id of r.salvados) lineas.push(`🎉 ${esc(nombreJugador(id))} se salva (+${r.bonos[id] || 0})`);
  for (const [id, puntos] of Object.entries(r.bonos)) {
    if (puntos > 0 && !r.salvados.includes(id)) {
      lineas.push(`🎁 ${esc(nombreJugador(id))} gana un bono de +${puntos}`);
    }
  }
  if (r.muertos.length === 0) lineas.push('🎉 ¡Nadie perdió puntos esta vez!');
  const icono = { copa: '🍹', llave: '🗝️', dados: '🎲', llamada: '🔐', ruleta: '🎡' }[e.juego];
  return `<h1>${icono} Resultado</h1>
    ${objetosEliminacion(false)}
    <div class="posiciones">${lineas.map((l) => `<div class="fila"><span class="nombre">${l}</span></div>`).join('')}</div>
    ${listaPosiciones(false)}`;
}


/* ---------------- Anti-parpadeo ----------------
   Antes, cada respuesta de otro jugador hacía que el servidor mandara el
   estado y el teléfono redibujara TODA la pantalla: se borraba el texto
   que estabas escribiendo, se perdía el foco y los botones se recreaban
   bajo tu dedo. Ahora solo se redibuja cuando cambia algo estructural
   (nueva pregunta, fase, resultado…); lo demás —quién ya respondió, el
   contador, llaves tomadas, tu progreso en la llamada— se actualiza en
   sitio, sin tocar inputs, selecciones ni el temporizador. */
let ultimoEstadoVista = '';
let miPrediccionMuerte = null;

function firmaJugadores(campos) {
  return estado.jugadores.map((j) => campos.map((c) => j[c]).join(':')).join('|');
}
function firmaPregunta() {
  const p = estado.pregunta || {};
  return JSON.stringify([p.tipo, p.fase, p.texto, p.opciones, p.izquierda,
    p.derecha, p.unidad, p.correcta, p.parejasCorrectas, p.respuestaCorrecta,
    p.votos, p.masVotados, p.respuestasPropias]);
}
function firmaEstructural(vista) {
  const e = estado;
  const base = [vista, e.estado, e.ronda, e.codigo, e.modo, e.pausado,
    e.config?.rondas, e.config?.eliminacion, e.condenados || []];
  if (vista === 'jugador') base.push(yo.jugadorId, yo.esAnfitrion);
  if (e.estado === 'pregunta' || e.estado === 'suspenso') {
    base.push(firmaPregunta(),
      firmaJugadores(['id', 'nickname', 'avatar', 'esAnfitrion', 'puntos']));
  } else if (e.estado === 'revelacion') {
    base.push(firmaPregunta(), JSON.stringify(e.respuestas || []),
      firmaJugadores(['id', 'nickname', 'avatar', 'puntos', 'puntosRonda']));
  } else if (e.estado === 'eliminacion') {
    const el = e.eliminacion;
    base.push(el.juego, el.fase, el.condenados, el.seguros, el.regla, el.numero,
      el.copas, el.llaves, el.enDesempate, el.ruletaGirando, el.ruletaRebanadas,
      vista === 'jugador' ? el.salvadosLlamada.includes(yo.jugadorId) : '',
      firmaJugadores(['id', 'nickname', 'avatar', 'puntos']));
  } else if (e.estado === 'resultado_eliminacion') {
    base.push(e.eliminacion.juego, JSON.stringify(e.eliminacion.resultado),
      firmaJugadores(['id', 'nickname', 'avatar', 'puntos']));
  } else {
    base.push(JSON.stringify(e.historialAnfitrion || null),
      firmaJugadores(['id', 'nickname', 'avatar', 'puntos', 'puntosRonda', 'esAnfitrion']));
  }
  return JSON.stringify(base);
}

const SELECTOR_RESPUESTA = '[data-opcion],[data-izquierda],[data-derecha],[data-voto],'
  + '[data-dilema],[data-prediccion],#enviar-parejas,#enviar-estimacion,'
  + '#enviar-predicciones,#valor-estimacion';
function deshabilitarRespuesta() {
  app.querySelectorAll(SELECTOR_RESPUESTA).forEach((el) => { el.disabled = true; });
  const avisoRespuesta = document.getElementById('estado-respuesta');
  if (avisoRespuesta) {
    avisoRespuesta.hidden = false;
    avisoRespuesta.textContent = 'Respuesta enviada';
  }
}
function rehabilitarRespuesta() {
  app.querySelectorAll(SELECTOR_RESPUESTA).forEach((el) => { el.disabled = false; });
  app.querySelectorAll('.elegida').forEach((el) => el.classList.remove('elegida'));
  const avisoRespuesta = document.getElementById('estado-respuesta');
  if (avisoRespuesta) avisoRespuesta.hidden = true;
}

/* Actualizaciones en sitio: nunca recrean inputs ni botones en uso. */
function parcheDinamico() {
  if (!estado) return;
  revisarPopupEliminacion();
  for (const j of estado.jugadores) {
    const tarjeta = app.querySelector(`[data-jugador="${j.id}"]`);
    if (!tarjeta) continue;
    tarjeta.classList.toggle('desconectado', !j.conectado);
    const listo = tarjeta.querySelector('[data-listo]');
    if (listo) listo.hidden = !(estado.estado === 'pregunta' && j.respondio);
  }
  const contador = app.querySelector('[data-contador]');
  if (contador && estado.estado === 'pregunta') {
    const n = estado.jugadores.filter((j) => j.respondio).length;
    contador.textContent = n
      ? `✔ ${n} de ${estado.jugadores.length} ya respondieron`
      : 'Esperando respuestas…';
  }
  if (yo && estado.estado === 'pregunta') {
    const mio = estado.jugadores.find((j) => j.id === yo.jugadorId);
    if (mio?.respondio) deshabilitarRespuesta();
  }
  if (estado.estado === 'eliminacion' && estado.eliminacion) {
    const e = estado.eliminacion;
    if (yo) {
      const progreso = app.querySelector('[data-progreso-llamada]');
      if (progreso) {
        const n = e.progresos[yo.jugadorId] || 0;
        progreso.textContent = '●'.repeat(n) + '○'.repeat(7 - n);
      }
      const yaActue = e.yaActuaron.includes(yo.jugadorId)
        || e.yaEnvenenaron.includes(yo.jugadorId);
      app.querySelectorAll('[data-objeto]').forEach((b) => {
        const i = Number(b.dataset.objeto);
        if (e.juego === 'llave') {
          const dueno = e.llavesTomadas[i];
          b.classList.toggle('tomada', Boolean(dueno));
          b.disabled = Boolean(dueno) || yaActue;
          const etiqueta = b.querySelector('[data-dueno-llave]');
          if (etiqueta) etiqueta.textContent = dueno ? apodo(dueno) : '';
        } else if (yaActue) {
          b.disabled = true;
        }
      });
      if (e.yaPredijeron.includes(yo.jugadorId)) {
        app.querySelectorAll('[data-prediccion-muerte]').forEach((b) => {
          b.disabled = true;
          b.classList.toggle('elegida', b.dataset.prediccionMuerte === miPrediccionMuerte);
        });
      }
      const dados = document.getElementById('tirar-dados');
      if (dados && e.tiradas[yo.jugadorId]) {
        dados.disabled = true;
        dados.textContent = '🎲 Ya tiraste tus dados';
      }
    }
    // Objetos no interactivos (TV, dados, llamada): se refrescan solo si cambiaron.
    const contenedor = app.querySelector('[data-objetos]');
    if (contenedor && !contenedor.querySelector('button')) {
      const temporal = document.createElement('div');
      temporal.innerHTML = objetosEliminacion(false);
      const nuevo = temporal.firstElementChild;
      if (nuevo && nuevo.innerHTML !== contenedor.innerHTML) {
        contenedor.innerHTML = nuevo.innerHTML;
      }
    }
  }
}

/* Al redibujar de verdad, conservar foco, texto y posición si se puede. */
function capturarFoco() {
  const activo = document.activeElement;
  const foco = activo && app.contains(activo) && activo.id
    ? { id: activo.id, valor: activo.value,
        ini: activo.selectionStart, fin: activo.selectionEnd }
    : null;
  return { foco, scrollY: window.scrollY, mismoEstado: ultimoEstadoVista === estado.estado };
}
function restaurarFoco({ foco, scrollY, mismoEstado }) {
  if (foco) {
    const el = document.getElementById(foco.id);
    if (el && !el.disabled) {
      if ('value' in el && foco.valor != null) el.value = foco.valor;
      el.focus({ preventScroll: true });
      try { el.setSelectionRange(foco.ini, foco.fin); } catch { /* no es texto */ }
    }
  }
  if (mismoEstado) window.scrollTo(0, scrollY);
  ultimoEstadoVista = estado.estado;
}

function renderCentral() {
  if (!estado) return;
  app.className = 'central';
  const firma = firmaEstructural('central');
  if (firma === firmaVista && app.innerHTML) { parcheDinamico(); return; }
  firmaVista = firma;
  const foco = capturarFoco();
  let cuerpo = '';
  if (estado.estado === 'lobby') {
    cuerpo = `${logoHTML('logo-tv')}<div class="codigo">${estado.codigo}</div>
      <div class="qrs">
        <figure><img src="${salaInfo.qrJugador}" alt="QR de la sala"><figcaption>📱 Escaneen para entrar · el primero en entrar es el anfitrión ★</figcaption></figure>
      </div>
      <h2>${estado.jugadores.length} / ${estado.maxJugadores} jugadores · ${estado.config.rondas} preguntas · ${esc(estado.config.categoria)}</h2>
      <div class="jugadores">${estado.jugadores.map(tarjetaJugador).join('') || '<p class="espera">Esperando jugadores…</p>'}</div>
`;
  } else if (['pregunta', 'suspenso', 'revelacion'].includes(estado.estado)) {
    cuerpo = contenidoCentral();
  } else if (estado.estado === 'eliminacion') {
    cuerpo = `<h1 class="titulo-eliminacion">${tituloEliminacion()}</h1>
      ${barraTiempo()}
      ${objetosEliminacion(false)}
      <div class="jugadores">${estado.jugadores.map(tarjetaJugador).join('')}</div>`;
  } else if (estado.estado === 'resultado_eliminacion') {
    cuerpo = resumenResultadoEliminacion()
      + '<p class="espera">El anfitrión manda el podio temporal desde su teléfono.</p>';
  } else if (estado.estado === 'podio') {
    cuerpo = `<h2>Tras la pregunta ${estado.ronda} de ${estado.config.rondas}</h2>
      ${posicionesEscena()}
      <p class="espera">El anfitrión manda la siguiente pregunta desde su teléfono.</p>`;
  } else if (estado.estado === 'final') {
    cuerpo = `<h1>👑 ¡Tenemos ganador!</h1>${podioFinal()}
      <p class="espera">El anfitrión puede pedir la revancha desde su teléfono.</p>`;
  }
  app.innerHTML = cuerpo;
  arrancarReloj();
  restaurarFoco(foco);
  parcheDinamico();
}

/* ---------------- Jugador (teléfono) ---------------- */
let codigoSala = (params.get('sala') || '').toUpperCase();

function pantallaUnirse() {
  app.className = 'unirse';
  app.innerHTML = `${logoHTML()}
    <form class="panel" id="unirse">
      <label>Código de la sala</label>
      <input id="codigo" maxlength="5" value="${esc(codigoSala)}" style="text-transform:uppercase" required>
      <label>Tu nickname</label>
      <input id="nickname" maxlength="16" placeholder="Ej. Jose" value="${esc(nicknameMovil)}" required>
      <label>Elige tu avatar</label>
      <div class="avatares" id="avatares"><p class="espera">Cargando avatares…</p></div>
      <button id="boton-unirse" disabled>Entrar a la sala</button>
    </form>`;
  const inputCodigo = document.getElementById('codigo');
  const observar = () => {
    const codigo = inputCodigo.value.trim().toUpperCase();
    if (codigo.length !== 5) return;
    socket.emit('sala:observar', { codigo }, (r) => {
      if (r.ok) { estado = r.estado; pintarAvatares(); }
      else mostrarAviso(r.error);
    });
  };
  inputCodigo.addEventListener('change', observar);
  observar();
  document.getElementById('unirse').addEventListener('submit', (e) => {
    e.preventDefault();
    uniendome = true;
    socket.emit('jugador:unirse', {
      codigo: inputCodigo.value.trim().toUpperCase(),
      nickname: document.getElementById('nickname').value,
      avatar: avatarElegido,
      tokenAnfitrion: tokenAnfitrionMovil || undefined,
      anfitrionId,
    }, (r) => {
      uniendome = false;
      if (!r.ok) return mostrarAviso(r.error);
      avatarElegido = null;
      yo = { jugadorId: r.jugadorId, esAnfitrion: r.esAnfitrion };
      codigoSala = inputCodigo.value.trim().toUpperCase();
      localStorage.setItem(`trivia:${codigoSala}`, r.jugadorToken);
      estado = r.estado;
      ocultarAviso();
      renderJugador();
    });
  });
}

function pintarAvatares() {
  const cont = document.getElementById('avatares');
  if (!cont || !estado) return;
  const tomados = new Map(estado.jugadores.map((j) => [j.avatar, j.nickname]));
  for (const id of estado.apartados || []) {
    if (id !== avatarApartado && !tomados.has(id)) tomados.set(id, '');
  }
  // Solo repintar la cuadrícula si cambió quién tomó qué criaturita:
  // así no parpadea ni interrumpe mientras escribes tu nickname.
  const firma = JSON.stringify([...tomados.entries()].sort());
  if (firma === firmaAvatares && cont.querySelector('[data-avatar]')) return;
  firmaAvatares = firma;
  if (!uniendome && !yo && avatarElegido && tomados.has(avatarElegido)) {
    avatarElegido = null;
    const boton = document.getElementById('boton-unirse');
    if (boton) boton.disabled = true;
    mostrarAviso('Esa criaturita la acaba de tomar otro jugador: elige otra ✨');
  }
  cont.innerHTML = estado.avatares.map((a) => `
    <button type="button" class="avatar ${avatarElegido === a.id ? 'elegido' : ''} ${tomados.has(a.id) ? 'tomado' : ''}"
      data-avatar="${a.id}" ${tomados.has(a.id) ? 'disabled' : ''}>
      ${imgAvatar(a)}
      ${tomados.has(a.id) ? `<span class="tomado-por">${esc(tomados.get(a.id))}</span>` : ''}
    </button>`).join('');
  cont.querySelectorAll('[data-avatar]').forEach((b) => b.addEventListener('click', () => {
    abrirModalAvatar(b.dataset.avatar);
  }));
}

/* Modal grande del avatar: al abrirlo queda apartado para los demás;
   tocar fuera lo cierra y libera el apartado; Seleccionar lo confirma. */
function abrirModalAvatar(id) {
  const codigo = document.getElementById('codigo').value.trim().toUpperCase();
  socket.emit('avatar:apartar', { codigo, avatar: id }, (r) => {
    if (!r.ok) return mostrarAviso(r.error);
    avatarApartado = id;
    vibrar(40);
    const a = estado.avatares.find((x) => x.id === id);
    cerrarModalAvatar(false);
    const fondo = document.createElement('div');
    fondo.className = 'modal-avatar-fondo';
    fondo.innerHTML = `<div class="modal-avatar">
      ${imgAvatar(a, 'enorme')}
      <button type="button" id="modal-seleccionar">Seleccionar</button>
    </div>`;
    document.body.appendChild(fondo);
    fondo.addEventListener('click', (e) => {
      if (e.target === fondo) { // fuera de la ventana: deseleccionar y liberar
        socket.emit('avatar:liberar', {});
        avatarApartado = null;
        avatarElegido = null;
        const boton = document.getElementById('boton-unirse');
        if (boton) boton.disabled = true;
        firmaAvatares = '';
        cerrarModalAvatar(false);
        pintarAvatares();
      }
    });
    fondo.querySelector('#modal-seleccionar').addEventListener('click', () => {
      avatarElegido = id;
      vibrar([50, 40, 50]);
      cerrarModalAvatar(false);
      firmaAvatares = '';
      pintarAvatares();
      document.getElementById('boton-unirse').disabled = false;
    });
  });
}
function cerrarModalAvatar() {
  document.querySelectorAll('.modal-avatar-fondo').forEach((m) => m.remove());
}

function controlesAnfitrion() {
  if (!yo?.esAnfitrion) return '';
  const expulsar = estado.jugadores.filter((j) => !j.conectado && j.id !== yo.jugadorId)
    .map((j) => `<button class="secundario expulsar" data-expulsar="${j.id}">Expulsar a ${esc(j.nickname)} (desconectado)</button>`).join('');
  const pausa = ['pregunta', 'suspenso', 'revelacion', 'eliminacion',
    'resultado_eliminacion', 'podio'].includes(estado.estado)
    ? `<button id="pausa" class="secundario">${estado.pausado
        ? '▶ Continuar automático' : '⏸ Pausar'}</button>` : '';
  if (estado.estado === 'lobby') {
    return `<button id="iniciar" ${estado.jugadores.length < 1 ? 'disabled' : ''}>▶ Iniciar el juego</button>` + expulsar;
  }
  if (estado.estado === 'revelacion') {
    const hayEliminacion = estado.config.eliminacion && (estado.condenados || []).length > 0;
    return `<button id="siguiente">${hayEliminacion ? 'Al juego de eliminación' : 'Ver posiciones →'}</button>` + pausa + expulsar;
  }
  if (estado.estado === 'resultado_eliminacion') return '<button id="siguiente">Ver posiciones →</button>' + pausa + expulsar;
  if (estado.estado === 'podio') {
    return `<button id="siguiente">${estado.ronda >= estado.config.rondas ? 'Ver podio final' : 'Siguiente pregunta →'}</button>` + pausa + expulsar;
  }
  if (estado.estado === 'final') return '<button id="revancha">🔁 Revancha</button>' + expulsar;
  return pausa + expulsar;
}


const COLORES_CABLE = {
  Rojo: '#e63946', Azul: '#2f7fe0', Verde: '#35b558', Amarillo: '#f4c20d',
  Naranja: '#f07f13', Rosa: '#f27bb5', Violeta: '#8b5cf6', Negro: '#23232b',
  Blanco: '#f5f5f0', Gris: '#8d9299', 'Marrón': '#8a5a33', Dorado: '#d4af37', Plateado: '#c0c6cc',
};
function bombaHTML(p, elegida, correcta, procesando = false) {
  const estadoBomba = correcta == null ? '' : (elegida === correcta ? 'desactivada' : 'explotada');
  const pantalla = correcta != null
    ? (elegida === correcta ? '✔ DESACTIVADA' : '💥 ¡BOOM!')
    : esc(p.texto);
  const cuenta = correcta != null ? ''
    : (procesando
      ? '<div class="bomba-cuenta">procesando…</div>'
      : '<div class="bomba-cuenta" id="cuenta-bomba">00:30</div>');
  return `<div class="bomba ${estadoBomba}">
    <div class="bomba-caja">
      <div class="bomba-panel">
        <span class="tornillo ti"></span><span class="tornillo td"></span>
        <span class="tornillo bi"></span><span class="tornillo bd"></span>
        <div class="bomba-pantalla"><div class="bomba-texto">${pantalla}${cuenta}</div>
          <div class="bomba-luces"><span></span><span></span><span></span></div></div>
      </div>
    </div>
    <div class="cables">${p.opciones.map((op, i) => {
      const color = COLORES_CABLE[op] || '#888';
      const cortado = elegida === i + 1 || correcta === i + 1;
      const apagado = (elegida != null && elegida !== i + 1) || (correcta != null && correcta !== i + 1);
      return `<button class="cable ${cortado ? 'cortado' : ''} ${apagado ? 'apagado' : ''}"
        data-opcion="${i + 1}" ${elegida != null || correcta != null ? 'disabled' : ''}
        style="--cable:${color}" aria-label="Cable ${esc(op)}">
        <span class="cable-linea"></span><span class="cable-nombre">${esc(op)}</span></button>`;
    }).join('')}</div>
  </div>`;
}

function interfazRespuesta(mio) {
  const p = estado.pregunta;
  const yaRespondi = Boolean(mio?.respondio);
  if (p.tipo === 'opcion_multiple') {
    return `<div class="opciones">${p.opciones.map((op, i) => `
        <button class="opcion" data-opcion="${i + 1}" ${yaRespondi ? 'disabled' : ''}>
          <span class="letra">${LETRAS[i]}</span>${esc(op)}</button>`).join('')}</div>`;
  }
  if (p.tipo === 'cable') return bombaHTML(p, yaRespondi ? miRespuesta : null, null);
  if (p.tipo === 'relacionar') {
    const completa = parejas.every((x) => x != null);
    return `<p class="espera instruccion-moderada">Toca un elemento de la izquierda y luego su pareja de la derecha. ${Math.round(1000 / p.izquierda.length)} puntos por pareja correcta.</p>
      <div class="columnas">
        <div class="columna">${p.izquierda.map((t, i) => `
          <button class="pieza ${izquierdaActiva === i ? 'activa' : ''} ${parejas[i] != null ? 'emparejada' : ''}"
            data-izquierda="${i}" ${yaRespondi ? 'disabled' : ''}>
            <strong>${LETRAS[i]}.</strong> ${esc(t)}${parejas[i] != null ? `<span class="marca">→ ${parejas[i] + 1}</span>` : ''}
          </button>`).join('')}</div>
        <div class="columna">${p.derecha.map((t, i) => `
          <button class="pieza ${parejas.includes(i) ? 'emparejada' : ''}" data-derecha="${i}" ${yaRespondi ? 'disabled' : ''}>
            <strong>${i + 1}.</strong> ${esc(t)}</button>`).join('')}</div>
      </div>
      <button id="enviar-parejas" ${completa && !yaRespondi ? '' : 'disabled'}>Enviar parejas</button>
      <p class="espera" id="guardado-parejas">${parejas.some((x) => x != null)
        ? '✔ Parejas guardadas: cuentan aunque se acabe el tiempo' : ''}</p>`;
  }
  if (p.tipo === 'estimacion') {
    return `<div class="panel"><label>Tu estimación ${p.unidad ? `(${esc(p.unidad)})` : ''}</label>
      <input id="valor-estimacion" type="number" inputmode="decimal" autocomplete="off"
        placeholder="Escribe un número" value="${esc(borradorEstimacion)}" ${yaRespondi ? 'disabled' : ''}>
      <button id="enviar-estimacion" ${yaRespondi ? 'disabled' : ''}>Enviar estimación</button></div>`;
  }
  if (p.tipo === 'quien') {
    return `<p class="espera">Toca a quien creas que la mayoría elegirá (puedes tocarte a ti):</p>
      <div class="jugadores">${estado.jugadores.map((j) => `
        <button class="tarjeta" data-voto="${j.id}" ${yaRespondi ? 'disabled' : ''} style="width:auto;margin:0;color:var(--texto)">
          ${imgAvatarJugador(j)}
          <div class="nombre">${esc(j.nickname)}${j.id === yo.jugadorId ? ' (tú)' : ''}</div>
        </button>`).join('')}</div>`;
  }
  if (p.tipo === 'dilema' && p.fase === 'respuesta') {
    return `<div class="si-no">
        <button class="si" data-dilema="si" ${yaRespondi ? 'disabled' : ''}>SÍ</button>
        <button class="no" data-dilema="no" ${yaRespondi ? 'disabled' : ''}>NO</button>
      </div>`;
  }
  if (p.tipo === 'dilema' && p.fase === 'prediccion') {
    const otros = estado.jugadores.filter((j) => j.id !== yo.jugadorId);
    const completa = otros.every((j) => typeof predicciones[j.id] === 'boolean');
    return `<p class="espera">¿Qué respondió cada uno? Marca tu predicción:</p>
      ${otros.map((j) => `<div class="prediccion">
        ${imgAvatarJugador(j, 'mini')}
        <span class="nombre">${esc(j.nickname)}</span>
        <button data-prediccion="${j.id}:si" class="${predicciones[j.id] === true ? 'marcado-si' : ''}" ${yaRespondi ? 'disabled' : ''}>SÍ</button>
        <button data-prediccion="${j.id}:no" class="${predicciones[j.id] === false ? 'marcado-no' : ''}" ${yaRespondi ? 'disabled' : ''}>NO</button>
      </div>`).join('')}
      <button id="enviar-predicciones" ${completa && !yaRespondi ? '' : 'disabled'}>Enviar predicciones</button>`;
  }
  return '';
}

function textoRevelacionJugador(mio) {
  const p = estado.pregunta;
  if (p.tipo === 'opcion_multiple') {
    const acerte = miRespuesta === p.correcta;
    return `<h1>${miRespuesta == null ? '⏰ Sin respuesta' : acerte ? '🎉 ¡Correcto!' : '😅 Incorrecto'}</h1>
      <p class="espera">La respuesta era la ${LETRAS[p.correcta - 1]}: ${esc(p.opciones[p.correcta - 1])}</p>`;
  }
  if (p.tipo === 'cable') {
    const acerte = miRespuesta === p.correcta;
    return bombaHTML(p, miRespuesta, p.correcta)
      + `<h1>${miRespuesta == null ? '💥 ¡Explotó! Sin respuesta' : acerte ? '🎉 ¡Desactivada! +1,000' : '💥 ¡Explotó!'}</h1>
      <p class="espera">El cable correcto era el ${esc(p.opciones[p.correcta - 1].toLowerCase())}.</p>`;
  }
  if (p.tipo === 'relacionar') {
    const aciertos = Array.isArray(miRespuesta)
      ? miRespuesta.filter((pos, i) => pos === p.parejasCorrectas[i]).length : 0;
    return `<h1>${aciertos} de ${p.izquierda.length} parejas 🎯</h1>
      <div class="parejas-correctas">${p.izquierda.map((izq, i) =>
        `<div>${esc(izq)} → <b>${esc(p.derecha[p.parejasCorrectas[i]])}</b></div>`).join('')}</div>`;
  }
  if (p.tipo === 'estimacion') {
    return `<h1>La respuesta: ${Number(p.respuestaCorrecta).toLocaleString('es-MX')} ${esc(p.unidad)}</h1>
      <p class="espera">${miRespuesta == null ? 'No enviaste estimación.'
        : `Tu estimación fue ${Number(miRespuesta).toLocaleString('es-MX')}.`}
        Ganaste ${(mio?.puntosRonda || 0).toLocaleString('es-MX')} puntos.</p>`;
  }
  if (p.tipo === 'quien') {
    const miVoto = miRespuesta ? apodo(miRespuesta) : null;
    return `<h1>🗳️ Resultado de la votación</h1>
      ${resultadoQuienHTML()}
      <p class="espera">${miVoto ? `Tu voto fue por ${esc(miVoto)}. ` : 'No votaste. '}${mio?.puntosRonda ? '🎉 Acertaste al más votado: +500 puntos.' : 'Esta vez no acertaste al más votado.'}</p>`;
  }
  if (p.tipo === 'dilema') {
    return `<h1>🪞 Así respondió cada quien</h1>
      <div class="posiciones">${estado.jugadores.map((j) => {
        const propia = p.respuestasPropias[j.id];
        return `<div class="fila">${imgAvatarJugador(j, 'mini')}
          <span class="nombre">${esc(j.nickname)}</span>
          <strong>${propia == null ? '—' : propia ? 'SÍ' : 'NO'}</strong></div>`;
      }).join('')}</div>
      <p class="espera">Ganaste ${(mio?.puntosRonda || 0).toLocaleString('es-MX')} puntos adivinando.</p>`;
  }
  return '';
}


function interfazEliminacion() {
  const e = estado.eliminacion;
  const soyCondenado = e.condenados.includes(yo.jugadorId);
  const soySeguro = e.seguros.includes(yo.jugadorId);
  const yaActue = e.yaActuaron.includes(yo.jugadorId);
  const yaPredije = e.yaPredijeron.includes(yo.jugadorId);
  let cuerpo = `<h1 class="titulo-eliminacion">${tituloEliminacion()}</h1>
    ${barraTiempo()}`;
  if (e.juego === 'copa') {
    cuerpo += soyCondenado
      ? `<p class="espera">Elige tu cóctel 🍹 Con veneno ☠️ o sin elegir: −500. Si te salvas: +500.</p>${objetosEliminacion(!yaActue)}`
      : prediccionMuerte() + objetosEliminacion(false);
  } else if (e.juego === 'llave') {
    cuerpo += soyCondenado
      ? `<p class="espera"><strong>INSTRUCCIONES</strong><br>Solo una llave abre la puerta de escape 🚪 Reclama la tuya: abrir +500; otra o no elegir, −500 🗝️</p>${objetosEliminacion(!yaActue)}`
      : prediccionMuerte() + objetosEliminacion(false);
  }
  if (e.juego === 'dados') {
    const activos = e.enDesempate || e.condenados;
    if (soyCondenado && activos.includes(yo.jugadorId) && !e.tiradas[yo.jugadorId]) {
      cuerpo += `<p class="espera"><strong>INSTRUCCIONES</strong><br>${e.enDesempate ? '¡Empate! Vuelve a tirar.' : (e.condenados.length === 1
        ? 'Tira tus dados: supera los 7 puntos para salvarte; con 7 o menos pierdes 500.'
        : 'Tira tus dados: la suma más baja pierde 500 puntos.')}</p>
        <button id="tirar-dados">🎲 Tirar los dados</button>${objetosEliminacion(false)}`;
    } else if (soySeguro) {
      cuerpo += prediccionMuerte() + objetosEliminacion(false);
    } else {
      cuerpo += `<p class="espera">Quienes están en riesgo están tirando sus dados…</p>${objetosEliminacion(false)}`;
    }
  }
  if (e.juego === 'llamada') {
    if (soyCondenado && !e.salvadosLlamada.includes(yo.jugadorId)) {
      cuerpo += `<p class="espera">Hay ${e.codigos.length} código(s) para ${e.condenados.length} en riesgo. Escribe uno de la pantalla antes que los demás: cada código salva a una sola persona.</p>
        ${objetosEliminacion(false)}
        <div class="codigo-form">
          <input id="codigo-salvacion" inputmode="numeric" maxlength="4" placeholder="Código de 4 dígitos" autocomplete="off">
          <button id="enviar-codigo">🔐 Salvarme</button>
        </div>`;
    } else if (e.salvadosLlamada.includes(yo.jugadorId)) {
      cuerpo += '<p class="espera">✅ ¡Ya estás a salvo!</p>' + objetosEliminacion(false);
    } else {
      cuerpo += prediccionMuerte() + objetosEliminacion(false);
    }
  }
  if (e.juego === 'ruleta') {
    if (soySeguro) cuerpo += prediccionMuerte();
    else if (soyCondenado) {
      cuerpo += `<p class="espera">${e.ruletaGirando ? '🎡 ¡Girando…!' : '🎡 Tu nombre está en la ruleta. Enseguida gira…'}</p>`;
    }
    cuerpo += objetosEliminacion(false);
  }
  return cuerpo;
}

/* Selecciones locales: se pintan en sitio, sin recrear la pantalla. */
function pintarParejasLocal() {
  app.querySelectorAll('[data-izquierda]').forEach((b) => {
    const i = Number(b.dataset.izquierda);
    b.classList.toggle('activa', izquierdaActiva === i);
    b.classList.toggle('emparejada', parejas[i] != null);
    const marca = b.querySelector('.marca');
    if (parejas[i] != null) {
      if (marca) marca.textContent = `→ ${parejas[i] + 1}`;
      else b.insertAdjacentHTML('beforeend', `<span class="marca">→ ${parejas[i] + 1}</span>`);
    } else if (marca) marca.remove();
  });
  app.querySelectorAll('[data-derecha]').forEach((b) => {
    b.classList.toggle('emparejada', parejas.includes(Number(b.dataset.derecha)));
  });
  const enviar = document.getElementById('enviar-parejas');
  if (enviar) enviar.disabled = !parejas.every((x) => x != null);
}
function pintarPrediccionesLocal() {
  app.querySelectorAll('[data-prediccion]').forEach((b) => {
    const [id, valor] = b.dataset.prediccion.split(':');
    b.classList.toggle('marcado-si', valor === 'si' && predicciones[id] === true);
    b.classList.toggle('marcado-no', valor === 'no' && predicciones[id] === false);
  });
  const otros = estado.jugadores.filter((j) => j.id !== yo.jugadorId);
  const enviar = document.getElementById('enviar-predicciones');
  if (enviar) enviar.disabled = !otros.every((j) => typeof predicciones[j.id] === 'boolean');
}
function marcarElegida(boton) {
  boton.classList.add('elegida');
  deshabilitarRespuesta();
  if (boton.classList.contains('cable')) {
    boton.classList.add('cortado');
    app.querySelectorAll('.cable').forEach((c) => {
      if (c !== boton) c.classList.add('apagado');
    });
  }
}

function renderJugador() {
  if (!estado || !yo) return;
  app.className = estado.estado === 'lobby' ? 'movil lobby-movil' : 'movil';
  const firma = firmaEstructural('jugador');
  if (firma === firmaVista && app.innerHTML) { parcheDinamico(); return; }
  firmaVista = firma;
  const foco = capturarFoco();
  const mio = estado.jugadores.find((j) => j.id === yo.jugadorId);
  let cuerpo = '';
  if (estado.estado === 'lobby') {
    miRespuesta = null;
    cuerpo = `${logoHTML()}<h1>Sala ${estado.codigo}</h1>
      ${estado.modo === 'movil' ? `<div class="codigo">${estado.codigo}</div>
        <p class="espera">Comparte este código o el enlace para que entren los demás.</p>
        <button id="compartir">📤 Compartir enlace de la sala</button>` : ''}
      <div class="jugadores">${estado.jugadores.map(tarjetaJugador).join('')}</div>
      <p class="espera">Tipos de pregunta: ${(estado.config.tipos || [])
        .map((t) => estado.tipos?.[t] || t).join(' · ')}</p>
      <p class="espera">${yo.esAnfitrion ? 'Cuando estén todos, inicia el juego.' : 'Esperando a que el anfitrión inicie…'}</p>
`;
  } else if (estado.estado === 'pregunta') {
    const p = estado.pregunta;
    cuerpo = p.tipo === 'cable'
      ? interfazRespuesta(mio)
      : `${barraTiempo()}
      <div class="pregunta pregunta-telefono">${esc(p.texto)}</div>
      ${p.tipo === 'opcion_multiple' ? '' : bannerInstrucciones(instruccionPregunta(p))}
      ${interfazRespuesta(mio)}
      <p class="espera" id="estado-respuesta" ${mio?.respondio ? '' : 'hidden'}>Respuesta enviada</p>`;
  } else if (estado.estado === 'suspenso') {
    const p = estado.pregunta;
    cuerpo = p.tipo === 'cable'
      ? bombaHTML(p, miRespuesta, null, true)
      : `<div class="pregunta pregunta-telefono">${esc(p.texto)}</div>`
      + (p.tipo === 'opcion_multiple'
        ? `<div class="opciones">${p.opciones.map((op, i) =>
            `<div class="opcion suspenso-opcion ${miRespuesta === i + 1 ? 'elegida' : ''}"><span class="letra">${LETRAS[i]}</span><span>${esc(op)}</span></div>`).join('')}</div>`
        : '')
      + (p.tipo === 'cable' ? '' : '<p class="suspenso-texto">⏳ Procesando respuestas…</p>');
  } else if (estado.estado === 'revelacion') {
    const p = estado.pregunta;
    cuerpo = (p.tipo === 'cable' ? '' : `<div class="pregunta pregunta-telefono">${esc(p.texto)}</div>`)
      + (p.tipo === 'opcion_multiple'
        ? `<div class="opciones"><div class="opcion correcta ${miRespuesta === p.correcta ? 'elegida' : ''}"><span class="letra">${LETRAS[p.correcta - 1]}</span><span>${esc(p.opciones[p.correcta - 1])}</span><span class="paloma">✔</span></div></div>`
        : '')
      + textoRevelacionJugador(mio)
      + `<div class="mi-resultado"><span>${(mio?.puntosRonda || 0) > 0 ? '+' : ''}${(mio?.puntosRonda || 0).toLocaleString('es-MX')} pts</span>
         <small>tu total: 🪙 ${(mio?.puntos || 0).toLocaleString('es-MX')}</small></div>`
      + avisoTrasRevelacion();
  } else if (estado.estado === 'eliminacion') {
    cuerpo = interfazEliminacion();
  } else if (estado.estado === 'resultado_eliminacion') {
    cuerpo = resumenResultadoEliminacion();
  } else if (estado.estado === 'podio') {
    cuerpo = `<h1>Posiciones</h1>${posicionesEscena()}
      ${yo.esAnfitrion ? '' : '<p class="espera">El anfitrión manda la siguiente pregunta…</p>'}`;
  } else if (estado.estado === 'final') {
    cuerpo = `<h1>👑 ¡Fin del juego!</h1>${podioFinal()}`;
  }
  app.innerHTML = (estado.estado === 'lobby' ? '' : encabezadoJugador(mio))
    + (estado.pausado ? '<p class="banner-pausa">⏸ Pausado por el anfitrión</p>' : '')
    + cuerpo + controlesAnfitrion();
  arrancarReloj();
  restaurarFoco(foco);

  app.querySelectorAll('[data-opcion]').forEach((b) => b.addEventListener('click', () => {
    miRespuesta = Number(b.dataset.opcion);
    marcarElegida(b);
    socket.emit('jugador:responder', { opcion: miRespuesta }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miRespuesta = null; rehabilitarRespuesta(); }
    });
  }));
  app.querySelectorAll('[data-izquierda]').forEach((b) => b.addEventListener('click', () => {
    izquierdaActiva = Number(b.dataset.izquierda);
    pintarParejasLocal();
  }));
  app.querySelectorAll('[data-derecha]').forEach((b) => b.addEventListener('click', () => {
    if (izquierdaActiva == null) return mostrarAviso('Primero toca un elemento de la izquierda');
    const derecha = Number(b.dataset.derecha);
    const anterior = parejas.indexOf(derecha);
    if (anterior !== -1) parejas[anterior] = null;
    parejas[izquierdaActiva] = derecha;
    socket.emit('jugador:parejas-parcial', { parejas }, (r) => {
      const g = document.getElementById('guardado-parejas');
      if (g && r && r.ok) g.textContent = '✔ Parejas guardadas: cuentan aunque se acabe el tiempo';
    });
    izquierdaActiva = parejas.findIndex((x) => x == null);
    if (izquierdaActiva === -1) izquierdaActiva = null;
    pintarParejasLocal();
  }));
  document.getElementById('enviar-parejas')?.addEventListener('click', () => {
    miRespuesta = [...parejas];
    deshabilitarRespuesta();
    socket.emit('jugador:responder', { parejas: miRespuesta }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miRespuesta = null; rehabilitarRespuesta(); pintarParejasLocal(); }
    });
  });
  document.getElementById('enviar-estimacion')?.addEventListener('click', () => {
    const valor = Number(document.getElementById('valor-estimacion').value);
    miRespuesta = valor;
    deshabilitarRespuesta();
    socket.emit('jugador:responder', { valor }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miRespuesta = null; rehabilitarRespuesta(); }
    });
  });
  app.querySelectorAll('[data-voto]').forEach((b) => b.addEventListener('click', () => {
    miRespuesta = b.dataset.voto;
    marcarElegida(b);
    socket.emit('jugador:responder', { votado: miRespuesta }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miRespuesta = null; rehabilitarRespuesta(); }
    });
  }));
  app.querySelectorAll('[data-dilema]').forEach((b) => b.addEventListener('click', () => {
    miRespuesta = b.dataset.dilema === 'si';
    marcarElegida(b);
    socket.emit('jugador:responder', { valor: miRespuesta }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miRespuesta = null; rehabilitarRespuesta(); }
    });
  }));
  app.querySelectorAll('[data-prediccion]').forEach((b) => b.addEventListener('click', () => {
    const [id, valor] = b.dataset.prediccion.split(':');
    predicciones[id] = valor === 'si';
    pintarPrediccionesLocal();
  }));
  document.getElementById('enviar-predicciones')?.addEventListener('click', () => {
    deshabilitarRespuesta();
    socket.emit('jugador:responder', { prediccion: predicciones }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); rehabilitarRespuesta(); pintarPrediccionesLocal(); }
    });
  });
  app.querySelectorAll('[data-objeto]').forEach((b) => b.addEventListener('click', () => {
    const e = estado.eliminacion;
    const accion = e.juego === 'llave' ? 'llave' : (e.fase === 'veneno' ? 'envenenar' : 'beber');
    sonar(accion === 'llave' ? 'llave' : 'copa');
    b.classList.add('elegida');
    socket.emit('eliminacion:accion', { accion, valor: Number(b.dataset.objeto) }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); b.classList.remove('elegida'); }
      parcheDinamico();
    });
  }));
  app.querySelectorAll('[data-prediccion-muerte]').forEach((b) => b.addEventListener('click', () => {
    miPrediccionMuerte = b.dataset.prediccionMuerte;
    b.classList.add('elegida');
    socket.emit('eliminacion:accion', { accion: 'predecir', valor: miPrediccionMuerte }, (r) => {
      if (!r.ok) { mostrarAviso(r.error); miPrediccionMuerte = null; b.classList.remove('elegida'); }
      parcheDinamico();
    });
  }));
  document.getElementById('tirar-dados')?.addEventListener('click', () => {
    sonar('dado');
    socket.emit('eliminacion:accion', { accion: 'tirar' }, (r) => {
      if (!r.ok) mostrarAviso(r.error);
    });
  });
  const btnCodigo = document.getElementById('enviar-codigo');
  if (btnCodigo) btnCodigo.addEventListener('click', () => {
    const valor = document.getElementById('codigo-salvacion').value;
    socket.emit('eliminacion:accion', { accion: 'codigo', valor }, (r) => {
      if (!r.ok) mostrarAviso(r.error);
    });
  });
  app.querySelectorAll('[data-digito]').forEach((b) => b.addEventListener('click', () => {
    sonar('telefono');
    socket.emit('eliminacion:accion', { accion: 'digito', valor: b.dataset.digito }, (r) => {
      if (r.error) mostrarAviso(r.error);
    });
  }));
  document.getElementById('compartir')?.addEventListener('click', async () => {
    const enlace = `${location.origin}/?sala=${estado.codigo}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Partryvia', text: `Entra a mi sala con el código ${estado.codigo}`, url: enlace });
        return;
      } catch { /* cancelado o no disponible: copiar */ }
    }
    // Copiar con respaldo: en red local (http) el portapapeles
    // moderno no siempre está disponible.
    let copiado = false;
    try { await navigator.clipboard.writeText(enlace); copiado = true; } catch { /* sigue */ }
    if (!copiado) {
      const area = document.createElement('textarea');
      area.value = enlace;
      area.style.position = 'fixed'; area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try { copiado = document.execCommand('copy'); } catch { /* sigue */ }
      area.remove();
    }
    mostrarAviso(copiado
      ? 'Enlace copiado: compártelo con tus amigos 📤'
      : `Copia este enlace: ${enlace}`);
  });
  document.getElementById('iniciar')?.addEventListener('click', () =>
    socket.emit('anfitrion:iniciar', {}, (r) => { if (!r.ok) mostrarAviso(r.error); }));
  document.getElementById('siguiente')?.addEventListener('click', () =>
    socket.emit('anfitrion:siguiente', {}, (r) => { if (!r.ok) mostrarAviso(r.error); }));
  document.getElementById('pausa')?.addEventListener('click', () =>
    socket.emit('anfitrion:pausa', {}, (r) => { if (!r.ok) mostrarAviso(r.error); }));
  document.getElementById('revancha')?.addEventListener('click', () =>
    socket.emit('anfitrion:revancha', {}, (r) => { if (!r.ok) mostrarAviso(r.error); }));
  app.querySelectorAll('[data-expulsar]').forEach((b) => b.addEventListener('click', () =>
    socket.emit('anfitrion:expulsar', { jugadorId: b.dataset.expulsar }, (r) => { if (!r.ok) mostrarAviso(r.error); })));
  parcheDinamico();
}

app.addEventListener('input', (ev) => {
  if (ev.target.id === 'valor-estimacion') borradorEstimacion = ev.target.value;
});

socket.on('estado', (nuevo) => {
  if (estado && nuevo.estado !== estado.estado) ocultarAviso();
  if (nuevo.config && nuevo.config.fondo) aplicarFondo(nuevo.config.fondo);
  document.body.dataset.fase =
    ['eliminacion', 'resultado_eliminacion'].includes(nuevo.estado) ? 'minijuego' : '';
  estado = nuevo;
  if (yo) {
    const mio = nuevo.jugadores.find((j) => j.id === yo.jugadorId);
    if (mio) yo.esAnfitrion = mio.esAnfitrion;
  }
  sonidosDeTransicion(nuevo);
  const clave = `${estado.ronda}:${estado.pregunta?.fase || ''}:${estado.estado}`;
  if (estado.estado === 'pregunta' && clave !== claveRonda) {
    claveRonda = clave;
    if (estado.pregunta?.fase !== 'prediccion') miRespuesta = null;
    parejas = Array(estado.pregunta?.izquierda?.length || 3).fill(null);
    izquierdaActiva = null;
    predicciones = {};
    borradorEstimacion = '';
  }
  if (estado.estado === 'eliminacion' && clave !== claveRonda) {
    claveRonda = clave;
    miPrediccionMuerte = null;
  }
  if (salaInfo) renderCentral();
  else if (yo) renderJugador();
  else pintarAvatares();
});

/* Al volver de otra app el socket se reconecta solo: hay que
   presentarse otra vez con el token para no perder identidad
   (ni el rol de anfitrión). */
socket.on('connect', () => {
  if (salaInfo) {
    socket.emit('sala:observar', { codigo: salaInfo.codigo }, (r) => {
      if (r.ok) { estado = r.estado; renderCentral(); }
    });
  } else if (yo && codigoSala) {
    const guardado = localStorage.getItem(`trivia:${codigoSala}`);
    if (guardado) {
      socket.emit('jugador:unirse', { codigo: codigoSala, jugadorToken: guardado }, (r) => {
        if (r.ok) {
          yo = { jugadorId: r.jugadorId, esAnfitrion: r.esAnfitrion };
          estado = r.estado;
          firmaVista = '';
          renderJugador();
        }
      });
    }
  }
});

/* ---------------- Arranque ---------------- */
if (codigoSala) {
  const guardado = localStorage.getItem(`trivia:${codigoSala}`);
  if (guardado) {
    socket.emit('jugador:unirse', { codigo: codigoSala, jugadorToken: guardado }, (r) => {
      if (r.ok) {
        yo = { jugadorId: r.jugadorId, esAnfitrion: r.esAnfitrion };
        estado = r.estado;
        renderJugador();
        estado = r.estado;
        renderJugador();
      } else pantallaUnirse();
    });
  } else pantallaUnirse();
} else {
  pantallaInicio();
}
