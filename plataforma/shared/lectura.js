// De las líneas del OCR a los datos de cada receta. Lo que no se lee bien queda vacío: acá no se adivina.
import { soloDigitos, sinAcentos } from './norm.js';
import { buscarProducto } from './codigos.js';

/* ---------- valores ---------- */
export const importe = (s) => {
  const m = /^\D{0,3}(\d{1,3}(?:[.,]\d{3})+|\d+)[.,](\d{2})$/.exec(String(s).trim());
  return m ? Number(soloDigitos(m[1]) + '.' + m[2]) : null;
};
export const fechaIso = (s) => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(s ?? '').trim());
  if (!m) return '';
  const iso = `${m[3]}-${m[2]}-${m[1]}`, d = new Date(iso + 'T00:00:00Z');
  return !Number.isNaN(+d) && d.toISOString().slice(0, 10) === iso ? iso : '';
};
export const cuitValido = (s) => {
  const d = [...soloDigitos(s)].map(Number);
  if (d.length !== 11) return false;
  const suma = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2].reduce((t, p, i) => t + p * d[i], 0);
  return (11 - (suma % 11)) % 11 === d[10];
};
export const eanValido = (s) => /^\d{13}$/.test(s) && [...s].reduce((t, x, i) => t + Number(x) * (i % 2 ? 3 : 1), 0) % 10 === 0;
const iguales = (a, b) => Math.abs(a - b) < 0.02;
const nombreLimpio = (s) => String(s ?? '').replace(/\s*,\s*/, ', ').replace(/\s+/g, ' ').trim();
const clavePlan = [[/CRONIC/, 'Crónicos'], [/DIABET/, 'Diabetes'], [/\bPMI\b/, 'PMI'], [/ONCOL/, 'Oncológico'], [/VACUNA/, 'Vacunas'], [/AMBULATORI/, 'Ambulatorio']];

/* ---------- geometría ---------- */
const mediana = (v) => (v.length ? v.toSorted((a, b) => a - b)[v.length >> 1] : 0);
/** Líneas horizontales con su inclinación. Las cruzadas son de otro papel que asoma en la foto. */
function ordenar(items) {
  const l = items.map(({ texto, poly: [a, b, , d] }) => {
    const ancho = Math.hypot(b[0] - a[0], b[1] - a[1]), alto = Math.hypot(d[0] - a[0], d[1] - a[1]);
    return { texto: texto.trim(), x: a[0], cy: (a[1] + d[1]) / 2, ancho, alto, pend: (b[1] - a[1]) / (b[0] - a[0] || 1), cruzada: Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]) || (alto > ancho && texto.trim().length > 2) };
  }).filter((x) => x.texto && !x.cruzada);
  const comun = mediana(l.filter((x) => x.ancho > x.alto * 6).map((x) => x.pend));
  for (const x of l) if (x.ancho <= x.alto * 6) x.pend = comun;
  return l.sort((a, b) => a.cy - a.x * comun - (b.cy - b.x * comun));
}
const desvio = (de, a) => Math.abs(a.cy - (de.cy + de.pend * (a.x - de.x)));
/** Lo que está en el mismo renglón, a la derecha, y cumple la condición. */
const derecha = (l, de, vale) => l.filter((x) => x !== de && x.x > de.x + de.ancho * 0.5 && desvio(de, x) < de.alto * 0.7 && vale(x.texto)).sort((a, b) => desvio(de, a) - desvio(de, b))[0]?.texto;
/** Valor que sigue a una etiqueta, en la misma línea o a la derecha. */
function tras(l, etiqueta, valor) {
  for (const x of l) {
    const m = etiqueta.exec(x.texto);
    if (!m) continue;
    const resto = x.texto.slice(m.index + m[0].length).replace(/^[\s.:,;]+/, ''), v = valor.exec(resto) || (resto ? null : valor.exec(derecha(l, x, (t) => valor.test(t)) || ''));
    if (v) return v[0];
  }
  return '';
}
const arriba = (l, de, hasta, vale) => l.filter((x) => { const d = de.cy + de.pend * (x.x - de.x) - x.cy; return d > de.alto * 0.4 && d < de.alto * hasta && Math.abs(x.x - de.x) < de.alto * 5 && vale(x.texto); }).sort((a, b) => b.cy - a.cy);
const lugar = (s) => { const p = String(s).split(/\s+-\s*|\s*-\s+/).map((x) => x.trim()).filter(Boolean); return p.length > 2 ? { provincia: p.at(-1), localidad: p.at(-2) } : { provincia: '', localidad: '' }; };

