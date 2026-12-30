// Panel «Códigos leídos» del Escáner: lee los códigos de las fotos adjuntas y los cruza con el vademécum.
import { buscarProducto, resolver } from '../plataforma/shared/codigos.js';
import { h, panel, tabla, campo, entrada } from '../plataforma/public/js/util.js';
import { recordar } from './almacen.js';

const PROPIAS = 'eanTroquel';
const TIPOS = { producto: 'Troquel', dudoso: 'Troquel dudoso', receta: 'Receta o ticket', orden: 'Orden de recepción', enlace: 'QR de la receta', otro: 'Otro código' };
const pedir = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(url); return r.json(); };

/* ---------- lectura ---------- */
const lecturas = new Map(), equipo = [];
const MAXIMO = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1));
function crearWorker() {
  const w = new Worker(new URL('./codigos-worker.js', import.meta.url), { type: 'module' }), t = { w, esperas: new Map() };
  w.onmessage = ({ data }) => { const e = t.esperas.get(data.id); t.esperas.delete(data.id); if (data.error) e.no(new Error(data.error)); else e.ok(data.codigos); };
  w.onerror = () => { const i = equipo.indexOf(t); if (i >= 0) equipo.splice(i, 1); w.terminate(); for (const e of t.esperas.values()) e.no(new Error('worker')); };
  equipo.push(t);
  return t;
}
/** Va al worker con menos fotos en espera; se crean a medida que hacen falta. */
function enviar(blob) {
  let t = equipo.toSorted((a, b) => a.esperas.size - b.esperas.size)[0];
  if (!t || (t.esperas.size && equipo.length < MAXIMO)) t = crearWorker();
  return new Promise((ok, no) => { const id = crypto.randomUUID(); t.esperas.set(id, { ok, no }); t.w.postMessage({ id, blob }); });
}
/** Cada foto se lee una sola vez, aunque la pantalla se vuelva a dibujar. */
export function leer(url) {
  if (!lecturas.has(url)) {
    const l = { codigos: null, error: false };
    l.fin = recordar(url, 'codigos 2', () => fetch(url).then((r) => r.blob()).then(enviar)).then((c) => { l.codigos = c; }, () => { l.error = true; });
    lecturas.set(url, l);
  }
  return lecturas.get(url);
}

/* ---------- vademécum y equivalencias ---------- */
export const cargarVademecum = () => (cargarVademecum.p ||= (async () => {
  const partes = await Promise.all(Array.from({ length: 10 }, (_, i) => pedir(`vademecum/v0${i}.json`)));
  return { planes: partes[0].v, filas: partes.flatMap((p) => p.items.flatMap((x) => JSON.parse(x))) };
})().catch((e) => { cargarVademecum.p = null; throw e; }));
const cargarBase = () => (cargarBase.p ||= pedir('ean-troquel.json').catch((e) => { cargarBase.p = null; throw e; }));
const propias = () => { try { return JSON.parse(localStorage.getItem(PROPIAS)) || {}; } catch { return {}; } };
export const cargarEquivalencias = async () => ({ ...await cargarBase(), ...propias() });
/** Suma las equivalencias de un ticket ya revisado, que imprime los dos números juntos. Lo revisado corrige lo anterior. */
export function aprender(nuevas) {
  if (!Object.keys(nuevas).length) return;
  try { localStorage.setItem(PROPIAS, JSON.stringify({ ...propias(), ...nuevas })); } catch { return; }
  pintar();
}
/** Troqueles que otra lectura de la misma foto confirmó. */
export function confirmar(eans) {
  const nuevos = eans.filter((e) => !confirmados.has(e));
  for (const e of nuevos) confirmados.add(e);
  if (nuevos.length) pintar();
}
export const estaConfirmado = (ean) => confirmados.has(ean);

/* ---------- pantalla ---------- */
const cuerpo = h('div', { id: 'codigos' }), caja = panel('Códigos leídos', cuerpo);
const ordenesUsadas = new Set(), confirmados = new Set();

/** El número de la orden de recepción es la carátula de cierre. */
function completarCaratula(ordenes) {
  const c = document.querySelector('#vista input[name=caratula]');
  if (!c || !ordenes.length) return '';
  if (ordenes.length > 1) return 'Hay fotos de más de una orden de recepción: revisá la carátula.';
  const [n] = ordenes;
  if (!c.value && !ordenesUsadas.has(n)) { ordenesUsadas.add(n); c.value = n; c.dispatchEvent(new Event('input', { bubbles: true })); }
  return c.value && c.value !== n ? `La carátula dice ${c.value} y la orden de recepción es ${n}.` : '';
}

