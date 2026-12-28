/**
 * Arma la foto `cerebro-2` con todas las claves en orden fijo (ESPECIFICACION v0.19 §4.2) y la
 * serializa a un solo `Buffer` UTF-8: los mismos bytes se validan y se entregan (la entrega relee y
 * compara su sha256). Los estados salen de las listas cerradas; el texto de las fuentes (titulos y
 * cuerpos de la BANDEJA, asuntos de commit, mensajes entre sesiones, ultima accion de cada rol) va
 * tal cual, solo con tope de largo.
 */
import {
  ROLES, TOPE_BANDEJA_ABIERTOS, MAXIMO_EVENTOS_FOTO, USADA_MS, DIA_MS,
} from './constantes.mjs';
import { estadoGeneral, estadoRol, saturar } from './derivar.mjs';
import { INTEGRACIONES } from './integraciones.mjs';
import { TAREAS } from './tareas.mjs';
import { generada, horaBogota } from './tiempo.mjs';
import { congelar, ok, falla } from './resultado.mjs';
import { cortar, TOPE_TITULO, TOPE_TEXTO } from './texto.mjs';
import { enmascararTexto } from './direcciones.mjs';
import { TAMANO_MAX_BYTES } from '../sitio/esquema/esquema.mjs';

const ESQUEMA = 'cerebro-2';
const TOPE_FECHA = 40;
const TOPE_NOMBRE = 80;
const TOPE_HERRAMIENTA = 80;

/** Texto o null: un texto vacio o que no es texto sale como null. */
const textoONulo = (texto, max) => {
  const t = cortar(texto, max);
  return t === '' ? null : t;
};

/** Como `textoONulo`, con las mascaras antes del tope (el texto y el detalle de los eventos). */
const libreONulo = (texto, max) => textoONulo(enmascararTexto(texto), max);

/**
 * @param {object} e evento interno (con `ms`)
 * @returns {object} evento de la foto (con `hora`)
 */
function eventoDeFoto(e) {
  // Privacidad: un mensaje entre sesiones jamas lleva texto a la foto, venga lo que venga del evento interno.
  const sinContenido = e.tipo === 'SESION_MSG';
  return {
    hora: horaBogota(e.ms), tipo: e.tipo, de: e.de, para: e.para,
    repo: e.repo, producto: e.producto, cantidad: e.cantidad,
    texto: sinContenido ? null : libreONulo(e.texto, TOPE_TITULO), detalle: sinContenido ? null : libreONulo(e.detalle, TOPE_TEXTO),
    herramienta: textoONulo(e.herramienta, TOPE_HERRAMIENTA), objetivo: textoONulo(e.objetivo, TOPE_TITULO),
    para_nombre: textoONulo(e.para_nombre, TOPE_NOMBRE),
  };
}

/** `ultima_hora` y `ultima_texto` de una ultima accion o llamada, o los dos en `null`. */
function ultima(accion) {
  const texto = accion === undefined || accion === null ? null : libreONulo(accion.texto, TOPE_TITULO);
  return { ultima_hora: texto === null ? null : horaBogota(accion.ms), ultima_texto: texto };
}

/**
 * El estado de una tarea programada (monitor-5): su ciclo es el dia, no los 60 minutos de las sesiones. Sin corrida, o con la
 * ultima de mas de `DIA_MS`: `SIN_DATO`. Con una de menos de un dia: el estado de actividad de `estadoRol` (TRABAJANDO si corrio hace
 * menos de 2 min, ACTIVO) y, como `estadoRol` diria EN_PAUSA pasada la hora, `ACTIVO`: una tarea que corrio a su hora nunca queda en pausa.
 */
function estadoDeTarea(tarea, ahoraMs) {
  if (tarea === undefined || ahoraMs - tarea.ms > DIA_MS) return 'SIN_DATO';
  const estado = estadoRol(tarea.ms, ahoraMs);
  return estado === 'EN_PAUSA' ? 'ACTIVO' : estado;
}

/**
 * Los 16 nodos: los 8 roles (con `rol_deducido`), las dos tareas programadas, GitHub con sus commits,
 * las demas integraciones (`USADA` si hubo llamada en los ultimos 5 minutos) y Produccion.
 * @returns {object}
 */
function armarNodos({
  roles, acciones, deducidos, commitsHoy, prod, integraciones, tareas, ahoraMs,
}) {
  const nodos = {};
  for (const rol of ROLES) nodos[rol] = { estado: roles[rol], ...ultima(acciones[rol]), rol_deducido: deducidos[rol] === true };
  for (const nodo of ['auditoria', 'parte_diario']) {
    const t = tareas[nodo];
    nodos[nodo] = { estado: estadoDeTarea(t, ahoraMs), ...ultima(t?.accion), rol_deducido: false };
  }
  const integracion = (nodo) => {
    const l = integraciones[nodo];
    return { estado: l !== undefined && ahoraMs - l.ms <= USADA_MS ? 'USADA' : 'SIN_USO', ...ultima(l) };
  };
  nodos.github = { commits_hoy: commitsHoy, ...integracion('github') };
  for (const nodo of INTEGRACIONES.filter((n) => n !== 'github')) nodos[nodo] = integracion(nodo);
  nodos.produccion = { estado: prod.estado, arriba: prod.arriba, total: prod.total };
  return nodos;
}