const DNI = /^\d{7,8}(?!\S)/, NUMERO = /^\d{13}(?!\d)/, FECHA = /^\d{2}\/\d{2}\/\d{4}/, NOMBRE = /^[A-ZÁÉÍÓÚÜÑ' ]+,[A-ZÁÉÍÓÚÜÑ' ]+$/;

/* ---------- documentos ---------- */
function leerTicket(l) {
  const troqueles = l.filter((x) => /Troquel\W*\d{6,7}\b/i.test(x.texto)), nro = tras(l, /^\W*Receta(?=\W*\d)/i, NUMERO);
  if (!troqueles.length && !nro) return null;
  const renglones = troqueles.map((t) => {
    const ean = /\d{13}/.exec(t.texto)?.[0] || '', prod = arriba(l, t, 4, (s) => /[A-Za-z]{3}/.test(s) && !/Descuento|Total|COBERT/i.test(s))[0];
    const r = { producto: '', troquel: /Troquel\W*(\d{6,7})/i.exec(t.texto)[1], ean: eanValido(ean) ? ean : '', envases: null, pvp: null };
    if (!prod) return r;
    const m = /^(\d{1,2})\s+(.*[A-Za-z]{3}.*)$/.exec(prod.texto), total = importe(derecha(l, prod, (s) => importe(s) != null));
    r.producto = m ? m[2] : prod.texto;
    r.pvp = importe(arriba(l, t, 2.2, (s) => importe(s) != null)[0]?.texto);
    const veces = r.pvp && total ? total / r.pvp : null, entero = veces && Math.abs(veces - Math.round(veces)) < 0.001 ? Math.round(veces) : null;
    // La cantidad impresa y la que sale de los importes tienen que coincidir; con una sola alcanza si la otra no se lee.
    r.envases = m && entero ? (Number(m[1]) === entero ? entero : null) : entero ?? (m ? Number(m[1]) : null);
    return r;
  });
  const fila = (re) => { const x = l.find((y) => re.test(y.texto)); return x ? importe(derecha(l, x, (s) => importe(s) != null)) : null; };
  const total = fila(/^TOTAL COMPROBANTE/i), cargo = fila(/^RECETA\s+PLAN/i), suma = renglones.reduce((t, r) => t + (r.envases || NaN) * (r.pvp || NaN), 0);
  const afil = l.find((x) => /^\W*Afil\W*(?=\d)/i.test(x.texto)), tiquet = l.find((x) => /^Ti[cq]?[qk]?u?et/i.test(x.texto)), hora = /^(\d{2}\/\d{2}\/\d{4})\s*\d{2}:\d{2}:\d{2}/;
  const cuando = (tiquet && derecha(l, tiquet, (s) => hora.test(s))) || l.find((x) => hora.test(x.texto))?.texto;
  const cuit = soloDigitos(tras(l, /CUIT/i, /^\d{2}-?\d{8}-?\d(?!\d)/)), dir = tras(l, /^\W*Direc\w*/i, /^.+/);
  const texto = l.map((x) => x.texto).join('\n').toUpperCase(), planes = [...texto.matchAll(/PLAN\s+([A-Z ]+)/g)].map((m) => clavePlan.find(([re]) => re.test(m[1]))?.[1]).filter(Boolean);
  return {
    comprobante: tras(l, /^Ti\w{2,5}et/i, /^\d{4}-\d{6,}/), nro, renglones, cargo, total, cuadra: total != null && Number.isFinite(suma) ? iguales(suma, total) : null,
    dni: afil ? tras([afil], /Afil/i, DNI) : '', nombre: afil ? nombreLimpio(derecha(l, afil, (s) => NOMBRE.test(s))) : '',
    fechaEmision: fechaIso(tras(l, /^\W*F[ea]c(?!h)/i, FECHA)), fechaDispensa: fechaIso(hora.exec(cuando || '')?.[1]), plan: new Set(planes).size === 1 ? planes[0] : '',
    farmacia: { cuit: cuitValido(cuit) ? cuit : '', nombre: l.find((x) => /\bS\.?\s?(A|R\.?L)\.?$/.test(x.texto))?.texto || '', direccion: dir.replace(/\s*\(\d+\).*$/, '').split(/\s+-\s/)[0], ...lugar(dir) },
  };
}

