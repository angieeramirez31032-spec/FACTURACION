// Controles de una receta leída: los usan la planilla y la revisión previa.
import { PLANES, evaluar } from './reglas.js';
import { soloDigitos, sinAcentos } from './norm.js';
import { plata } from '../public/js/util.js';

export const txt = (v) => (v == null || v === 'null' ? '' : String(v).trim());
export const fecha = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(txt(v)) ? txt(v) : '');

/** De una receta del JSON de lectura a la que se controla. */
export function armarReceta(x) {
  return {
    nro: txt(x.nro), planSupuesto: !PLANES[x.plan], observaciones: (Array.isArray(x.observaciones) ? x.observaciones : []).map(txt).filter(Boolean),
    datos: { plan: PLANES[x.plan] ? x.plan : 'Ambulatorio', tipo: txt(x.tipo), fechaEmision: fecha(x.fechaEmision), fechaDispensa: fecha(x.fechaDispensa),
      nombre: txt(x.nombre), dni: soloDigitos(x.dni), leyendaTP: txt(x.leyendaTP), completa: x.completa === true, qr: txt(x.qr), codigoBarras: txt(x.codigoBarras),
      troquelesPegados: (Array.isArray(x.troquelesPegados) ? x.troquelesPegados : []).map(txt), ticketACargoOS: x.ticketACargoOS ?? null, ticketDni: soloDigitos(x.ticketDni), requisitos: { ...(x.requisitos || {}) },
      renglones: (Array.isArray(x.renglones) ? x.renglones : []).map((y) => ({ ...y, producto: txt(y.producto), troquel: txt(y.troquel), tamano: txt(y.tamano) })) },
  };
}

/* Instructivo IF-2025-86332228, 6.1 f: más de 1 envase, o 1 envase grande o mediano, exige «Tratamiento prolongado».
   Grande o mediano = cualquiera que no sea el más chico entre las presentaciones de esa marca y concentración. */
const forma = (p) => sinAcentos(p).replace(/x ?\d+/g, '').replace(/\s+/g, '');
const unidades = (p) => Number(/x ?(\d+)/i.exec(p)?.[1]) || 0;
export function tamanos(troquel, vad) {
  const p = vad.find((v) => v.troquel.replace(/^0+/, '') === troquel.replace(/^0+/, ''));
  if (!p || !unidades(p.presentacion)) return null;
  const todas = [...new Set(vad.filter((v) => v.marca === p.marca && forma(v.presentacion) === forma(p.presentacion)).map((v) => unidades(v.presentacion)))].sort((a, b) => a - b);
  return { p, todas, esGrande: unidades(p.presentacion) > todas[0] };
}
const PSICOFARMACOS = /clonazepam|alprazolam|lorazepam|diazepam|bromazepam|zolpidem|zopiclona|midazolam|metilfenidato/i;

/* Texto corto que va en «Descripción de error». */
const CORTO = [[/genérico/, 'FALTA GENERICO'], [/profesional/, 'FALTA FIRMA DEL MEDICO'], [/quien retira/, 'FALTA FIRMA, ACLARACION O DNI DE QUIEN RETIRA'],
  [/farmacéutico/, 'FALTA FIRMA Y SELLO DE FARMACIA'], [/obra social/, 'FALTA OBRA SOCIAL'], [/Ticket/, 'FALTA TICKET'], [/Troqueles/, 'FALTA TROQUEL'],
  [/enmiendas/, 'ENMIENDA O DISTINTA TINTA SIN SALVAR'], [/Afiliación/, 'AFILIACION NO VALIDA']];
const corto = (e) => (e.codigo === 'REQUISITO' && CORTO.find(([re]) => re.test(e.texto))?.[1]) || (e.codigo === 'TP' ? 'FALTA TRATAMIENTO PROLONGADO' : e.texto);

