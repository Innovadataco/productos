// @ts-check
/**
 * Pintado del Mapa vivo: cabecera, franja del CEO IDC, recorrido por proyecto, tablero por área y pulso.
 * Cada texto va por `textContent`. Los elementos se reutilizan por id de proyecto: un cambio de etapa o de estado
 * cambia la CLASE de columna de la misma píldora y el movimiento lo hace el CSS (nada de estilos desde el código).
 */
import { elemento, poner } from './dom.mjs';
import { ESTADO_ROL, tablaCongelada } from './textos.mjs';
import { ETAPAS, ESTADOS_PROYECTO, aBogota, alturaPulso, faseConEtapa, faseSinEtapa, filasRecorrido, haceTexto, nodoEtapa, orbitas, sinClasificar } from './monitor-modelo.mjs';
import { nuevo, escribir, atributoMv, grupo, marcar, limpiar, ordenarHijos, pintarLineasExtra, CLASE_ESTADO } from './monitor-dom.mjs';
import { ETAPA_VIGENTE_MIN } from '../esquema/monitor-esquema.mjs';
import { pintarBandas } from './monitor-bandas.mjs';

/** Cuánto dura el resaltado de un cambio (1,2 s, igual que `mv-flash` en la CSS). */
export const DESTELLO_MS = 6 * 200;
const MAX_AVISOS = 3;
const RAYA = '—';
const SEPARADOR = ' · ';
const TEXTO_SIN_DATO = 'SIN DATO';
const TEXTO_ESTADO = tablaCongelada(ESTADOS_PROYECTO.map((e) => /** @type {const} */ ([e.valor, e.texto])));
const TEXTO_ETAPA = tablaCongelada(ETAPAS.map((e) => /** @type {const} */ ([e.valor, e.texto])));
const TEXTO_ORIGEN = tablaCongelada([['dato', ''], ['inferido', ' · inferido'], ['sin_dato', '']]);

/** @type {WeakMap<object, Map<string, any>>} */
const FILAS = new WeakMap();

/** @param {unknown} n @returns {string} */
const cifra = (n) => (typeof n === 'number' ? String(n) : RAYA);

/** DECIDE sin dato (el recolector no tiene la marca) se dice con todas sus letras, no con la raya. @param {unknown} n @returns {string} */
const cifraDecide = (n) => (typeof n === 'number' ? String(n) : TEXTO_SIN_DATO);

/** @param {any} doc @param {any} p */
function crearFila(doc, p) {
  const li = nuevo(doc, 'li', ['mv-fila']);
  const ficha = nuevo(doc, 'button', ['mv-ficha'], { type: 'button', 'data-id': p.id });
  const cod = nuevo(doc, 'span', ['mv-cod']);
  const nombre = nuevo(doc, 'span', ['mv-nombre']);
  ficha.appendChild(cod);
  ficha.appendChild(nombre);
  const chip = nuevo(doc, 'span', ['mv-chip']);
  const via = nuevo(doc, 'div', ['mv-via']);
  const linea = nuevo(doc, 'span', ['mv-linea']);
  const relleno = nuevo(doc, 'span', ['mv-relleno']);
  const sd = nuevo(doc, 'span', ['mv-sd', 'oculto']);
  for (const x of [linea, relleno, sd]) via.appendChild(x);
  const dl = nuevo(doc, 'dl', ['mv-ahora']);
  const dEtapa = nuevo(doc, 'dd');
  const dAhora = nuevo(doc, 'dd');
  for (const [k, dd] of /** @type {const} */ ([['Etapa', dEtapa], ['Ahora', dAhora]])) {
    const par = nuevo(doc, 'div');
    par.appendChild(nuevo(doc, 'dt', [], {}, k));
    par.appendChild(dd);
    dl.appendChild(par);
  }
  for (const x of [ficha, chip, via, dl]) li.appendChild(x);
  return { li, ficha, cod, nombre, chip, via, relleno, sd, dl, dEtapa, dAhora, extra: {}, pil: null, pilTxt: null };
}

/** La píldora de la etapa: texto del código y puntos que orbitan. @param {any} doc @param {any} f @param {any} p @param {{clase: string, columna: number}} nodo */
function actualizarPil(doc, f, p, nodo) {
  if (f.pil === null) {
    f.pil = nuevo(doc, 'span', ['mv-pil'], { 'aria-hidden': 'true' });
    f.pilTxt = nuevo(doc, 'span', ['mv-pt']);
    f.pil.appendChild(f.pilTxt);
    f.via.appendChild(f.pil);
  }
  escribir(f.pilTxt, p.codigo || p.id || RAYA);
  grupo(f.pil, 'mv-col-', `mv-col-${nodo.columna}`);
  marcar(f.pil, 'mv-dato', nodo.clase === 'dato');
  marcar(f.pil, 'mv-inferido', nodo.clase === 'inferido');
  marcar(f.pil, 'mv-viva', p.agentes > 0);
  marcar(f.pil, 'mv-vieja', etapaVieja(p));
  sincronizarOrbitas(doc, f.pil, orbitas(p.agentes));
}