function leerReceta(l, codigos) {
  const ancla = l.find((x) => /^Recetario/i.test(x.texto)), texto = l.map((x) => x.texto).join('\n');
  if (!ancla && !/Fecha\s*Receta/i.test(texto)) return null;
  const impreso = l.find((x) => /^\d{13}$/.test(x.texto) && (!ancla || (x.cy > ancla.cy && x.cy - ancla.cy < ancla.alto * 12)))?.texto || '', barras = codigos.filter((c) => c.tipo === 'receta').map((c) => c.valor);
  const nro = impreso || (barras.length === 1 ? barras[0] : ''), dni = tras(l, /D\W?N\W?I\W*(?=\d)/i, DNI), cuil = soloDigitos(tras(l, /CUIL/i, /^\d{2}-?\d{8}-?\d(?!\d)/));
  if (!nro && !dni) return null;
  return {
    nro, nroConBarras: barras.includes(impreso), dni, dniConCuil: cuitValido(cuil) && Number(cuil.slice(2, 10)) === Number(dni), nombre: nombreLimpio(tras(l, /^Afiliad\w*/i, /^.+/)),
    fechaEmision: fechaIso(tras(l, /Fecha\s*Receta/i, FECHA)), tipo: /electr[oó]nica/i.test(texto) ? 'electronica' : '', obraSocial: /I?OSFA/.test(texto) ? 'si' : null,
    leyendaTP: /(tratamiento|t\.?t\.?o\.?)\s*prolongado/i.test(texto) ? 'si' : null, ...lugar(tras(l, /^Direcci[oó]n/i, /^.+/)), texto: sinAcentos(texto),
    renglones: l.filter((x) => /^Cantidad\W*\d{1,2}\b/i.test(x.texto)).map((c) => {
      const lineas = arriba(l, c, 4, (s) => /[A-Za-z]{3}/.test(s) && !/^Cantidad/i.test(s)).slice(0, 2).reverse().map((x) => x.texto), producto = lineas.join(' ');
      return { producto, recetados: Number(/\d{1,2}/.exec(c.texto)[0]), unidades: Number(/x\s*(\d+)\b/i.exec(producto)?.[1]) || null };
    }),
  };
}

/** Lo que se reconoce en una foto. `items`: [{ texto, poly }] con las esquinas desde arriba a la izquierda, en sentido horario. */
export function leerPagina(items, codigos) {
  const l = ordenar(items);
  const troqueles = l.map((x) => /^(\d{6})-(\d)$/.exec(x.texto)).filter(Boolean).map((m) => m[1] + m[2]);
  const orden = tras(l, /Orden de Recepci[oó]n(?=\W*\d)/i, /^\d{11}(?!\d)/) || codigos.find((c) => c.tipo === 'orden')?.valor || '';
  return { ticket: leerTicket(l), receta: leerReceta(l, codigos), orden, troqueles, codigos };
}
/** Palabras que aparecen en estos papeles: sirve para saber si la foto está derecha. */
export const pistas = (items) => items.filter((x) => /recet|afil|d\.?n\.?i|orden|total|fecha|troquel|cuit|farmacia/i.test(x.texto)).length;
export const acostada = (items) => items.filter(({ poly: [a, b, , d] }) => Math.hypot(d[0] - a[0], d[1] - a[1]) > Math.hypot(b[0] - a[0], b[1] - a[1])).length > items.length / 2;

