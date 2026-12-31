// @ts-check
import {
  MONITOR_VERSION, MONITOR_TRABAJANDO_ROLES_MAX, LISTAS_MONITOR, RE_VERSION_CORTA, RE_FASE, RE_SIGUIENTE, MONITOR_TOPE_FASE, MONITOR_TOPE_SIGUIENTE,
} from '../esquema/monitor-esquema.mjs';
import { FORMATOS_FECHA } from '../esquema/fecha-bogota.mjs';
import { MS_MINUTO, DESFASE_BOGOTA_H } from './hora.mjs';
import { leerTokens } from './tokens-lectura.mjs';

/**
 * Lógica pura del Mapa vivo (contrato `monitor-6`): lectura tolerante, etapas, bandas por área, tira de 24 h y
 * cambios entre dos lecturas. Sin DOM, sin reloj y sin red. Nada se finge: lo que falta o no vale queda vacío,
 * `null` o `sin_dato`.
 */

/** Motivo con el que `leerMonitor` rechaza un `monitor.json` que TRAE `esquema` y es otro (p. ej. `monitor-5`); la página lo reconoce para avisar con claridad. */
export const MOTIVO_ESQUEMA_DISTINTO = 'esquema distinto';

/** Motivo genérico de lectura: un cuerpo que no es JSON, no es un objeto o no trae `esquema` (no es «otro esquema»: no se sabe qué es). La página muestra su aviso genérico. */
const MOTIVO_NO_ES_JSON = 'no es JSON';

/** Tope de `monitor.json`: 256 KiB (contrato). */
export const TOPE_MONITOR_BYTES = 256 * 2 ** 10;
export const HORAS_TIRA = 24;
const MIN_HORA = 60;
const MIN_DIA = HORAS_TIRA * MIN_HORA;
const LARGO_TEXTO = 200;
const TOPE_ORBITAS = 4;
const ALTURA_MAX_PULSO = 8;
const PULSO_LARGO = 48;

/** Las cinco etapas del recorrido (modelo de ECC), de izquierda a derecha. */
export const ETAPAS = Object.freeze([
  ['PLAN', 'Plan'], ['CONSTRUYE', 'Construye'], ['REVISION', 'Revisión'], ['INTEGRA', 'Integra'], ['DESPLIEGUE', 'Despliegue'],
].map(([valor, texto]) => Object.freeze({ valor, texto })));

/** Los cuatro estados normalizados del TABLERO, de izquierda a derecha. */
export const ESTADOS_PROYECTO = Object.freeze([
  ['EN_CURSO', 'EN CURSO'], ['ESPERA', 'ESPERA'], ['EN_PAUSA', 'EN PAUSA'], ['CERRADO', 'CERRADO'],
].map(([valor, texto]) => Object.freeze({ valor, texto })));

export const AREAS = Object.freeze(['IDC', 'CGR', 'INV']);
const ORIGENES = Object.freeze(['dato', 'inferido', 'sin_dato']);
const ESTADOS_CEO = Object.freeze(['ESPERANDO', 'TRABAJANDO', 'SIN_DATO']);
const TIPOS_EVENTO = Object.freeze(['MENSAJE', 'COMMIT', 'DESPLIEGUE', 'CI', 'TAREA', 'DECISION', 'PROGRAMADA', 'SESION_MSG', 'CONSUMO_ANORMAL']);
/** Privacidad: el título de un evento solo viaja en estos tipos (plantilla); en el resto es texto de sesión y no se usa. */
const TIPOS_CON_TITULO = Object.freeze(['CONSUMO_ANORMAL', 'DESPLIEGUE']);
/** Áreas cuyo título de proyecto es del tablero y sí se muestra; en las demás se llama «<ÁREA> · n». */
const AREAS_CON_TITULO = Object.freeze(['IDC', 'INV']);
/** Etiqueta legible de cada tipo de evento (lista cerrada) para el historial sin título. */
const ETIQUETA_TIPO = Object.freeze({
  MENSAJE: 'Mensaje', COMMIT: 'Commit', DESPLIEGUE: 'Despliegue', CI: 'CI', TAREA: 'Tarea', DECISION: 'Decisión',
  PROGRAMADA: 'Tarea programada', SESION_MSG: 'Mensaje entre sesiones', CONSUMO_ANORMAL: 'Consumo anormal',
});
const ESTADOS_PROGRAMADA = Object.freeze(['OK', 'FALLO', 'SIN_DATO']);

