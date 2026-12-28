// @ts-check
/**
 * Pintado del DOM (FORMA §1: cada texto con `textContent`, nunca HTML armado con datos).
 * Solo se escribe `textContent` y se cambian clases de una lista cerrada; los colores
 * salen de las clases `c-*` y jamás de estilos escritos desde el código.
 */
import { horaBogota } from './hora.mjs';
import { FIJOS, TEXTOS_FIJOS } from './textos.mjs';
import {
  ESTADOS_PAGINA, elemento, claseAdmitida, colorear, fijarClase, poner,
} from './dom.mjs';
import { pintarGrafo, vaciarGrafo } from './grafo-pintar.mjs';
import { cerrarPanel } from './panel.mjs';
import { pintarConteo } from './plegable.mjs';

/** Filas de la lista cronológica a la vista antes de «Ver más» (FORMA §9b.4). */
export const FILAS_VISIBLES = 20;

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

/** El texto de un ítem de la BANDEJA: título y cuerpo si vinieran; sin ellos (lo normal), vacío, no se inventa uno. @param {{titulo: string | null, cuerpo: string | null}} b */
function textoDeItem(b) {
  if (typeof b.titulo !== 'string') return '';
  return typeof b.cuerpo === 'string' && b.cuerpo !== '' ? `${b.titulo}\n\n${b.cuerpo}` : b.titulo;
}

/** Si la lista cronológica está desplegada entera, por documento. @type {WeakMap<object, {abierta: boolean, enlazado: boolean, total: number}>} */
const LISTA = new WeakMap();

/** Muestra las primeras 20 filas, o todas si está desplegada, y pone el texto del botón «Ver más». @param {any} doc */
function aplicarLimite(doc) {
  const est = /** @type {{abierta: boolean, total: number}} */ (LISTA.get(doc));
  const contenedor = elemento(doc, 'filas');
  Array.from(contenedor.children).forEach((fila, i) => fijarClase(fila, 'oculto', !est.abierta && i >= FILAS_VISIBLES));
  const boton = elemento(doc, 'ver-mas');
  const sobran = est.total - FILAS_VISIBLES;
  fijarClase(boton, 'oculto', sobran <= 0);
  poner(boton, est.abierta ? 'Ver menos' : `Ver más (${Math.max(0, sobran)})`);
  boton.setAttribute('aria-expanded', String(est.abierta));
}

/** @param {any} doc */
function estadoLista(doc) {
  let est = LISTA.get(doc);
  if (est === undefined) {
    est = { abierta: false, enlazado: false, total: 0 };
    LISTA.set(doc, est);
  }
  if (!est.enlazado) {
    est.enlazado = true;
    elemento(doc, 'ver-mas').addEventListener('click', () => {
      const actual = /** @type {{abierta: boolean}} */ (LISTA.get(doc));
      actual.abierta = !actual.abierta;
      aplicarLimite(doc);
    });
  }
  return est;
}

/** Claves de las filas de la última foto, por documento (null = aún no hay foto: la primera carga no anima) y cuál clase de entrada toca. @type {WeakMap<object, {claves: Set<string> | null, turno: number}>} */
const ENTRADAS = new WeakMap();
const CLASES_ENTRADA = Object.freeze(['entra-a', 'entra-b']);

/**
 * Marca con `entra-a`/`entra-b` (se alternan para poder repetir la animación) solo la fila de un evento que no estaba en la
 * foto anterior. La primera foto, y la primera tras un error, no marcan nada.
 * @param {any} doc @param {any} contenedor @param {ReadonlyArray<{clave: string}>} filas @param {boolean} hayFoto
 */
function marcarEntradas(doc, contenedor, filas, hayFoto) {
  const est = ENTRADAS.get(doc) ?? { claves: null, turno: 0 };
  filas.forEach((f, i) => {
    const li = contenedor.children[i];
    for (const c of CLASES_ENTRADA) fijarClase(li, c, false);
    if (est.claves === null || est.claves.has(f.clave)) return;
    fijarClase(li, CLASES_ENTRADA[est.turno], true);
    est.turno = 1 - est.turno;
  });
  est.claves = hayFoto ? new Set(filas.map((f) => f.clave)) : null;
  ENTRADAS.set(doc, est);
}

/**
 * @param {any} doc
 * @param {{filas: ReadonlyArray<any>, sinEventos: string | null}} consola
 * @param {boolean} [hayFoto] sin foto (cargando o error) no se marcan entradas y la siguiente carga cuenta como primera
 */
function pintarConsola(doc, consola, hayFoto = true) {
  const contenedor = elemento(doc, 'filas');
  ajustar(contenedor, consola.filas.length, () => crearFila(doc, contenedor));
  consola.filas.forEach((f, i) => pintarFila(contenedor.children[i], f));
  marcarEntradas(doc, contenedor, consola.filas, hayFoto);
  const vacia = elemento(doc, 'consola-vacia');
  poner(vacia, consola.sinEventos ?? '');
  fijarClase(vacia, 'oculto', consola.sinEventos === null);
  estadoLista(doc).total = consola.filas.length;
  aplicarLimite(doc);
  pintarConteo(doc, 'flujo', hayFoto ? consola.filas.length : null);
}

