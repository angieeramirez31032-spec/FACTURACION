import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clasificar, buscarProducto, confirmar, resolver, recortes, sinToken } from '../shared/codigos.js';

const tipo = (formato, texto) => clasificar({ formato, texto }).tipo;
const planes = ['AMBULATORIO UNIFICADO', 'CRONICOS'];
const filas = [
  ['1234567', 'droga', 'MARCA', '10 mg comp.x 30', 'Lab', 0, '40', ''],
  ['1234567', 'droga', 'MARCA', '10 mg comp.x 30', 'Lab', 1, '70', 'Previa inscripción'],
  ['0076543', 'otra', 'OTRA', '5 mg comp.x 20', 'Lab', 0, '40', '']];

test('troquel, receta y orden se distinguen por formato y largo', () => {
  assert.equal(tipo('EAN13', '7790000000005'), 'producto');
  assert.equal(tipo('Code128', '2600000000001'), 'receta');
  assert.equal(tipo('Code128', '48100000001'), 'orden');
  assert.equal(tipo('Code128', 'ABC-1'), 'otro');
});
test('el número de receta no depende del año', () => assert.equal(tipo('Code128', '2700000000001'), 'receta'));
test('del QR solo se conserva el sitio, nunca el token', () => {
  const c = clasificar({ formato: 'QRCode', texto: 'https://sitio.example/receta?token=secreto' });
  assert.deepEqual([c.tipo, c.valor], ['enlace', 'sitio.example']);
  assert.ok(!JSON.stringify(c).includes('secreto'));
});
test('el token se quita antes de guardar la lectura', () => {
  assert.equal(sinToken('https://u:c@sitio.example/receta?token=secreto#x'), 'https://sitio.example');
  assert.equal(sinToken('dato privado'), '');
  assert.equal(clasificar({ formato: 'QRCode', texto: sinToken('https://sitio.example/r?token=x') }).valor, 'sitio.example');
});
test('un QR que no es enlace tampoco se muestra', () => {
  const c = clasificar({ formato: 'QRCode', texto: 'dato privado' });
  assert.equal(c.tipo, 'otro');
  assert.ok(!JSON.stringify(c).includes('privado'));
});
test('junta los planes del mismo troquel y acepta guion o ceros adelante', () => {
  const p = buscarProducto(filas, planes, '123456-7');
  assert.deepEqual(p.planes, [{ plan: 'AMBULATORIO UNIFICADO', cobertura: '40', nota: '' }, { plan: 'CRONICOS', cobertura: '70', nota: 'Previa inscripción' }]);
  assert.equal(buscarProducto(filas, planes, '76543').marca, 'OTRA');
});
test('troquel vacío o inexistente no devuelve producto', () => {
  assert.equal(buscarProducto(filas, planes, ''), null);
  assert.equal(buscarProducto(filas, planes, '999'), null);
});
test('un código repetido en varias fotos aparece una vez, con sus fotos', () => {
  const c = { formato: 'Code128', texto: '2600000000001' };
  assert.deepEqual(resolver([[c, c], [], [c]]), [{ tipo: 'receta', valor: '2600000000001', fotos: [1, 3] }]);
});
test('un troquel leído una sola vez queda dudoso; los demás códigos no', () => {
  const ean = { formato: 'EAN13', texto: '7790000000005' }, falso = { formato: 'EAN13', texto: '6790000000006' }, receta = { formato: 'Code128', texto: '2600000000001' };
  assert.deepEqual(confirmar([ean, falso, receta, ean]), [{ ...ean, dudoso: false }, { ...falso, dudoso: true }, { ...receta, dudoso: false }]);
});
test('si otra foto confirma el troquel, deja de ser dudoso', () => {
  const c = { formato: 'EAN13', texto: '7790000000005' };
  assert.equal(resolver([[{ ...c, dudoso: true }]])[0].tipo, 'dudoso');
  assert.deepEqual(resolver([[{ ...c, dudoso: true }], [c]]), [{ tipo: 'producto', valor: c.texto, fotos: [1, 2] }]);
});
test('los recortes cubren la foto entera y no se salen', () => {
  const r = recortes(1125, 1500);
  assert.deepEqual(r[0], { x: 0, y: 0, ancho: 1125, alto: 1500, escala: 1 });
  assert.equal(r.length, 35);
  assert.ok(r.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.ancho <= 1125 && c.y + c.alto <= 1500));
  assert.ok(r.slice(1).some((c) => c.x + c.ancho === 1125 && c.y + c.alto === 1500));
});