/** @param {unknown} v @returns {v is Record<string, unknown>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
/** @param {unknown} v @returns {string} texto corto, o vacío si no es texto */
const texto = (v) => (typeof v === 'string' ? v.trim().slice(0, LARGO_TEXTO) : '');
/** @param {unknown} v @returns {number | null} */
const entero = (v) => (Number.isInteger(v) && /** @type {number} */ (v) >= 0 ? /** @type {number} */ (v) : null);
/** @param {unknown} v @param {readonly string[]} lista @returns {string | null} */
const deLista = (v, lista) => (typeof v === 'string' && lista.includes(v) ? v : null);
/** @param {unknown} v @returns {string} */
const origenDe = (v) => deLista(v, ORIGENES) ?? 'sin_dato';

/** @param {unknown} v @returns {string | null} AAAA-MM-DD que existe en el calendario, o null */
const fechaDe = (v) => (typeof v === 'string' && FORMATOS_FECHA.fecha(v) ? v : null);
/** @param {unknown} v @returns {string | null} versión corta de 12 hex minúsculas, o null */
const versionDe = (v) => (typeof v === 'string' && RE_VERSION_CORTA.test(v) ? v : null);

/** @param {unknown} v @returns {string | null} el dueño si es de la lista cerrada del contrato, o null */
const duenoDe = (v) => deLista(v, LISTAS_MONITOR.dueno);
/** @param {unknown} v @param {RegExp} forma @param {number} tope @returns {string | null} el texto solo si tiene la forma cerrada del contrato (anclada y acotada), o null */
const formaDe = (v, forma, tope) => (typeof v === 'string' && v.length <= tope && forma.test(v) ? v : null);

/**
 * La antigüedad de la señal de la etapa, en minutos (monitor-5): solo existe si hay valor de etapa.
 * @param {unknown} e @returns {{valor: string | null, origen: string, haceMin: number | null}}
 */
function etapaDe(e) {
  if (!esObjeto(e)) return { valor: null, origen: 'sin_dato', haceMin: null };
  const valor = deLista(e.valor, ETAPAS.map((x) => x.valor));
  return { valor, origen: valor === null ? 'sin_dato' : origenDe(e.origen), haceMin: valor === null ? null : entero(e.hace_min) };
}

/** @param {unknown} a @returns {null | {rol: string, herramienta: string, objetivo: string, origen: string}} el objetivo es texto de sesión: no se lee */
function ahoraDe(a) {
  if (!esObjeto(a)) return null;
  return { rol: texto(a.rol), herramienta: texto(a.herramienta), objetivo: '', origen: origenDe(a.origen) };
}

/** @param {unknown} p */
function proyectoDe(p) {
  if (!esObjeto(p)) return null;
  return {
    id: texto(p.id), codigo: texto(p.codigo), area: texto(p.area), titulo: AREAS_CON_TITULO.includes(texto(p.area)) ? texto(p.titulo) : '',
    estado: deLista(p.estado, ESTADOS_PROYECTO.map((x) => x.valor)), fecha: texto(p.fecha), hito: fechaDe(p.hito), version: versionDe(p.version),
    agentes: entero(p.agentes) ?? 0, etapa: etapaDe(p.etapa), ahora: ahoraDe(p.ahora),
    // monitor-6: de forma cerrada; la página la vuelve a exigir (se sirve sin login) y lo que no cumple queda null
    dueno: duenoDe(p.dueno), fase: formaDe(p.fase, RE_FASE, MONITOR_TOPE_FASE), siguiente: formaDe(p.siguiente, RE_SIGUIENTE, MONITOR_TOPE_SIGUIENTE),
  };
}

/**
 * La fase que se muestra EN LUGAR de «SIN DATO»: solo si la etapa no tiene valor (o es `sin_dato`) y la fase no es null. Con etapa con dato manda la etapa.
 * La fase no es una etapa del riel: no da ficha ni posición (`nodoEtapa` no la mira).
 * @param {{fase: string | null, etapa: {valor: string | null, origen: string}}} p @returns {string | null}
 */