/** @param {any} doc @param {any} pil @param {number} n */
function sincronizarOrbitas(doc, pil, n) {
  const puntos = [...pil.children].filter((/** @type {any} */ c) => c.classList.contains('mv-orb'));
  while (puntos.length > n) pil.removeChild(/** @type {any} */ (puntos.pop()));
  while (puntos.length < n) { const o = nuevo(doc, 'span', ['mv-orb', `mv-orb-${puntos.length}`], { 'aria-hidden': 'true' }); pil.appendChild(o); puntos.push(o); }
}

/** Cuánto hace de la señal de la etapa («hace 3 min»), o '' si el contrato no la trae. @param {any} p @returns {string} */
const textoHace = (p) => (p.etapa.haceMin === null ? '' : ` · ${haceTexto(p.etapa.haceMin)}`);

/** La señal de la etapa pasó de la hora: se atenúa (el texto ya dice cuánto hace, el color no es la única pista). @param {any} p @returns {boolean} */
const etapaVieja = (p) => p.etapa.haceMin !== null && p.etapa.haceMin > ETAPA_VIGENTE_MIN;

/** @param {any} p @param {{clase: string, columna: number, ficha: boolean}} nodo @returns {string} */
function textoEtapa(p, nodo) {
  if (!nodo.ficha) return faseSinEtapa(p) ?? TEXTO_SIN_DATO; // la fase va en lugar de «SIN DATO»; no es una etapa del riel (sin ficha)
  return `${(TEXTO_ETAPA.get(p.etapa.valor) ?? RAYA).toUpperCase()}${TEXTO_ORIGEN.get(nodo.clase) ?? ''}${textoHace(p)}`;
}

/** @param {any} p @returns {string} */
function textoAhora(p) {
  const a = p.ahora;
  if (a === null) return RAYA;
  if (a.origen === 'sin_dato') return 'SIN DATO';
  return `${a.rol || RAYA} · ${a.herramienta || RAYA} · ${a.objetivo || RAYA}${TEXTO_ORIGEN.get(a.origen) ?? ''}`;
}

/** @param {any} doc @param {any} f @param {any} p */
function actualizarFila(doc, f, p) {
  const nodo = nodoEtapa(p);
  marcar(f.li, 'mv-tenue', nodo.tenue);
  escribir(f.cod, p.codigo || p.id || RAYA);
  escribir(f.nombre, p.titulo || RAYA);
  atributoMv(f.ficha, 'aria-label', `${p.codigo || p.id} ${p.titulo || RAYA}: abrir el detalle`);
  escribir(f.chip, TEXTO_ESTADO.get(p.estado) ?? 'SIN DATO');
  grupo(f.chip, 'mv-e-', CLASE_ESTADO[/** @type {keyof typeof CLASE_ESTADO} */ (p.estado)] ?? null);
  grupo(f.relleno, 'mv-lleno-', nodo.ficha ? `mv-lleno-${nodo.columna}` : null);
  if (nodo.ficha) actualizarPil(doc, f, p, nodo);
  else if (f.pil !== null) { f.pil.remove(); f.pil = null; f.pilTxt = null; }
  const conFase = !nodo.ficha && faseSinEtapa(p) !== null;
  escribir(f.sd, conFase ? '' : TEXTO_SIN_DATO); // con fase, la etiqueta del riel no dice «SIN DATO»
  marcar(f.sd, 'oculto', nodo.ficha || nodo.tenue || conFase);
  escribir(f.dEtapa, textoEtapa(p, nodo));
  marcar(f.dEtapa, 'mv-vieja', nodo.ficha && etapaVieja(p));
  escribir(f.dAhora, nodo.tenue ? RAYA : textoAhora(p));
  pintarLineasExtra(doc, f.dl, f.extra, { fase: faseConEtapa(p), dueno: p.dueno, siguiente: p.siguiente }); // la fase como línea solo con etapa con dato (sin etapa ya sustituye a «SIN DATO»)
}

