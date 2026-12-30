/**
 * Derivacion (puro, sin disco ni git): de las fuentes ya leidas a los valores
 * de las listas cerradas de la ESPECIFICACION §4.3.
 */
import {
  ROLES, TRABAJANDO_MS, ACTIVO_MS, PRODUCTOS_VIGIA, CARPETA_PRODUCTO, DESARROLLO_DE_PRODUCTO,
  TOPE_COMMITS_HOY, TOPE_GRUPO_COMMIT, VENTANA_EVENTOS_MS, SYNC_ATENCION_MS, MAXIMO_EVENTOS_FOTO, PRODUCTO_DE_ROL, NOMBRE_ROL,
} from './constantes.mjs';
import { INTEGRACIONES } from './integraciones.mjs';
import { congelar } from './resultado.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';
import { enmascararTexto } from './direcciones.mjs';

/** Texto libre de un evento: enmascarado y luego con tope (la mascara va antes, para no dejar un fragmento de id). */
const limitar = (texto, max) => cortar(enmascararTexto(texto), max);

const TOPE_HERRAMIENTA = 80;
const TOPE_NOMBRE = 80;

/**
 * Estado de un rol con sesion, solo por su ultima actividad.
 * @param {number|null|undefined} ultimoMs
 * @param {number} ahoraMs
 * @returns {'TRABAJANDO'|'ACTIVO'|'EN_PAUSA'}
 */
export function estadoRol(ultimoMs, ahoraMs) {
  if (typeof ultimoMs !== 'number' || !Number.isFinite(ultimoMs)) return 'EN_PAUSA';
  const edad = Math.max(0, ahoraMs - ultimoMs);
  if (edad < TRABAJANDO_MS) return 'TRABAJANDO';
  return edad <= ACTIVO_MS ? 'ACTIVO' : 'EN_PAUSA';
}

/**
 * @param {string} rol
 * @param {Record<string, number>} actividad
 * @param {Set<string>} remitentes roles con un item abierto enviado por ellos
 * @param {number} ahoraMs
 * @returns {string}
 */
function estadoDe(rol, actividad, remitentes, ahoraMs) {
  // El CEO IDC es una sesion de Claude Code (FORMA v0.28 §9c(a)): sin actividad suya no hay dato y la BANDEJA no lo infiere.
  if (rol === 'ceo_idc' && actividad[rol] === undefined) return 'SIN_DATO';
  const base = estadoRol(actividad[rol], ahoraMs);
  return base !== 'TRABAJANDO' && remitentes.has(rol) ? 'ESPERANDO' : base;
}

/**
 * Estado de los 8 roles, en el orden de la lista cerrada.
 * @param {{
 *   actividad?: Record<string, number>,
 *   abiertos?: ReadonlyArray<{de: string|null}>,
 *   ahoraMs: number
 * }} entrada
 * @returns {Readonly<Record<string, string>>}
 */
export function estadosRoles({ actividad = {}, abiertos = [], ahoraMs }) {
  const remitentes = new Set(abiertos.map((i) => i.de).filter((de) => de !== null));
  const estados = {};
  for (const rol of ROLES) estados[rol] = estadoDe(rol, actividad, remitentes, ahoraMs);
  return congelar(estados);
}

/** Un producto "responde" con 0 o 1 revisiones seguidas sin respuesta. */
const RESPONDE_HASTA = 1;
/** Con 2 o mas revisiones seguidas sin respuesta hay caida (el umbral del vigia). */
const CAIDA_DESDE = 2;

/**
 * Estado de Produccion a partir del numero de cada producto.
 * @param {Record<string, number>} vigia
 * @returns {Readonly<{estado: 'SANO'|'DEGRADADO'|'CAIDO', arriba: number, total: number}>}
 */
export function produccion(vigia) {
  const total = PRODUCTOS_VIGIA.length;
  const arriba = PRODUCTOS_VIGIA.filter((p) => vigia[p] <= RESPONDE_HASTA).length;
  const estado = arriba === total ? 'SANO' : arriba === 0 ? 'CAIDO' : 'DEGRADADO';
  return congelar({ estado, arriba, total });
}

