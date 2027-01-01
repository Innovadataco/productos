/**
 * X devuelve el navegador con el código en la consulta. Es lo único que se toma de la dirección del pedido, y el
 * candado de cabeceras exige que este archivo no tenga nada más y que solo lo importe `servidor.ts`.
 */
export function consultaDe(request: Request): URLSearchParams {
  return new URL(request.url).searchParams;
}
