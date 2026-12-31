/**
 * Eventos de `monitor.json` (contrato `monitor-6`) y del historial: PURO, sobre lo que ya leyo la corrida.
 * Dos salidas del mismo origen: la tira del contrato (sin `ms`, con `hace_min`, `de`/`para` y un id propio) y los
 * eventos del historial (con `ms` exacto y el rol de la senal). Nunca un sha, una ruta ni un id de sesion; el titulo
 * pasa por `enmascararTexto`, y los de [008] y los de roles de Inversiones no llevan titulo ni salen del historial. Un commit que toca varios proyectos
 * da un evento COMMIT por proyecto (el pulso lo cuenta una vez); si toca a [008] y a otro, el evento del otro va sin texto.
 */
import { enmascararTexto } from './direcciones.mjs';
import { proyectosDeCommit, PROYECTO_DE_PRODUCTO, PROYECTO_DE_ROL, proyectoDeDespliegue } from './monitor-etapas.mjs';
import { cortar, quitarNumeroAnio } from './texto.mjs';
import { VENTANA_EVENTOS_MS, DESARROLLO_DE_PRODUCTO, NOMBRE_ROL, MINUTO_MS, SEGUNDO_MS } from './constantes.mjs';
import { MONITOR_EVENTOS_MAX, MONITOR_TOPE_TEXTO, MONITOR_PULSO_LARGO, MONITOR_ENTERO_MAX, LISTAS_MONITOR } from '../sitio/esquema/monitor-esquema.mjs';

const RE_PROYECTO_EN_TITULO = /(?<![0-9])(00[26789])(?![0-9])/g;
const RE_RESERVADO = /(?<![A-Za-z0-9])(?:008|inv|inversi[a-z]*)(?![A-Za-z0-9])/i;
const RE_RUTA = /(?:~|\/(?:Users|private|home|var|tmp|opt|etc|Volumes))(?:\/[^\s)\]'",;]*)+/g;
const RE_HEX = /(?<![0-9A-Za-z])[0-9a-fA-F]{7,40}(?![0-9A-Za-z])/g;
const RE_INVISIBLES = /[\p{Cc}\p{Cf}]/gu;
const ROLES_INV = ['fabrica_inv', 'desarrollo_inv'];
const INTERVALO_PULSO_MS = 30 * SEGUNDO_MS;
/** Proyectos cuyos eventos salen en la tira y el historial pero NO en el pulso: [010] Vigia Social (el pulso es el de los cinco productos de siempre). */
const PROYECTOS_FUERA_DEL_PULSO = ['010'];
/** [008] Inversiones: un commit que lo toca y toca otro proyecto no presta su asunto a la fila del otro. */
const PROYECTO_INVERSIONES = '008';
/** Proyecto del monitor -> producto de la foto (el inverso de `PROYECTO_DE_PRODUCTO`); [010] no tiene. */
const PRODUCTO_DE_PROYECTO = Object.fromEntries(Object.entries(PROYECTO_DE_PRODUCTO).map(([producto, proyecto]) => [proyecto, producto]));
const productoDeProyecto = (proyecto) => (Object.hasOwn(PRODUCTO_DE_PROYECTO, proyecto) ? PRODUCTO_DE_PROYECTO[proyecto] : null);
const TITULO_DESPLIEGUE = 'Despliegue verificado';

export const esDeInversiones = (rol) => ROLES_INV.includes(rol);

const pareceCommit = (h) => /[0-9]/.test(h) && /[a-fA-F]/.test(h);

/**
 * El texto libre del monitor: sin controles, bidi ni ancho cero, con las mascaras de la foto y ademas sin rutas
 * absolutas (`/Users/...`, `~/...`, `/private/...`) ni commits (7 a 40 hex con cifra y letra).
 * @returns {string}
 */
export function enmascarar(texto) {
  return quitarNumeroAnio(enmascararTexto(String(texto).replace(RE_INVISIBLES, '')))
    .replace(RE_RUTA, '[ruta]')
    .replace(RE_HEX, (h) => (pareceCommit(h) ? '[commit]' : h));
}

/** El texto (ya enmascarado) nombra a Inversiones: 008, Inv, Inversiones, Inversion, Fabrica Inv, Desarrollo Inv. */
export const nombraReservado = (texto) => typeof texto === 'string' && RE_RESERVADO.test(enmascarar(texto));

/** @returns {string|null} el titulo enmascarado y con tope; `null` si queda vacio o nombra a Inversiones */
export function titulo(texto) {
  const t = enmascarar(texto);
  return RE_RESERVADO.test(t) ? null : (cortar(t, MONITOR_TOPE_TEXTO).trim() || null);
}