/* ---------- cruces ---------- */
const mismo = (a, b) => sinAcentos(a).replace(/[^a-z0-9]/g, '') === sinAcentos(b).replace(/[^a-z0-9]/g, '');
/** Dos fuentes que coinciden verifican el dato; si difieren queda la primera, marcada. */
function cruzar(a, b, yaVerificado = false) {
  if (a && b) return [a, mismo(a, b) ? 'verificado' : 'conflicto'];
  return a || b ? [a || b, yaVerificado ? 'verificado' : 'revisar'] : ['', 'falta'];
}

/** Varias fotos del mismo ticket son una; tickets distintos con el mismo número se suman y quedan para revisar. */
function juntarTickets(ts) {
  if (ts.length < 2) return ts[0];
  const datos = (t) => t.renglones.filter((x) => x.troquel && x.envases && x.pvp).length + (t.cargo != null) + !!t.dni, distintos = [];
  for (const t of ts.toSorted((a, b) => datos(b) - datos(a))) {
    const repetido = distintos.some((d) => (d.comprobante && t.comprobante ? d.comprobante === t.comprobante : t.renglones.every((x) => d.renglones.some((y) => y.troquel === x.troquel))));
    if (!repetido) distintos.push(t);
  }
  if (distintos.length === 1) return distintos[0];
  return { ...distintos[0], varios: true, cuadra: null, renglones: distintos.flatMap((t) => t.renglones), cargo: distintos.some((t) => t.cargo == null) ? null : Math.round(distintos.reduce((s, t) => s + t.cargo, 0) * 100) / 100 };
}
function juntarRecetas(rs) {
  if (rs.length < 2) return rs[0];
  const [r] = rs, distintos = ['dni', 'nombre', 'fechaEmision'].filter((k) => new Set(rs.map((x) => sinAcentos(x[k])).filter(Boolean)).size > 1);
  const renglones = rs.flatMap((x) => x.renglones).filter((x, i, todos) => todos.findIndex((y) => mismo(y.producto, x.producto)) === i);
  return { ...r, ...Object.fromEntries(['dni', 'nombre', 'fechaEmision', 'tipo', 'provincia', 'localidad', 'leyendaTP'].map((k) => [k, rs.find((x) => x[k])?.[k] || r[k]])), distintos, renglones, texto: rs.map((x) => x.texto).join('\n') };
}
const concentracion = (s) => { const m = /(\d+(?:[.,]\d+)?)\s*(mg|mcg|ug|g|ml|ui|%)/i.exec(s); return m ? Number(m[1].replace(',', '.')) + m[2].toLowerCase() : ''; };
/** El renglón de la receta que corresponde a un producto. Si hay más de uno posible, ninguno. */
function recetado(p, libres) {
  if (!p) return null;
  const palabra = sinAcentos(p.marca).split(/[^a-z0-9]/)[0], ifa = sinAcentos(p.ifa), conc = concentracion(p.presentacion), un = Number(/x\s*(\d+)\b/i.exec(p.presentacion)?.[1]) || null;
  let van = libres.filter((y) => { const s = sinAcentos(y.producto), c = concentracion(y.producto); return (s.includes(palabra) || s.includes(ifa)) && (!conc || !c || c === conc); });
  if (van.length > 1) van = van.filter((y) => y.unidades === un);
  return van.length === 1 ? van[0] : null;
}

