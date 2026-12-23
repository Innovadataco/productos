// El botón «Cerrar sesión» de index.html solo tiene sentido con login: con `--login no` no hay sesión que cerrar.
// La página es estática y no sabe en qué modo corre el servidor; por eso el servidor lo quita al servirla.

/** Archivo de la página que lleva el botón. */
export const PAGINA_CON_BOTON = 'index.html';

/** El formulario exacto de index.html (lo fija pruebas/sitio/estructura.test.mjs). */
const FORMULARIO = Buffer.from('<form method="post" action="/logout"><button type="submit">Cerrar sesión</button></form>\n');

/**
 * @param {Buffer} datos index.html tal como está en disco
 * @returns {Buffer} los mismos bytes sin el formulario; si no está, el mismo búfer (nada que quitar)
 */
export function quitarBotonSalir(datos) {
  const i = datos.indexOf(FORMULARIO);
  if (i === -1) return datos;
  return Buffer.concat([datos.subarray(0, i), datos.subarray(i + FORMULARIO.length)]);
}