/**
 * Si el foco está en el botón de un plegable que va a desaparecer, lo pasa a la columna lateral (display: none lo dejaría en el cuerpo).
 * @param {any} doc
 * @param {string} seccion
 */
function soltarFoco(doc, seccion) {
  if (doc.activeElement === elemento(doc, `${seccion}-boton`)) elemento(doc, 'lateral').focus?.({ preventScroll: true });
}

/**
 * Lista de ítems (mensajes entre sesiones, BANDEJA): cada uno con su cabecera y, si lo hay, su texto (un mensaje entre
 * sesiones no tiene: es solo «hora · de → para»).
 * @param {any} doc
 * @param {{seccion: string, lista: string}} ids
 * @param {ReadonlyArray<{cabecera: string, texto: string}>} items
 * @param {boolean} [hayFoto] sin foto el conteo del botón queda vacío (no se inventa un 0)
 */
function pintarItems(doc, { seccion, lista }, items, hayFoto = true) {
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
    fijarClase(contenedor.children[i].children[1], 'oculto', it.texto === '');
  });
  if (items.length === 0) soltarFoco(doc, seccion);
  fijarClase(elemento(doc, seccion), 'oculto', items.length === 0);
  pintarConteo(doc, seccion, hayFoto ? items.length : null);
}

/**
 * Escucha la tecla Esc en el documento: cierra el panel abierto (y devuelve el foco) y la fila abierta de la consola.
 * @param {any} doc
 */
export function instalarEscape(doc) {
  doc.addEventListener('keydown', (/** @type {{key?: string}} */ e) => {
    if (e?.key !== 'Escape') return;
    cerrarPanel(doc);
    cerrarFilas(doc);
  });
}

const ESTADO_SIN_DATOS = 'SIN DATOS';
/** Solo el estado de la barra («EN VIVO», «RECONECTANDO», «SIN DATOS»), sin la hora de la foto. @param {string} texto */
const estadoDe = (texto) => (texto.startsWith(ESTADO_SIN_DATOS) ? ESTADO_SIN_DATOS : texto.split(' · ')[0]);

/**
 * Pinta una vista ya armada (`ok: true`).
 * @param {any} doc
 * @param {any} vista
 * @returns {boolean} true si cambió el texto de ESTADO de la cabecera
 */
export function pintarVista(doc, vista) {
  const { cabecera, barra, grafo, consola, pie, mensajes = [], bandeja = [] } = vista;
  const cambioEstado = poner(elemento(doc, 'cab-estado-texto'), cabecera.estado.texto);
  colorear(elemento(doc, 'cab-estado'), cabecera.estado.color);
  poner(elemento(doc, 'cab-bandeja'), cabecera.bandeja.texto, cabecera.bandeja.color);
  poner(elemento(doc, 'cab-odin'), cabecera.odin.texto, cabecera.odin.color);
  poner(elemento(doc, 'barra-estado'), barra.texto, barra.color);
  poner(elemento(doc, 'estado-vivo'), estadoDe(barra.texto));
  // Primero la clase de la página: con el mapa oculto (display: none) el navegador mide todo texto en 0 y no se recortaría nada.
  estadoPagina(doc, vista.vieja ? 'estado-vieja' : 'estado-viva');
  pintarGrafo(doc, grafo, { vieja: vista.vieja === true });
  pintarConsola(doc, consola);
  pintarItems(doc, { seccion: 'mensajes', lista: 'lista-mensajes' },
    mensajes.map((/** @type {any} */ m) => ({ cabecera: `${m.hora} · ${m.de} → ${m.para} · ${TEXTOS_FIJOS.mensajeSesion}`, texto: '' })));
  pintarItems(doc, { seccion: 'bandeja', lista: 'lista-bandeja' },
    bandeja.map((/** @type {any} */ b) => ({ cabecera: b.cabecera, texto: textoDeItem(b) })));
  poner(elemento(doc, 'pie-1'), pie.linea1);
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
  poner(elemento(doc, 'estado-vivo'), estado === 'error' ? ESTADO_SIN_DATOS : '');
  const habiaPanel = cerrarPanel(doc);
  vaciarGrafo(doc);
  pintarConsola(doc, { filas: [], sinEventos: null }, false);
  pintarItems(doc, { seccion: 'mensajes', lista: 'lista-mensajes' }, [], false);
  pintarItems(doc, { seccion: 'bandeja', lista: 'lista-bandeja' }, [], false);
  estadoPagina(doc, `estado-${estado}`);
  // cerrarPanel dejó el foco en #mapa, que este estado oculta: pasa al título de la página.
  if (habiaPanel) elemento(doc, 'titulo-pagina').focus?.({ preventScroll: true });
  return cambioEstado;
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
