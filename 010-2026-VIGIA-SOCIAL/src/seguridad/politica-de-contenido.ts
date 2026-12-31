/**
 * La Content-Security-Policy de todas las respuestas: nada se permite si no está aquí. Los guiones y estilos propios
 * de la página llevan el nonce del pedido.
 *
 * Solo en `next dev`: React usa `eval`, y el panel de errores de Next inserta estilos sin nonce. Ahí el estilo va sin
 * nonce porque, con uno, el navegador ignora `unsafe-inline`.
 */
export function politicaDeContenido(nonce: string, desarrollo: boolean): string {
  const evaluar = desarrollo ? " 'unsafe-eval'" : "";
  const estilos = desarrollo ? "'unsafe-inline'" : `'nonce-${nonce}'`;
  return [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${evaluar}`,
    `style-src 'self' ${estilos}`,
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}
