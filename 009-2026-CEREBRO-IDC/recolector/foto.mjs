/**
 * Arma la foto `cerebro-2` con todas las claves en orden fijo (ESPECIFICACION v0.19 §4.2) y la
 * serializa a un solo `Buffer` UTF-8: los mismos bytes se validan y se entregan (la entrega relee y
 * compara su sha256). Los estados salen de las listas cerradas. La foto se sirve SIN LOGIN: ningun texto de las fuentes
 * (titulos y cuerpos de la BANDEJA, asuntos de commit, mensajes entre sesiones, ultima accion de cada rol, comandos)
 * llega aqui; esos campos van en `null` y el esquema rechaza un texto ahi.
 */
import {
  ROLES, TOPE_BANDEJA_ABIERTOS, MAXIMO_EVENTOS_FOTO, USADA_MS, DIA_MS, NOMBRE_ROL,
} from './constantes.mjs';
import { esHerramientaPublica, HERRAMIENTA_OTRA } from '../sitio/esquema/herramientas.mjs';
import { estadoGeneral, estadoRol, saturar } from './derivar.mjs';
import { INTEGRACIONES } from './integraciones.mjs';
import { TAREAS } from './tareas.mjs';
import { generada, horaBogota } from './tiempo.mjs';
import { congelar, ok, falla } from './resultado.mjs';
import { TAMANO_MAX_BYTES, esFechaBandeja } from '../sitio/esquema/esquema.mjs';

const ESQUEMA = 'cerebro-2';

/** El sha de un DESPLIEGUE: el unico texto de un evento que llega a la foto, con su patron fijo (12 hex y la marca de produccion). */
const RE_SHA_DESPLIEGUE = /^[0-9a-f]{12}( · EN PRODUCCIÓN)?$/;
const RE_NUMERO = /^[0-9]{1,9}$/;
const NOMBRES_DE_ROL = new Set(Object.values(NOMBRE_ROL));

/** El sha de un despliegue si tiene su forma; todo otro texto de evento es `null` (la foto se sirve sin login). */
const textoDeDespliegue = (e) => (e.tipo === 'DESPLIEGUE' && typeof e.texto === 'string' && RE_SHA_DESPLIEGUE.test(e.texto) ? e.texto : null);

/** La herramienta si es de la lista cerrada (`herramientas.mjs`); otra cosa sale `otra`; sin herramienta, `null`. */
const herramientaPublica = (h) => (typeof h !== 'string' || h === '' ? null : (esHerramientaPublica(h) ? h : HERRAMIENTA_OTRA));

/**
 * @param {object} e evento interno (con `ms`)
 * @returns {object} evento de la foto (con `hora`). PRIVACIDAD: ningun texto de sesion, BANDEJA o commit sale: `texto` y `detalle`
 *   son `null` (salvo el sha de DESPLIEGUE), `objetivo` solo un numero y `para_nombre` solo el nombre de un rol.
 */
function eventoDeFoto(e) {
  return {
    hora: horaBogota(e.ms), tipo: e.tipo, de: e.de, para: e.para,
    repo: e.repo, producto: e.producto, cantidad: e.cantidad,
    texto: textoDeDespliegue(e), detalle: null,
    herramienta: herramientaPublica(e.herramienta), objetivo: typeof e.objetivo === 'string' && RE_NUMERO.test(e.objetivo) ? e.objetivo : null,
    para_nombre: NOMBRES_DE_ROL.has(e.para_nombre) ? e.para_nombre : null,
  };
}

/** `ultima_hora` de una ultima accion o llamada (o `null`); `ultima_texto` siempre `null`: el texto de una sesion no sale. */
function ultima(accion) {
  const hay = accion !== undefined && accion !== null && Number.isFinite(accion.ms);
  return { ultima_hora: hay ? horaBogota(accion.ms) : null, ultima_texto: null };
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
export const itemDeFoto = (i) => ({
  de: i.de, para: i.para, fecha: esFechaBandeja(i.fecha) ? i.fecha : null, titulo: null, cuerpo: null,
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