/** @returns {string|null} el proyecto que el titulo nombra, si nombra uno solo */
export function proyectoDeTitulo(texto) {
  const hallados = new Set([...enmascarar(texto).matchAll(RE_PROYECTO_EN_TITULO)].map((m) => m[1]));
  return hallados.size === 1 ? [...hallados][0] : null;
}

/** El nombre visible de un rol (el de la foto), o `null` si no es un rol. */
export const nombreDeRol = (rol) => (typeof rol === 'string' && Object.hasOwn(NOMBRE_ROL, rol) ? NOMBRE_ROL[rol] : null);

const rolDelHistorial = (rol) => (LISTAS_MONITOR.rol.includes(rol) ? rol : null);

/** `sinPulso`: el evento no suma al pulso (el segundo y los siguientes de un mismo commit: el pulso cuenta commits, no proyectos). */
const cruda = ({ ms, proyecto = null, tipo, etapa = null, rol = null, texto = null, de = null, para = null, sinPulso = false }) => ({
  ms, proyecto, tipo, etapa, rol, texto, de, para, sinPulso,
});

/**
 * El evento COMMIT de un commit del codigo para UN proyecto que toca. El proyecto es el del MONITOR; el rol y el texto salen del producto de la foto de ESE proyecto.
 * [010] no tiene producto en la foto (ni Desarrollo propio): su evento va sin rol y SIN texto, asi que el asunto de su commit no sale por ningun canal (la tira ya no lleva titulo de commit).
 * `sinTexto`: el commit toca tambien a [008], asi que el asunto no sale por la fila de otro proyecto.
 */
function crudoDeCommit(c, proyecto, { sinTexto, sinPulso }) {
  const producto = productoDeProyecto(proyecto);
  return cruda({
    ms: c.ms, proyecto, tipo: 'COMMIT', etapa: 'INTEGRA',
    rol: producto === null ? null : DESARROLLO_DE_PRODUCTO[producto], texto: producto === null || sinTexto ? null : (c.asunto ?? null), sinPulso,
  });
}

/**
 * Los eventos COMMIT de un commit del repo de codigo, sin auto-sync: UNO POR PROYECTO DEL MONITOR que toca (`proyectosDeCommit`; ninguno si no toca ninguno).
 * Si toca a [008] y a otro proyecto, el evento del otro va sin texto. El pulso cuenta el commit UNA vez: en el primer proyecto que no esta fuera del pulso.
 */
function crudosDeCommit(c) {
  if (c.repo !== 'codigo' || c.autoSync === true) return [];
  const proyectos = proyectosDeCommit(c);
  const toca008 = proyectos.includes(PROYECTO_INVERSIONES);
  const cuentaEnPulso = proyectos.find((p) => !PROYECTOS_FUERA_DEL_PULSO.includes(p));
  return proyectos.map((p) => crudoDeCommit(c, p, { sinTexto: toca008 && p !== PROYECTO_INVERSIONES, sinPulso: p !== cuentaEnPulso }));
}

/** Los eventos sin filtrar de todas las fuentes, con el proyecto que la fuente da. */
function crudosDe(leidos, despliegues) {
  const commits = leidos.commits.commits.flatMap(crudosDeCommit);
  const actividad = leidos.sesiones.registros.flatMap((r) => Object.entries(r.etapas).map(([etapa, ms]) => cruda({ ms, proyecto: r.proyecto, tipo: 'ACTIVIDAD', etapa, rol: r.rol })));
  const bandeja = leidos.historial.filter((h) => h.tipo === 'MENSAJE' || h.tipo === 'CIERRE').map((h) => cruda({
    ms: h.ms, proyecto: typeof h.texto === 'string' ? proyectoDeTitulo(h.texto) : null, tipo: h.tipo, rol: h.de, texto: h.texto ?? null, de: h.de, para: h.para,
  }));
  const desplegados = despliegues.map((d) => cruda({ ms: d.ms, proyecto: proyectoDeDespliegue(d), tipo: 'DESPLIEGUE', etapa: 'DESPLIEGUE', texto: TITULO_DESPLIEGUE }));
  const mensajes = (leidos.sesiones.mensajes ?? []).map((m) => cruda({ ms: m.ms, proyecto: PROYECTO_DE_ROL[m.de] ?? null, tipo: 'SESION_MSG', de: m.de, para: m.para ?? null }));
  return [...commits, ...actividad, ...bandeja, ...desplegados, ...mensajes];
}

const dentroDe24h = (e, ahoraMs) => e.ms >= ahoraMs - VENTANA_EVENTOS_MS && e.ms <= ahoraMs;
const sinTituloReservado = (e) => e.texto === null || !nombraReservado(e.texto);