export const faseSinEtapa = (p) => (p.fase !== null && (p.etapa.valor === null || p.etapa.origen === 'sin_dato') ? p.fase : null);

/**
 * La fase como LINEA propia («Fase»): solo si la fase no es null y la etapa SÍ tiene dato (con etapa sin dato la fase ya sale en lugar de «SIN DATO» y no se repite).
 * Así la fase sale siempre una sola vez, en uno de los dos sitios.
 * @param {{fase: string | null, etapa: {valor: string | null, origen: string}}} p @returns {string | null}
 */
export const faseConEtapa = (p) => (p.fase !== null && faseSinEtapa(p) === null ? p.fase : null);

/** @param {unknown} e */
function eventoDe(e) {
  if (!esObjeto(e)) return null;
  const tipo = deLista(e.tipo, TIPOS_EVENTO);
  if (tipo === null) return null;
  return {
    id: texto(e.id), haceMin: entero(e.hace_min), proyecto: typeof e.proyecto === 'string' ? e.proyecto : null,
    tipo, titulo: TIPOS_CON_TITULO.includes(tipo) ? texto(e.titulo) : '', de: texto(e.de), para: texto(e.para), origen: origenDe(e.origen),
  };
}

/** @param {unknown} p */
function programadaDe(p) {
  if (!esObjeto(p)) return null;
  return {
    nombre: texto(p.nombre), cron: texto(p.cron), activa: p.activa === true, ultima: texto(p.ultima), proxima: texto(p.proxima),
    estado: deLista(p.estado, ESTADOS_PROGRAMADA) ?? 'SIN_DATO',
  };
}

/** @param {unknown} c */
function ceoDe(c) {
  if (!esObjeto(c)) return { estado: 'SIN_DATO', origen: 'sin_dato', haceMin: null, abiertos: null };
  const estado = deLista(c.estado, ESTADOS_CEO) ?? 'SIN_DATO';
  return { estado, origen: estado === 'SIN_DATO' ? 'sin_dato' : origenDe(c.origen), haceMin: entero(c.ultimo_item_bandeja_hace_min), abiertos: entero(c.abiertos) };
}

/**
 * Los nombres de los roles que trabajan: una lista cerrada, sin repetidos y dentro del tope; si no, null («sin dato»). Una lista vacía vale.
 * @param {unknown} v @returns {string[] | null}
 */
function trabajandoRolesDe(v) {
  if (!Array.isArray(v) || v.length > MONITOR_TRABAJANDO_ROLES_MAX) return null;
  const nombres = LISTAS_MONITOR.nombre_rol;
  return v.every((x) => typeof x === 'string' && nombres.includes(x)) && new Set(v).size === v.length ? [...v] : null;
}

/** @param {unknown} c */
function contadoresDe(c) {
  const o = esObjeto(c) ? c : {};
  return { trabajando: entero(o.trabajando), trabajandoRoles: trabajandoRolesDe(o.trabajando_roles), enRevision: entero(o.en_revision), decideDireccion: entero(o.decide_direccion), agentes: entero(o.agentes) };
}

/** @param {unknown} x @returns {boolean} */
const noNulo = (x) => x !== null;

/** Descarta los proyectos sin id o con id repetido (queda el primero). @param {any[]} proyectos @returns {any[]} */
function conIdUnico(proyectos) {
  const vistos = new Set();
  return proyectos.filter((p) => { if (p.id === '' || vistos.has(p.id)) return false; vistos.add(p.id); return true; });
}

/**
 * A la fila sin título de un área le da «<ÁREA> · n» (n = su orden dentro del área); no inventa más.
 * @param {any[]} proyectos @returns {any[]}
 */
function conNombreDeArea(proyectos) {
  /** @type {Map<string, number>} */ const orden = new Map();
  return proyectos.map((p) => {
    const n = (orden.get(p.area) ?? 0) + 1;
    orden.set(p.area, n);
    return p.titulo === '' && p.area !== '' ? { ...p, titulo: `${p.area} · ${n}` } : p;
  });
}