/** @param {any} doc @param {any} m @param {string | null} filtro */
function pintarFilas(doc, m, filtro) {
  const lista = elemento(doc, 'mv-filas');
  let filas = FILAS.get(doc);
  if (filas === undefined) { filas = new Map(); FILAS.set(doc, filas); }
  const visibles = filasRecorrido(m.proyectos, filtro);
  const ids = new Set(visibles.map((p) => p.id));
  for (const [id, f] of [...filas]) if (!ids.has(id)) { f.li.remove(); filas.delete(id); }
  for (const p of visibles) {
    let f = filas.get(p.id);
    if (f === undefined) { f = crearFila(doc, p); filas.set(p.id, f); lista.appendChild(f.li); }
    actualizarFila(doc, f, p);
  }
  // El orden de la lista lo pone la página (estado, luego código): un cambio de estado MUEVE la fila (el mismo nodo). Mover un nodo con el foco se lo quita en el
  // navegador: si la ficha enfocada se movió y lo perdió, se le devuelve (sin desplazar la lista). Una ficha de otra parte del documento no se toca.
  const enfocado = doc.activeElement ?? null;
  const fichaEnfocada = enfocado !== null && [...filas.values()].some((f) => f.ficha === enfocado);
  const movidos = ordenarHijos(lista, visibles.map((p) => filas.get(p.id).li));
  if (fichaEnfocada && movidos.length > 0 && doc.activeElement !== enfocado && enfocado.isConnected) enfocado.focus({ preventScroll: true });
  return filas;
}

/**
 * Pie de la página: dice si los datos corren o están en pausa; la hora de la lectura va en Bogotá.
 * @param {any} doc @param {any} m @param {boolean} pausada
 */
export function pintarPie(doc, m, pausada) {
  const hora = aBogota(m.generado)?.hora ?? RAYA;
  const agentes = m.contadores.agentes === null ? '' : ` · ${m.contadores.agentes} agentes`;
  const estado = pausada ? `en pausa · última lectura ${hora}` : `se actualiza cada 5 s · datos de las ${hora}`;
  escribir(elemento(doc, 'mv-pie'), `Solo lectura · ${estado}${agentes} · Cerebro IDC [009]`);
}

/** @param {any} doc @param {any} m @param {boolean} pausada */
function pintarCabecera(doc, m, pausada) {
  escribir(elemento(doc, 'mv-c-trabajando'), cifra(m.contadores.trabajando));
  escribir(elemento(doc, 'mv-c-trabajando-roles'), (m.contadores.trabajandoRoles ?? []).join(SEPARADOR));
  escribir(elemento(doc, 'mv-c-revision'), cifra(m.contadores.enRevision));
  escribir(elemento(doc, 'mv-c-decide'), cifraDecide(m.contadores.decideDireccion));
  pintarPie(doc, m, pausada);
}

/** Lo de área o estado desconocido no desaparece: se cuenta en su línea. @param {any} doc @param {any} m @param {string | null} filtro */
function pintarSinClasificar(doc, m, filtro) {
  const lista = sinClasificar(m.proyectos, filtro);
  const el = elemento(doc, 'mv-sinclas');
  marcar(el, 'oculto', lista.length === 0);
  if (lista.length === 0) return;
  const nombres = lista.slice(0, MAX_AVISOS).map((/** @type {any} */ p) => p.titulo || p.codigo || p.id);
  const resto = lista.length - nombres.length;
  escribir(el, `SIN CLASIFICAR · ${lista.length} · ${[...nombres, ...(resto > 0 ? [`y ${resto} más`] : [])].join(', ')}`);
}

/** @param {any} doc @param {any} m */
function pintarCeo(doc, m) {
  const c = m.ceo;
  const celda = ESTADO_ROL.get(c.estado) ?? ESTADO_ROL.get('SIN_DATO');
  const sufijo = c.estado !== 'SIN_DATO' && c.origen === 'inferido' ? ' · inferido' : '';
  poner(elemento(doc, 'mv-ceo-estado'), `${celda?.texto}${sufijo}`, celda?.color ?? null);
  const conDato = c.estado !== 'SIN_DATO';
  escribir(elemento(doc, 'mv-ceo-hace'), conDato ? haceTexto(c.haceMin) : RAYA);
  escribir(elemento(doc, 'mv-ceo-abiertos'), conDato ? cifra(c.abiertos) : RAYA);
}