/** Los eventos del HISTORIAL: sin [008], sin roles de Inversiones, sin los mensajes entre sesiones. @returns {object[]} del mas nuevo al mas viejo */
function paraHistorial(crudos, ahoraMs) {
  return crudos
    .filter((e) => e.tipo !== 'SESION_MSG' && dentroDe24h(e, ahoraMs) && e.proyecto !== '008' && !esDeInversiones(e.de) && !esDeInversiones(e.para) && sinTituloReservado(e))
    .map((e) => ({ ms: e.ms, proyecto: e.proyecto, tipo: e.tipo, etapa: e.etapa, rol: rolDelHistorial(e.rol), titulo: e.texto === null ? null : titulo(e.texto) }))
    .sort((a, b) => b.ms - a.ms);
}

/**
 * El tipo del contrato: DECISION solo si hay marca configurada (`--marca-decide`) y el texto CRUDO la lleva (sin marca, todo
 * mensaje es MENSAJE); TAREA para un cierre. @returns {string|null} `null` si no es de la tira
 */
function tipoDelContrato(e, marca) {
  if (e.tipo === 'COMMIT' || e.tipo === 'DESPLIEGUE' || e.tipo === 'SESION_MSG') return e.tipo;
  if (e.tipo === 'CIERRE') return 'TAREA';
  return e.tipo === 'MENSAJE' ? (marca !== null && typeof e.texto === 'string' && marca.lleva(e.texto) ? 'DECISION' : 'MENSAJE') : null;
}

/** El evento del contrato; los mensajes entre sesiones sin titulo y los de [008] sin titulo. */
function aContrato(e, tipo, ahoraMs, n) {
  const sinTitulo = tipo === 'SESION_MSG' || e.proyecto === '008';
  return {
    id: `e${String(n + 1).padStart(3, '0')}`,
    hace_min: Math.floor((ahoraMs - e.ms) / MINUTO_MS),
    proyecto: e.proyecto,
    tipo,
    titulo: tipo === 'DESPLIEGUE' && !sinTitulo && e.texto !== null ? titulo(e.texto) : null,
    de: nombreDeRol(e.de),
    para: nombreDeRol(e.para),
    origen: 'dato',
  };
}

/** La tira de 24 h del contrato: lo del 008 y lo de Inversiones nunca lleva titulo; sale del mas nuevo al mas viejo, a lo sumo 300. */
function paraContrato(crudos, ahoraMs, marca) {
  return crudos
    .filter((e) => dentroDe24h(e, ahoraMs) && tipoDelContrato(e, marca) !== null)
    .filter((e) => e.tipo === 'SESION_MSG' || (e.tipo === 'COMMIT' && e.proyecto === '008') || (sinTituloReservado(e) && !esDeInversiones(e.de) && !esDeInversiones(e.para)))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, MONITOR_EVENTOS_MAX)
    .map((e, n) => aContrato(e, tipoDelContrato(e, marca), ahoraMs, n));
}

/** 48 intervalos de 30 s, el ultimo a la derecha: cuantos eventos (cualquiera, salvo los de `PROYECTOS_FUERA_DEL_PULSO` y el segundo de un commit de varios proyectos) cayeron en cada uno. */
function pulsoDe(crudos, ahoraMs) {
  const pulso = Array(MONITOR_PULSO_LARGO).fill(0);
  for (const e of crudos.filter((x) => !x.sinPulso && !PROYECTOS_FUERA_DEL_PULSO.includes(x.proyecto))) {
    const atras = Math.floor((ahoraMs - e.ms) / INTERVALO_PULSO_MS);
    if (e.ms <= ahoraMs && atras >= 0 && atras < MONITOR_PULSO_LARGO) pulso[MONITOR_PULSO_LARGO - 1 - atras] = Math.min(pulso[MONITOR_PULSO_LARGO - 1 - atras] + 1, MONITOR_ENTERO_MAX);
  }
  return pulso;
}

/**
 * @param {{leidos: Record<string, any>, despliegues: ReadonlyArray<{ms: number, producto?: string}>, marcaDecide?: {lleva: (texto: unknown) => boolean}|null, ahoraMs: number}} datos
 *   `marcaDecide` es lo que da `crearMarcaDecide`; sin ella ningun evento es DECISION
 * @returns {{eventos: object[], historial: object[], pulso: number[]}}
 */
export function derivarEventos({ leidos, despliegues, marcaDecide = null, ahoraMs }) {
  const crudos = crudosDe(leidos, despliegues);
  return { eventos: paraContrato(crudos, ahoraMs, marcaDecide), historial: paraHistorial(crudos, ahoraMs), pulso: pulsoDe(crudos, ahoraMs) };
}