/**
 * Lee `monitor.json` (texto). Solo exige el esquema y la lista de proyectos; el resto es tolerante.
 * @param {unknown} entrada
 * @returns {{ok: true, monitor: any} | {ok: false, motivo: string}}
 */
export function leerMonitor(entrada) {
  if (typeof entrada !== 'string' || entrada === '') return { ok: false, motivo: 'vacío' };
  if (new TextEncoder().encode(entrada).length > TOPE_MONITOR_BYTES) return { ok: false, motivo: 'pasa del tope' };
  let o;
  try { o = JSON.parse(entrada); } catch { return { ok: false, motivo: MOTIVO_NO_ES_JSON }; }
  // «Esquema distinto» solo si `esquema` existe y es otro valor; null, un arreglo, un primitivo o un objeto sin `esquema` son una lectura que no sirve, no otro esquema.
  if (!esObjeto(o) || !Object.hasOwn(o, 'esquema')) return { ok: false, motivo: MOTIVO_NO_ES_JSON };
  if (o.esquema !== MONITOR_VERSION) return { ok: false, motivo: MOTIVO_ESQUEMA_DISTINTO };
  if (!Array.isArray(o.proyectos)) return { ok: false, motivo: 'faltan los proyectos' };
  const lista = (/** @type {unknown} */ v, /** @type {(x: unknown) => unknown} */ f) => (Array.isArray(v) ? v.map(f).filter(noNulo) : []);
  // `programadas` null = «sin dato» (la fuente no se leyó); [] = leída y sin tareas.
  const programadas = Array.isArray(o.programadas) ? lista(o.programadas, programadaDe) : null;
  const pulso = Array.isArray(o.pulso) ? o.pulso.slice(-PULSO_LARGO).map((x) => entero(x) ?? 0) : [];
  return {
    ok: true,
    monitor: {
      generado: texto(o.generado), contadores: contadoresDe(o.contadores), ceo: ceoDe(o.ceo_idc),
      proyectos: conNombreDeArea(conIdUnico(lista(o.proyectos, proyectoDe))), eventos: lista(o.eventos, eventoDe), programadas, pulso,
      // null = «sin dato»; {calculando: true} = primera pasada del mes (nunca ceros).
      tokens: leerTokens(o.tokens),
    },
  };
}

/** @param {unknown} valor @returns {number} columna 0 a 4, o -1 */
export const columnaEtapa = (valor) => (typeof valor === 'string' ? ETAPAS.findIndex((e) => e.valor === valor) : -1);

/**
 * Cómo se dibuja la etapa de un proyecto. Dato = sólido, inferido = punteado, sin dato = gris sin posición.
 * Los proyectos en pausa o cerrados van tenues y sin ficha.
 * @param {{estado: string | null, etapa: {valor: string | null, origen: string}}} p
 * @returns {{clase: string, columna: number, ficha: boolean, tenue: boolean}}
 */
export function nodoEtapa(p) {
  const tenue = p.estado === 'EN_PAUSA' || p.estado === 'CERRADO';
  const columna = columnaEtapa(p.etapa.valor);
  const colocable = columna >= 0 && p.etapa.origen !== 'sin_dato' && !tenue;
  if (!colocable) return { clase: 'sin_dato', columna: -1, ficha: false, tenue };
  return { clase: p.etapa.origen, columna, ficha: true, tenue };
}

/** @param {string | null | undefined} filtro @returns {boolean} */
const hayFiltro = (filtro) => typeof filtro === 'string' && filtro !== '';

/** Lugar de cada estado en la lista del recorrido (EN_CURSO primero); un estado desconocido o null va detrás de todos. */
const RANGO_ESTADO = new Map(ESTADOS_PROYECTO.map((e, i) => [e.valor, i]));
/** @param {unknown} estado @returns {number} */
const rangoEstado = (estado) => RANGO_ESTADO.get(/** @type {string} */ (estado)) ?? ESTADOS_PROYECTO.length;

/**
 * Filas del recorrido: los proyectos con código, por estado (EN CURSO, ESPERA, EN PAUSA, CERRADO; un estado desconocido o null, al final) y, dentro de cada estado,
 * por código ascendente; con el mismo estado y código se conserva el orden de entrada (la ordenación es estable). El filtro deja solo uno. No cambia la lista que recibe.
 * @template {{id: string, codigo: string, estado?: string | null}} P
 * @param {P[]} proyectos @param {string | null} filtro @returns {P[]}
 */
