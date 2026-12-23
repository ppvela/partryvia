'use strict';
const $ = (id) => document.getElementById(id);
let ultimoPayload = null;

function mostrarAviso(texto) {
  const aviso = $('aviso');
  aviso.textContent = texto;
  aviso.classList.add('visible');
  setTimeout(() => aviso.classList.remove('visible'), 3500);
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cabeceras = () => ({ 'Content-Type': 'application/json', 'x-admin-clave': $('clave').value });

async function cargarResumen() {
  const res = await fetch('/api/admin/resumen', { headers: cabeceras() });
  const datos = await res.json();
  if (!res.ok) {
    $('resumen').innerHTML = `<p class="espera">🔒 ${esc(datos.error)}. Escribe la clave y pulsa Revisar.</p>`;
    return;
  }
  const categorias = Object.entries(datos.categorias)
    .map(([nombre, n]) => `<div class="fila"><span class="nombre">${esc(nombre)}</span><strong>${n}</strong></div>`)
    .join('');
  const especiales = Object.entries(datos.especiales)
    .map(([tipo, n]) => `<div class="fila"><span class="nombre">${esc(tipo)}</span><strong>${n}</strong></div>`)
    .join('');
  const anfitriones = (datos.anfitriones || []).map((a) =>
    `<div class="fila"><span class="nombre">👑 ${esc(a.nickname || a.id)} · ${a.partidas} partida(s)</span>
      <strong>${a.usadas} usadas</strong>
      <button data-reiniciar="${esc(a.id)}" style="width:auto;margin:0;padding:6px 12px">Reiniciar</button></div>`)
    .join('');
  $('resumen').innerHTML = `<h2>Banco actual: ${datos.opcionMultiple} de opción múltiple</h2>
    <div class="posiciones">${categorias}</div>
    <h2>Especiales</h2><div class="posiciones">${especiales}</div>
    <h2>Historial por anfitrión</h2>
    <div class="posiciones">${anfitriones || '<p class="espera">Todavía ningún anfitrión ha jugado.</p>'}</div>`;
  document.querySelectorAll('[data-reiniciar]').forEach((b) => b.addEventListener('click', async () => {
    const res2 = await fetch('/api/admin/historial/reiniciar', {
      method: 'POST', headers: cabeceras(),
      body: JSON.stringify({ anfitrionId: b.dataset.reiniciar }),
    });
    if (res2.ok) { mostrarAviso('Historial reiniciado: las preguntas vuelven a estar disponibles'); cargarResumen(); }
    else mostrarAviso('No se pudo reiniciar el historial');
  }));
}

async function leerPayload() {
  const archivo = $('archivo').files[0];
  if (archivo) {
    const ext = archivo.name.split('.').pop().toLowerCase();
    if (ext === 'xlsx') {
      const buffer = await archivo.arrayBuffer();
      let binario = '';
      const bytes = new Uint8Array(buffer);
      for (let i = 0; i < bytes.length; i += 8192) {
        binario += String.fromCharCode(...bytes.subarray(i, i + 8192));
      }
      return { formato: 'xlsx', base64: btoa(binario) };
    }
    return { formato: ext, contenido: await archivo.text() };
  }
  const texto = $('contenido').value.trim();
  if (!texto) throw new Error('Elige un archivo o pega el contenido');
  return { formato: texto.startsWith('[') || texto.startsWith('{') ? 'json' : 'csv', contenido: texto };
}

function pintarResultado(datos, importado) {
  const conteos = Object.entries(datos.conteos)
    .filter(([, n]) => n > 0)
    .map(([tipo, n]) => `<div class="fila"><span class="nombre">${esc(tipo)}</span><strong>${n}</strong></div>`)
    .join('');
  $('resultado').hidden = false;
  $('resultado').innerHTML = `
    <h2>${importado ? '✅ Importación hecha' : '🔍 Revisión (todavía no se importa nada)'}</h2>
    <p class="espera">${datos.totalNuevas} pregunta(s) nueva(s) ·
      ${datos.duplicadas} duplicada(s) omitida(s) ·
      ${datos.totalErrores} fila(s) con error</p>
    ${conteos ? `<div class="posiciones">${conteos}</div>` : ''}
    ${datos.ejemplos?.length ? `<p class="espera">Ejemplos: ${datos.ejemplos.map(esc).join(' · ')}</p>` : ''}
    ${datos.ejemplosDuplicadas?.length
      ? `<p class="espera">Duplicadas: ${datos.ejemplosDuplicadas.map(esc).join(' · ')}</p>` : ''}
    ${datos.errores?.length
      ? `<div class="posiciones">${datos.errores.map((e) => `<div class="fila"><span class="nombre">⚠️ ${esc(e)}</span></div>`).join('')}</div>` : ''}`;
}

async function enviar(simular) {
  try {
    if (simular || !ultimoPayload) ultimoPayload = await leerPayload();
    const res = await fetch('/api/admin/importar', {
      method: 'POST', headers: cabeceras(),
      body: JSON.stringify({ ...ultimoPayload, simular }),
    });
    const datos = await res.json();
    if (!res.ok) throw new Error(datos.error || 'Error al importar');
    pintarResultado(datos, !simular);
    $('confirmar').disabled = simular ? datos.totalNuevas === 0 : true;
    if (!simular) {
      mostrarAviso(`✅ ${datos.importadas} preguntas importadas al banco`);
      ultimoPayload = null;
      cargarResumen();
    }
  } catch (e) {
    mostrarAviso(e.message);
  }
}

$('importar').addEventListener('submit', (e) => { e.preventDefault(); enviar(true); });
$('confirmar').addEventListener('click', () => enviar(false));
$('clave').addEventListener('change', cargarResumen);
cargarResumen();
