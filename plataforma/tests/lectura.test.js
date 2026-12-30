import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importe, fechaIso, cuitValido, eanValido, leerPagina, unir, aPedido } from '../shared/lectura.js';
import { armarReceta, calcular } from '../shared/control.js';

/* Página de prueba: cada línea es [x, y, texto]; la inclinación imita una foto torcida. Datos ficticios. */
const pagina = (lineas, pendiente = 0) => lineas.map(([x, y, texto, vertical]) => {
  const w = vertical ? 18 : texto.length * 9, h = vertical ? texto.length * 9 : 18, y0 = y + x * pendiente, y1 = y0 + w * pendiente;
  return { texto, poly: [[x, y0], [x + w, y1], [x + w, y1 + h], [x, y0 + h]] };
});
const TICKET = [[100, 60, 'FARMACIA PRUEBA SA'], [100, 100, 'Direc : CALLE FALSA 123 (1000)- LA PLATA - BUENOS AIRES'], [700, 60, 'CUIT : 30-00000000-7'],
  [100, 124, 'Tiquet: 0001-000000001'], [400, 124, '15/10/2026 10:20:30'], [100, 172, 'OBRA PLAN AMBULATORICodigo OSP:'],
  [100, 196, 'Afil. : 11111111'], [400, 196, 'PRUEBA, ANA'], [100, 220, 'Receta: 2600000000001'], [400, 220, 'Fec. : 10/10/2026'],
  [100, 270, '2 MARCA 10MG COMP X 30'], [420, 270, '2.000,00'], [100, 294, '1.000,00'], [100, 318, '7790000000003 Troquel: 1234567'],
  [130, 342, 'Descuentos OSP 40,00%'], [500, 342, '800,00'], [100, 400, 'TOTAL COMPROBANTE'], [500, 400, '2000,00'],
  [100, 424, 'RECETA PLAN AMBULATORIO UNIFIC'], [500, 424, '800,00'], [100, 448, 'A c/Afil. :'], [500, 448, '1.200,00']];
const RECETA = [[300, 50, 'Fecha Receta: 10/10/2026'], [300, 90, 'Recetario:'], [300, 190, '2600000000001'], [100, 240, 'OS: IOSFA'], [100, 264, 'Afiliado: PRUEBA , ANA'],
  [100, 288, 'D.N.I.: 11111111'], [100, 312, 'CUIL: 27111111117'], [120, 400, 'MARCA, Lab'], [120, 424, 'droga, 10 mg comp.x 30 - (10 mg)'], [120, 448, 'Cantidad: 2'],
  [100, 560, 'Firmado electrónicamente por:'], [100, 584, 'Dirección: Calle 1 - LA PLATA - BUENOS AIRES']];
const cod = (tipo, valor) => ({ tipo, valor });
const vad = { planes: ['AMBULATORIO UNIFICADO'], filas: [['1234567', 'droga', 'MARCA', '10 mg comp.x 30', 'Lab', 0, '40', '']] };
const hacer = (paginas) => unir(paginas.map(([p, c = []]) => leerPagina(p, c)), vad);

