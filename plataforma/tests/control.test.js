import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armarReceta, calcular } from '../shared/control.js';

const vad = [['1000001', 'x 30'], ['1000002', 'x 60']].map(([troquel, u]) => ({ troquel, ifa: 'droga', marca: 'MARCA', presentacion: '10 mg comp.' + u, programa: 'AMBULATORIO UNIFICADO' }));
const lectura = (cambios = {}, renglon = {}) => ({ nro: '1', plan: 'Ambulatorio', tipo: 'electronica', fechaEmision: '2026-10-01', fechaDispensa: '2026-10-05', nombre: 'PRUEBA, ANA', dni: '11111111', requisitos: {},
  troquelesPegados: [], renglones: [{ troquel: '1000001', producto: 'MARCA', envases: 1, recetados: 1, pvp: 1000, ...renglon }], ...cambios });
const controlada = (x) => { const r = armarReceta(x); calcular(r, vad); return r; };

test('envase chico, sin controles a mano: avisa pero no debita', () => {
  const r = controlada(lectura());
  assert.deepEqual([r.debitar, r.errores, r.aCargo], [false, [], 400]);
  assert.ok(r.avisos.some((a) => a.startsWith('Verificar: Firma')));
});
test('envase grande sin leyenda leída: avisa Tratamiento prolongado', () => {
  const r = controlada(lectura({}, { troquel: '1000002' }));
  assert.equal(r.debitar, false);
  assert.match(r.avisos[0], /Envase grande o mediano: MARCA .*Tratamiento prolongado/);
});
test('envase grande y la persona marcó que no la dice: debita', () => {
  assert.match(controlada(lectura({ leyendaTP: 'no' }, { troquel: '1000002' })).descripcion, /^FALTA TRATAMIENTO PROLONGADO/);
});
test('ticket mal cobrado', () => assert.match(controlada(lectura({ ticketACargoOS: 700 })).descripcion, /TICKET MAL COBRADO/));
test('receta incompleta: no se debita lo que no se ve', () => assert.equal(controlada(lectura({ dni: null, nombre: null })).debitar, false));
