// Guardado en este navegador, con la misma forma que usa la aplicación en claude.ai: documentos por ruta y archivos.
export const VIGENCIA = 24 * 36e5;
const BASE = 'escaner', canal = new BroadcastChannel(BASE), oyentes = new Set();
const pedido = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const abrir = () => (abrir.p ||= (() => {
  const r = indexedDB.open(BASE, 2);
  r.onupgradeneeded = () => {
    const tiene = r.result.objectStoreNames;
    // La versión 1 guardaba el enlace completo del QR: esas lecturas se descartan.
    if (tiene.contains('lecturas')) r.result.deleteObjectStore('lecturas');
    for (const s of ['docs', 'blobs', 'lecturas']) if (!tiene.contains(s)) r.result.createObjectStore(s);
  };
  // Si otra pestaña borra todo, esta suelta la base para no trabarla.
  return pedido(r).then((db) => { db.onversionchange = () => db.close(); return db; });
})().catch((e) => { abrir.p = null; throw e; }));
async function en(almacen, modo, hacer) {
  const t = (await abrir()).transaction(almacen, modo), r = hacer(t.objectStore(almacen));
  // Se espera a que la transacción cierre: recién ahí el dato quedó en el disco.
  await new Promise((ok, no) => { t.oncomplete = ok; t.onerror = t.onabort = () => no(t.error); });
  return r?.result;
}

async function foto(coleccion) {
  const rango = IDBKeyRange.bound(coleccion + '/', coleccion + '0', false, true), t = (await abrir()).transaction('docs'), s = t.objectStore('docs');
  const [claves, datos] = await Promise.all([pedido(s.getAllKeys(rango)), pedido(s.getAll(rango))]);
  return { docs: claves.map((k, i) => ({ id: k.slice(coleccion.length + 1), data: () => datos[i] })) };
}
const avisar = async (ruta) => { for (const o of oyentes) if (ruta.startsWith(o.nombre + '/')) await foto(o.nombre).then(o.f, o.error); };
canal.onmessage = ({ data }) => avisar(data);
const cambio = async (ruta) => { canal.postMessage(ruta); await avisar(ruta); };

export const db = {
  doc: (ruta) => ({
    get: async () => { const d = await en('docs', 'readonly', (s) => s.get(ruta)); return { exists: d !== undefined, data: () => d }; },
    set: async (datos) => { await en('docs', 'readwrite', (s) => s.put(datos, ruta)); await cambio(ruta); },
    delete: async () => { await en('docs', 'readwrite', (s) => s.delete(ruta)); await cambio(ruta); },
  }),
  collection: (nombre) => ({ onSnapshot: (f, error = () => {}) => { const o = { nombre, f, error }; oyentes.add(o); foto(nombre).then(f, error); return () => oyentes.delete(o); } }),
};
const URL_FOTO = '/_blob/';
export const assets = {
  upload: async (blob) => { const id = crypto.randomUUID(); await en('blobs', 'readwrite', (s) => s.put({ blob, t: Date.now() }, id)); return { id }; },
  delete: async (id) => {
    await en('blobs', 'readwrite', (s) => s.delete(id));
    await en('lecturas', 'readwrite', (s) => s.delete(IDBKeyRange.bound(URL_FOTO + id, URL_FOTO + id + '\uffff')));
  },
};

/** Lo leído en una foto guardada se recuerda: al volver a abrir no se lee de nuevo. Si cambia la forma de leer, cambiar `version`. */
export async function recordar(url, version, leer) {
  const i = url.indexOf(URL_FOTO);
  if (i < 0) return leer();
  const clave = url.slice(i) + ' ' + version, previa = await en('lecturas', 'readonly', (s) => s.get(clave)).catch(() => undefined);
  if (previa !== undefined) return previa;
  const nueva = await leer();
  // Si la foto se quitó mientras se leía, no queda nada suyo guardado.
  if (await en('blobs', 'readonly', (s) => s.getKey(url.slice(i + URL_FOTO.length))).catch(() => undefined)) await en('lecturas', 'readwrite', (s) => s.put(nueva, clave)).catch(() => {});
  return nueva;
}

/** Borra las fotos vencidas y lo que se leyó de ellas, se abra la pestaña que se abra. */
export async function limpiarVencidas() {
  const t = (await abrir()).transaction('blobs'), s = t.objectStore('blobs'), [ids, datos] = await Promise.all([pedido(s.getAllKeys()), pedido(s.getAll())]);
  const vencidas = new Set(ids.filter((_, i) => Date.now() - datos[i].t >= VIGENCIA));
  for (const d of (await foto('fotos')).docs) if (vencidas.has(d.data().asset)) await db.doc('fotos/' + d.id).delete();
  for (const id of vencidas) await assets.delete(id);
}
export async function borrarTodo() {
  (await abrir()).close(); abrir.p = null;
  await new Promise((ok, no) => { const r = indexedDB.deleteDatabase(BASE); r.onsuccess = ok; r.onerror = () => no(r.error); });
}

/** Las fotos guardadas las entrega sw.js: sin él no se puede guardar, y la aplicación sigue como antes, sin guardar. */
export const conFotos = () => (conFotos.p ||= (async () => {
  const sw = navigator.serviceWorker;
  if (!sw) throw new Error('Sin service worker');
  if (!sw.controller) {
    const llega = new Promise((ok, no) => { sw.addEventListener('controllerchange', ok, { once: true }); setTimeout(() => no(new Error('El service worker no tomó la página')), 5000); });
    await sw.register('sw.js');
    if (!sw.controller) await llega;
  } else sw.register('sw.js').catch(() => {});
  await abrir();
  navigator.storage?.persist?.().catch(() => {});
})());