test('importes con cualquier separador; lo dudoso queda vacío', () => {
  assert.deepEqual(['33.370,40', '48950.52', '33370,40', '- 13.348,16', '13.348,1€', '14.578,4(', '12'].map(importe), [33370.4, 48950.52, 33370.4, 13348.16, null, null, null]);
});
test('fechas imposibles quedan vacías', () => assert.deepEqual(['28/09/2026', '31/02/2026', '1O/10/2026'].map(fechaIso), ['2026-09-28', '', '']));
test('dígitos verificadores', () => {
  assert.deepEqual([cuitValido('30-00000000-7'), cuitValido('30-00000000-8'), eanValido('7790000000003'), eanValido('7790000000004')], [true, false, true, false]);
});
for (const pendiente of [0, 0.05, -0.04]) test('ticket con inclinación ' + pendiente, () => {
  const t = leerPagina(pagina(TICKET, pendiente), []).ticket;
  assert.deepEqual([t.nro, t.dni, t.nombre, t.fechaEmision, t.fechaDispensa, t.plan, t.cargo], ['2600000000001', '11111111', 'PRUEBA, ANA', '2026-10-10', '2026-10-15', 'Ambulatorio', 800]);
  assert.deepEqual(t.renglones, [{ producto: 'MARCA 10MG COMP X 30', troquel: '1234567', ean: '7790000000003', envases: 2, pvp: 1000 }]);
  assert.equal(t.cuadra, true);
  assert.deepEqual(t.farmacia, { cuit: '30000000007', nombre: 'FARMACIA PRUEBA SA', direccion: 'CALLE FALSA 123', localidad: 'LA PLATA', provincia: 'BUENOS AIRES' });
});
test('sin la cantidad impresa, sale de dividir importe por precio', () => {
  const t = leerPagina(pagina(TICKET.map((l) => (l[2].startsWith('2 MARCA') ? [118, 270, 'MARCA 10MG COMP X 30'] : l))), []).ticket;
  assert.equal(t.renglones[0].envases, 2);
});
test('un DNI con letras no se corrige: queda vacío', () => {
  assert.equal(leerPagina(pagina(TICKET.map((l) => (l[2].startsWith('Afil') ? [100, 196, 'Afil. : 111BS111'] : l))), []).ticket.dni, '');
});
test('el texto de otro papel cruzado no se mezcla', () => {
  const t = leerPagina(pagina([[20, 10, 'Afil. : 99999999', true], [60, 10, 'Receta: 2699999999999', true], ...TICKET]), []).ticket;
  assert.deepEqual([t.dni, t.nro], ['11111111', '2600000000001']);
});
test('si la suma del ticket no cierra, se avisa', () => {
  assert.equal(leerPagina(pagina(TICKET.map((l) => (l[2] === '2000,00' ? [500, 400, '2500,00'] : l))), []).ticket.cuadra, false);
});
test('receta', () => {
  const r = leerPagina(pagina(RECETA), []).receta;
  assert.deepEqual([r.nro, r.dni, r.dniConCuil, r.nombre, r.fechaEmision, r.tipo, r.provincia, r.localidad, r.obraSocial], ['2600000000001', '11111111', true, 'PRUEBA, ANA', '2026-10-10', 'electronica', 'BUENOS AIRES', 'LA PLATA', 'si']);
  assert.deepEqual(r.renglones, [{ producto: 'MARCA, Lab droga, 10 mg comp.x 30 - (10 mg)', recetados: 2, unidades: 30 }]);
});
test('junta ticket y receta por número y marca como verificado lo que coincide', () => {
  const { recetas: [r, ...mas] } = hacer([[pagina(TICKET), [cod('producto', '7790000000003')]], [pagina(RECETA), [cod('receta', '2600000000001'), cod('enlace', 'x')]]]);
  assert.equal(mas.length, 0);
  assert.deepEqual([r.hayReceta, r.hayTicket, r.qr, r.fotos], [true, true, 'si', [1, 2]]);
  for (const k of ['nro', 'dni', 'nombre', 'fechaEmision', 'ticketACargoOS']) assert.equal(r.estados[k], 'verificado', k);
  assert.equal(r.estados.fechaDispensa, 'revisar');
  assert.deepEqual(r.renglones, [{ id: '1234567', ean: '7790000000003', producto: 'MARCA 10 mg comp.x 30 (droga)', troquel: '1234567', envases: 2, recetados: 2, unidadesRecetadas: 30, pvp: 1000, estado: 'verificado' }]);
  assert.deepEqual(r.troquelesPegados, ['1234567']);
});
test('si receta y ticket no coinciden, queda el de la receta marcado como conflicto', () => {
  const otro = RECETA.map((l) => (l[2].startsWith('D.N.I') ? [100, 288, 'D.N.I.: 22222222'] : l));
  const { recetas: [r] } = hacer([[pagina(TICKET)], [pagina(otro)]]);
  assert.deepEqual([r.dni, r.ticketDni, r.estados.dni], ['22222222', '11111111', 'conflicto']);
});
test('un ticket solo no cuenta como receta', () => assert.equal(hacer([[pagina(TICKET)]]).recetas[0].hayReceta, false));
test('la misma foto dos veces no duplica renglones', () => assert.equal(hacer([[pagina(TICKET)], [pagina(TICKET)]]).recetas[0].renglones.length, 1));
test('orden de recepción: carátula del código o del texto', () => {
  assert.equal(hacer([[pagina([[10, 10, 'Orden de Recepción'], [10, 40, 'Nro Orden de Recepción: 48100000001']])]]).caratula, '48100000001');
});
test('lo que no controló una persona viaja vacío, nunca como falta', () => {
  const l = hacer([[pagina(TICKET)], [pagina(RECETA)]]), p = aPedido(l);
  assert.equal(p.recetas[0].completa, false);
  assert.ok(Object.values(p.recetas[0].requisitos).every((v) => v !== 'no'));
  assert.equal(p.recetas[0].leyendaTP, null);
  assert.equal(p.farmacia.cuit, '30000000007');
});

