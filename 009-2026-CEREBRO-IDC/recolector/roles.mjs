/**
 * Texto libre de la BANDEJA -> rol de la lista cerrada (ESPECIFICACION §4.3).
 * Sin nombres de personas: lo que no esta en la tabla da `null`.
 */
import { congelar } from './resultado.mjs';

const LARGO_MAXIMO = 120;

/** Tabla en forma normalizada: nombres actuales y anteriores de INICIO. */
const TABLA = congelar({
  'ceo idc': 'ceo_idc',
  'lider de fabrica': 'lider',
  'lider fabrica': 'lider',
  'ceo proteccion infantil': 'lider',
  'ceo dev': 'lider',
  'ceo pi': 'lider',
  'fabrica pi': 'fabrica_pi',
  'desarrollo pi': 'desarrollo_pi',
  'fabrica inv': 'fabrica_inv',
  'ceo inversiones': 'fabrica_inv',
  'desarrollo inv': 'desarrollo_inv',
  'fabrica inversiones': 'desarrollo_inv',
  'fabrica cerebro': 'fabrica_cerebro',
  'desarrollo cerebro': 'desarrollo_cerebro',
});

/**
 * Forma normalizada: NFC, sin tildes, minusculas, sin lo que va entre
 * parentesis, sin un sufijo final ` [ref]` (1 a 12 alfanumericos), solo letras y numeros separados por un
 * espacio, sin articulo. Un corchete que no es ese sufijo vuelve la clave imposible de casar (`corchete`).
 * @param {unknown} texto
 * @returns {string} cadena vacia si no es texto
 */
export function limpiarTexto(texto) {
  if (typeof texto !== 'string') return '';
  return texto
    .normalize('NFC')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\([^)]*\)?/g, ' ')
    .replace(/\s+\[[a-z0-9]{1,12}\]\s*$/, ' ')
    .replace(/[[\]]/g, ' corchete ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^(el|la) /, '');
}

/**
 * @param {unknown} texto
 * @returns {string | null} un valor de la lista `rol`, o `null`
 */
export function normalizarRol(texto) {
  if (typeof texto !== 'string' || texto.length > LARGO_MAXIMO) return null;
  const clave = limpiarTexto(texto);
  return Object.hasOwn(TABLA, clave) ? TABLA[clave] : null;
}

/** Prefijos de titulo que SOLO los tokens por rol aceptan (lista cerrada): «ELIMINAR · <rol>» cuenta para ese rol. */
const PREFIJOS_TOKENS = ['eliminar'];

/**
 * Como `normalizarRol`, pero con la regla del prefijo de los tokens por rol (contrato monitor-4 v0.7): la clave limpia empieza por un prefijo de
 * `PREFIJOS_TOKENS` seguido de un espacio y el resto es un rol de la TABLA. Sin prefijo, o con un resto que no es rol (o el prefijo solo, o al final), da `null`.
 * Solo la usa `crearRolDe` (tokens): el monitor, la BANDEJA y los mensajes siguen con `normalizarRol`, que no cambia.
 * @param {unknown} texto
 * @returns {string | null} un valor de la lista `rol`, o `null`
 */
export function rolDeTituloTokens(texto) {
  const directo = normalizarRol(texto);
  if (directo !== null || typeof texto !== 'string' || texto.length > LARGO_MAXIMO) return directo;
  const clave = limpiarTexto(texto);
  const prefijo = PREFIJOS_TOKENS.find((p) => clave.startsWith(`${p} `));
  if (prefijo === undefined) return null;
  const resto = clave.slice(prefijo.length + 1);
  return Object.hasOwn(TABLA, resto) ? TABLA[resto] : null;
}

/** Carpeta de proyecto de la sesion -> Desarrollo del producto (la carpeta sola no distingue Fabrica de Desarrollo). */
const DESARROLLO_DE_CARPETA = [
  [/inv-008/i, 'desarrollo_inv'],
  [/cerebro/i, 'desarrollo_cerebro'],
  [/(?:^|-)pi(?:-|\.|$)/i, 'desarrollo_pi'],
];

/**
 * Rol de una sesion SIN linea ROL, deducido: primero por los nombres visibles que se le conocen (el
 * `from-name` con que la anuncian los mensajes que envio y el titulo que se puso), y si ninguno es un rol,
 * por la carpeta de su proyecto (inv-008 -> Desarrollo Inv, pi -> Desarrollo PI, cerebro -> Desarrollo
 * Cerebro). La carpeta de la gestion no basta para elegir entre los roles de la Fabrica: da `null`.
 * @param {{carpeta?: string|null, nombres?: ReadonlyArray<string|null|undefined>}} datos
 * @returns {string|null}
 */
export function deducirRol({ carpeta = null, nombres = [] }) {
  for (const n of nombres) {
    const rol = normalizarRol(n);
    if (rol !== null) return rol;
  }
  if (typeof carpeta !== 'string' || /gestion-de-proyectos/i.test(carpeta)) return null;
  return DESARROLLO_DE_CARPETA.find(([re]) => re.test(carpeta))?.[1] ?? null;
}

/**
 * Resuelve el rol de una sesion: la linea ROL manda; si no hay, se deduce.
 * @param {{sesiones: Record<string, {carpeta?: string|null, titulo?: string|null, tarea?: string|null}>, nombres?: Record<string, string>}} estado
 * @param {Map<string, string>} roles sesion -> rol de las lineas ROL
 * @returns {(id: string) => {rol: string|null, deducido: boolean}}
 */
export function crearResolvedor(estado, roles) {
  const memo = new Map();
  return (id) => {
    if (!memo.has(id)) {
      const delLog = roles.get(id);
      if (delLog !== undefined) memo.set(id, { rol: delLog, deducido: false });
      else {
        const s = estado.sesiones[id];
        const rol = deducirRol({ carpeta: s?.carpeta ?? null, nombres: [estado.nombres?.[id], s?.titulo] });
        memo.set(id, { rol, deducido: rol !== null });
      }
    }
    return memo.get(id);
  };
}
