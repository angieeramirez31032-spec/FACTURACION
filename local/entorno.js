// Reemplaza en este equipo lo que la aplicación le pide a claude.ai. Tiene que cargarse antes que app.js.
import { db, assets, conFotos } from './almacen.js';

let listo = null, alPedir = () => {};
export const escucharPedido = (f) => { alPedir = f; };
/** Deja lista la lectura confirmada: la próxima vez que la aplicación pida leer, recibe esto. */
export const entregar = (json) => { listo = json; };

const servicios = {
  // La aplicación manda las fotos y espera un JSON. Acá se responde solo con lo que una persona ya revisó.
  sample: {
    limits: async () => ({ images: { maxCount: 1000 } }),
    json: () => { if (listo) { const j = listo; listo = null; return Promise.resolve(j); } alPedir(); return new Promise(() => {}); },
  },
  downloads: {
    save: async ({ filename, data }) => {
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: filename });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    },
  },
};
/* Documentos y fotos van juntos: si no se pueden guardar las fotos, no se guarda nada y la pantalla lo dice. */
for (const [n, s] of Object.entries({ db, assets })) Object.defineProperty(servicios, n, { get: () => conFotos().then(() => s) });
export const activo = !window.claude?.use;
if (activo) window.claude = { use: async (n) => { if (!(n in servicios)) throw new Error('No disponible: ' + n); return servicios[n]; } };
