'use strict';
/**
 * Núcleo del juego de trivia por salas.
 * - Pantalla central crea la sala (QR + código de 5 letras).
 * - Un solo QR: el primer jugador en entrar es el anfitrión; también
 *   juega y controla el inicio y el paso a la siguiente pregunta tras
 *   el podio temporal. En el modo solo móvil, quien crea la sala es
 *   el anfitrión sin necesidad de QR.
 * - Hasta 10 jugadores, salas simultáneas aisladas, avatares bloqueables.
 * - El servidor es la autoridad: temporizador, respuestas y puntos.
 */
const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const QRCode = require('qrcode');
const fs = require('fs');
const XLSX = require('xlsx');
const { Server } = require('socket.io');

const PREGUNTAS = require('./data/preguntas.json');
const ESPECIALES = require('./data/preguntas_especiales.json');
const RUTA_HISTORIAL = path.join(__dirname, 'data', 'historial.json');
let HISTORIAL = {};
try { HISTORIAL = JSON.parse(fs.readFileSync(RUTA_HISTORIAL, 'utf8')); } catch { HISTORIAL = {}; }
function guardarHistorial() {
  fs.writeFileSync(`${RUTA_HISTORIAL}.tmp`, JSON.stringify(HISTORIAL, null, 2));
  fs.renameSync(`${RUTA_HISTORIAL}.tmp`, RUTA_HISTORIAL);
}
function clavePregunta(tipo, pregunta) {
  return `${tipo}:${normalizarTexto(pregunta.pregunta)}`;
}
function historialDe(anfitrionId) {
  if (!anfitrionId) return null;
  if (!HISTORIAL[anfitrionId]) {
    HISTORIAL[anfitrionId] = { nickname: '', partidas: 0, usadas: [], ultimaVez: null };
  }
  return HISTORIAL[anfitrionId];
}
const PORT = process.env.PORT || 3000;
const MAX_JUGADORES = 10;
const TIPOS = {
  opcion_multiple: 'Opción múltiple',
  relacionar: 'Relacionar columnas',
  estimacion: 'Estimación numérica',
  quien: '¿Quién de los participantes…?',
  dilema: 'Dilema moral',
  cable: '💣 Corta el cable',
};

