// @ts-check
/**
 * Pintado del DOM (FORMA §1: cada texto con `textContent`, nunca HTML armado con datos).
 * Solo se escribe `textContent` y se cambian clases de una lista cerrada; los colores
 * salen de las clases `c-*` y jamás de estilos escritos desde el código.
 */
import { horaBogota } from './hora.mjs';
import { CLASES_COLOR, FIJOS } from './textos.mjs';
import { LINEAS } from './mapa.mjs';

const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
const ESTADOS_PAGINA = Object.freeze(['estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja']);
const CLASES_ADMITIDAS = new Set([...CLASES_COLOR, ...ESTADOS_PAGINA, 'oculto', 'linea', 'parpadea']);
const NODOS = Object.freeze([
  'direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi',
  'github', 'fabrica_inv', 'desarrollo_inv', 'produccion', 'fabrica_cerebro', 'desarrollo_cerebro',
]);
const FILAS_CONSOLA = 8;

/**
 * @param {any} doc
 * @param {string} id
 * @returns {any}
 */
function elemento(doc, id) {
  const el = doc.getElementById(id);
  if (el === null || el === undefined) throw new Error(`falta el elemento #${id}`);
  return el;
}

/**
 * @param {unknown} clase
 * @returns {string}
 */
function claseAdmitida(clase) {
  if (typeof clase !== 'string' || !CLASES_ADMITIDAS.has(clase)) throw new TypeError('clase fuera de la lista cerrada');
  return clase;
}

/**
 * Deja como único color el de la clase indicada (o ninguno). Solo admite las clases `c-*`.
 * @param {any} el
 * @param {string | null} color
 */
function colorear(el, color) {
  if (color !== null && !CLASES_COLOR.includes(color)) throw new TypeError('color fuera de la lista cerrada');
  const actual = CLASES_COLOR.find((c) => el.classList.contains(c)) ?? null;
  if (actual === color) return;
  el.classList.remove(...CLASES_COLOR);
  if (color !== null) el.classList.add(color);
}

/**
 * Pone o quita una clase de la lista cerrada, y solo toca la lista si hace falta.
 * @param {any} el
 * @param {string} clase
 * @param {boolean} activa
 */
function fijarClase(el, clase, activa) {
  const admitida = claseAdmitida(clase);
  if (el.classList.contains(admitida) === activa) return;
  el.classList.toggle(admitida, activa);
}

/**
 * Escribe el texto (solo `textContent`) y su color. El texto se escribe solo si cambió:
 * así las regiones `role="status"` no repiten el aviso en cada lectura.
 * @param {any} el
 * @param {string} texto
 * @param {string | null} [color]
 * @returns {boolean} true si el texto cambió
 */
function poner(el, texto, color = null) {
  colorear(el, color);
  if (el.textContent === texto) return false;
  el.textContent = texto;
  return true;
}

/**
 * @param {any} doc
 * @param {string} estado una de las cuatro clases de estado de la página
 */
function estadoPagina(doc, estado) {
  const clase = claseAdmitida(estado);
  if (doc.body.classList.contains(clase) && ESTADOS_PAGINA.every((e) => e === clase || !doc.body.classList.contains(e))) return;
  doc.body.classList.remove(...ESTADOS_PAGINA);
  doc.body.classList.add(clase);
}

/**
 * @param {any} doc
 * @param {number} ahoraMs
 */
export function pintarReloj(doc, ahoraMs) {
  poner(elemento(doc, 'reloj'), horaBogota(ahoraMs));
}

/**
 * @param {any} doc
 * @param {ReadonlyArray<{id: string, linea: {texto: string, color: string}, pausa: boolean}>} nodos
 */
function pintarNodos(doc, nodos) {
  for (const n of nodos) {
    poner(elemento(doc, `nodo-${n.id}-estado`), n.linea.texto, n.linea.color);
    colorear(elemento(doc, `nodo-${n.id}-nombre`), n.pausa ? 'c-gris-claro' : null);
  }
}