/**
 * @param {'CAIDA'|'RECUPERA'} tipo
 * @param {string} producto
 * @param {number} ms
 */
function eventoVigia(tipo, producto, ms) {
  return { tipo, ms, de: null, para: 'produccion', repo: null, producto, cantidad: null };
}

/**
 * CAIDA cuando el numero llega a 2 o mas; RECUPERA cuando vuelve a 0 despues de
 * haber estado caido. Un 1 no recupera ni cae.
 * @param {{caidoPrevio: Record<string, boolean>, vigia: Record<string, number>, ahoraMs: number}} datos
 * @returns {Readonly<{caido: Record<string, boolean>, eventos: object[]}>}
 */
export function transicionesVigia({ caidoPrevio, vigia, ahoraMs }) {
  const caido = {};
  const eventos = [];
  for (const producto of PRODUCTOS_VIGIA) {
    const n = vigia[producto];
    const estaba = caidoPrevio[producto] === true;
    if (!estaba && n >= CAIDA_DESDE) eventos.push(eventoVigia('CAIDA', producto, ahoraMs));
    if (estaba && n === 0) eventos.push(eventoVigia('RECUPERA', producto, ahoraMs));
    caido[producto] = estaba ? n !== 0 : n >= CAIDA_DESDE;
  }
  return congelar({ caido, eventos });
}

/**
 * Desborde: se publica el tope, sin partir el evento (ESPECIFICACION §4.3).
 * @param {number} n
 * @param {number} tope
 * @returns {number}
 */
export function saturar(n, tope) {
  return Math.min(n, tope);
}

/**
 * @param {unknown} carpeta la carpeta de un commit de `productos`: la primera de las carpetas de proyecto que toca (`carpetas` trae todas; la foto cuenta el commit una vez, por esta)
 * @returns {string|null} producto, o `null` si no es la carpeta de un producto
 */
export function productoDeCarpeta(carpeta) {
  return typeof carpeta === 'string' && Object.hasOwn(CARPETA_PRODUCTO, carpeta) ? CARPETA_PRODUCTO[carpeta] : null;
}

/**
 * Texto de un grupo de commits: el asunto del mas nuevo y, si son varios, todos los asuntos (uno por linea).
 * @param {Array<{ms: number, asunto: string}>} asuntos
 * @param {number} n commits del grupo
 * @returns {{texto: string|null, detalle: string|null}}
 */
function textoDeGrupo(asuntos, n) {
  const lista = [...asuntos].sort((a, b) => b.ms - a.ms).map((a) => a.asunto);
  if (lista.length === 0) return { texto: null, detalle: null };
  return { texto: limitar(lista[0], TOPE_TITULO), detalle: n > 1 ? limitar(lista.join('\n'), TOPE_TEXTO) : null };
}

/**
 * @param {Array<{repo: string, producto: string|null, ms: number, n: number, asuntos: Array<{ms: number, asunto: string}>}>} grupos
 * @returns {object[]}
 */
function aEventos(grupos) {
  return grupos.map(({ repo, producto, ms, n, asuntos }) => ({
    tipo: 'COMMIT',
    ms,
    de: producto === null ? null : DESARROLLO_DE_PRODUCTO[producto],
    para: 'github',
    repo,
    producto,
    cantidad: saturar(n, TOPE_GRUPO_COMMIT),
    ...textoDeGrupo(asuntos, n),
  }));
}

/**
 * COMMIT por repo y producto con los commits nuevos: los que el lector marca
 * `nuevo` (los de `punta..rama`) o, si no vienen marcados, los posteriores al corte.
 * Un auto-sync de ODIN cuenta como ODIN_SYNC, no como COMMIT. Sin corte (primera
 * corrida) el corte es ahora menos la ventana de eventos.
 * @param {{commits?: ReadonlyArray<object>, corteMs: number|null, ahoraMs: number}} datos
 * @returns {ReadonlyArray<object>} del mas nuevo al mas viejo
 */
