// Códigos de barras de la documentación: qué es cada uno y a qué producto corresponde.
import { soloDigitos } from './norm.js';

const sinCeros = (s) => soloDigitos(s).replace(/^0+/, '');

/** Lo único que se conserva de un QR: el sitio, sin usuario, ruta ni token. */
export const sinToken = (texto) => { try { const u = new URL(texto); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; } };

/** Los enlaces de los QR llevan un token que abre la receta: solo se conserva el sitio. */
export function clasificar({ formato, texto }) {
  if (formato === 'EAN13') return { tipo: 'producto', valor: texto };
  if (formato === 'QRCode') {
    const sitio = /^https?:\/\/([^/?#]+)/i.exec(texto)?.[1];
    return sitio ? { tipo: 'enlace', valor: sitio } : { tipo: 'otro', valor: 'QR sin enlace' };
  }
  // La receta y el ticket usan 13 dígitos los dos: el código solo no alcanza para distinguirlos.
  if (/^\d{13}$/.test(texto)) return { tipo: 'receta', valor: texto };
  if (/^\d{11}$/.test(texto)) return { tipo: 'orden', valor: texto };
  return { tipo: 'otro', valor: texto };
}

/** Filas del vademécum: [troquel, ifa, marca, presentación, laboratorio, índice de plan, cobertura, nota]. */
export function buscarProducto(filas, planes, troquel) {
  const t = sinCeros(troquel), van = t ? filas.filter((f) => sinCeros(f[0]) === t) : [];
  if (!van.length) return null;
  const [, ifa, marca, presentacion, laboratorio] = van[0];
  return { troquel: t, ifa, marca, presentacion, laboratorio, planes: van.map((f) => ({ plan: planes[f[5]], cobertura: f[6], nota: f[7] })) };
}

/** Une las lecturas de todas las pasadas. El dígito verificador del EAN deja pasar lecturas falsas: hace falta que coincidan dos pasadas. */
export function confirmar(lecturas) {
  const vistos = new Map();
  for (const l of lecturas) {
    const clave = l.formato + l.texto, previo = vistos.get(clave);
    if (previo) previo.dudoso = false; else vistos.set(clave, { ...l, dudoso: l.formato === 'EAN13' });
  }
  return [...vistos.values()];
}

/** Una entrada por código, con los números de las fotos donde aparece. */
export function resolver(porFoto) {
  const vistos = new Map();
  porFoto.forEach((codigos, i) => {
    for (const l of codigos) {
      const c = clasificar(l), clave = c.tipo + c.valor, previo = vistos.get(clave) || { ...c, seguro: false, fotos: [] };
      previo.seguro ||= !l.dudoso;
      if (!previo.fotos.includes(i + 1)) previo.fotos.push(i + 1);
      vistos.set(clave, previo);
    }
  });
  return [...vistos.values()].map(({ seguro, ...c }) => (seguro ? c : { ...c, tipo: 'dudoso' }));
}

/** La foto entera y tres grillas superpuestas y ampliadas: los códigos chicos o borrosos no salen en una sola pasada. */
export function recortes(ancho, alto) {
  const grilla = (n, parte, escala) => {
    const w = Math.round(ancho / parte), a = Math.round(alto / parte), pasos = Array.from({ length: n }, (_, i) => i / (n - 1));
    return pasos.flatMap((y) => pasos.map((x) => ({ x: Math.round(x * (ancho - w)), y: Math.round(y * (alto - a)), ancho: w, alto: a, escala })));
  };
  return [{ x: 0, y: 0, ancho, alto, escala: 1 }, ...grilla(3, 2.3, 2), ...grilla(3, 2.3, 3), ...grilla(4, 3, 2)];
}