export function filasRecorrido(proyectos, filtro) {
  return proyectos
    .filter((p) => p.codigo !== '' && (!hayFiltro(filtro) || p.id === filtro))
    .sort((a, b) => rangoEstado(a.estado) - rangoEstado(b.estado) || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
}

/** Fecha más reciente primero; la vacía al final. */
export const porFecha = (/** @type {any} */ a, /** @type {any} */ b) => {
  if (a.fecha === b.fecha) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  if (a.fecha === '') return 1;
  if (b.fecha === '') return -1;
  return a.fecha < b.fecha ? 1 : -1;
};

/**
 * Las filas del TABLERO en tres bandas por área; cada proyecto va a la columna de su estado y a la primera fila libre.
 * @param {any[]} proyectos @param {string | null} filtro
 * @returns {{area: string, alto: number, items: {proyecto: any, columna: number, fila: number}[]}[]}
 */
export function bandasPorArea(proyectos, filtro) {
  const estados = ESTADOS_PROYECTO.map((e) => e.valor);
  return AREAS.map((area) => {
    const propios = proyectos
      .filter((p) => p.area === area && estados.includes(p.estado) && (!hayFiltro(filtro) || p.id === filtro))
      .sort(porFecha);
    const siguiente = estados.map(() => 0);
    const items = propios.map((proyecto) => {
      const columna = estados.indexOf(proyecto.estado);
      const fila = siguiente[columna];
      siguiente[columna] += 1;
      return { proyecto, columna, fila };
    });
    return { area, alto: Math.max(1, ...siguiente), items };
  });
}

/**
 * Eventos por hora de las últimas 24 h: 24 casillas, la última es la hora más reciente.
 * @param {{haceMin: number | null, proyecto: string | null}[]} eventos @param {string | null} filtro @returns {number[]}
 */
export function tira24h(eventos, filtro) {
  const casillas = Array.from({ length: HORAS_TIRA }, () => 0);
  for (const e of eventos) {
    if (!Number.isInteger(e.haceMin) || /** @type {number} */ (e.haceMin) < 0 || /** @type {number} */ (e.haceMin) >= MIN_DIA || (hayFiltro(filtro) && e.proyecto !== filtro)) continue;
    casillas[HORAS_TIRA - 1 - Math.floor(/** @type {number} */ (e.haceMin) / MIN_HORA)] += 1;
  }
  return casillas;
}

/**
 * «hace N min / h / d».
 * @param {unknown} min @returns {string}
 */
export function haceTexto(min) {
  if (typeof min !== 'number' || !Number.isInteger(min) || min < 0) return '—';
  if (min < MIN_HORA) return `hace ${min} min`;
  if (min < MIN_DIA) return `hace ${Math.floor(min / MIN_HORA)} h`;
  return `hace ${Math.floor(min / MIN_DIA)} d`;
}

/** @param {{titulo: string, de: string, para: string, tipo: string}} e @returns {string} */
function textoEvento(e) {
  if (e.tipo === 'SESION_MSG') return `${e.de || '—'} → ${e.para || '—'}`;
  if (e.titulo !== '') return e.titulo;
  const etiqueta = /** @type {Record<string, string>} */ (ETIQUETA_TIPO)[e.tipo] ?? '—';
  return e.de !== '' && e.para !== '' ? `${etiqueta} · ${e.de} → ${e.para}` : etiqueta;
}

/**
 * Historial de 24 h: del más reciente al más viejo. Solo títulos y estados; los mensajes entre sesiones, sin texto.
 * @param {any[]} eventos @param {string | null} filtro
 * @returns {{id: string, tipo: string, texto: string, hace: string, proyecto: string | null}[]}
 */
export function historial(eventos, filtro) {
  return eventos
    .filter((e) => e.haceMin !== null && e.haceMin < MIN_DIA && (!hayFiltro(filtro) || e.proyecto === filtro))
    .sort((a, b) => a.haceMin - b.haceMin)
    .map((e) => ({ id: e.id, tipo: e.tipo, texto: textoEvento(e), hace: haceTexto(e.haceMin), proyecto: e.proyecto }));
}

/**
 * Cambios de etapa y de estado entre dos lecturas (solo de proyectos que ya estaban).
 * @param {any | null} antes @param {any} despues
 * @returns {{id: string, tipo: 'estado' | 'etapa', de: string | null, a: string | null}[]}
 */
export function cambios(antes, despues) {
  if (antes === null || antes === undefined) return [];
  const previos = new Map(antes.proyectos.map((/** @type {any} */ p) => [p.id, p]));
  /** @type {{id: string, tipo: 'estado' | 'etapa', de: string | null, a: string | null}[]} */
  const salida = [];
  for (const p of despues.proyectos) {
    const q = /** @type {any} */ (previos.get(p.id));
    if (q === undefined) continue;
    if (q.estado !== p.estado) salida.push({ id: p.id, tipo: 'estado', de: q.estado, a: p.estado });
    if (q.etapa.valor !== p.etapa.valor) salida.push({ id: p.id, tipo: 'etapa', de: q.etapa.valor, a: p.etapa.valor });
  }
  return salida;
}

/**
 * Altura de una barra del pulso, de 0 a 8, proporcional al máximo.
 * @param {unknown} valor @param {unknown} max @returns {number}
 */
export function alturaPulso(valor, max) {
  if (typeof valor !== 'number' || typeof max !== 'number' || !(max > 0) || !(valor > 0)) return 0;
  return Math.min(ALTURA_MAX_PULSO, Math.ceil((valor / max) * ALTURA_MAX_PULSO));
}

/** Puntos que orbitan: uno por agente, hasta 4. @param {unknown} agentes @returns {number} */
export const orbitas = (agentes) => Math.min(TOPE_ORBITAS, entero(agentes) ?? 0);

/**
 * Proyectos que no caben en ninguna banda (área o estado desconocidos): se cuentan aparte, no desaparecen.
 * @param {any[]} proyectos @param {string | null} filtro @returns {any[]}
 */
export function sinClasificar(proyectos, filtro) {
  const estados = ESTADOS_PROYECTO.map((e) => e.valor);
  return proyectos.filter((p) => (!AREAS.includes(p.area) || !estados.includes(p.estado)) && (!hayFiltro(filtro) || p.id === filtro));
}

const ISO_CON_ZONA = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?(Z|[+-]\d\d:?\d\d)$/;

/** @param {number} n @returns {string} */
const dos = (n) => String(n).padStart(2, '0');

/**
 * Pasa un instante ISO con zona (`Z`, `+00:00`, `-05:00`...) a la hora de America/Bogota (-05:00 fijo).
 * Sin zona o inválido da null: nunca se muestra UTC sin convertir ni se adivina la zona.
 * @param {unknown} iso @returns {{dia: string, hora: string} | null}
 */
export function aBogota(iso) {
  const m = typeof iso === 'string' ? ISO_CON_ZONA.exec(iso) : null;
  if (m === null) return null;
  const [anio, mes, dia, hora, minuto, segundo] = [m[1], m[2], m[3], m[4], m[5], m[6] ?? '0'].map(Number);
  const escrito = new Date(Date.UTC(anio, mes - 1, dia, hora, minuto, segundo));
  const igual = escrito.getUTCMonth() === mes - 1 && escrito.getUTCDate() === dia && escrito.getUTCHours() === hora && escrito.getUTCMinutes() === minuto && escrito.getUTCSeconds() === segundo;
  if (!igual) return null;
  const desfaseMin = m[7] === 'Z' ? 0 : (m[7][0] === '-' ? -1 : 1) * (Number(m[7].slice(1, 3)) * MIN_HORA + Number(m[7].slice(-2)));
  const utc = Date.UTC(anio, mes - 1, dia, hora, minuto, segundo) - desfaseMin * MS_MINUTO;
  const local = new Date(utc - DESFASE_BOGOTA_H * MIN_HORA * MS_MINUTO);
  if (Number.isNaN(local.getTime())) return null;
  return { dia: `${dos(local.getUTCMonth() + 1)}-${dos(local.getUTCDate())}`, hora: `${dos(local.getUTCHours())}:${dos(local.getUTCMinutes())}` };
}
