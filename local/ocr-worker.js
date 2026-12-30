// Lee el texto de una foto con PaddleOCR, fuera del hilo principal. La foto no sale del equipo.
import { PaddleOCR, opencv } from '../vendor/paddleocr/paddleocr.js';
import { acostada, pistas } from '../plataforma/shared/lectura.js';

const aqui = (f) => new URL('../vendor/paddleocr/' + f, import.meta.url).href;
const modelo = (n) => ({ url: aqui(n + '.tar') });
const crear = (backend) => PaddleOCR.create({
  textDetectionModelName: 'PP-OCRv6_small_det', textDetectionModelAsset: modelo('PP-OCRv6_small_det'),
  textRecognitionModelName: 'PP-OCRv6_small_rec', textRecognitionModelAsset: modelo('PP-OCRv6_small_rec'),
  ortOptions: { backend, wasmPaths: aqui(''), numThreads: 1 },
});
let motor;
// Con placa de video tarda unos 2 s por foto; sin ella, más de 10.
const preparar = () => (motor ||= (async () => {
  if (await self.navigator.gpu?.requestAdapter().catch(() => null)) { try { return await crear('webgpu'); } catch { /* sigue sin placa */ } }
  return crear('wasm');
})().catch((e) => { motor = null; throw e; }));

function girar(img, grados) {
  const alReves = grados % 180 === 0, c = new OffscreenCanvas(alReves ? img.width : img.height, alReves ? img.height : img.width), g = c.getContext('2d');
  g.translate(c.width / 2, c.height / 2); g.rotate(grados * Math.PI / 180); g.drawImage(img, -img.width / 2, -img.height / 2);
  return g.getImageData(0, 0, c.width, c.height);
}
async function leer(blob) {
  const ocr = await preparar(), img = await createImageBitmap(blob);
  // PaddleOCR ya la inicializó. No usar await si no es una promesa: el módulo tiene un then propio que no termina nunca.
  const cv = opencv instanceof Promise ? await opencv : opencv;
  const probar = async (grados) => {
    // Una matriz de OpenCV es la única entrada de la librería que no necesita la página: acá no hay document.
    const mat = cv.matFromImageData(girar(img, grados));
    const [r] = await ocr.predict(mat, { textDetLimitSideLen: 1600, textDetLimitType: 'max' }).finally(() => mat.delete());
    const items = r.items.map((x) => ({ texto: x.text, poly: x.poly }));
    return { items, puntos: acostada(items) ? 0 : pistas(items) };
  };
  let mejor = await probar(0);
  // Solo se vuelve a leer si la hoja parece girada.
  if (mejor.items.length > 3) for (const g of [270, 90, 180]) { if (mejor.puntos >= 2) break; const otra = await probar(g); if (otra.puntos > mejor.puntos) mejor = otra; }
  img.close();
  return mejor.items;
}
let cola = Promise.resolve();
onmessage = ({ data: { id, blob } }) => {
  cola = cola.then(() => leer(blob)).then((items) => postMessage({ id, items }), (e) => postMessage({ id, error: String(e?.message || e) }));
};