function pedirTroquel(ean, vad) {
  const n = entrada('troquel', 'text', { inputMode: 'numeric', required: true }), aviso = h('span', { role: 'status' });
  return h('form', { className: 'fila', onsubmit: (e) => {
    e.preventDefault();
    const p = buscarProducto(vad.filas, vad.planes, n.value);
    if (!p) { aviso.textContent = 'Ese troquel no está en el vademécum.'; return; }
    try { localStorage.setItem(PROPIAS, JSON.stringify({ ...propias(), [ean]: p.troquel })); } catch { aviso.textContent = 'No se pudo guardar en este navegador.'; return; }
    pintar();
  } }, campo('Código nuevo: escribí el Nº de troquel', n), h('button', {}, 'Guardar'), aviso);
}

const detalle = {
  producto: (c, vad, eq) => {
    if (!vad) return 'No se pudo cargar el vademécum. Recargá la página.';
    const p = buscarProducto(vad.filas, vad.planes, eq[c.valor]);
    if (!p) return pedirTroquel(c.valor, vad);
    return h('div', {}, h('b', {}, `${p.marca} ${p.presentacion}`), h('br'), `${p.ifa} · ${p.laboratorio} · troquel ${p.troquel}`,
      p.planes.map((x) => h('div', {}, `${x.plan}: ${x.cobertura} %${x.nota ? ` (${x.nota})` : ''}`)));
  },
  dudoso: (c) => h('div', {}, 'No se leyó con seguridad: compará el número con el impreso o sacá otra foto más cerca. ',
    h('button', { onclick: () => { confirmados.add(c.valor); pintar(); } }, 'Coincide con el impreso')),
  receta: () => 'Compará el número con el impreso.',
  orden: () => 'Es la carátula de cierre.',
  enlace: () => 'La receta tiene QR. No se abre ni se guarda el enlace.',
  otro: () => '',
};

let vuelta = 0;
async function pintar() {
  const mia = ++vuelta, urls = [...document.querySelectorAll('#vista .minis img')].map((i) => i.src);
  for (const u of lecturas.keys()) if (!urls.includes(u)) lecturas.delete(u);
  if (!urls.length) return cuerpo.replaceChildren(h('p', {}, 'Al adjuntar fotos se leen los códigos de recetas, tickets, troqueles y orden de recepción. Las fotos no salen de este equipo.'));
  const ls = urls.map(leer);
  const avance = h('p', { role: 'status' }), contar = () => { avance.textContent = `Leyendo códigos… ${ls.filter((l) => l.codigos || l.error).length} de ${ls.length}`; };
  contar(); cuerpo.replaceChildren(avance);
  for (const l of ls) l.fin.then(contar);
  await Promise.all(ls.map((l) => l.fin));
  const codigos = resolver(ls.map((l) => l.codigos || [])).map((c) => (c.tipo === 'dudoso' && confirmados.has(c.valor) ? { ...c, tipo: 'producto' } : c));
  let vad = null, eq = {};
  if (codigos.some((c) => c.tipo === 'producto')) {
    try { [vad, eq] = await Promise.all([cargarVademecum(), cargarEquivalencias()]); } catch { /* se avisa en cada fila */ }
  }
  if (mia !== vuelta) return;
  const aviso = completarCaratula(codigos.filter((c) => c.tipo === 'orden').map((c) => c.valor));
  const lista = (f) => ls.flatMap((l, i) => (f(l) ? [i + 1] : [])).join(', ');
  const vacias = lista((l) => l.codigos && !l.codigos.length), fallidas = lista((l) => l.error);
  cuerpo.replaceChildren(...[
    aviso && h('p', { className: 'err' }, aviso),
    fallidas && h('p', { className: 'err' }, `No se pudo leer la foto ${fallidas}.`),
    vacias && h('p', { className: 'av' }, `Sin códigos legibles en la foto ${vacias}: acercá la cámara y que no quede tapado.`),
    codigos.length && tabla(['Qué es', 'Número', 'Detalle', 'Foto'], codigos.map((c) => [TIPOS[c.tipo], c.valor, detalle[c.tipo](c, vad, eq), c.fotos.join(', ')])),
  ].filter(Boolean));
}

/* La pantalla la dibuja app.js: el panel se agrega cuando aparece la zona de fotos y se actualiza cuando cambian. */
let firma = null;
function revisar() {
  const minis = document.querySelector('#vista .minis');
  if (location.hash !== '#escaner' || !minis) { firma = null; return; }
  if (!caja.isConnected) { minis.closest('section').after(caja); firma = null; }
  const nueva = [...minis.querySelectorAll('img')].map((i) => i.src).join('\n');
  if (nueva !== firma) { firma = nueva; pintar(); }
}
new MutationObserver(revisar).observe(document.getElementById('vista'), { childList: true, subtree: true });
revisar();