/** @param {any} doc @param {any} m */
function pintarPulso(doc, m) {
  const cont = elemento(doc, 'mv-pulso');
  const max = Math.max(0, ...m.pulso);
  if (cont.children.length !== m.pulso.length) {
    limpiar(cont);
    for (let i = 0; i < m.pulso.length; i += 1) cont.appendChild(nuevo(doc, 'span', ['mv-barra']));
  }
  m.pulso.forEach((/** @type {number} */ v, /** @type {number} */ i) => grupo(cont.children[i], 'mv-h-', `mv-h-${alturaPulso(v, max)}`));
  const total = m.pulso.reduce((/** @type {number} */ a, /** @type {number} */ b) => a + b, 0);
  atributoMv(cont, 'aria-label', m.pulso.length === 0 ? 'Pulso sin datos' : `Pulso: ${total} eventos en los últimos ${m.pulso.length / 2} minutos`);
}

/** @param {{id: string, tipo: string, a: string | null}} c @param {Map<string, any>} porId @returns {string} */
function textoCambio(c, porId) {
  const p = porId.get(c.id);
  const nombre = p?.codigo || p?.id || c.id;
  const nuevoValor = (c.tipo === 'etapa' ? TEXTO_ETAPA : TEXTO_ESTADO).get(/** @type {string} */ (c.a)) ?? 'SIN DATO';
  return `${nombre} ${nuevoValor}`;
}

/** Aviso moderado para el lector: hasta 3 cambios y el resto resumido. @returns {string} */
function anuncio(cambios, proyectos) {
  if (cambios.length === 0) return '';
  const porId = new Map(proyectos.map((/** @type {any} */ p) => [p.id, p]));
  const dichos = cambios.slice(0, MAX_AVISOS).map((/** @type {any} */ c) => textoCambio(c, porId));
  const resto = cambios.length - dichos.length;
  return (resto > 0 ? [...dichos, `y ${resto} más`] : dichos).join('; ');
}

/**
 * @param {Iterable<any>} elementos @param {string} clase @param {(fn: () => void, ms: number) => (() => void)} programar
 */
function destellar(elementos, clase, programar) {
  const lista = [...elementos].filter((e) => e !== undefined && e !== null);
  for (const e of lista) marcar(e, clase, true);
  if (lista.length > 0) programar(() => { for (const e of lista) marcar(e, clase, false); }, DESTELLO_MS);
}

/**
 * Pinta una lectura completa.
 * @param {any} doc
 * @param {any} m monitor normalizado (`leerMonitor`)
 * @param {{filtro: string | null, pausada?: boolean, cambios: {id: string, tipo: string, de: string | null, a: string | null}[], programar: (fn: () => void, ms: number) => (() => void)}} o
 * @returns {string} aviso moderado para la región viva (vacío si no hubo cambios)
 */
export function pintarMonitor(doc, m, { filtro, cambios, programar, pausada = false }) {
  doc.body.classList.remove('mv-cargando');
  marcar(elemento(doc, 'mv-cargando'), 'oculto', true);
  pintarCabecera(doc, m, pausada);
  pintarSinClasificar(doc, m, filtro);
  pintarCeo(doc, m);
  const filas = pintarFilas(doc, m, filtro);
  const pastillas = pintarBandas(doc, m.proyectos, filtro);
  pintarPulso(doc, m);
  const sufijo = typeof filtro === 'string' && filtro !== '' ? ` · FILTRO ${filtro}` : '';
  escribir(elemento(doc, 'mv-rec-t'), `PROYECTOS · RECORRIDO${sufijo}`);
  escribir(elemento(doc, 'mv-tab-t'), `TABLERO POR ÁREA${sufijo}`);
  const ids = [...new Set(cambios.map((c) => c.id))];
  destellar(ids.map((id) => filas.get(id)?.pil), 'mv-cambio', programar);
  destellar(ids.map((id) => filas.get(id)?.chip), 'mv-destello', programar);
  destellar(ids.map((id) => pastillas.get(id)), 'mv-cambio', programar);
  return anuncio(cambios, m.proyectos);
}

/** Aviso de lectura fallida (o lo quita con null). Con aviso ya no se dice «Cargando…»: se sabe qué pasa. @param {any} doc @param {string | null} texto */
export function pintarAviso(doc, texto) {
  const el = elemento(doc, 'mv-aviso');
  if (texto !== null) { escribir(el, texto); marcar(elemento(doc, 'mv-cargando'), 'oculto', true); }
  marcar(el, 'oculto', texto === null);
  marcar(el, 'mv-error', texto !== null);
}

/** Botón y clase de la pausa del navegador. @param {any} doc @param {boolean} pausada */
export function pintarPausa(doc, pausada) {
  const boton = elemento(doc, 'mv-pausa');
  escribir(boton, pausada ? 'Reanudar' : 'Pausar');
  marcar(doc.body, 'mv-pausada', pausada);
}