// Criaturitas en render 3D (no existen, como Jolly, pero son
// entrañables) más personajes nuevos: gatito gruñón, filósofo,
// robotín, cristalino y muñeco de tela. Cada avatar es un sprite de
// dos cuadros para parpadear en un loop corto.
const AVATARES = [
  { id: 'jolly', nombre: 'Jolly', emoji: '✨', color: '#f5e6c8' },
  { id: 'coraline', nombre: 'Coraline', emoji: '🌧️', color: '#f2b705' },
  { id: 'gato-negro', nombre: 'Gato Negro', emoji: '🐈‍⬛', color: '#2b2b33' },
  { id: 'pastora', nombre: 'Pastora Gruñona', emoji: '🐕', color: '#c98a3d' },
  { id: 'gatito', nombre: 'Gatito Gruñón', emoji: '🐈‍⬛', color: '#3a3a44' },
  { id: 'duende', nombre: 'Duende Gruñón', emoji: '🍄', color: '#7a9a3d' },
  { id: 'alien', nombre: 'Alien Gruñón', emoji: '👽', color: '#6f9a5a' },
  { id: 'dragon-bebe', nombre: 'Dragón Bebé', emoji: '🐲', color: '#c0392b' },
  { id: 'hombre-lobo', nombre: 'Hombre Lobo', emoji: '🐺', color: '#5a4636' },
  { id: 'filosofo', nombre: 'Filósofo', emoji: '🏛️', color: '#d8c9a3' },
  { id: 'centurion', nombre: 'Centurión', emoji: '🛡️', color: '#b03a2e' },
  { id: 'gladiador', nombre: 'Gladiador', emoji: '⚔️', color: '#8a6d2a' },
  { id: 'guerrera-romana', nombre: 'Guerrera Romana', emoji: '🏛️', color: '#a93226' },
  { id: 'robotin', nombre: 'Robotín', emoji: '🤖', color: '#57b96a' },
  { id: 'cristalino', nombre: 'Cristalino', emoji: '💎', color: '#bfe9ff' },
  { id: 'muneco', nombre: 'Muñeco de Tela', emoji: '🧸', color: '#b07a4a' },
  { id: 'gelatina', nombre: 'Gelatina', emoji: '🫧', color: '#7fd4e8' },
  { id: 'astronauta', nombre: 'Astronauta', emoji: '🚀', color: '#f39c4a' },
  { id: 'yetito', nombre: 'Yetito', emoji: '❄️', color: '#f3e9d2' },
  { id: 'zorrito', nombre: 'Zorrito', emoji: '🦊', color: '#f07f2e' },
  { id: 'exploradora', nombre: 'Exploradora', emoji: '🧭', color: '#1fa8a0' },
  { id: 'amazona', nombre: 'Amazona', emoji: '👑', color: '#c0392b' },
  { id: 'guardiana', nombre: 'Guardiana del Huevo', emoji: '🐉', color: '#8a6d4a' },
  { id: 'guerrero', nombre: 'Guerrero Negro', emoji: '⚔️', color: '#2a2f3a' },
  { id: 'furiosa', nombre: 'Furiosa', emoji: '⛓️', color: '#35b6e8' },
  { id: 'pop-blanco', nombre: 'Rey del Pop', emoji: '🎩', color: '#bcd8ff' },
  { id: 'sueno', nombre: 'Señor del Sueño', emoji: '🐦‍⬛', color: '#2ee6c8' },
  { id: 'trueno', nombre: 'Dios del Trueno', emoji: '⚡', color: '#ff7a3c' },
  { id: 'dracula', nombre: 'Conde Drácula', emoji: '🧛', color: '#ff3b4e' },
  { id: 'gambito', nombre: 'Gambito de Dama', emoji: '♟️', color: '#e07a3c' },
  { id: 'rockero', nombre: 'Rockero Demonio', emoji: '🎸', color: '#c0c8d8' },
  { id: 'loba', nombre: 'Loba', emoji: '🐺', color: '#d9a441' },
  { id: 'espia-roja', nombre: 'Espía de Rojo', emoji: '🌹', color: '#e81f3c' },
  { id: 'mofli', nombre: 'Mofli', emoji: '✨', color: '#79e2bd' },
  { id: 'pompon', nombre: 'Pompón', emoji: '🎀', color: '#ffb3d1' },
  { id: 'solino', nombre: 'Solino', emoji: '☀️', color: '#ffb35c' },
  { id: 'coralina', nombre: 'Coralina', emoji: '🪸', color: '#ff9a8a' },
  { id: 'globin', nombre: 'Globín', emoji: '🎈', color: '#4fd8c8' },
  { id: 'estrellin', nombre: 'Estrellín', emoji: '⭐', color: '#ffcf5c' },
];
for (const a of AVATARES) {
  a.imagen = `/avatares/${a.id}.png`;
  // Sprite 3D de dos cuadros (ojos abiertos / cerrados) para parpadear.
  a.sprite = `/avatares/${a.id}-sprite.webp`;
}

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.set('trust proxy', 1);
app.use(express.json({ limit: '8mb' }));
app.get('/api/salud', (_req, res) => res.json({
  ok: true,
  preguntas: PREGUNTAS.length,
  especiales: Object.values(ESPECIALES).reduce((a, v) => a + v.length, 0),
  salas: salas.size,
}));
app.use(express.static(path.join(__dirname, 'public'), {
  setHeaders(res, ruta) {
    if (/\.(html|js|css)$/.test(ruta)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

// Fondos de la temática de criaturitas; los ids viejos de Halloween se
// traducen para que una sala o un teléfono con el fondo guardado no se rompa.
const FONDOS_VALIDOS = ['nubes', 'burbujas', 'estrellas', 'arcoiris', 'confeti',
  'pradera', 'cielo', 'dulce', 'bosque', 'clasico'];
const FONDOS_VIEJOS = {
  murcielagos: 'estrellas', niebla: 'nubes', calabazas: 'confeti',
  pocion: 'burbujas', cripta: 'clasico', castillo: 'cielo',
  laboratorio: 'dulce',
};
function normalizarFondo(fondo) {
  if (FONDOS_VALIDOS.includes(fondo)) return fondo;
  return FONDOS_VIEJOS[fondo] || 'nubes';
}

const salas = new Map();
const LETRAS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // sin I, L, O para no confundir

function nuevoCodigo() {
  let codigo;
  do {
    codigo = Array.from({ length: 5 }, () => LETRAS[crypto.randomInt(LETRAS.length)]).join('');
  } while (salas.has(codigo));
  return codigo;
}
const token = () => crypto.randomBytes(18).toString('hex');
const ahora = () => Date.now();

function jugadoresPublicos(sala) {
  return [...sala.jugadores.values()].map((j) => ({
    id: j.id, nickname: j.nickname, avatar: j.avatar, puntos: j.puntos,
    conectado: j.conectado, esAnfitrion: j.esAnfitrion,
    respondio: sala.actual
      ? (sala.actual.fase === 'prediccion' ? sala.actual.predicciones : sala.actual.respuestas).has(j.id)
      : false,
    puntosRonda: sala.actual && sala.actual.puntosRonda ? (sala.actual.puntosRonda.get(j.id) || 0) : 0,
  }));
}

function posiciones(sala) {
  // Sin vidas ni fantasmas: manda el marcador, aunque sea negativo.
  return jugadoresPublicos(sala).sort((a, b) => b.puntos - a.puntos);
}

function estadoPublico(sala) {
  const base = {
    codigo: sala.codigo,
    modo: sala.config.modo,
    historialAnfitrion: sala.anfitrionId && HISTORIAL[sala.anfitrionId]
      ? { usadas: HISTORIAL[sala.anfitrionId].usadas.length, partidas: HISTORIAL[sala.anfitrionId].partidas }
      : null,
    estado: sala.estado,
    pausado: Boolean(sala.pausado),
    config: sala.config,
    ronda: sala.ronda,
    jugadores: jugadoresPublicos(sala),
    apartados: [...(sala.apartados || new Map()).keys()],
    posiciones: posiciones(sala),
    avatares: AVATARES,
    maxJugadores: MAX_JUGADORES,
    tipos: TIPOS,
  };
  if (sala.eliminacion && ['eliminacion', 'resultado_eliminacion'].includes(sala.estado)) {
    const e = sala.eliminacion;
    base.eliminacion = {
      juego: e.juego, fase: e.fase, condenados: e.condenados, seguros: e.seguros,
      copas: e.copas, llaves: e.llaves,
      llavesTomadas: Object.fromEntries(e.llavesTomadas),
      cierraEn: e.cierraEn, segundos: e.segundos,
      yaActuaron: [...e.acciones.keys()],
      yaEnvenenaron: [...e.venenos.keys()],
      regla: e.regla, tiradas: Object.fromEntries(e.tiradas), enDesempate: e.enDesempate,
      numero: e.numero, progresos: Object.fromEntries(e.progresos),
      salvadosLlamada: e.salvadosLlamada, codigos: e.codigos || [], codigosUsados: e.codigosUsados || [],
      yaPredijeron: [...e.predicciones.keys()], venenoSistema: e.venenoSistema || 0,
      ruletaRebanadas: e.ruletaRebanadas || 0,
      ruletaGirando: Boolean(e.ruletaGirando),
      ruletaIndice: e.ruletaGirando ? e.ruletaIndice : null,
    };
    if (sala.estado === 'resultado_eliminacion') base.eliminacion.resultado = e.resultado;
  }
  if (sala.actual && ['pregunta', 'suspenso', 'revelacion', 'podio'].includes(sala.estado)) {
    const { tipo, pregunta: q, fase } = sala.actual;
    base.pregunta = {
      tipo, fase, texto: q.pregunta,
      categoria: tipo === 'opcion_multiple' ? q.categoria : TIPOS[tipo],
      cierraEn: sala.actual.cierraEn, segundos: sala.config.segundos,
      suspensoHasta: sala.actual.suspensoHasta || null,
    };
    if (['opcion_multiple','cable'].includes(tipo)) base.pregunta.opciones = q.opciones;
    if (tipo === 'relacionar') {
      base.pregunta.izquierda = q.izquierda;
      base.pregunta.derecha = sala.actual.derechaMostrada.map((i) => q.derecha[i]);
    }
    if (tipo === 'estimacion') base.pregunta.unidad = q.unidad;
    if (['revelacion', 'podio'].includes(sala.estado)) {
      base.condenados = sala.actual.condenados || [];
      if (['opcion_multiple','cable'].includes(tipo)) base.pregunta.correcta = q.correcta;
      if (tipo === 'relacionar') {
        base.pregunta.parejasCorrectas = q.izquierda.map((_, i) => sala.actual.derechaMostrada.indexOf(i));
      }
      if (tipo === 'estimacion') base.pregunta.respuestaCorrecta = q.respuesta;
      if (tipo === 'quien') {
        base.pregunta.votos = sala.actual.votos || {};
        base.pregunta.masVotados = sala.actual.masVotados || [];
      }
      if (tipo === 'dilema') {
        base.pregunta.respuestasPropias = Object.fromEntries(
          [...sala.actual.respuestas.entries()].map(([id, r]) => [id, r.valor]));
      }
      base.respuestas = [...sala.jugadores.keys()].map((jugadorId) => {
        const r = sala.actual.respuestas.get(jugadorId);
        return {
          jugadorId,
          valor: r ? r.valor : null,
          puntos: sala.actual.puntosRonda ? (sala.actual.puntosRonda.get(jugadorId) || 0) : 0,
        };
      });
    }
  }
  return base;
}

function emitirEstado(sala) {
  sala.ultimaActividad = ahora();
  io.to(`sala:${sala.codigo}`).emit('estado', estadoPublico(sala));
}

function bancoDe(tipo, sala) {
  if (tipo === 'opcion_multiple') {
    const { categoria } = sala.config;
    return PREGUNTAS.map((q, i) => i)
      .filter((i) => categoria === 'Todas' || PREGUNTAS[i].categoria === categoria);
  }
  return ESPECIALES[tipo].map((_, i) => i);
}

function elegirPregunta(sala) {
  const numJugadores = sala.jugadores.size;
  let tipos = sala.config.tipos.filter((t) =>
    (t === 'quien' ? numJugadores >= 3 : t === 'dilema' ? numJugadores >= 2 : true));
  if (tipos.length === 0) tipos = ['opcion_multiple'];
  // Evitar repetir el mismo tipo dos rondas seguidas si hay alternativas.
  const sinRepetir = tipos.filter((t) => t !== sala.ultimoTipo);
  if (sinRepetir.length > 0) tipos = sinRepetir;
  const tipo = tipos[crypto.randomInt(tipos.length)];
  const preguntaDe = (i) => (tipo === 'opcion_multiple' ? PREGUNTAS[i] : ESPECIALES[tipo][i]);
  const historial = historialDe(sala.anfitrionId);
  const usadasHistorial = new Set(historial ? historial.usadas : []);
  let candidatas = bancoDe(tipo, sala).filter((i) =>
    !sala.usadas.has(`${tipo}:${i}`) && !usadasHistorial.has(clavePregunta(tipo, preguntaDe(i))));
  if (candidatas.length === 0 && historial) {
    // El anfitrión ya vio todas las de este tipo: su historial de ese
    // tipo se reinicia y vuelven a estar disponibles.
    historial.usadas = historial.usadas.filter((c) => !c.startsWith(`${tipo}:`));
    guardarHistorial();
    candidatas = bancoDe(tipo, sala).filter((i) => !sala.usadas.has(`${tipo}:${i}`));
  }
  if (candidatas.length === 0) { // se agotaron en la sala: se reinicia el registro
    for (const clave of [...sala.usadas]) if (clave.startsWith(`${tipo}:`)) sala.usadas.delete(clave);
    candidatas = bancoDe(tipo, sala);
  }
  const indice = candidatas[crypto.randomInt(candidatas.length)];
  sala.usadas.add(`${tipo}:${indice}`);
  sala.ultimoTipo = tipo;
  const pregunta = preguntaDe(indice);
  if (historial) {
    const clave = clavePregunta(tipo, pregunta);
    if (!historial.usadas.includes(clave)) historial.usadas.push(clave);
    historial.ultimaVez = new Date().toISOString();
    guardarHistorial();
  }
  return { tipo, pregunta };
}

function barajar(arreglo) {
  const a = [...arreglo];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function iniciarPregunta(sala) {
  sala.ronda += 1;
  const { tipo, pregunta: preguntaBase } = elegirPregunta(sala);
  let pregunta = preguntaBase;
  if (tipo === 'relacionar') {
    // Subconjunto al azar de parejas: con 5 en el banco y 3 en juego
    // hay 10 combinaciones por pregunta.
    const total = Math.min(preguntaBase.izquierda.length, sala.config.parejas || 3);
    const indices = barajar(preguntaBase.izquierda.map((_, i) => i)).slice(0, total);
    pregunta = { pregunta: preguntaBase.pregunta,
      izquierda: indices.map((i) => preguntaBase.izquierda[i]),
      derecha: indices.map((i) => preguntaBase.derecha[i]) };
  }
  sala.estado = 'pregunta';
  sala.actual = {
    tipo, pregunta,
    fase: tipo === 'dilema' ? 'respuesta' : 'unica',
    inicioEn: ahora(),
    cierraEn: ahora() + sala.config.segundos * 1000,
    respuestas: new Map(),
    predicciones: new Map(),
    puntosRonda: null,
    derechaMostrada: tipo === 'relacionar' ? barajar(pregunta.izquierda.map((_, i) => i)) : null,
    votos: null, masVotados: null,
  };
  clearTimeout(sala.temporizador);
  sala.temporizador = setTimeout(() => cerrarRonda(sala), sala.config.segundos * 1000);
  emitirEstado(sala);
}

function cerrarRonda(sala) {
  if (sala.estado !== 'pregunta') return;
  if (sala.actual.tipo === 'dilema' && sala.actual.fase === 'respuesta') {
    // Segunda fase del dilema: adivinar lo que respondieron los demás.
    sala.actual.fase = 'prediccion';
    sala.actual.inicioEn = ahora();
    sala.actual.cierraEn = ahora() + sala.config.segundos * 1000;
    clearTimeout(sala.temporizador);
    sala.temporizador = setTimeout(() => cerrarRonda(sala), sala.config.segundos * 1000);
    emitirEstado(sala);
    return;
  }
  // Suspenso: 3 segundos con las respuestas cerradas antes de revelar,
  // para que la TV (y el móvil) marquen la correcta con animación.
  sala.estado = 'suspenso';
  sala.actual.suspensoHasta = ahora() + 3000;
  clearTimeout(sala.temporizador);
  sala.temporizador = setTimeout(() => revelar(sala), 3000);
  emitirEstado(sala);
}

function revelar(sala) {
  if (sala.estado !== 'suspenso') return;
  clearTimeout(sala.temporizador);
  sala.estado = 'revelacion';
  // Columnas: lo ya relacionado cuenta aunque no haya enviado.
  if (sala.actual.tipo === 'relacionar' && sala.actual.parciales) {
    for (const [id, parejas] of sala.actual.parciales) {
      if (!sala.actual.respuestas.has(id)) {
        sala.actual.respuestas.set(id, { valor: parejas, en: ahora() });
      }
    }
  }
  const { tipo, pregunta, respuestas, predicciones, inicioEn } = sala.actual;
  const limiteMs = sala.config.segundos * 1000;
  sala.actual.puntosRonda = new Map([...sala.jugadores.keys()].map((id) => [id, 0]));

  if (['opcion_multiple', 'cable'].includes(tipo)) {
    for (const [id, r] of respuestas) {
      if (r.valor === pregunta.correcta) sala.actual.puntosRonda.set(id, 1000);
    }
  } else if (tipo === 'relacionar') {
    for (const [id, r] of respuestas) {
      const aciertos = r.valor.filter((pos, i) => sala.actual.derechaMostrada[pos] === i).length;
      sala.actual.puntosRonda.set(id, Math.round(aciertos * 1000 / pregunta.izquierda.length));
    }
  } else if (tipo === 'estimacion') {
    const ordenadas = [...respuestas.entries()]
      .map(([id, r]) => ({ id, distancia: Math.abs(r.valor - pregunta.respuesta) }))
      .sort((a, b) => a.distancia - b.distancia);
    const premios = [1000, 500, 250, 100];
    let lugar = -1; let distanciaAnterior = null;
    for (const entrada of ordenadas) {
      if (entrada.distancia !== distanciaAnterior) { lugar += 1; distanciaAnterior = entrada.distancia; }
      sala.actual.puntosRonda.set(entrada.id, premios[lugar] || 0);
    }
  } else if (tipo === 'quien') {
    const votos = {};
    for (const r of respuestas.values()) votos[r.valor] = (votos[r.valor] || 0) + 1;
    const maximo = Math.max(0, ...Object.values(votos));
    sala.actual.votos = votos;
    sala.actual.masVotados = Object.keys(votos).filter((id) => votos[id] === maximo);
    for (const [id, r] of respuestas) {
      if (sala.actual.masVotados.includes(r.valor)) sala.actual.puntosRonda.set(id, 500);
    }
  } else if (tipo === 'dilema') {
    for (const [id, r] of predicciones) {
      let aciertos = 0;
      for (const [otroId, prediccion] of Object.entries(r.valor)) {
        const propia = respuestas.get(otroId);
        if (propia && propia.valor === prediccion) aciertos += 1;
      }
      sala.actual.puntosRonda.set(id, aciertos * 200);
    }
  }

  for (const jugador of sala.jugadores.values()) {
    jugador.puntos += sala.actual.puntosRonda.get(jugador.id) || 0;
  }
  sala.actual.condenados = [];
  sala.actual.seguros = [];
  if (sala.config.eliminacion && ['opcion_multiple', 'relacionar', 'cable'].includes(tipo)) {
    let distanciaMaxima = null;
    if (tipo === 'estimacion' && respuestas.size > 0) {
      distanciaMaxima = Math.max(...[...respuestas.values()]
        .map((r) => Math.abs(r.valor - pregunta.respuesta)));
    }
    for (const jugador of sala.jugadores.values()) {
      const r = respuestas.get(jugador.id);
      let acerto = false;
      if (['opcion_multiple','cable'].includes(tipo)) acerto = Boolean(r) && r.valor === pregunta.correcta;
      if (tipo === 'relacionar') {
        acerto = Boolean(r) && r.valor.filter((pos, i) => sala.actual.derechaMostrada[pos] === i).length >= Math.max(2, pregunta.izquierda.length - 1);
      }
      if (tipo === 'estimacion') {
        acerto = Boolean(r) && Math.abs(r.valor - pregunta.respuesta) < distanciaMaxima;
      }
      if (acerto) sala.actual.seguros.push(jugador.id);
      else sala.actual.condenados.push(jugador.id);
    }
    // Si todos los vivos fallaron, igual hay eliminación (el sistema envenena).
    if (sala.actual.condenados.length === 0) sala.actual.seguros = [];
  }
  emitirEstado(sala);
  // Tras la revelación: eliminación si hay condenados; si no, posiciones.
  programarAvance(sala, 7000, () => avanzarTrasRevelacion(sala));
}


/* Modo automático: las pantallas de transición avanzan solas con
   tiempos acordes (revelación 7 s, resultado de minijuego 8 s,
   posiciones 9 s). El anfitrión puede pausar y reanudar. */
function programarAvance(sala, ms, fn) {
  clearTimeout(sala.temporizador);
  sala.avance = { fn, restante: ms, venceEn: ahora() + ms };
  if (!sala.pausado) {
    sala.temporizador = setTimeout(() => { sala.avance = null; fn(); }, ms);
  }
}
function irAPosiciones(sala) {
  sala.estado = 'podio';
  emitirEstado(sala);
  programarAvance(sala, 9000, () => avanzarDesdePosiciones(sala));
}
function avanzarDesdePosiciones(sala) {
  if (sala.estado !== 'podio') return;
  if (sala.ronda >= sala.config.rondas) {
    sala.estado = 'final';
    emitirEstado(sala);
  } else iniciarPregunta(sala);
}

function avanzarTrasRevelacion(sala) {
  if (sala.estado !== 'revelacion') return;
  clearTimeout(sala.temporizador);
  if (sala.config.eliminacion && sala.actual.condenados.length > 0) iniciarEliminacion(sala);
  else irAPosiciones(sala);
}

/* Reglas para elegir el juego de eliminación según cuántos están en
   riesgo (n) y cuántos están a salvo:
   - Cócteles y llaves: siempre; hay n + 2 objetos para elegir, uno o
     varios con trampa. Si nadie está a salvo (todos en riesgo), la PC
     envenena algunos cócteles. No elegir a tiempo cuesta 500 puntos.
   - Dados: siempre; pierde 500 puntos quien saque la suma más baja.
     Con un solo condenado, tira contra la PC.
   - Llamada y ruleta: solo con n >= 2. La llamada compite por n - 1
     líneas; la ruleta reparte los nombres de los condenados en
     rebanadas alternadas y quien salga pierde 500 puntos.
   Economía: salvarse +500, perder -500 (se puede quedar en negativo),
   envenenar y que caigan +300 por víctima, predecir +300. */
function juegosElegibles(condenados) {
  const juegos = ['copa', 'llave', 'dados'];
  if (condenados.length >= 2) juegos.push('llamada', 'ruleta');
  return juegos;
}

function iniciarEliminacion(sala) {
  const condenados = sala.actual.condenados;
  const seguros = sala.actual.seguros;
  const elegibles = juegosElegibles(condenados);
  const sinRepetir = elegibles.filter((j) => j !== sala.ultimoJuego);
  const candidatos = sinRepetir.length ? sinRepetir : elegibles;
  const juego = sala.config.juegoEliminacion && elegibles.includes(sala.config.juegoEliminacion)
    ? sala.config.juegoEliminacion
    : candidatos[crypto.randomInt(candidatos.length)];
  sala.ultimoJuego = juego;
  sala.estado = 'eliminacion';
  sala.eliminacion = {
    juego,
    fase: juego === 'copa' ? 'beber' : juego,
    condenados, seguros,
    copas: juego === 'copa' ? Math.min(12, condenados.length + 2) : 0,
    llaves: juego === 'llave' ? Math.min(12, condenados.length + 2) : 0,
    llaveBuena: juego === 'llave' ? crypto.randomInt(Math.min(12, condenados.length + 2)) : null,
    llavesTomadas: new Map(),
    venenos: new Map(),       // jugadorId -> copa
    acciones: new Map(),      // jugadorId -> copa elegida / llave reclamada
    predicciones: new Map(),  // jugadorId -> condenado que cree que morirá
    regla: juego === 'dados' ? 'menor' : null, // pierde la suma más baja
    tiradas: new Map(),       // jugadorId -> [dado1, dado2]
    enDesempate: null,
    numero: null,
    codigos: juego === 'llamada'
      ? Array.from({ length: Math.max(1, condenados.length - 1) },
          () => String(1000 + crypto.randomInt(9000))) : [],
    codigosUsados: [],
    progresos: new Map(),     // jugadorId -> dígitos correctos seguidos
    salvadosLlamada: [],
    // Ruleta: rebanadas con los nombres alternados hasta llenar al
    // menos 12; la PC ya sabe en cuál caerá, se revela al girar.
    ruletaRebanadas: juego === 'ruleta'
      ? Math.ceil(12 / condenados.length) * condenados.length : 0,
    ruletaIndice: null,
    ruletaGirando: false,
    segundos: juego === 'ruleta' ? 8 : juego === 'llamada' ? 60 : 30,
    cierraEn: ahora() + (juego === 'ruleta' ? 8000 : juego === 'llamada' ? 60000 : 30000),
    resultado: null,
  };
  if (juego === 'ruleta') {
    sala.eliminacion.ruletaIndice = crypto.randomInt(sala.eliminacion.ruletaRebanadas);
  }
  sala.eliminacion.venenoSistema = 0;
  if (juego === 'copa') {
    // La PC envenena un tercio de los cócteles (mínimo uno).
    const cantidad = Math.max(1, Math.ceil(sala.eliminacion.copas / 3));
    sala.eliminacion.venenoSistema = cantidad;
    const elegidas = barajar([...Array(sala.eliminacion.copas).keys()]).slice(0, cantidad);
    elegidas.forEach((copa, i) => sala.eliminacion.venenos.set(`sistema:${i}`, copa));
  }
  clearTimeout(sala.temporizador);
  sala.temporizador = setTimeout(() => cerrarFaseEliminacion(sala),
    sala.eliminacion.segundos * 1000);
  if (juego === 'ruleta') {
    // 8 s para predecir con la ruleta quieta; luego gira 6 s.
    sala.temporizadorRuleta = setTimeout(() => {
      if (sala.estado === 'eliminacion' && sala.eliminacion?.juego === 'ruleta') {
        sala.eliminacion.ruletaGirando = true;
        emitirEstado(sala);
      }
    }, 2000);
  }
  emitirEstado(sala);
}

function faseEliminacionCompleta(sala) {
  const e = sala.eliminacion;
  const conectados = (ids) => ids.filter((id) => sala.jugadores.get(id)?.conectado);
  if (e.fase === 'veneno') return conectados(e.seguros).every((id) => e.venenos.has(id));
  const segurosListos = true; // los seguros solo observan
  if (e.juego === 'dados') {
    const activos = e.enDesempate || e.condenados;
    return conectados(activos).every((id) => e.tiradas.has(id)) && segurosListos;
  }
  if (e.juego === 'llamada') return false; // se resuelve al llenarse las líneas
  if (e.juego === 'ruleta') return false; // gira sola y cierra por tiempo
  const condenadosListos = conectados(e.condenados).every((id) => e.acciones.has(id));
  return condenadosListos && segurosListos;
}

function cerrarFaseEliminacion(sala) {
  if (sala.estado !== 'eliminacion') return;
  const e = sala.eliminacion;
  clearTimeout(sala.temporizador);
  if (e.juego === 'copa' && e.fase === 'veneno') {
    e.fase = 'beber';
    e.segundos = 30;
    e.cierraEn = ahora() + 30000;
    sala.temporizador = setTimeout(() => cerrarFaseEliminacion(sala), 30000);
    emitirEstado(sala);
    return;
  }
  if (e.juego === 'dados') {
    // Quien no tiró, tira por obligación al cerrar el tiempo.
    const activos = e.enDesempate || e.condenados;
    for (const id of activos) {
      if (!e.tiradas.has(id)) e.tiradas.set(id, [1 + crypto.randomInt(6), 1 + crypto.randomInt(6)]);
    }
    const suma = (t) => t[0] + t[1];
    const participantes = activos;
    const sumas = participantes.map((id) => suma(id === 'casa' ? e.tiradaCasa : e.tiradas.get(id)));
    const extremo = e.regla === 'mayor' ? Math.max(...sumas) : Math.min(...sumas);
    const empatados = participantes.filter((_, i) => sumas[i] === extremo);
    if (empatados.length > 1) {
      // Desempate: solo los empatados vuelven a tirar.
      e.enDesempate = empatados;
      for (const id of e.enDesempate) e.tiradas.delete(id);
      e.cierraEn = ahora() + 30000;
      sala.temporizador = setTimeout(() => cerrarFaseEliminacion(sala), 30000);
      emitirEstado(sala);
      return;
    }
  }
  resolverEliminacion(sala);
}

function resolverEliminacion(sala) {
  const e = sala.eliminacion;
  const bonos = new Map([...sala.jugadores.keys()].map((id) => [id, 0]));
  const muertos = [];
  let detalle = {};

  if (e.juego === 'copa') {
    const envenenadas = [...new Set(e.venenos.values())];
    const sinElegir = [];
    for (const id of e.condenados) {
      if (!e.acciones.has(id)) {
        // No elegir a tiempo también cuesta: -500.
        muertos.push(id); sinElegir.push(id);
        bonos.set(id, bonos.get(id) - 500);
        continue;
      }
      const copa = e.acciones.get(id);
      if (envenenadas.includes(copa)) {
        muertos.push(id);
        bonos.set(id, bonos.get(id) - 500);
      } else {
        bonos.set(id, bonos.get(id) + 500);
      }
    }
    detalle = { copasEnvenenadas: envenenadas, elecciones: Object.fromEntries(e.acciones), sinElegir };
  } else if (e.juego === 'llave') {
    const sinElegir = [];
    for (const id of e.condenados) {
      if (!e.acciones.has(id)) {
        muertos.push(id); sinElegir.push(id);
        bonos.set(id, bonos.get(id) - 500);
      } else if (e.acciones.get(id) === e.llaveBuena) {
        bonos.set(id, bonos.get(id) + 500);
      } else {
        muertos.push(id);
        bonos.set(id, bonos.get(id) - 500);
      }
    }
    detalle = { llaveBuena: e.llaveBuena, elecciones: Object.fromEntries(e.acciones), sinElegir };
  } else if (e.juego === 'dados') {
    const suma = (t) => t[0] + t[1];
    if (e.condenados.length === 1) {
      // En solitario: hay que superar los 7 puntos para salvarse.
      const id = e.condenados[0];
      if (suma(e.tiradas.get(id)) <= 7) {
        muertos.push(id);
        bonos.set(id, bonos.get(id) - 500);
      }
    } else {
      const participantes = e.enDesempate || e.condenados;
      const sumas = participantes.map((id) => suma(e.tiradas.get(id)));
      const extremo = Math.min(...sumas);
      const perdedor = participantes[sumas.indexOf(extremo)];
      muertos.push(perdedor);
      bonos.set(perdedor, bonos.get(perdedor) - 500);
    }
    for (const id of e.condenados) {
      if (!muertos.includes(id)) bonos.set(id, bonos.get(id) + 300);
    }
    detalle = {
      regla: e.regla,
      tiradas: Object.fromEntries(e.tiradas),
      meta: e.condenados.length === 1 ? 7 : null,
    };
  } else if (e.juego === 'llamada') {
    const premios = [500, 400, 300, 200, 100];
    e.salvadosLlamada.forEach((id, i) => {
      bonos.set(id, bonos.get(id) + (premios[i] || 100));
    });
    for (const id of e.condenados) {
      if (!e.salvadosLlamada.includes(id)) {
        muertos.push(id);
        bonos.set(id, bonos.get(id) - 500);
      }
    }
    detalle = { numero: e.numero, ordenSalvacion: e.salvadosLlamada };
  } else if (e.juego === 'ruleta') {
    const perdedor = e.condenados[e.ruletaIndice % e.condenados.length];
    muertos.push(perdedor);
    bonos.set(perdedor, bonos.get(perdedor) - 500);
    for (const id of e.condenados) {
      if (id !== perdedor) bonos.set(id, bonos.get(id) + 300);
    }
    detalle = { ruletaIndice: e.ruletaIndice, ruletaRebanadas: e.ruletaRebanadas };
  }


  for (const [id, puntos] of bonos) {
    const jugador = sala.jugadores.get(id);
    if (jugador) jugador.puntos += puntos;
  }
  e.resultado = {
    muertos,
    salvados: e.condenados.filter((id) => !muertos.includes(id)),
    bonos: Object.fromEntries([...bonos.entries()].filter(([, v]) => v !== 0)),
    predicciones: Object.fromEntries(e.predicciones),
    ...detalle,
  };
  sala.estado = 'resultado_eliminacion';
  emitirEstado(sala);
  programarAvance(sala, 8000, () => irAPosiciones(sala));
}

function todosRespondieron(sala) {
  const mapa = sala.actual.fase === 'prediccion' ? sala.actual.predicciones : sala.actual.respuestas;
  const conectados = [...sala.jugadores.values()].filter((j) => j.conectado);
  return conectados.length > 0 && conectados.every((j) => mapa.has(j.id));
}


/* ---------------- Panel de importación de preguntas ---------------- */
function normalizarTexto(t) {
  return String(t || '').toLowerCase().normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
function claveAdminOk(req) {
  const clave = process.env.ADMIN_CLAVE;
  return !clave || req.get('x-admin-clave') === clave;
}
function resumenBanco() {
  const categorias = {};
  for (const q of PREGUNTAS) categorias[q.categoria] = (categorias[q.categoria] || 0) + 1;
  return {
    opcionMultiple: PREGUNTAS.length,
    categorias,
    especiales: Object.fromEntries(Object.entries(ESPECIALES).map(([k, v]) => [k, v.length])),
    requiereClave: Boolean(process.env.ADMIN_CLAVE),
    anfitriones: Object.entries(HISTORIAL).map(([id, h]) => ({
      id, nickname: h.nickname, partidas: h.partidas,
      usadas: h.usadas.length, ultimaVez: h.ultimaVez,
    })),
  };
}
app.get('/api/admin/resumen', (req, res) => {
  if (!claveAdminOk(req)) return res.status(401).json({ error: 'Clave de administrador incorrecta' });
  res.json(resumenBanco());
});

function filasDesdeArchivo(formato, contenido, base64) {
  if (formato === 'xlsx') {
    const libro = XLSX.read(Buffer.from(base64 || '', 'base64'), { type: 'buffer' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    return XLSX.utils.sheet_to_json(hoja, { defval: '' });
  }
  if (formato === 'csv') {
    const libro = XLSX.read(String(contenido || ''), { type: 'string' });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    return XLSX.utils.sheet_to_json(hoja, { defval: '' });
  }
  if (formato === 'json') return JSON.parse(String(contenido || '[]'));
  throw new Error('Formato no soportado: usa xlsx, csv o json');
}

function validarImportacion(datos) {
  const errores = [];
  const nuevas = { opcionMultiple: [], relacionar: [], estimacion: [], quien: [], dilema: [] };
  const duplicadas = [];
  const existentesMC = new Set(PREGUNTAS.map((q) => normalizarTexto(q.pregunta)));
  const existentesEsp = Object.fromEntries(Object.entries(ESPECIALES)
    .map(([k, v]) => [k, new Set(v.map((q) => normalizarTexto(q.pregunta)))]));

  const agregarEspecial = (tipo, q, indice) => {
    const pregunta = String(q.pregunta || '').trim();
    if (!pregunta) { errores.push(`${tipo} #${indice + 1}: falta la pregunta`); return; }
    if (existentesEsp[tipo].has(normalizarTexto(pregunta))) { duplicadas.push(pregunta); return; }
    if (tipo === 'relacionar') {
      const izq = (q.izquierda || []).map((x) => String(x).trim());
      const der = (q.derecha || []).map((x) => String(x).trim());
      if (![4,5].includes(izq.length) || izq.length !== der.length || izq.some((x) => !x) || der.some((x) => !x)) {
        errores.push(`relacionar #${indice + 1}: se necesitan 4 o 5 elementos por columna`); return;
      }
      nuevas.relacionar.push({ pregunta, izquierda: izq, derecha: der });
    } else if (tipo === 'estimacion') {
      const respuesta = Number(q.respuesta);
      if (!Number.isFinite(respuesta)) {
        errores.push(`estimacion #${indice + 1}: la respuesta debe ser un número`); return;
      }
      nuevas.estimacion.push({ pregunta, respuesta, unidad: String(q.unidad || '').trim() });
    } else {
      nuevas[tipo].push({ pregunta });
    }
    existentesEsp[tipo].add(normalizarTexto(pregunta));
  };

  if (Array.isArray(datos)) {
    datos.forEach((fila, i) => {
      const pregunta = String(fila.pregunta || '').trim();
      const opciones = Array.isArray(fila.opciones)
        ? fila.opciones.map((x) => String(x).trim())
        : [fila.opcion_1, fila.opcion_2, fila.opcion_3, fila.opcion_4].map((x) => String(x ?? '').trim());
      const correcta = Number(fila.correcta);
      if (!pregunta) { errores.push(`Fila ${i + 2}: falta la pregunta`); return; }
      if (opciones.length !== 4 || opciones.some((x) => !x)) {
        errores.push(`Fila ${i + 2}: se necesitan las 4 opciones`); return;
      }
      if (![1, 2, 3, 4].includes(correcta)) {
        errores.push(`Fila ${i + 2}: correcta debe ser 1, 2, 3 o 4`); return;
      }
      if (existentesMC.has(normalizarTexto(pregunta))) { duplicadas.push(pregunta); return; }
      existentesMC.add(normalizarTexto(pregunta));
      nuevas.opcionMultiple.push({
        pregunta, opciones, correcta,
        categoria: String(fila.categoria || 'Importadas').trim() || 'Importadas',
      });
    });
  } else if (datos && typeof datos === 'object') {
    for (const tipo of ['relacionar', 'estimacion', 'quien', 'dilema']) {
      (datos[tipo] || []).forEach((q, i) => agregarEspecial(tipo, q, i));
    }
    if (Array.isArray(datos.opcion_multiple)) {
      return validarImportacion([...datos.opcion_multiple]);
    }
  } else {
    errores.push('El archivo no contiene preguntas reconocibles');
  }
  return { nuevas, errores, duplicadas };
}

app.post('/api/admin/historial/reiniciar', (req, res) => {
  if (!claveAdminOk(req)) return res.status(401).json({ error: 'Clave de administrador incorrecta' });
  const { anfitrionId } = req.body || {};
  if (anfitrionId) delete HISTORIAL[anfitrionId];
  else HISTORIAL = {};
  guardarHistorial();
  res.json({ ok: true, banco: resumenBanco() });
});

app.post('/api/admin/importar', (req, res) => {
  if (!claveAdminOk(req)) return res.status(401).json({ error: 'Clave de administrador incorrecta' });
  const { formato, contenido, base64, simular = true } = req.body || {};
  let datos;
  try {
    datos = filasDesdeArchivo(formato, contenido, base64);
  } catch (e) {
    return res.status(400).json({ error: `No se pudo leer el archivo: ${e.message}` });
  }
  const { nuevas, errores, duplicadas } = validarImportacion(datos);
  const conteos = Object.fromEntries(Object.entries(nuevas).map(([k, v]) => [k, v.length]));
  const totalNuevas = Object.values(conteos).reduce((a, b) => a + b, 0);
  const respuesta = {
    simular: Boolean(simular), conteos, totalNuevas,
    duplicadas: duplicadas.length, ejemplosDuplicadas: duplicadas.slice(0, 5),
    errores: errores.slice(0, 20), totalErrores: errores.length,
    ejemplos: nuevas.opcionMultiple.slice(0, 3).map((q) => q.pregunta),
  };
  if (simular) return res.json(respuesta);
  if (totalNuevas === 0) return res.status(400).json({ ...respuesta, error: 'No hay preguntas nuevas para importar' });

  PREGUNTAS.push(...nuevas.opcionMultiple);
  for (const tipo of ['relacionar', 'estimacion', 'quien', 'dilema']) {
    ESPECIALES[tipo].push(...nuevas[tipo]);
  }
  const escribir = (archivo, datosJson) => {
    const destino = path.join(__dirname, 'data', archivo);
    fs.writeFileSync(`${destino}.tmp`, JSON.stringify(datosJson, null, 2));
    fs.renameSync(`${destino}.tmp`, destino);
  };
  escribir('preguntas.json', PREGUNTAS);
  escribir('preguntas_especiales.json', ESPECIALES);
  res.json({ ...respuesta, importadas: totalNuevas, banco: resumenBanco() });
});

app.get('/api/categorias', (_req, res) => {
  res.json(['Todas', ...new Set(PREGUNTAS.map((q) => q.categoria))]);
});

app.post('/api/salas', async (req, res) => {
  const { rondas = 10, segundos = 30, categoria = 'Todas', tipos, parejas = 3, eliminacion = false, juegoEliminacion, modo, origen, fondo } = req.body || {};
  const codigo = nuevoCodigo();
  const sala = {
    codigo,
    estado: 'lobby',
    config: {
      modo: modo === 'movil' ? 'movil' : 'central',
      rondas: Math.min(50, Math.max(1, Number(rondas) || 10)),
      segundos: Math.min(120, Math.max(5, Number(segundos) || 30)),
      categoria: String(categoria),
      tipos: Array.isArray(tipos) && tipos.some((t) => TIPOS[t])
        ? [...new Set(tipos.filter((t) => TIPOS[t]))]
        : Object.keys(TIPOS),
      parejas: Number(parejas) === 4 ? 4 : 3,
      eliminacion: eliminacion !== false,
      juegoEliminacion: ['copa', 'llave', 'dados', 'llamada', 'ruleta'].includes(juegoEliminacion) ? juegoEliminacion : null,
      fondo: normalizarFondo(fondo),
    },
    jugadores: new Map(),
    apartados: new Map(), // avatar -> socketId (apartado en el selector)
    usadas: new Set(),
    ronda: 0,
    actual: null,
    eliminacion: null,
    ultimoTipo: null,
    ultimoJuego: null,
    temporizador: null,
    tokenAnfitrion: token(),
    anfitrionId: null,
    ultimaActividad: ahora(),
  };
  salas.set(codigo, sala);
  const base = (origen || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
  const urlJugador = `${base}/?sala=${codigo}`;
  res.json({
    codigo,
    modo: sala.config.modo,
    historialAnfitrion: sala.anfitrionId && HISTORIAL[sala.anfitrionId]
      ? { usadas: HISTORIAL[sala.anfitrionId].usadas.length, partidas: HISTORIAL[sala.anfitrionId].partidas }
      : null,
    tokenAnfitrion: sala.config.modo === 'movil' ? sala.tokenAnfitrion : undefined,
    urlJugador,
    qrJugador: await QRCode.toDataURL(urlJugador, { width: 460, margin: 1 }),
    config: sala.config,
  });
});

app.get('/api/salas/:codigo', (req, res) => {
  const sala = salas.get(String(req.params.codigo).toUpperCase());
  if (!sala) return res.status(404).json({ error: 'Sala no encontrada' });
  res.json(estadoPublico(sala));
});

io.on('connection', (socket) => {
  socket.on('sala:observar', ({ codigo } = {}, ack) => {
    const sala = salas.get(String(codigo || '').toUpperCase());
    if (!sala) return ack && ack({ ok: false, error: 'Sala no encontrada' });
    socket.join(`sala:${sala.codigo}`);
    ack && ack({ ok: true, estado: estadoPublico(sala) });
  });

  socket.on('avatar:apartar', ({ codigo, avatar } = {}, ack) => {
    const sala = salas.get(String(codigo || '').toUpperCase());
    if (!sala) return ack && ack({ ok: false, error: 'Sala no encontrada' });
    if (!AVATARES.some((a) => a.id === avatar)) return ack && ack({ ok: false, error: 'Avatar inválido' });
    if ([...sala.jugadores.values()].some((j) => j.avatar === avatar)) {
      return ack && ack({ ok: false, error: 'Ese avatar ya lo tomó otro jugador' });
    }
    if (sala.apartados.has(avatar) && sala.apartados.get(avatar) !== socket.id) {
      return ack && ack({ ok: false, error: 'Ese avatar está apartado por otro jugador' });
    }
    for (const [otro, dueno] of sala.apartados) if (dueno === socket.id) sala.apartados.delete(otro);
    sala.apartados.set(avatar, socket.id);
    socket.data = { ...socket.data, codigoApartado: sala.codigo };
    socket.join(`sala:${sala.codigo}`);
    emitirEstado(sala);
    ack && ack({ ok: true });
  });

  socket.on('avatar:liberar', (_datos, ack) => {
    const sala = salas.get(socket.data.codigoApartado || '');
    if (sala) {
      for (const [otro, dueno] of sala.apartados) if (dueno === socket.id) sala.apartados.delete(otro);
      emitirEstado(sala);
    }
    ack && ack({ ok: true });
  });

  socket.on('jugador:unirse', ({ codigo, nickname, avatar, jugadorToken, tokenAnfitrion, anfitrionId } = {}, ack) => {
    const sala = salas.get(String(codigo || '').toUpperCase());
    if (!sala) return ack && ack({ ok: false, error: 'Sala no encontrada' });

    // Reconexión: mismo teléfono, mismo jugador, mismos puntos.
    if (jugadorToken) {
      const existente = [...sala.jugadores.values()].find((j) => j.token === jugadorToken);
      if (existente) {
        existente.conectado = true;
        clearTimeout(sala.temporizadorAnfitrion);
        existente.socketId = socket.id;
        socket.data = { codigo: sala.codigo, jugadorId: existente.id };
        socket.join(`sala:${sala.codigo}`);
        emitirEstado(sala);
        return ack && ack({ ok: true, jugadorId: existente.id, jugadorToken: existente.token, esAnfitrion: existente.esAnfitrion, estado: estadoPublico(sala) });
      }
    }

    if (sala.estado !== 'lobby') return ack && ack({ ok: false, error: 'La partida ya empezó' });
    if (sala.jugadores.size >= MAX_JUGADORES) return ack && ack({ ok: false, error: 'La sala está llena (10 jugadores)' });
    const nombre = String(nickname || '').trim().slice(0, 16);
    if (!nombre) return ack && ack({ ok: false, error: 'Escribe un nickname' });
    if (!AVATARES.some((a) => a.id === avatar)) return ack && ack({ ok: false, error: 'Elige un avatar' });
    if ([...sala.jugadores.values()].some((j) => j.avatar === avatar)) {
      return ack && ack({ ok: false, error: 'Ese avatar ya lo tomó otro jugador' });
    }
    if (sala.apartados.has(avatar) && sala.apartados.get(avatar) !== socket.id) {
      return ack && ack({ ok: false, error: 'Ese avatar está apartado por otro jugador' });
    }
    sala.apartados.delete(avatar);
    // Pantalla central: el primero en entrar es el anfitrión.
    // Solo móvil: el creador de la sala es el anfitrión (token), sin QR.
    const yaHayAnfitrion = [...sala.jugadores.values()].some((j) => j.esAnfitrion);
    const esAnfitrion = sala.config.modo === 'movil'
      ? Boolean(tokenAnfitrion) && tokenAnfitrion === sala.tokenAnfitrion && !yaHayAnfitrion
      : sala.jugadores.size === 0;
    const jugador = {
      id: token().slice(0, 10), token: token(), nickname: nombre, avatar,
      puntos: 0, conectado: true, esAnfitrion, socketId: socket.id,
    };
    sala.jugadores.set(jugador.id, jugador);
    if (esAnfitrion && anfitrionId) {
      sala.anfitrionId = String(anfitrionId).slice(0, 64);
      const historial = historialDe(sala.anfitrionId);
      historial.nickname = nombre;
      historial.ultimaVez = new Date().toISOString();
      guardarHistorial();
    }
    socket.data = { codigo: sala.codigo, jugadorId: jugador.id };
    socket.join(`sala:${sala.codigo}`);
    emitirEstado(sala);
    ack && ack({ ok: true, jugadorId: jugador.id, jugadorToken: jugador.token, esAnfitrion, estado: estadoPublico(sala) });
  });

  function jugadorActual() {
    const sala = salas.get(socket.data.codigo || '');
    const jugador = sala && sala.jugadores.get(socket.data.jugadorId);
    return { sala, jugador };
  }

  socket.on('anfitrion:expulsar', ({ jugadorId } = {}, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || !jugador.esAnfitrion) return ack && ack({ ok: false, error: 'Solo el anfitrión puede expulsar' });
    const objetivo = sala.jugadores.get(String(jugadorId || ''));
    if (!objetivo) return ack && ack({ ok: false, error: 'Jugador no encontrado' });
    if (objetivo.conectado) return ack && ack({ ok: false, error: 'Solo se puede expulsar a quien está desconectado' });
    sala.jugadores.delete(objetivo.id);
    if (sala.actual) {
      sala.actual.condenados = (sala.actual.condenados || []).filter((id) => id !== objetivo.id);
      sala.actual.seguros = (sala.actual.seguros || []).filter((id) => id !== objetivo.id);
    }
    if (sala.eliminacion) {
      sala.eliminacion.condenados = sala.eliminacion.condenados.filter((id) => id !== objetivo.id);
      sala.eliminacion.seguros = sala.eliminacion.seguros.filter((id) => id !== objetivo.id);
    }
    emitirEstado(sala);
    ack && ack({ ok: true });
  });

  socket.on('anfitrion:iniciar', (_datos, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || !jugador.esAnfitrion) return ack && ack({ ok: false, error: 'Solo el anfitrión puede iniciar' });
    if (sala.estado !== 'lobby') return ack && ack({ ok: false, error: 'La partida ya empezó' });
    if (sala.jugadores.size < 1) return ack && ack({ ok: false, error: 'Faltan jugadores' });
    const historial = historialDe(sala.anfitrionId);
    if (historial) { historial.partidas += 1; guardarHistorial(); }
    sala.ronda = 0;
    iniciarPregunta(sala);
    ack && ack({ ok: true });
  });

  socket.on('jugador:responder', (datos = {}, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador) return ack && ack({ ok: false, error: 'No estás en una sala' });
    if (sala.estado !== 'pregunta') return ack && ack({ ok: false, error: 'No hay pregunta abierta' });
    if (ahora() > sala.actual.cierraEn) return ack && ack({ ok: false, error: 'Se acabó el tiempo' });
    const { tipo, fase } = sala.actual;
    const mapa = fase === 'prediccion' ? sala.actual.predicciones : sala.actual.respuestas;
    if (mapa.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya respondiste' });

    let valor;
    if (['opcion_multiple', 'cable'].includes(tipo)) {
      valor = Number(datos.opcion);
      if (![1, 2, 3, 4].includes(valor)) return ack && ack({ ok: false, error: 'Opción inválida' });
    } else if (tipo === 'relacionar') {
      valor = Array.isArray(datos.parejas) ? datos.parejas.map(Number) : [];
      const total = sala.actual.pregunta.izquierda.length;
      const esPermutacion = valor.length === total
        && [...valor].sort((a, b) => a - b).join() === Array.from({ length: total }, (_, i) => i).join();
      if (!esPermutacion) return ack && ack({ ok: false, error: 'Relaciona las 4 parejas' });
    } else if (tipo === 'estimacion') {
      valor = Number(datos.valor);
      if (!Number.isFinite(valor)) return ack && ack({ ok: false, error: 'Escribe un número' });
    } else if (tipo === 'quien') {
      valor = String(datos.votado || '');
      // Se puede votar por cualquier participante, incluido uno mismo.
      if (!sala.jugadores.has(valor)) return ack && ack({ ok: false, error: 'Elige a un participante' });
    } else if (tipo === 'dilema' && fase === 'respuesta') {
      if (typeof datos.valor !== 'boolean') return ack && ack({ ok: false, error: 'Responde Sí o No' });
      valor = datos.valor;
    } else if (tipo === 'dilema' && fase === 'prediccion') {
      const prediccion = datos.prediccion || {};
      const otros = [...sala.actual.respuestas.keys()].filter((id) => id !== jugador.id);
      valor = {};
      for (const otroId of otros) {
        if (typeof prediccion[otroId] !== 'boolean') {
          return ack && ack({ ok: false, error: 'Adivina la respuesta de todos los demás' });
        }
        valor[otroId] = prediccion[otroId];
      }
    }
    mapa.set(jugador.id, { valor, en: ahora() });
    emitirEstado(sala);
    if (todosRespondieron(sala)) cerrarRonda(sala);
    ack && ack({ ok: true });
  });


  socket.on('jugador:parejas-parcial', ({ parejas } = {}, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || sala.estado !== 'pregunta') return;
    if (sala.actual.tipo !== 'relacionar') return;
    const total = sala.actual.pregunta.izquierda.length;
    if (!Array.isArray(parejas) || parejas.length !== total) return;
    if (!sala.actual.parciales) sala.actual.parciales = new Map();
    sala.actual.parciales.set(jugador.id,
      parejas.map((v) => (Number.isInteger(v) && v >= 0 && v < total ? v : null)));
    ack && ack({ ok: true });
  });

  socket.on('eliminacion:accion', ({ accion, valor } = {}, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador) return ack && ack({ ok: false, error: 'No estás en una sala' });
    if (sala.estado !== 'eliminacion') return ack && ack({ ok: false, error: 'No hay eliminación en curso' });
    const e = sala.eliminacion;
    const esSeguro = e.seguros.includes(jugador.id);
    const esCondenado = e.condenados.includes(jugador.id);

    if (accion === 'envenenar') {
      if (e.juego !== 'copa' || e.fase !== 'veneno' || !esSeguro) {
        return ack && ack({ ok: false, error: 'Ahora no te toca envenenar' });
      }
      if (e.venenos.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya envenenaste un cóctel' });
      const copa = Number(valor);
      if (!Number.isInteger(copa) || copa < 0 || copa >= e.copas) {
        return ack && ack({ ok: false, error: 'Cóctel inválido' });
      }
      e.venenos.set(jugador.id, copa);
    } else if (accion === 'beber') {
      if (e.juego !== 'copa' || e.fase !== 'beber' || !esCondenado) {
        return ack && ack({ ok: false, error: 'Ahora no te toca beber' });
      }
      if (e.acciones.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya elegiste tu cóctel' });
      const copa = Number(valor);
      if (!Number.isInteger(copa) || copa < 0 || copa >= e.copas) {
        return ack && ack({ ok: false, error: 'Cóctel inválido' });
      }
      e.acciones.set(jugador.id, copa);
    } else if (accion === 'llave') {
      if (e.juego !== 'llave' || !esCondenado) {
        return ack && ack({ ok: false, error: 'Ahora no te toca elegir llave' });
      }
      if (e.acciones.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya tienes tu llave' });
      const llave = Number(valor);
      if (!Number.isInteger(llave) || llave < 0 || llave >= e.llaves) {
        return ack && ack({ ok: false, error: 'Llave inválida' });
      }
      if (e.llavesTomadas.has(llave)) return ack && ack({ ok: false, error: 'Esa llave ya la tomó otro condenado' });
      e.llavesTomadas.set(llave, jugador.id);
      e.acciones.set(jugador.id, llave);
    } else if (accion === 'tirar') {
      if (e.juego !== 'dados' || !esCondenado) {
        return ack && ack({ ok: false, error: 'Ahora no te toca tirar' });
      }
      const activos = e.enDesempate || e.condenados;
      if (!activos.includes(jugador.id)) {
        return ack && ack({ ok: false, error: 'Tú ya estás a salvo en este desempate' });
      }
      if (e.tiradas.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya tiraste tus dados' });
      e.tiradas.set(jugador.id, [1 + crypto.randomInt(6), 1 + crypto.randomInt(6)]);
    } else if (accion === 'codigo') {
      if (e.juego !== 'llamada' || !esCondenado) {
        return ack && ack({ ok: false, error: 'Ahora no te toca' });
      }
      if (e.salvadosLlamada.includes(jugador.id)) {
        return ack && ack({ ok: false, error: 'Ya estás a salvo' });
      }
      const codigo = String(valor || '').trim();
      if (!e.codigos.includes(codigo) || e.codigosUsados.includes(codigo)) {
        return ack && ack({ ok: false, error: 'Ese código no sirve o ya lo usaron' });
      }
      e.codigosUsados.push(codigo);
      e.salvadosLlamada.push(jugador.id);
      e.acciones.set(jugador.id, e.salvadosLlamada.length);
      emitirEstado(sala);
      if (e.codigosUsados.length >= e.codigos.length) cerrarFaseEliminacion(sala);
      return ack && ack({ ok: true, salvado: true });
    } else if (accion === 'predecir') {
      const faseValida = (e.juego === 'copa' && e.fase === 'beber')
        || ['llave', 'dados', 'llamada'].includes(e.juego)
        || (e.juego === 'ruleta' && !e.ruletaGirando);
      if (!faseValida || !esSeguro) {
        return ack && ack({ ok: false, error: 'Ahora no te toca predecir' });
      }
      if (e.predicciones.has(jugador.id)) return ack && ack({ ok: false, error: 'Ya hiciste tu predicción' });
      if (!e.condenados.includes(valor)) {
        return ack && ack({ ok: false, error: 'Predice a uno de los condenados' });
      }
      e.predicciones.set(jugador.id, valor);
    } else {
      return ack && ack({ ok: false, error: 'Acción inválida' });
    }
    emitirEstado(sala);
    if (faseEliminacionCompleta(sala)) {
      if (e.juego === 'ruleta') {
        // Todos predijeron: la ruleta gira de inmediato.
        clearTimeout(sala.temporizadorRuleta);
        e.ruletaGirando = true;
        e.segundos = 6;
        e.cierraEn = ahora() + 6000;
        clearTimeout(sala.temporizador);
        sala.temporizador = setTimeout(() => cerrarFaseEliminacion(sala), 6000);
        emitirEstado(sala);
      } else cerrarFaseEliminacion(sala);
    }
    ack && ack({ ok: true });
  });

  socket.on('anfitrion:siguiente', (_datos, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || !jugador.esAnfitrion) return ack && ack({ ok: false, error: 'Solo el anfitrión puede avanzar' });
    if (sala.estado === 'revelacion') {
      avanzarTrasRevelacion(sala);
      return ack && ack({ ok: true });
    }
    if (sala.estado === 'resultado_eliminacion') {
      irAPosiciones(sala);
      return ack && ack({ ok: true });
    }
    if (sala.estado !== 'podio') return ack && ack({ ok: false, error: 'Todavía no toca avanzar' });
    avanzarDesdePosiciones(sala);
    ack && ack({ ok: true });
  });

  socket.on('anfitrion:pausa', (_datos, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || !jugador.esAnfitrion) return ack && ack({ ok: false, error: 'Solo el anfitrión puede pausar' });
    if (!sala.pausado) {
      sala.pausado = true;
      sala.pausaInicio = ahora();
      clearTimeout(sala.temporizador);
      clearTimeout(sala.temporizadorRuleta);
      if (sala.avance) sala.avance.restante = Math.max(0, sala.avance.venceEn - ahora());
    } else {
      sala.pausado = false;
      const duracion = ahora() - (sala.pausaInicio || ahora());
      if (sala.avance) {
        const { fn, restante } = sala.avance;
        sala.avance.venceEn = ahora() + restante;
        sala.temporizador = setTimeout(() => { sala.avance = null; fn(); }, restante);
      } else if (sala.estado === 'pregunta' && sala.actual) {
        sala.actual.cierraEn += duracion;
        sala.temporizador = setTimeout(() => cerrarRonda(sala),
          Math.max(0, sala.actual.cierraEn - ahora()));
      } else if (sala.estado === 'suspenso' && sala.actual) {
        sala.actual.suspensoHasta += duracion;
        sala.temporizador = setTimeout(() => revelar(sala),
          Math.max(0, sala.actual.suspensoHasta - ahora()));
      } else if (sala.estado === 'eliminacion' && sala.eliminacion) {
        sala.eliminacion.cierraEn += duracion;
        sala.temporizador = setTimeout(() => cerrarFaseEliminacion(sala),
          Math.max(0, sala.eliminacion.cierraEn - ahora()));
      }
    }
    emitirEstado(sala);
    ack && ack({ ok: true, pausado: sala.pausado });
  });

  socket.on('anfitrion:revancha', (_datos, ack) => {
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador || !jugador.esAnfitrion) return ack && ack({ ok: false, error: 'Solo el anfitrión puede pedir revancha' });
    if (sala.estado !== 'final') return ack && ack({ ok: false, error: 'La partida no ha terminado' });
    for (const j of sala.jugadores.values()) { j.puntos = 0; }
    sala.ronda = 0;
    sala.estado = 'lobby';
    sala.actual = null;
    emitirEstado(sala);
    ack && ack({ ok: true });
  });

  socket.on('disconnect', () => {
    const salaApartado = salas.get(socket.data.codigoApartado || '');
    if (salaApartado) {
      let cambio = false;
      for (const [otro, dueno] of salaApartado.apartados) {
        if (dueno === socket.id) { salaApartado.apartados.delete(otro); cambio = true; }
      }
      if (cambio) emitirEstado(salaApartado);
    }
    const { sala, jugador } = jugadorActual();
    if (!sala || !jugador) return;
    if (jugador.socketId !== socket.id) return; // ya reconectó en otro socket
    jugador.conectado = false;
    if (jugador.esAnfitrion) {
      clearTimeout(sala.temporizadorAnfitrion);
      sala.temporizadorAnfitrion = setTimeout(() => {
        if (jugador.conectado || !jugador.esAnfitrion) return;
        const siguiente = [...sala.jugadores.values()].find((j) => j.conectado && j.id !== jugador.id);
        if (!siguiente) return;
        jugador.esAnfitrion = false;
        siguiente.esAnfitrion = true;
        emitirEstado(sala);
      }, 60000);
    }
    if (sala.estado === 'pregunta' && todosRespondieron(sala)) cerrarRonda(sala);
    else if (sala.estado === 'eliminacion' && faseEliminacionCompleta(sala)) cerrarFaseEliminacion(sala);
    else emitirEstado(sala);
  });
});

// Limpieza de salas abandonadas.
setInterval(() => {
  const limite = ahora() - 2 * 60 * 60 * 1000;
  for (const [codigo, sala] of salas) {
    if (sala.ultimaActividad < limite) { clearTimeout(sala.temporizador); salas.delete(codigo); }
  }
}, 10 * 60 * 1000);

/* IP de la red local (Wi-Fi/cable), no la de adaptadores virtuales
   (WSL, Hyper-V, VMware...): esas sirven en esta PC pero los
   teléfonos no llegan a ellas. Se prefiere 192.168.x.x. */
function ipLocal() {
  const virtuales = /vethernet|wsl|hyper-v|vmware|virtualbox|docker|loopback/i;
  const candidatas = [];
  for (const [nombre, redes] of Object.entries(os.networkInterfaces())) {
    for (const red of redes || []) {
      if (red.family !== 'IPv4' || red.internal || virtuales.test(nombre)) continue;
      const rango = red.address.startsWith('192.168.') ? 0
        : red.address.startsWith('10.') ? 1
        : /^172\.(1[6-9]|2\d|3[01])\./.test(red.address) ? 2 : 3;
      candidatas.push({ direccion: red.address, rango });
    }
  }
  candidatas.sort((a, b) => a.rango - b.rango);
  return candidatas.length ? candidatas[0].direccion : null;
}

server.listen(PORT, '0.0.0.0', () => {
  const ip = ipLocal();
  const url = ip ? `http://${ip}:${PORT}` : `http://localhost:${PORT}`;
  console.log(`\n✨ Partryvia lista en el puerto ${PORT}`);
  console.log(`   Pantalla central y QR: ${url}`);
  console.log('   IMPORTANTE: esta computadora y todos los teléfonos');
  console.log('   deben estar conectados a la MISMA red Wi-Fi.\n');
  if (process.env.ABRIR_NAVEGADOR === '1') {
    const { exec } = require('child_process');
    const comando = process.platform === 'win32' ? `start "" "${url}"`
      : process.platform === 'darwin' ? `open "${url}"` : `xdg-open "${url}"`;
    exec(comando, () => {});
  }
});