export function eventosCommit({ commits = [], corteMs, ahoraMs }) {
  const corte = corteMs === null ? ahoraMs - VENTANA_EVENTOS_MS : corteMs;
  const grupos = new Map();
  for (const commit of commits) {
    const esNuevo = commit.nuevo ?? commit.ms > corte;
    if (commit.autoSync || !esNuevo || commit.ms > ahoraMs) continue;
    const producto = productoDeCarpeta(commit.carpeta);
    const clave = `${commit.repo}|${producto}`;
    const previo = grupos.get(clave);
    const asunto = typeof commit.asunto === 'string' && commit.asunto !== '' ? [{ ms: commit.ms, asunto: commit.asunto }] : [];
    grupos.set(clave, {
      repo: commit.repo, producto, n: (previo?.n ?? 0) + 1, ms: Math.max(previo?.ms ?? 0, commit.ms),
      asuntos: [...(previo?.asuntos ?? []), ...asunto],
    });
  }
  const ordenados = [...grupos.values()].sort((a, b) => b.ms - a.ms || (a.repo < b.repo ? -1 : Number(a.repo > b.repo)));
  return congelar(aEventos(ordenados));
}

/**
 * Commits de los tres repos desde las 00:00 de Bogota (incluye los auto-sync).
 * @param {{commits?: ReadonlyArray<{ms: number}>, inicioDiaMs: number}} datos
 * @returns {number} a lo sumo 999
 */
export function commitsHoy({ commits = [], inicioDiaMs }) {
  return saturar(commits.filter((c) => c.ms >= inicioDiaMs).length, TOPE_COMMITS_HOY);
}

/**
 * FALLA si Produccion esta CAIDO; ATENCION si esta DEGRADADO o si ODIN tiene
 * commits sin subir y el mas viejo (por la hora del commit) tiene mas de lo
 * permitido; si no, NOMINAL. La hora del ultimo push y los archivos sin commit no
 * cuentan (ESPECIFICACION v0.16 §4.3). Un commit de hora futura tiene edad
 * negativa, asi que no es ATENCION.
 * @param {{
 *   produccion: {estado: string}, masViejoSinSubirMs: number|null, ahoraMs: number
 * }} datos
 * @returns {'NOMINAL'|'ATENCION'|'FALLA'}
 */
export function estadoGeneral({ produccion: prod, masViejoSinSubirMs, ahoraMs }) {
  if (prod.estado === 'CAIDO') return 'FALLA';
  const atrasado = masViejoSinSubirMs !== null && ahoraMs - masViejoSinSubirMs > SYNC_ATENCION_MS;
  return prod.estado === 'DEGRADADO' || atrasado ? 'ATENCION' : 'NOMINAL';
}

/**
 * @param {object} e evento con `ms` y sin los campos opcionales
 * @returns {object} evento completo (todas las claves)
 */
function completo(e) {
  return {
    tipo: e.tipo, ms: e.ms, de: e.de ?? null, para: e.para ?? null,
    repo: e.repo ?? null, producto: e.producto ?? null, cantidad: e.cantidad ?? null,
    texto: e.texto ?? null, detalle: e.detalle ?? null,
    herramienta: e.herramienta ?? null, objetivo: e.objetivo ?? null, para_nombre: e.para_nombre ?? null,
  };
}

/**
 * Une los eventos de la BANDEJA, los auto-sync de ODIN, los del estado
 * (COMMIT, CAIDA, RECUPERA) y los de sesion (SESION_MSG, SESION): ultimas 24 h,
 * del mas nuevo al mas viejo (con la misma hora, en ese orden de fuentes), a lo sumo 200 (`MAXIMO_EVENTOS_FOTO`).
 * @param {{bandeja?: object[], syncs?: number[], estado?: object[], sesiones?: object[], ahoraMs: number}} datos
 * @returns {ReadonlyArray<object>}
 */