/**
 * @param {any} doc
 * @param {{filas: ReadonlyArray<{hora: string, etiqueta: string, color: string, frase: string}>, sinEventos: string | null}} consola
 */
function pintarConsola(doc, consola) {
  for (let i = 0; i < FILAS_CONSOLA; i += 1) {
    const f = consola.filas[i];
    poner(elemento(doc, `fila-${i}-hora`), f?.hora ?? '');
    poner(elemento(doc, `fila-${i}-etiqueta`), f?.etiqueta ?? '', f?.color ?? null);
    poner(elemento(doc, `fila-${i}-frase`), f?.frase ?? '');
    fijarClase(elemento(doc, `fila-${i}`), 'oculto', f === undefined);
  }
  const vacia = elemento(doc, 'consola-vacia');
  poner(vacia, consola.sinEventos ?? '');
  fijarClase(vacia, 'oculto', consola.sinEventos === null);
}

/**
 * Pinta una vista ya armada (`ok: true`).
 * @param {any} doc
 * @param {any} vista
 * @returns {boolean} true si cambió el texto de ESTADO de la cabecera
 */
export function pintarVista(doc, vista) {
  const { cabecera, barra, nodos, consola, pie } = vista;
  const cambioEstado = poner(elemento(doc, 'cab-estado-texto'), cabecera.estado.texto);
  colorear(elemento(doc, 'cab-estado'), cabecera.estado.color);
  poner(elemento(doc, 'cab-bandeja'), cabecera.bandeja.texto, cabecera.bandeja.color);
  poner(elemento(doc, 'cab-odin'), cabecera.odin.texto, cabecera.odin.color);
  poner(elemento(doc, 'barra-estado'), barra.texto, barra.color);
  pintarNodos(doc, nodos);
  pintarConsola(doc, consola);
  poner(elemento(doc, 'pie-1'), pie.linea1);
  estadoPagina(doc, vista.vieja ? 'estado-vieja' : 'estado-viva');
  return cambioEstado;
}

/**
 * «Cargando» y «No se pudo leer la foto»: se vacía todo valor de una foto, sin poner texto
 * en su lugar, y la cabecera dice SIN DATOS (FORMA §8).
 * @param {any} doc
 * @param {'cargando' | 'error'} estado
 * @returns {boolean} true si cambió el texto de ESTADO de la cabecera
 */
export function pintarSinFoto(doc, estado) {
  const cambioEstado = poner(elemento(doc, 'cab-estado-texto'), FIJOS.sinDatos.texto);
  colorear(elemento(doc, 'cab-estado'), FIJOS.sinDatos.color);
  for (const id of ['cab-bandeja', 'cab-odin', 'barra-estado', 'pie-1']) poner(elemento(doc, id), '');
  for (const id of NODOS) {
    poner(elemento(doc, `nodo-${id}-estado`), '');
    colorear(elemento(doc, `nodo-${id}-nombre`), null);
  }
  pintarConsola(doc, { filas: [], sinEventos: null });
  estadoPagina(doc, `estado-${estado}`);
  return cambioEstado;
}

/**
 * Dibuja las 11 líneas fijas con las coordenadas de `mapa.mjs`.
 * @param {any} doc
 */
export function dibujarLineas(doc) {
  const svg = elemento(doc, 'lineas');
  if (svg.childElementCount > 0) return;
  for (const linea of LINEAS) {
    const el = doc.createElementNS(NAMESPACE_SVG, 'polyline');
    el.setAttribute('points', linea.puntos.map((p) => p.join(',')).join(' '));
    el.setAttribute('id', `linea-${linea.id}`);
    el.classList.add(claseAdmitida('linea'));
    svg.appendChild(el);
  }
}

/**
 * Enciende o apaga el parpadeo del punto de ESTADO (la animación vive en el CSS).
 * @param {any} doc
 * @param {boolean} activo
 */
export function marcarParpadeo(doc, activo) {
  const punto = elemento(doc, 'cab-punto');
  fijarClase(punto, 'parpadea', activo);
}