/* ---------- fallas encontradas en la revisión de código ---------- */
const cambiar = (base, pares) => base.map((l) => { const n = pares.find(([de]) => l[2].startsWith(de)); return n ? [l[0], l[1], n[1]] : l; });
test('una receta sin número se identifica por su foto, no por la posición', () => {
  const sinNumero = RECETA.filter((l) => l[2] !== '2600000000001'), pag = (id) => ({ ...leerPagina(pagina(sinNumero), []), id });
  const clave = (ps) => unir(ps, vad).recetas.map((r) => r.clave);
  assert.deepEqual(clave([pag('a'), pag('b')]), ['foto a', 'foto b']);
  assert.deepEqual(clave([pag('b')]), ['foto b']);
});
test('dos tickets distintos con el mismo número: no se pierde ninguno y se avisa', () => {
  const vad2 = { planes: vad.planes, filas: [...vad.filas, ['7654321', 'otra', 'OTRA', '5 mg comp.x 20', 'Lab', 0, '40', '']] };
  const otro = cambiar(TICKET, [['Tiquet', 'Tiquet: 0001-000000002'], ['2 MARCA', '2 OTRA 5MG COMP X 20'], ['779', '7790000000010 Troquel: 7654321']]);
  const { recetas: [r] } = unir([leerPagina(pagina(TICKET), []), leerPagina(pagina(otro), [])], vad2);
  assert.deepEqual(r.renglones.map((x) => [x.troquel, x.estado]), [['1234567', 'revisar'], ['7654321', 'revisar']]);
  assert.deepEqual([r.ticketACargoOS, r.estados.ticketACargoOS], [1600, 'conflicto']);
  assert.ok(r.avisos.some((a) => /más de un ticket/.test(a)));
});
test('dos fotos de la receta con datos distintos quedan en conflicto', () => {
  const { recetas: [r] } = hacer([[pagina(RECETA)], [pagina(cambiar(RECETA, [['D.N.I', 'D.N.I.: 22222222']]))]]);
  assert.equal(r.estados.dni, 'conflicto');
});
test('dos concentraciones de la misma marca no se mezclan', () => {
  const p = (troquel, conc) => [troquel, 'droga', 'MARCA', conc + ' mg comp.x 30', 'Lab', 0, '40', ''];
  const doble = { planes: vad.planes, filas: [p('1234567', '10'), p('7654321', '20')] };
  const receta = [...RECETA, [120, 472, 'MARCA, Lab'], [120, 496, 'droga, 20 mg comp.x 30 - (20 mg)'], [120, 520, 'Cantidad: 1']];
  const ticket = [...TICKET.filter((l) => l[1] < 330), [100, 342, '1 MARCA 20MG COMP X 30'], [420, 342, '3.000,00'], [100, 366, '3.000,00'], [100, 390, '7790000000010 Troquel: 7654321']];
  const { recetas: [r] } = unir([leerPagina(pagina(ticket), []), leerPagina(pagina(receta), [])], doble);
  assert.deepEqual(r.renglones.map((x) => [x.troquel, x.recetados]), [['1234567', 2], ['7654321', 1]]);
});
test('si la receta no trae esa concentración, lo recetado queda vacío', () => {
  const otra = { planes: vad.planes, filas: [['1234567', 'droga', 'MARCA', '50 mg comp.x 30', 'Lab', 0, '40', '']] };
  assert.equal(unir([leerPagina(pagina(TICKET), []), leerPagina(pagina(RECETA), [])], otra).recetas[0].renglones[0].recetados, null);
});
test('contar troqueles en la foto nunca genera un débito: lo decide la persona', () => {
  const l = hacer([[pagina(TICKET), [cod('producto', '7790000000003')]], [pagina(RECETA)]]);
  l.recetas[0].completa = true;
  const errores = () => { const r = armarReceta(aPedido(l).recetas[0]); calcular(r, [{ troquel: '1234567', ifa: 'droga', marca: 'MARCA', presentacion: '10 mg comp.x 30', programa: 'AMBULATORIO UNIFICADO' }]); return r.errores.join(); };
  assert.ok(!/TROQUEL/.test(errores()));
  assert.ok(l.recetas[0].avisos.some((a) => /1 troquel.* 2 envases/.test(a)));
  l.recetas[0].requisitos.troqueles = 'no';
  assert.match(errores(), /FALTA TROQUEL/);
});