/** Junta las fotos por número de receta. `equivalencias`: { ean: troquel }. Cada página puede traer `id`, que no cambia aunque se quiten otras fotos. */
export function unir(paginas, vad, equivalencias = {}) {
  const grupos = new Map(), eq = { ...equivalencias }, prod = (t) => (vad ? buscarProducto(vad.filas, vad.planes, t) : null);
  for (const { ticket } of paginas) for (const r of ticket?.renglones || []) if (r.ean && !eq[r.ean] && prod(r.troquel)) eq[r.ean] = prod(r.troquel).troquel;
  paginas.forEach((p, i) => {
    const propia = 'foto ' + (p.id ?? i + 1);
    const claves = [...new Set([p.receta, p.ticket].filter(Boolean).map((d) => d.nro || propia))];
    claves.forEach((k) => {
      const g = grupos.get(k) || { fotos: [], recetas: [], tickets: [], pegados: new Set(), qr: null };
      grupos.set(k, g); g.fotos.push(i + 1);
      if (p.receta && (p.receta.nro || propia) === k) g.recetas.push(p.receta);
      if (p.ticket && (p.ticket.nro || propia) === k) g.tickets.push(p.ticket);
      // Con dos recetas en la misma foto no se sabe de cuál es cada troquel: se cargan a mano.
      if (claves.length > 1) return;
      for (const c of p.codigos) {
        if (c.tipo === 'producto' && eq[c.valor]) g.pegados.add(eq[c.valor]);
        if (c.tipo === 'enlace' && p.receta) g.qr = 'si';
      }
      for (const t of p.troqueles) if (prod(t)) g.pegados.add(prod(t).troquel);
    });
  });
  const recetas = [...grupos].map(([clave, { recetas: rs, tickets, fotos, pegados, qr }]) => {
    const r = juntarRecetas(rs), t = juntarTickets(tickets);
    const campos = {
      nro: cruzar(r?.nro, t?.nro, r?.nroConBarras), dni: cruzar(r?.dni, t?.dni, r?.dniConCuil), nombre: cruzar(r?.nombre, t?.nombre),
      fechaEmision: cruzar(r?.fechaEmision, t?.fechaEmision), fechaDispensa: cruzar(t?.fechaDispensa, ''), plan: cruzar(t?.plan, ''),
      ticketACargoOS: t?.cargo == null ? ['', 'falta'] : [t.cargo, 'revisar'],
    };
    for (const k of r?.distintos || []) campos[k][1] = 'conflicto';
    if (t?.varios && t.cargo != null) campos.ticketACargoOS[1] = 'conflicto';
    const usadas = new Set(), ids = new Map();
    const renglones = (t?.renglones || r?.renglones || []).map((x) => {
      const p = prod(x.troquel), palabra = p && sinAcentos(p.marca).split(/[^a-z0-9]/)[0];
      const de = t ? recetado(p, (r?.renglones || []).filter((y) => !usadas.has(y))) : null;
      if (de) usadas.add(de);
      // Identifica el renglón por lo leído, no por el lugar: las correcciones no saltan a otro producto.
      const base = x.troquel || x.producto || 'sin leer', n = (ids.get(base) || 0) + 1;
      ids.set(base, n);
      const cierra = t?.cuadra && p && sinAcentos(x.producto).includes(palabra);
      return { id: n > 1 ? `${base} (${n})` : base, ean: x.ean || '', producto: p ? `${p.marca} ${p.presentacion} (${p.ifa})` : x.producto, troquel: p?.troquel || x.troquel || '', envases: x.envases ?? null, recetados: de?.recetados ?? x.recetados ?? null,
        unidadesRecetadas: de?.unidades ?? x.unidades ?? null, pvp: x.pvp ?? null, estado: cierra ? 'verificado' : 'revisar' };
    });
    // El importe a cargo se verifica contra la cuenta: total del ticket por el porcentaje del plan ambulatorio.
    if (t?.cuadra && t.cargo != null && campos.plan[0] === 'Ambulatorio' && Math.abs(t.total * 0.4 - t.cargo) < 0.05) campos.ticketACargoOS[1] = 'verificado';
    const generico = r && renglones.length && renglones.every((x) => { const p = prod(x.troquel); return p && r.texto.includes(sinAcentos(p.ifa)); }) ? 'si' : null;
    const envases = renglones.reduce((s, x) => s + (Number(x.envases) || 0), 0);
    return { clave, fotos, hayReceta: !!r, hayTicket: !!t, ...Object.fromEntries(Object.entries(campos).map(([k, [v]]) => [k, v])), estados: Object.fromEntries(Object.entries(campos).map(([k, [, e]]) => [k, e])),
      ticketDni: t?.dni || '', tipo: r?.tipo || '', qr, codigoBarras: r?.nroConBarras ? 'si' : null, provincia: r?.provincia || t?.farmacia.provincia || '', localidad: r?.localidad || t?.farmacia.localidad || '',
      leyendaTP: r?.leyendaTP || null, completa: false, requisitos: { obraSocial: r?.obraSocial || null, generico, comprobante: t ? 'si' : null }, troquelesPegados: [...pegados], renglones,
      avisos: [t?.varios && 'Hay más de un ticket con este número de receta: se sumaron, revisá que correspondan.', r?.distintos?.length && 'Hay fotos de la receta con datos distintos.',
        r && envases > pegados.size && `Se reconocieron ${pegados.size} troquel(es) para ${envases} envases: contalos en el papel.`, t?.cuadra === false && 'Los renglones no suman el total del ticket.', r && t && usadas.size < r.renglones.length && 'Hay medicamentos de la receta que no se encontraron en el ticket.', !r && 'No hay una foto legible de la receta.', !t && 'No hay una foto legible del ticket.'].filter(Boolean) };
  });
  const farmacias = paginas.map((p) => p.ticket?.farmacia).filter((f) => f?.cuit), ordenes = [...new Set(paginas.map((p) => p.orden).filter(Boolean))];
  return { recetas, farmacia: farmacias[0] || null, variasFarmacias: new Set(farmacias.map((f) => f.cuit)).size > 1, caratula: ordenes.length === 1 ? ordenes[0] : '', variasOrdenes: ordenes.length > 1 };
}

