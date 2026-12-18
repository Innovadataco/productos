// @ts-check
/**
 * Tablas de la FORMA: valor de la foto -> texto y color.
 * Todas son `Map` realmente inmutables y se consultan con `Map.get`:
 * `constructor`, `__proto__` y `toString` no encuentran nada.
 */

/** Clases de color permitidas (lista cerrada, FORMA §1). */
export const CLASES_COLOR = Object.freeze([
  'c-verde', 'c-cian', 'c-ambar', 'c-rojo', 'c-gris', 'c-gris-claro', 'c-violeta',
]);

/**
 * @typedef {Readonly<{texto: string, color: string}>} Celda
 */

/**
 * Crea un `Map` sin `set`, `delete` ni `clear` utilizables y congelado.
 * @template K, V
 * @param {ReadonlyArray<readonly [K, V]>} entradas
 * @returns {ReadonlyMap<K, V>}
 */
export function tablaCongelada(entradas) {
  const mapa = new Map(entradas);
  const prohibido = () => { throw new TypeError('tabla de solo lectura'); };
  for (const metodo of ['set', 'delete', 'clear']) {
    Object.defineProperty(mapa, metodo, { value: prohibido });
  }
  return Object.freeze(mapa);
}

/**
 * @param {string} texto
 * @param {string} color
 * @returns {Celda}
 */
const celda = (texto, color) => Object.freeze({ texto, color });

/** FORMA §2, celda ESTADO. */
export const ESTADO_GENERAL = tablaCongelada([
  ['NOMINAL', celda('NOMINAL', 'c-verde')],
  ['ATENCION', celda('ATENCIÓN', 'c-ambar')],
  ['FALLA', celda('FALLA', 'c-rojo')],
]);

/** FORMA §4, línea de estado de los roles. El «●» de delante lo pone el CSS (`::before`). */
export const ESTADO_ROL = tablaCongelada([
  ['TRABAJANDO', celda('TRABAJANDO', 'c-cian')],
  ['ACTIVO', celda('ACTIVO', 'c-verde')],
  ['ESPERANDO', celda('ESPERANDO', 'c-ambar')],
  ['EN_PAUSA', celda('EN PAUSA', 'c-gris')],
  ['SIN_DATO', celda('SIN DATO', 'c-gris')],
]);

/** FORMA §4, nodo Producción: plantilla con `{a}` y `{t}`. */
export const ESTADO_PRODUCCION = tablaCongelada([
  ['SANO', celda('SANO · {a}/{t} PRODUCTOS', 'c-verde')],
  ['DEGRADADO', celda('DEGRADADO · {a}/{t} PRODUCTOS', 'c-ambar')],
  ['CAIDO', celda('CAÍDO', 'c-rojo')],
]);

/** FORMA §2, celda ODIN, por tramo de pendientes (no sincronizado). */
export const ODIN_PENDIENTES = tablaCongelada([
  ['1_9', celda('PENDIENTE · 1 a 9', 'c-ambar')],
  ['10_MAS', celda('PENDIENTE · 10 o más', 'c-ambar')],
  ['0', celda('sin dato', 'c-gris')],
]);

/** Textos fijos de celdas y nodos sin tabla de valores. */
export const FIJOS = Object.freeze({
  direccion: celda('DECIDE', 'c-violeta'),
  bandejaAlDia: celda('al día', 'c-verde'),
  bandejaNodoAlDia: celda('AL DÍA', 'c-verde'),
  githubSin: celda('SIN COMMITS HOY', 'c-gris'),
  sinDatos: celda('SIN DATOS', 'c-rojo'),
  odinSincronizado: 'SINCRONIZADO',
});

/** FORMA §6: nombre de cada rol que se escribe en las frases. */
export const NOMBRE_ROL = tablaCongelada([
  ['ceo_idc', 'CEO IDC'], ['lider', 'Líder de Fábrica'], ['fabrica_pi', 'Fábrica PI'],
  ['desarrollo_pi', 'Desarrollo PI'], ['fabrica_inv', 'Fábrica Inv'], ['desarrollo_inv', 'Desarrollo Inv'],
  ['fabrica_cerebro', 'Fábrica Cerebro'], ['desarrollo_cerebro', 'Desarrollo Cerebro'],
]);

/** Tareas programadas: tienen la forma de un rol (ESPEC v0.23). */
export const NOMBRE_TAREA = tablaCongelada([['auditoria', 'Auditoría'], ['parte_diario', 'Parte diario']]);

/** Quien actúa en un evento: un rol o una tarea programada. */
export const NOMBRE_ACTOR = tablaCongelada([...NOMBRE_ROL, ...NOMBRE_TAREA]);

/** Integraciones externas a las que apunta una llamada de herramienta. */
export const NOMBRE_INTEGRACION = tablaCongelada([
  ['github', 'GitHub'], ['google_mcp', 'Google MCP'], ['vps', 'VPS'], ['cloudflare', 'Cloudflare'], ['telegram', 'Telegram'],
]);

/** FORMA §6: `{repo}` en la frase de COMMIT. */
export const FRASE_REPO = tablaCongelada([
  ['codigo', 'el repo de código'], ['gestion', 'la gestión'], ['odin', 'ODIN'],
]);

/** FORMA §6: `{producto}` en las frases. */
export const NOMBRE_PRODUCTO = tablaCongelada([
  ['pi', 'PI'], ['bi', 'BI'], ['piweb', 'piweb'], ['inversiones', 'Inversiones'], ['cerebro', 'Cerebro IDC'],
]);

/** FORMA §6: etiqueta y color de cada tipo de evento. */
export const ETIQUETA_EVENTO = tablaCongelada([
  ['MENSAJE', celda('MENSAJE', 'c-cian')],
  ['CIERRE', celda('CIERRE', 'c-gris-claro')],
  ['COMMIT', celda('COMMIT', 'c-verde')],
  ['ODIN_SYNC', celda('ODIN-SYNC', 'c-verde')],
  ['CAIDA', celda('CAÍDA', 'c-rojo')],
  ['RECUPERA', celda('RECUPERA', 'c-verde')],
  ['SESION_MSG', celda('SESIÓN', 'c-violeta')],
  ['SESION', celda('HACE', 'c-cian')],
  ['DESPLIEGUE', celda('DESPLIEGUE', 'c-verde')],
  ['INTEGRACION', celda('LLAMADA', 'c-ambar')],
]);

/** Textos fijos de la consola y el pie (FORMA §6, §7). */
export const TEXTOS_FIJOS = Object.freeze({
  sinEventos: 'Sin eventos en las últimas 24 horas.',
  odinSync: 'odin-sync sube ODIN a GitHub',
  pie1: 'Solo lectura · se actualiza cada minuto · última foto {fecha} · Cerebro IDC [009]',
  pieTiempoReal: 'Solo lectura · en tiempo real · última foto {fecha} · Cerebro IDC [009]',
  barraEnVivo: 'EN VIVO · foto {hora}',
  barraReconectando: 'RECONECTANDO · foto {hora}',
  barraSinDatos: 'SIN DATOS DESDE {hora}',
  errorLecturaTiempoReal: 'No se pudo leer la foto. Se reintenta sola.',
  sesionDesconocida: 'Sesión sin rol',
  // un mensaje entre sesiones no muestra su texto (privacidad): solo la flecha, la hora y este tipo
  mensajeSesion: 'SESIÓN',
  vigia: 'vigía',
  sinDestino: '(destino desconocido)',
});
