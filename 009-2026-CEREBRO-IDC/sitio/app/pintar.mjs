// @ts-check
/**
 * Pintado del DOM (FORMA §1: cada texto con `textContent`, nunca HTML armado con datos).
 * Solo se escribe `textContent` y se cambian clases de una lista cerrada; los colores
 * salen de las clases `c-*` y jamás de estilos escritos desde el código.
 */
import { horaBogota } from './hora.mjs';
import { CLASES_COLOR, FIJOS, TEXTOS_FIJOS } from './textos.mjs';
import { LINEAS } from './mapa.mjs';

const NAMESPACE_SVG = 'http://www.w3.org/2000/svg';
const ESTADOS_PAGINA = Object.freeze(['estado-cargando', 'estado-error', 'estado-viva', 'estado-vieja']);
const CLASES_ADMITIDAS = new Set([
  ...CLASES_COLOR, ...ESTADOS_PAGINA, 'oculto', 'linea', 'parpadea',
  'fila-consola', 'fila-boton', 'hora', 'etiqueta-ev', 'frase', 'texto-ev', 'detalle', 'item', 'item-cabecera', 'item-texto', 'en-produccion',
]);
const ROLES_CON_PANEL = Object.freeze([
  'ceo_idc', 'lider', 'fabrica_pi', 'desarrollo_pi', 'fabrica_inv', 'desarrollo_inv', 'fabrica_cerebro', 'desarrollo_cerebro',
]);
const NODOS = Object.freeze([
  'direccion', 'ceo_idc', 'bandeja', 'lider', 'fabrica_pi', 'desarrollo_pi',
  'github', 'fabrica_inv', 'desarrollo_inv', 'produccion', 'fabrica_cerebro', 'desarrollo_cerebro',
]);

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
 * Escribe el texto sin tocar el color del elemento.
 * @param {any} el
 * @param {string} texto
 */