export function mezclarEventos({ bandeja = [], syncs = [], estado = [], sesiones = [], ahoraMs }) {
  const desde = ahoraMs - VENTANA_EVENTOS_MS;
  const sync = syncs.map((ms) => ({ tipo: 'ODIN_SYNC', ms, de: 'bandeja', para: 'github' }));
  const todos = [...bandeja, ...sync, ...estado, ...sesiones].map(completo);
  return congelar(
    todos
      .filter((e) => e.ms >= desde && e.ms <= ahoraMs)
      .sort((a, b) => b.ms - a.ms)
      .slice(0, MAXIMO_EVENTOS_FOTO),
  );
}

const sinTexto = (t) => typeof t !== 'string' || t.trim() === '';

/**
 * @param {string} rol
 * @param {{ms: number, texto: string}} accion lo ultimo que hizo el rol
 * @returns {object} SESION
 */
const eventoAccion = (rol, accion) => ({
  tipo: 'SESION', ms: accion.ms, de: rol, para: null, repo: null, producto: null, cantidad: null,
  texto: limitar(accion.texto, TOPE_TITULO), detalle: null,
});

/** `para_nombre` de un mensaje cuyo destinatario no se pudo nombrar: el esquema lo exige en SESION_MSG. */
const DESTINO_SIN_NOMBRE = 'Sin identificar';

/** Nombre visible del destino: el canonico del rol si `para` lo es; si no, el que llego o `Sin identificar`. */
function nombreDestino(m) {
  if (ROLES.includes(m.para)) return NOMBRE_ROL[m.para];
  return sinTexto(m.para_nombre) ? DESTINO_SIN_NOMBRE : cortar(m.para_nombre, TOPE_NOMBRE);
}

/**
 * SESION_MSG: `para` es un rol o `null` y `para_nombre` el nombre visible tal como llego (o `Sin identificar`).
 * Privacidad: sin texto ni detalle, aunque el mensaje de entrada los traiga: solo la flecha, la hora y el tipo.
 */
function eventoMensaje(m) {
  if (m === null || typeof m !== 'object' || !Number.isFinite(m.ms)) return null;
  return {
    tipo: 'SESION_MSG', ms: m.ms, de: ROLES.includes(m.de) ? m.de : null, para: ROLES.includes(m.para) ? m.para : null,
    para_nombre: nombreDestino(m),
    repo: null, producto: null, cantidad: null, texto: null, detalle: null,
  };
}

/** INTEGRACION: `de` es un rol, `para` el nodo de la integracion; sin rol no hay evento. */
function eventoLlamada(l) {
  if (!ROLES.includes(l?.de) || !INTEGRACIONES.includes(l.para) || sinTexto(l.herramienta)) return null;
  return {
    tipo: 'INTEGRACION', ms: l.ms, de: l.de, para: l.para, repo: null, producto: PRODUCTO_DE_ROL[l.de] ?? null, cantidad: null,
    herramienta: cortar(l.herramienta, TOPE_HERRAMIENTA), objetivo: sinTexto(l.objetivo) ? null : limitar(l.objetivo, TOPE_TITULO),
    texto: null, detalle: sinTexto(l.detalle) ? null : limitar(l.detalle, TOPE_TEXTO),
  };
}

/**
 * Eventos de sesion: un SESION_MSG por mensaje entre sesiones, un SESION por rol con ultima accion y un
 * INTEGRACION por llamada a una integracion hecha por un rol.
 * @param {{mensajes?: ReadonlyArray<object>, acciones?: Record<string, {ms: number, texto: string}|null>, llamadas?: ReadonlyArray<object>}} datos
 * @returns {ReadonlyArray<object>} del mas nuevo al mas viejo
 */
export function eventosSesion({ mensajes = [], acciones = {}, llamadas = [] }) {
  const delMensaje = mensajes.map(eventoMensaje).filter((e) => e !== null);
  const delRol = ROLES.filter((rol) => !sinTexto(acciones[rol]?.texto)).map((rol) => eventoAccion(rol, acciones[rol]));
  const deLlamada = llamadas.map(eventoLlamada).filter((e) => e !== null);
  return congelar([...delMensaje, ...delRol, ...deLlamada].sort((a, b) => b.ms - a.ms));
}