/** Controles que dependen de lo visto en las imágenes (QR, datos, troqueles, cobro del ticket). */
export function controlar(d, cargo, vad) {
  const errores = [], avisos = [], igual = (a, b) => soloDigitos(a).replace(/^0+/, '') === soloDigitos(b).replace(/^0+/, '');
  if (d.completa) {
    if (!d.nombre) errores.push('FALTA NOMBRE DEL AFILIADO');
    if (!d.dni) errores.push('FALTA DNI DEL AFILIADO');
    if (!d.fechaEmision) errores.push('FALTA FECHA DE RECETA');
    if (d.tipo === 'electronica' && d.qr === 'no') {
      if (d.codigoBarras === 'no') errores.push('FALTA QR O CODIGO DE LA RECETA'); else avisos.push('No tiene QR: verificá el código de la receta.');
    }
    const envases = d.renglones.reduce((t, x) => t + (Number(x.envases) || 0), 0), pegados = d.troquelesPegados || [];
    if (envases && pegados.length < envases) errores.push('FALTA TROQUEL (salvo medicamento trazado)');
    for (const t of pegados) if (soloDigitos(t) && d.renglones.every((x) => x.troquel) && !d.renglones.some((x) => igual(x.troquel, t))) errores.push('TROQUEL NO COINCIDE CON EL TICKET');
  } else avisos.push('La receta no se ve entera: controlá a mano datos, QR, firmas y troqueles.');
  for (const x of d.renglones) {
    const tam = x.troquel ? tamanos(soloDigitos(x.troquel), vad) : null;
    if (tam && Number(x.unidadesRecetadas) && unidades(tam.p.presentacion) > Number(x.unidadesRecetadas)) errores.push('ENVASE MAYOR AL RECETADO');
  }
  if (d.ticketACargoOS != null && cargo > 0 && Math.abs(Number(d.ticketACargoOS) - cargo) > 1) errores.push(`TICKET MAL COBRADO: cobra ${plata(Number(d.ticketACargoOS))} a la obra social y corresponde ${plata(cargo)}`);
  if (d.ticketDni && d.dni && !igual(d.ticketDni, d.dni)) avisos.push('El DNI del ticket no coincide con el de la receta.');
  return { errores, avisos };
}

/** Aplica el motor de reglas y arma la fila de la planilla. */
export function calcular(r, vad) {
  const grandes = [], psico = [];
  const d = r.datos, renglones = d.renglones.map((x) => {
    const t = soloDigitos(x.troquel), tam = t ? tamanos(t, vad) : null;
    if (tam?.esGrande) grandes.push(`${tam.p.marca} ${tam.p.presentacion} (hay envases x ${tam.todas.join(', x ')})`);
    if (PSICOFARMACOS.test(tam?.p.ifa || x.producto)) psico.push(tam?.p.marca || x.producto);
    return { ...x, tamano: tam?.esGrande ? 'grande' : x.tamano, programas: t ? [...new Set(vad.filter((v) => v.troquel.replace(/^0+/, '') === t.replace(/^0+/, '')).map((v) => v.programa))] : [] };
  });
  const ev = evaluar({ ...d, renglones });
  r.avisos = [...ev.avisos.map((a) => a.texto), ...r.observaciones.map((o) => 'Visto en la imagen: ' + o)];
  if (r.planSupuesto) r.avisos.unshift('El plan no figura: se calculó como Ambulatorio.');
  if (psico.length) r.avisos.unshift(`Venta bajo receta archivada (${psico.join(', ')}): verificá que esté el duplicado de la receta.`);
  const extra = controlar(d, ev.cargo, vad);
  r.avisos.push(...extra.avisos);
  r.errores = [...new Set([...ev.errores.map((e) => (e.codigo === 'TP' && grandes.length ? `${corto(e)} (${grandes.join('; ')})` : corto(e))), ...extra.errores])];
  if (grandes.length && d.leyendaTP !== 'si' && d.leyendaTP !== 'no') r.avisos.unshift(`Envase grande o mediano: ${grandes.join('; ')}. Debe decir «Tratamiento prolongado».`);
  r.descripcion = r.errores.join(' · ');
  r.importe100 = ev.total; r.aCargo = ev.cargo;
  r.debitar = r.errores.length > 0;
}
