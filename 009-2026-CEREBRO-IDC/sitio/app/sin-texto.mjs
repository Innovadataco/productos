// @ts-check
/**
 * Privacidad: la foto ya no lleva texto escrito por sesiones (llega `null`) y la página tampoco lo pinta aunque
 * llegara. `cerrarFoto` devuelve una copia con todo texto libre en `null` y deja lo cerrado: horas, tipos,
 * de → para, estados, cantidades, la herramienta y el sha corto de un DESPLIEGUE. No muta la entrada.
 */

/** @param {unknown} v @returns {v is Record<string, any>} */
const esObjeto = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

/** @param {unknown} nodo */
const nodoCerrado = (nodo) => (esObjeto(nodo) && 'ultima_texto' in nodo ? { ...nodo, ultima_texto: null } : nodo);

/** @param {unknown} item */
const itemCerrado = (item) => (esObjeto(item) ? { ...item, titulo: null, cuerpo: null } : item);

/** @param {unknown} ev */
function eventoCerrado(ev) {
  if (!esObjeto(ev)) return ev;
  const texto = ev.tipo === 'DESPLIEGUE' ? ev.texto : null;
  return { ...ev, texto, detalle: null, objetivo: null };
}

/**
 * @param {unknown} foto
 * @returns {unknown} la foto sin texto de sesión (la misma entrada si no es una foto)
 */
export function cerrarFoto(foto) {
  if (!esObjeto(foto)) return foto;
  const nodos = esObjeto(foto.nodos) ? Object.fromEntries(Object.entries(foto.nodos).map(([k, v]) => [k, nodoCerrado(v)])) : foto.nodos;
  return {
    ...foto,
    nodos,
    bandeja: Array.isArray(foto.bandeja) ? foto.bandeja.map(itemCerrado) : foto.bandeja,
    eventos: Array.isArray(foto.eventos) ? foto.eventos.map(eventoCerrado) : foto.eventos,
  };
}
