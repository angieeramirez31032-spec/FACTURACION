// Lee los códigos de barras de una foto fuera del hilo principal. La foto no sale del equipo.
import { confirmar, recortes, sinToken } from '../plataforma/shared/codigos.js';
import { readBarcodes, prepareZXingModule } from '../vendor/zxing-wasm/reader/index.js';

prepareZXingModule({ overrides: { locateFile: (f) => new URL('../vendor/zxing-wasm/' + f, import.meta.url).href } });
const OPCIONES = { formats: ['EAN13', 'Code128', 'QRCode'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 30 };

async function leer(blob) {
  const img = await createImageBitmap(blob), lecturas = [];
  for (const r of recortes(img.width, img.height)) {
    const c = new OffscreenCanvas(r.ancho * r.escala, r.alto * r.escala), g = c.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, r.x, r.y, r.ancho, r.alto, 0, 0, c.width, c.height);
    for (const x of await readBarcodes(g.getImageData(0, 0, c.width, c.height), OPCIONES)) {
      if (x.isValid) lecturas.push({ formato: x.format, texto: x.format === 'QRCode' ? sinToken(x.text) : x.text });
    }
  }
  img.close();
  return confirmar(lecturas);
}

onmessage = async ({ data: { id, blob } }) => {
  try { postMessage({ id, codigos: await leer(blob) }); } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