const nulo = (v) => (v === '' || v == null ? null : v), numero = (v) => (nulo(v) == null || !Number.isFinite(Number(v)) ? null : Number(v));
/** La aplicación debita si hay menos troqueles que envases. En una foto dos iguales se cuentan como uno, así que esa cuenta no puede
    decidir: se completa con vacíos y el débito sale solo si la persona marca «No» en Troqueles. */
const troqueles = (r) => [...r.troquelesPegados, ...Array(Math.max(0, r.renglones.reduce((s, x) => s + (Number(x.envases) || 0), 0) - r.troquelesPegados.length)).fill('')];
/** El JSON que la aplicación espera de la lectura. */
export const aPedido = ({ recetas, farmacia, caratula }) => ({
  farmacia: farmacia ? { cuit: nulo(farmacia.cuit), nombre: nulo(farmacia.nombre), direccion: nulo(farmacia.direccion), localidad: nulo(farmacia.localidad) } : {},
  caratula: nulo(caratula), lote: null, recetasDelLote: null,
  recetas: recetas.map((r) => ({
    nro: nulo(r.nro), hayReceta: r.hayReceta, completa: r.completa === true, qr: nulo(r.qr), codigoBarras: nulo(r.codigoBarras), troquelesPegados: troqueles(r), ticketACargoOS: numero(r.ticketACargoOS),
    ticketDni: nulo(r.ticketDni), tipo: nulo(r.tipo), plan: nulo(r.plan), fechaEmision: nulo(r.fechaEmision), fechaDispensa: nulo(r.fechaDispensa), nombre: nulo(r.nombre), dni: nulo(r.dni), provincia: nulo(r.provincia), localidad: nulo(r.localidad),
    leyendaTP: nulo(r.leyendaTP), requisitos: Object.fromEntries(Object.entries(r.requisitos).map(([k, v]) => [k, nulo(v)])), observaciones: [],
    renglones: r.renglones.map((x) => ({ troquel: nulo(x.troquel), producto: x.producto, recetados: numero(x.recetados), unidadesRecetadas: numero(x.unidadesRecetadas), envases: numero(x.envases), pvp: numero(x.pvp), tamano: null, atbInyectable: false, monodosis: null })),
  })),
});
