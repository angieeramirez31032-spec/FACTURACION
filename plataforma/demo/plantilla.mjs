// Genera ../../plantilla.json: una planilla en blanco con las mismas celdas que usa la descarga.
// Para usar la original: node demo/plantilla.mjs ruta/PLANILLA.xlsx
import { readFile, writeFile } from 'node:fs/promises';
import ExcelJS from 'exceljs';

async function enBlanco() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Débitos'), borde = Object.fromEntries(['top', 'left', 'bottom', 'right'].map((l) => [l, { style: 'thin' }]));
  ws.columns = [21, 23, 36, 24, 18].map((width) => ({ width }));
  const pon = (ref, valor, fondo, { bold = false, alinear = 'left', formato } = {}) => {
    const c = ws.getCell(ref);
    c.value = valor; c.border = borde; c.font = { name: 'Calibri', size: 11, bold }; c.alignment = { horizontal: alinear, vertical: 'middle', wrapText: true };
    if (fondo) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF' + fondo } };
    if (formato) c.numFmt = formato;
  };
  const PESOS = { alinear: 'right', formato: '"$" #,##0.00' };
  pon('C1', 'PLANILLA DE DÉBITOS', 'BFBFBF', { bold: true, alinear: 'center' });
  pon('C2', 'OSFA', null, { bold: true, alinear: 'center' });
  ['PROVINCIA/LOCALIDAD', 'COLEGIO/GRUPO', 'CUIT', 'FARMACIA', 'CARATULA CIERRE', 'Nº DE LOTE', 'BONIFICACION', 'PLAN'].forEach((t, i) => { pon('A' + (3 + i), t, 'DBDBDB'); pon('B' + (3 + i), null); });
  pon('C10', 'CANTIDAD RECETAS', 'DBDBDB'); pon('D10', null, null, { alinear: 'right' });
  ['Nº DNI', 'FECHA DISPEN.', 'DESCRIPCION DE ERROR', 'IMPORTE 100%', 'A CARGO OSFA'].forEach((t, i) => pon('ABCDE'[i] + 12, t, 'A9D08E', { alinear: 'center' }));
  for (let f = 13; f <= 23; f++) [...'ABCDE'].forEach((c, i) => pon(c + f, null, null, i > 2 ? PESOS : {}));
  pon('C24', 'TOTAL:', null, { alinear: 'right' }); pon('D24', null, null, PESOS); pon('E24', null, null, PESOS);
  pon('D26', 'BONIFICACION', 'A9D08E'); pon('E26', null, null, PESOS);
  pon('D27', 'A DEBITAR', 'A9D08E'); pon('E27', null, null, { ...PESOS, bold: true });
  ws.mergeCells('A29:C29'); pon('A29', 'OBSERVACIONES', 'D6DCE4'); pon('D29', 'CANT.RECETAS DEBITADAS', 'A9D08E'); pon('E29', null, null, { alinear: 'right' });
  ws.mergeCells('A30:C30'); pon('A30', null);
  pon('A32', 'CONTROLADO POR:', 'D9D9D9'); pon('B32', null); pon('A33', 'FECHA', 'D9D9D9'); pon('B33', null);
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const datos = process.argv[2] ? await readFile(process.argv[2]) : await enBlanco();
await writeFile(new URL('../../plantilla.json', import.meta.url), JSON.stringify({ datos: datos.toString('base64') }));
