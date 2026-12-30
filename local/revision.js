// Panel «Revisión»: muestra lo leído por el OCR para que una persona lo compare con el papel antes de armar la planilla.
import { h, panel, campo, entrada, lista, decir } from '../plataforma/public/js/util.js';
import { PLANES, REQUISITOS } from '../plataforma/shared/reglas.js';
import { clasificar, buscarProducto } from '../plataforma/shared/codigos.js';
import { leerPagina, unir, aPedido } from '../plataforma/shared/lectura.js';
import { leer as leerCodigos, cargarVademecum, cargarEquivalencias, aprender, confirmar, estaConfirmado } from './codigos.js';
import { armarReceta, calcular } from '../plataforma/shared/control.js';
import { entregar, escucharPedido } from './entorno.js';
import { db, recordar, borrarTodo, VIGENCIA } from './almacen.js';

/* ---------- OCR ---------- */
let worker, turno = 0;
const esperas = new Map(), textos = new Map();
function enviar(blob) {
  if (!worker) {
    worker = new Worker(new URL('./ocr-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => { const e = esperas.get(data.id); esperas.delete(data.id); if (data.error) e.no(new Error(data.error)); else e.ok(data.items); };
    worker.onerror = () => { worker?.terminate(); worker = null; for (const e of esperas.values()) e.no(new Error('worker')); esperas.clear(); };
  }
  return new Promise((ok, no) => { const id = ++turno; esperas.set(id, { ok, no }); worker.postMessage({ id, blob }); });
}
function leerTexto(url) {
  if (!textos.has(url)) {
    const t = { items: null, error: false };
    t.fin = recordar(url, 'texto 1', () => fetch(url).then((r) => r.blob()).then(enviar)).then((i) => { t.items = i; }, (e) => { console.error('OCR', e); t.error = true; });
    textos.set(url, t);
  }
  return textos.get(url);
}

/* ---------- pantalla ---------- */
const cuerpo = h('div', { id: 'revision' }), caja = panel('Revisión', cuerpo);
document.head.append(h('style', {}, `#revision .rec{border:1px solid var(--ln);padding:10px;margin-bottom:12px}#revision h3{margin:0 0 8px;font-size:15px}
#revision .est{font-size:11px;font-weight:600}#revision .revisar .est,#revision .falta .est{color:#a15c00}#revision .conflicto .est{color:var(--ro)}#revision .verificado .est{color:#2e7d32}
#revision .revisar input,#revision .falta input,#revision .revisar select,#revision .falta select{background-color:#fff8e1}#revision .conflicto input{background-color:#fdecea}#revision fieldset{border:1px solid var(--ln);margin:10px 0;padding:8px}`));
const ESTADOS = { verificado: '✓ verificado', revisar: 'comparalo con el papel', conflicto: 'hay datos que no coinciden', falta: 'no se leyó', editado: 'corregido a mano' };
const SINO = [['', 'Sin controlar'], ['si', 'Sí'], ['no', 'No']];
/* Lo corregido a mano se conserva aunque se agreguen fotos o se recargue la página. Por receta: { t, vista, datos, filas }.
   `vista` guarda qué se había leído al marcar «Comparé»: si después se lee otra cosa, la marca deja de valer. */
const cambios = new Map(), GUARDADOS = db.doc('revision/cambios'), CABECERA = 'encabezado';
let lectura = null, vad = null, filasVad = [], espera;
const vigentes = () => { for (const [k, c] of cambios) if (Date.now() - c.t >= VIGENCIA) cambios.delete(k); };
const escribirCambios = () => { vigentes(); return (cambios.size ? GUARDADOS.set({ json: JSON.stringify([...cambios]) }) : GUARDADOS.delete()).catch(() => {}); };
const guardarCambios = () => { clearTimeout(espera); espera = setTimeout(escribirCambios, 300); };
const olvidarCambios = () => { clearTimeout(espera); cambios.clear(); GUARDADOS.delete().catch(() => {}); };
const recuperar = GUARDADOS.get().then((d) => { if (d.exists) { for (const [k, v] of JSON.parse(d.data().json)) cambios.set(k, v); return escribirCambios(); } }).catch(() => {});
setInterval(() => { if (cambios.size) escribirCambios(); }, 36e5);
const cambiosDe = (clave) => { if (!cambios.has(clave)) cambios.set(clave, { t: Date.now(), vista: '', datos: {}, filas: {} }); return cambios.get(clave); };
/** Todo lo leído de una receta, sin los números de foto: agregar o quitar otra foto no cambia lo que se comparó. */
const huella = ({ fotos, huella: _, visto, ...leido }) => JSON.stringify(leido);
function aplicar(r) {
  r.huella = huella(r);
  const c = cambios.get(r.clave);
  if (!c) return;
  for (const [k, v] of Object.entries(c.datos)) {
    const [a, b] = k.split('.');
    if (b) r[a][b] = v; else r[a] = v;
    if (r.estados[k]) r.estados[k] = 'editado';
  }
  for (const x of r.renglones || []) if (c.filas[x.id]) { Object.assign(x, c.filas[x.id]); x.estado = 'editado'; }
  r.visto = !!c.vista && c.vista === r.huella;
}

/** Qué diría la planilla con los datos como están ahora. */
function control(r) {
  if (!filasVad.length) return h('p', { className: 'err' }, 'No se pudo cargar el vademécum: no se controlan tamaños ni coberturas. Recargá la página.');
  const x = armarReceta(aPedido({ recetas: [r], farmacia: null, caratula: '' }).recetas[0]);
  calcular(x, filasVad);
  // Los controles a mano pendientes van juntos en un renglón para no tapar los avisos importantes.
  const [aMano, otros] = [x.avisos.filter((a) => a.startsWith('Verificar: ')), x.avisos.filter((a, _, todos) => !a.startsWith('Verificar: ') && !(a.startsWith('Verificá la leyenda') && todos.some((b) => b.startsWith('Envase grande'))))];
  const caja = (clase, titulo, l) => l.length > 0 && h('div', { className: clase }, h('b', {}, titulo), h('ul', { style: 'margin:4px 0 0;padding-left:20px' }, l.map((t) => h('li', {}, t))));
  return h('div', {}, caja('err', `Con estos datos se debitan ${x.aCargo.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })} a cargo de la obra social:`, x.errores),
    caja('av', 'Para controlar en el papel:', [...otros, ...(aMano.length ? ['Sin controlar: ' + aMano.map((a) => a.slice(11).replace(/\.$/, '')).join('; ') + '.'] : [])]));
}
/** Casilla «Comparé»: al tildarla queda atada a lo que se ve; cualquier corrección la destilda. */
function casilla(r, texto, alCambiar) {
  const el = h('input', { type: 'checkbox', className: 'comparado', checked: !!r.visto, onchange: () => { r.visto = el.checked; cambiosDe(r.clave).vista = el.checked ? r.huella : ''; guardarCambios(); alCambiar(); } });
  return { el, caja: h('label', {}, el, h('b', {}, ' ' + texto)), destildar: () => { r.visto = el.checked = false; cambiosDe(r.clave).vista = ''; guardarCambios(); alCambiar(); } };
}
const conEstado = (etiqueta, el, estado) => {
  const nota = h('span', { className: 'est' }, ESTADOS[estado] || ''), caja = h('div', { className: estado || '' }, h('label', {}, etiqueta, el), nota);
  el.addEventListener('change', () => { caja.className = 'editado'; nota.textContent = ESTADOS.editado; });
  return caja;
};

function tarjetaCabecera(alCambiar) {
  const r = lectura.cabecera, comparado = casilla(r, 'Comparé el encabezado con el papel', alCambiar);
  const dato = (etiqueta, k) => conEstado(etiqueta, entrada('cab-' + k, 'text', { value: r[k], onchange: (e) => { r[k] = cambiosDe(CABECERA).datos[k] = e.target.value.trim(); r.estados[k] = 'editado'; comparado.destildar(); } }), r.estados[k]);
  return h('div', { className: 'rec', id: 'rev-cabecera' }, h('h3', {}, 'Encabezado'),
    lectura.variasFarmacias ? h('p', { className: 'err' }, 'Hay tickets de farmacias distintas: armá una planilla por farmacia.') : '', lectura.variasOrdenes ? h('p', { className: 'err' }, 'Hay más de una orden de recepción: armá una planilla por orden.') : '',
    h('div', { className: 'g' }, dato('CUIT de la farmacia', 'cuit'), dato('Farmacia', 'nombre'), dato('Dirección', 'direccion'), dato('Carátula cierre', 'caratula')), h('div', { className: 'fila' }, comparado.caja));
}

function tarjeta(r, alCambiar) {
  const comparado = casilla(r, 'Comparé estos datos con el papel', alCambiar), resultado = h('div', { className: 'control' }, control(r));
  const listo = () => { resultado.replaceChildren(control(r)); comparado.destildar(); };
  const poner = (ruta, v) => { const [a, b] = ruta.split('.'); cambiosDe(r.clave).datos[ruta] = v; if (b) r[a][b] = v; else r[a] = v; if (r.estados[ruta]) r.estados[ruta] = 'editado'; listo(); };
  const dato = (etiqueta, k, tipo = 'text') => conEstado(etiqueta, entrada(k, tipo, { value: r[k] ?? '', step: 'any', onchange: (e) => poner(k, e.target.value) }), r.estados[k]);
  const elegir = (etiqueta, ruta, valor, pares) => { const s = lista(ruta, pares, { onchange: (e) => poner(ruta, e.target.value) }); s.value = valor || ''; return campo(etiqueta, s); };
  const plan = lista('plan', [['', 'Elegí…'], ...Object.keys(PLANES).map((p) => [p, p])], { onchange: (e) => poner('plan', e.target.value) }); plan.value = r.plan || '';
  const filas = r.renglones.map((x) => {
    const nombre = h('b', {}, x.producto || 'Producto sin leer'), nota = h('span', { className: 'est' }, x.estado === 'verificado' ? '✓ troquel y precio verificados' : ESTADOS[x.estado]);
    const caja = h('fieldset', { className: x.estado });
    const ponerFila = (nuevos) => { Object.assign(x, nuevos); Object.assign(cambiosDe(r.clave).filas[x.id] ||= {}, nuevos); x.estado = caja.className = 'editado'; nota.textContent = ESTADOS.editado; listo(); };
    const num = (etiqueta, k) => campo(etiqueta, entrada(k, 'number', { value: x[k] ?? '', step: 'any', min: 0, onchange: (e) => ponerFila({ [k]: e.target.value }) }));
    const troquel = entrada('troquel', 'text', { value: x.troquel, inputMode: 'numeric', onchange: (e) => {
      const p = buscarProducto(vad?.filas || [], vad?.planes || [], e.target.value);
      ponerFila({ troquel: e.target.value.trim(), ...(p && { producto: `${p.marca} ${p.presentacion} (${p.ifa})` }) });
      nombre.textContent = (x.producto || 'Producto sin leer') + (p ? '' : ' — ese troquel no está en el vademécum');
    } });
    caja.append(h('legend', {}, nombre, ' ', nota), h('div', { className: 'g' }, campo('Troquel', troquel), num('Envases entregados', 'envases'), num('Precio unitario', 'pvp'), num('Envases recetados', 'recetados'), num('Unidades recetadas', 'unidadesRecetadas')));
    return caja;
  });
  const pegados = entrada('pegados', 'text', { value: r.troquelesPegados.join(', '), onchange: (e) => poner('troquelesPegados', e.target.value.split(/[^\d-]+/).map((t) => t.replace(/\D/g, '')).filter(Boolean)) });
  return h('div', { className: 'rec' }, h('h3', {}, `Receta ${r.nro || 'sin número'} · foto ${r.fotos.join(', ')}`), r.avisos.map((a) => h('p', { className: 'av' }, a)),
    h('div', { className: 'g' }, dato('Nº de receta', 'nro'), dato('Afiliado', 'nombre'), dato('DNI', 'dni'), dato('Fecha de receta', 'fechaEmision', 'date'), dato('Fecha de dispensa', 'fechaDispensa', 'date'),
      conEstado('Plan', plan, r.estados.plan), dato('A cargo de la obra social', 'ticketACargoOS', 'number'), elegir('Tipo', 'tipo', r.tipo, [['', 'Elegí…'], ['electronica', 'Electrónica'], ['manual', 'Manual']]),
      dato('Provincia', 'provincia'), dato('Localidad', 'localidad'), campo('Troqueles pegados (separados por coma)', pegados)),
    filas, r.renglones.length ? '' : h('p', { className: 'av' }, 'No se leyó ningún medicamento.'),
    h('details', {}, h('summary', {}, 'Controles a mano: firmas, sellos, troqueles y enmiendas'), h('p', {}, 'Lo que quede «Sin controlar» no se debita. «No» genera un débito.'),
      h('div', { className: 'g' }, Object.entries(REQUISITOS).map(([k, t]) => elegir(t, 'requisitos.' + k, r.requisitos[k], SINO)), elegir('Dice «Tratamiento prolongado»', 'leyendaTP', r.leyendaTP, SINO), elegir('Tiene QR', 'qr', r.qr, SINO))),
    resultado,
    h('div', { className: 'fila' }, h('label', {}, h('input', { type: 'checkbox', className: 'incluir', checked: r.hayReceta, onchange: (e) => poner('hayReceta', e.target.checked) }), ' Tengo la receta: sumarla a la planilla'),
      h('label', {}, h('input', { type: 'checkbox', className: 'entera', checked: r.completa, onchange: (e) => poner('completa', e.target.checked) }), ' La receta se ve entera (se debita lo que le falte)'), comparado.caja));
}

function pintarRevision() {
  const estado = h('p', { role: 'status' }), sobran = h('span'), descartar = h('input', { type: 'checkbox', id: 'descartar', onchange: () => actualizar() }), aviso = h('label', { className: 'av' }, descartar, sobran);
  const pasar = (id) => () => {
    const b = document.getElementById(id), c = lectura.cabecera, van = lectura.recetas.filter((r) => r.hayReceta);
    // Los códigos nuevos se aprenden recién acá, con el troquel que la persona dio por bueno.
    aprender(Object.fromEntries(van.flatMap((r) => r.renglones).filter((x) => x.ean && buscarProducto(vad?.filas || [], [], x.troquel)).map((x) => [x.ean, x.troquel])));
    entregar(aPedido({ recetas: van, farmacia: { ...lectura.farmacia, cuit: c.cuit, nombre: c.nombre, direccion: c.direccion }, caratula: c.caratula })); b.disabled = false; b.click();
  };
  const nueva = h('button', { id: 'confirmar', onclick: pasar('leer') }, 'Armar planilla nueva con estos datos'), sumar = h('button', { id: 'confirmar-sumar', onclick: pasar('sumar') }, 'Sumar a la planilla abierta');
  let antes = '';
  function actualizar() {
    const van = lectura.recetas.filter((r) => r.hayReceta), faltan = van.filter((r) => !r.visto).length, usadas = new Set([...van.flatMap((r) => r.fotos), ...lectura.conOrden]);
    // La aplicación da por leídas todas las fotos pendientes: las que no se usan se perderían sin avisar.
    const afuera = Array.from({ length: lectura.total }, (_, i) => i + 1).filter((n) => !usadas.has(n)).join(', ');
    if (afuera !== antes) { descartar.checked = false; antes = afuera; }
    aviso.hidden = !van.length || !afuera; sobran.textContent = ` Las fotos ${afuera} no van a esta planilla y después no se vuelven a revisar. Seguir sin ellas.`;
    const falta = !van.length ? 'Ninguna receta va a la planilla: falta la foto de la receta o marcar «Tengo la receta».' : faltan ? `Falta comparar con el papel ${faltan} de ${van.length} receta(s).` : !lectura.cabecera.visto ? 'Falta comparar el encabezado.' : afuera && !descartar.checked ? 'Hay fotos sin usar.' : '';
    nueva.disabled = sumar.disabled = !!falta; estado.textContent = falta || `${van.length} receta(s) lista(s).`;
    sumar.hidden = document.querySelector('#bajar')?.disabled !== false; // Descargar solo está activo si hay una planilla abierta.
  }
  cuerpo.replaceChildren(lectura.fallidas ? h('p', { className: 'err' }, `No se pudo leer completa la foto ${lectura.fallidas}. Recargá la página para probar de nuevo.`) : '',
    ...lectura.recetas.map((r) => tarjeta(r, actualizar)), tarjetaCabecera(actualizar), aviso, estado, h('div', { className: 'fila' }, nueva, sumar));
  actualizar();
}

let vuelta = 0;
async function procesar(urls) {
  entregar(null);
  const mia = ++vuelta, ts = urls.map(leerTexto);
  const avance = h('p', { role: 'status' }), contar = () => { avance.textContent = `Leyendo el texto… ${ts.filter((t) => t.items || t.error).length} de ${ts.length}. La primera vez se bajan unos 70 MB.`; };
  contar(); cuerpo.replaceChildren(avance); for (const t of ts) t.fin.then(contar);
  let eq = {};
  const ls = urls.map(leerCodigos);
  try {
    [vad, eq] = await Promise.all([cargarVademecum(), cargarEquivalencias()]);
    filasVad = filasVad.length ? filasVad : vad.filas.map(([troquel, ifa, marca, presentacion, , p]) => ({ troquel, ifa, marca, presentacion, programa: vad.planes[p] }));
  } catch { vad = null; }
  await Promise.all([recuperar, ...[...ts, ...ls].map((t) => t.fin)]);
  if (mia !== vuelta) return;
  // Un troquel dudoso se confirma si el OCR leyó el mismo número impreso en el envase o en algún ticket.
  const digitos = ts.flatMap((t) => (t.items || []).map((x) => x.texto.replace(/\D/g, ''))).join('|');
  confirmar(ls.flatMap((l) => l.codigos || []).filter((c) => c.dudoso && digitos.includes(c.texto)).map((c) => c.texto));
  const paginas = ts.map((t, i) => {
    const crudos = ls[i].codigos || [];
    return { ...leerPagina(t.items || [], crudos.filter((c) => !c.dudoso || estaConfirmado(c.texto)).map(clasificar)), id: urls[i] };
  });
  lectura = unir(paginas, vad, eq);
  const f = lectura.farmacia, cab = { cuit: f?.cuit || '', nombre: f?.nombre || '', direccion: f?.direccion || '', caratula: lectura.caratula };
  lectura.cabecera = { clave: CABECERA, ...cab, estados: Object.fromEntries(Object.entries(cab).map(([k, v]) => [k, !v ? 'falta' : k === 'cuit' ? 'verificado' : 'revisar'])) };
  lectura.total = urls.length;
  lectura.conOrden = paginas.flatMap((p, i) => (p.orden ? [i + 1] : []));
  lectura.fallidas = urls.flatMap((_, i) => (ts[i].error || ls[i].error ? [i + 1] : [])).join(', ');
  [...lectura.recetas, lectura.cabecera].forEach(aplicar);
  // Lo corregido se va con la foto que lo originó. Si alguna falló, puede volver: se conserva.
  if (!lectura.fallidas) { const claves = new Set([CABECERA, ...lectura.recetas.map((r) => r.clave)]); for (const k of cambios.keys()) if (!claves.has(k)) cambios.delete(k); guardarCambios(); }
  if (!lectura.recetas.length) return cuerpo.replaceChildren(ts.some((t) => t.error) ? h('p', { className: 'err' }, `No se pudo leer el texto de la foto ${lectura.fallidas}. Recargá la página y probá de nuevo.`) : h('p', { className: 'av' }, 'No se reconoció ninguna receta ni ticket. Probá con fotos más derechas y nítidas.'));
  pintarRevision();
}

/** app.js habla de la sincronización de claude.ai: acá todo queda en este navegador. */
function avisarGuardado(seccion) {
  const p = [...seccion.querySelectorAll('p')].find((x) => x.textContent.startsWith('Para escanear con el celular'));
  if (!p) return;
  const borrar = h('button', { id: 'borrar-todo', className: 'r', onclick: async () => {
    if (borrar.textContent === 'Borrar todo lo guardado') { borrar.textContent = 'Tocá de nuevo: también borra las planillas'; return setTimeout(() => { borrar.textContent = 'Borrar todo lo guardado'; }, 4000); }
    try { await borrarTodo(); location.reload(); } catch { decir('No se pudo borrar. Cerrá las otras pestañas de esta página y probá de nuevo.', 'err'); }
  } }, 'Borrar todo lo guardado');
  p.replaceChildren('Las fotos y las planillas quedan guardadas solo en este navegador, sin contraseña. Las fotos se borran a las 24 horas. ', borrar);
}

escucharPedido(() => decir('Revisá los datos leídos y confirmalos en «Revisión» para armar la planilla.', 'av'));
let firma = null, hubo = false;
function revisar() {
  const minis = document.querySelector('#vista .minis');
  if (location.hash !== '#escaner' || !minis) { firma = null; hubo = false; return; }
  avisarGuardado(minis.closest('section'));
  if (!caja.isConnected) { minis.closest('section').nextElementSibling?.querySelector('#codigos') ? minis.closest('section').nextElementSibling.after(caja) : minis.closest('section').after(caja); firma = null; }
  // Las que ya pasaron a la planilla no se vuelven a revisar.
  const urls = [...minis.querySelectorAll('figure:not(.leida) img')].map((i) => i.src), nueva = urls.join('\n');
  if (nueva === firma) return;
  firma = nueva;
  const todas = [...minis.querySelectorAll('img')].map((i) => i.src);
  for (const u of textos.keys()) if (!todas.includes(u)) textos.delete(u);
  if (urls.length) { hubo = true; procesar(urls); }
  else { vuelta++; if (hubo) olvidarCambios(); hubo = false; cuerpo.replaceChildren(h('p', {}, 'Acá aparecen los datos leídos para compararlos con el papel antes de armar la planilla.')); }
}
new MutationObserver(revisar).observe(document.getElementById('vista'), { childList: true, subtree: true });
revisar();