/**
 * @param {{de: string|null, para: string|null, fecha: string, titulo: string, cuerpo: string}} i item abierto
 * @returns {object} el item de la foto, sin la clave interna
 */
const itemDeFoto = (i) => ({
  de: i.de, para: i.para, fecha: cortar(i.fecha, TOPE_FECHA), titulo: cortar(enmascararTexto(i.titulo), TOPE_TITULO), cuerpo: cortar(enmascararTexto(i.cuerpo), TOPE_TEXTO),
});

/**
 * @param {{
 *   ahoraMs: number, bandeja?: ReadonlyArray<object>, bandejaAbiertos?: number, roles: Record<string, string>,
 *   acciones?: Record<string, {ms: number, texto: string}>, deducidos?: Record<string, boolean>,
 *   integraciones?: Record<string, {ms: number, texto: string}>, tareas?: Record<string, {ms: number, accion: object|null}>,
 *   odin: {sincronizado: boolean, pendientes: string, ultimaSyncMs: number|null, masViejoSinSubirMs: number|null},
 *   commitsHoy: number, produccion: {estado: string, arriba: number, total: number},
 *   eventos: ReadonlyArray<object>
 * }} entrada `bandejaAbiertos` (si viene) manda sobre el largo de `bandeja`
 * @returns {object} foto congelada
 */
export function armarFoto({
  ahoraMs, bandeja = [], bandejaAbiertos = bandeja.length, roles, acciones = {}, deducidos = {}, integraciones = {}, tareas = {},
  odin, commitsHoy, produccion, eventos,
}) {
  const cabecera = {
    estado_general: estadoGeneral({ produccion, masViejoSinSubirMs: odin.masViejoSinSubirMs, ahoraMs }),
    bandeja_abiertos: saturar(bandejaAbiertos, TOPE_BANDEJA_ABIERTOS),
    odin_sincronizado: odin.sincronizado,
    odin_pendientes: odin.pendientes,
    odin_ultima_sync: odin.ultimaSyncMs === null ? null : horaBogota(odin.ultimaSyncMs),
  };
  return congelar({
    esquema: ESQUEMA,
    generada: generada(ahoraMs),
    cabecera,
    nodos: armarNodos({
      roles, acciones, deducidos, commitsHoy, prod: produccion, integraciones, tareas, ahoraMs,
    }),
    bandeja: bandeja.slice(0, TOPE_BANDEJA_ABIERTOS).map(itemDeFoto),
    eventos: eventos.slice(0, MAXIMO_EVENTOS_FOTO).map(eventoDeFoto),
  });
}

/**
 * Los bytes de la foto: JSON compacto en UTF-8 real (tildes y letras fuera de ASCII tal cual; solo las
 * comillas, la barra invertida y los controles van con su escape de JSON) y salto de linea final.
 * @param {unknown} foto
 * @returns {Readonly<{ok: true, valor: Buffer}|{ok: false, codigo: string}>}
 */
export function serializar(foto) {
  if (foto === null || typeof foto !== 'object') return falla('ESQUEMA');
  const texto = JSON.stringify(foto);
  if (typeof texto !== 'string') return falla('ESQUEMA');
  const bytes = Buffer.from(`${texto}\n`, 'utf8');
  return bytes.length <= TAMANO_MAX_BYTES ? ok(bytes) : recortarDetalles(foto);
}

/**
 * Si la foto pasa de 1 MiB, se cortan primero los `detalle` mas viejos (los eventos van del mas nuevo al
 * mas viejo: se vacian desde el final) hasta que quepa. Sin tocar la foto de entrada.
 * @returns {Readonly<{ok: true, valor: Buffer}|{ok: false, codigo: string}>}
 */
function recortarDetalles(foto) {
  const eventos = Array.isArray(foto.eventos) ? foto.eventos.map((e) => ({ ...e })) : [];
  for (let i = eventos.length - 1; i >= 0; i -= 1) {
    if (eventos[i].detalle === null || eventos[i].detalle === undefined) continue;
    eventos[i].detalle = null;
    const bytes = Buffer.from(`${JSON.stringify({ ...foto, eventos })}\n`, 'utf8');
    if (bytes.length <= TAMANO_MAX_BYTES) return ok(bytes);
  }
  return falla('ESQUEMA');
}
