/**
 * Avisos que la app pega a un mensaje recibido (`cross-session-message`) y que no son del remitente. Lista
 * cerrada, sin regex: la etiqueta de contenido ajeno (en cualquier lugar) y el parrafo «This came from another
 * Claude session...», que solo cuenta si empieza una linea y si lo que queda de esa linea hasta el fin del
 * bloque es un aviso acotado (ver `esAviso`); si no, se conserva todo el texto. Con esto el cuerpo del
 * recibido es el del enviado, y el aviso nunca llega a la foto.
 */
const ETIQUETAS = ['<artifact-content-authored-by-others/>', '<artifact-content-authored-by-others />'];
const INICIO_PARRAFO = 'This came from another Claude session';
const LARGO_MAX_AVISO = 600;

/** El aviso real: la frase fija mas un resto corto, sin parrafos aparte ni etiquetas. */
function esAviso(resto) {
  return resto.length <= LARGO_MAX_AVISO && !resto.includes('\n\n') && !resto.includes('<');
}

/** @returns {number} la posicion donde empieza el aviso (al principio de una linea y hasta el fin, acotado), o -1 */
function inicioDelParrafo(texto) {
  let pos = texto.indexOf(INICIO_PARRAFO);
  while (pos !== -1) {
    if ((pos === 0 || texto[pos - 1] === '\n') && esAviso(texto.slice(pos).trimEnd())) return pos;
    pos = texto.indexOf(INICIO_PARRAFO, pos + 1);
  }
  return -1;
}

/**
 * @param {string} cuerpo el texto entre la apertura y el cierre del tag
 * @returns {string} el cuerpo sin los avisos conocidos y sin espacios en los extremos
 */
export function quitarAvisos(cuerpo) {
  const sinEtiquetas = ETIQUETAS.reduce((texto, etiqueta) => texto.split(etiqueta).join(''), cuerpo);
  const corte = inicioDelParrafo(sinEtiquetas);
  return (corte === -1 ? sinEtiquetas : sinEtiquetas.slice(0, corte)).trim();
}