function escribirSinColor(el, texto) {
  if (el.textContent !== texto) el.textContent = texto;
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
 * Panel de la última acción de un rol (FORMA §6.1): con acción, el nodo recibe el foco y el panel lleva
 * hora y texto; sin acción, no hay panel. Todo con `textContent`.
 * @param {any} doc
 * @param {string} id
 * @param {{hora: string, texto: string} | null} accion
 */
function pintarPanel(doc, id, accion) {
  const panel = elemento(doc, `nodo-${id}-panel`);
  const nodo = elemento(doc, `nodo-${id}`);
  poner(panel, accion === null ? '' : `${accion.hora} · ${accion.texto}`);
  panel.hidden = accion === null;
  if (accion === null) {
    nodo.removeAttribute('tabindex');
    nodo.removeAttribute('aria-describedby');
  } else {
    nodo.setAttribute('tabindex', '0');
    nodo.setAttribute('aria-describedby', `nodo-${id}-panel`);
  }
}

/**
 * @param {any} doc
 * @param {ReadonlyArray<{id: string, linea: {texto: string, color: string}, pausa: boolean, accion?: {hora: string, texto: string} | null}>} nodos
 */
function pintarNodos(doc, nodos) {
  for (const n of nodos) {
    poner(elemento(doc, `nodo-${n.id}-estado`), n.linea.texto, n.linea.color);
    colorear(elemento(doc, `nodo-${n.id}-nombre`), n.pausa ? 'c-gris-claro' : null);
    if (ROLES_CON_PANEL.includes(n.id)) pintarPanel(doc, n.id, n.accion ?? null);
  }
}

/** Deja `padre` con exactamente `n` hijos: crea los que faltan y quita los que sobran. */
function ajustar(padre, n, crear) {
  while (padre.childElementCount < n) padre.appendChild(crear());
  while (padre.childElementCount > n) padre.removeChild(padre.lastElementChild);
}

/** @param {any} doc @param {string} clase @param {string} [etiqueta] */
function nuevo(doc, etiqueta, clase) {
  const el = doc.createElement(etiqueta);
  el.classList.add(claseAdmitida(clase));
  return el;
}

/** @param {any} fila */
function cerrarFila(fila) {
  fila.children[0].setAttribute('aria-expanded', 'false');
  fila.children[1].hidden = true;
}

/** Cierra todas las filas abiertas de la consola (Esc). @param {any} doc */
export function cerrarFilas(doc) {
  for (const fila of Array.from(elemento(doc, 'filas').children)) cerrarFila(fila);
}

/** Abre la fila o la cierra; una sola abierta a la vez. */
function alternar(contenedor, fila) {
  const abierta = fila.children[0].getAttribute('aria-expanded') === 'true';
  for (const otra of Array.from(contenedor.children)) cerrarFila(otra);
  if (abierta) return;
  fila.children[0].setAttribute('aria-expanded', 'true');
  fila.children[1].hidden = false;
}

/**
 * Una fila de la consola: un botón con hora, etiqueta, frase y texto, y debajo el texto completo.
 * @param {any} doc
 * @param {any} contenedor
 */
function crearFila(doc, contenedor) {
  const fila = nuevo(doc, 'li', 'fila-consola');
  const boton = nuevo(doc, 'button', 'fila-boton');
  boton.setAttribute('type', 'button');
  boton.setAttribute('aria-expanded', 'false');
  for (const clase of ['hora', 'etiqueta-ev', 'frase', 'texto-ev']) boton.appendChild(nuevo(doc, 'span', clase));
  boton.addEventListener('click', () => alternar(contenedor, fila));
  const detalle = nuevo(doc, 'div', 'detalle');
  detalle.hidden = true;
  fila.appendChild(boton);
  fila.appendChild(detalle);
  return fila;
}

/**
 * @param {any} fila
 * @param {{hora: string, etiqueta: string, color: string, frase: string, texto: string | null, completo: string | null, clave: string}} f
 */
function pintarFila(fila, f) {
  const boton = fila.children[0];
  const [hora, etiqueta, frase, texto] = Array.from(boton.children);
  if (fila.getAttribute('data-clave') !== f.clave) {
    fila.setAttribute('data-clave', f.clave);
    cerrarFila(fila);
  }
  poner(hora, f.hora);
  poner(etiqueta, f.etiqueta, f.color);
  poner(frase, f.frase);
  poner(texto, f.texto === null ? '' : `· ${f.texto}`);
  fijarClase(texto, 'en-produccion', f.enProduccion === true);
  boton.disabled = f.completo === null;
  poner(fila.children[1], f.completo ?? '');
}

/**
 * @param {any} doc
 * @param {{filas: ReadonlyArray<any>, sinEventos: string | null}} consola
 */
function pintarConsola(doc, consola) {
  const contenedor = elemento(doc, 'filas');
  ajustar(contenedor, consola.filas.length, () => crearFila(doc, contenedor));
  consola.filas.forEach((f, i) => pintarFila(contenedor.children[i], f));
  const vacia = elemento(doc, 'consola-vacia');
  poner(vacia, consola.sinEventos ?? '');
  fijarClase(vacia, 'oculto', consola.sinEventos === null);
}

/**
 * Lista de ítems de texto (mensajes entre sesiones, BANDEJA): cada uno con su cabecera y su texto.
 * @param {any} doc
 * @param {{seccion: string, lista: string}} ids
 * @param {ReadonlyArray<{cabecera: string, texto: string}>} items
 */
function pintarItems(doc, { seccion, lista }, items) {
  const contenedor = elemento(doc, lista);
  ajustar(contenedor, items.length, () => {
    const item = nuevo(doc, 'li', 'item');
    item.appendChild(nuevo(doc, 'div', 'item-cabecera'));
    item.appendChild(nuevo(doc, 'div', 'item-texto'));
    return item;
  });
  items.forEach((it, i) => {
    poner(contenedor.children[i].children[0], it.cabecera);
    poner(contenedor.children[i].children[1], it.texto);
  });
  fijarClase(elemento(doc, seccion), 'oculto', items.length === 0);
}

/**
 * Escucha la tecla Esc en el documento: cierra la fila abierta de la consola.
 * @param {any} doc
 */
export function instalarEscape(doc) {
  doc.addEventListener('keydown', (/** @type {{key?: string}} */ e) => {
    if (e?.key === 'Escape') cerrarFilas(doc);
  });
}

/**
 * Pinta una vista ya armada (`ok: true`).
 * @param {any} doc
 * @param {any} vista
 * @returns {boolean} true si cambió el texto de ESTADO de la cabecera
 */
export function pintarVista(doc, vista) {
  const { cabecera, barra, nodos, consola, pie, mensajes = [], bandeja = [] } = vista;
  const cambioEstado = poner(elemento(doc, 'cab-estado-texto'), cabecera.estado.texto);
  colorear(elemento(doc, 'cab-estado'), cabecera.estado.color);
  poner(elemento(doc, 'cab-bandeja'), cabecera.bandeja.texto, cabecera.bandeja.color);
  poner(elemento(doc, 'cab-odin'), cabecera.odin.texto, cabecera.odin.color);
  poner(elemento(doc, 'barra-estado'), barra.texto, barra.color);
  pintarNodos(doc, nodos);
  pintarConsola(doc, consola);
  pintarItems(doc, { seccion: 'mensajes', lista: 'lista-mensajes' },
    mensajes.map((/** @type {any} */ m) => ({ cabecera: `${m.hora} · ${m.de} → ${m.para}`, texto: m.texto })));
  pintarItems(doc, { seccion: 'bandeja', lista: 'lista-bandeja' },
    bandeja.map((/** @type {any} */ b) => ({ cabecera: b.cabecera, texto: b.cuerpo === '' ? b.titulo : `${b.titulo}\n\n${b.cuerpo}` })));
  poner(elemento(doc, 'pie-1'), pie.linea1);
  estadoPagina(doc, vista.vieja ? 'estado-vieja' : 'estado-viva');
  return cambioEstado;
}

/**
 * «Cargando» y «No se pudo leer la foto»: se vacía todo valor de una foto, sin poner texto
 * en su lugar, y la cabecera dice SIN DATOS (FORMA §8).
 * @param {any} doc
 * @param {'cargando' | 'error'} estado
 * @param {boolean} [tiempoReal] con la conexión en vivo, el aviso de error dice «Se reintenta sola.»
 * @returns {boolean} true si cambió el texto de ESTADO de la cabecera
 */
export function pintarSinFoto(doc, estado, tiempoReal = false) {
  if (tiempoReal) escribirSinColor(elemento(doc, 'aviso-error'), TEXTOS_FIJOS.errorLecturaTiempoReal);
  const cambioEstado = poner(elemento(doc, 'cab-estado-texto'), FIJOS.sinDatos.texto);
  colorear(elemento(doc, 'cab-estado'), FIJOS.sinDatos.color);
  for (const id of ['cab-bandeja', 'cab-odin', 'barra-estado', 'pie-1']) poner(elemento(doc, id), '');
  for (const id of NODOS) {
    poner(elemento(doc, `nodo-${id}-estado`), '');
    colorear(elemento(doc, `nodo-${id}-nombre`), null);
    if (ROLES_CON_PANEL.includes(id)) pintarPanel(doc, id, null);
  }
  pintarConsola(doc, { filas: [], sinEventos: null });
  pintarItems(doc, { seccion: 'mensajes', lista: 'lista-mensajes' }, []);
  pintarItems(doc, { seccion: 'bandeja', lista: 'lista-bandeja' }, []);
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
