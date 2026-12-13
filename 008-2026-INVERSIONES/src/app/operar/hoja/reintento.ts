/**
 * El contador de «Reintentar» de la hoja de vida (H10-REV MEDIO-2), puro. Un enlace a la MISMA URL con ancla solo desplaza la página y no recarga; sin ancla
 * recarga pero vuelve arriba del informe. Con `&reintento=n+1#hoja` la URL cambia (el navegador recarga) y el ancla deja la hoja a la vista. El número
 * no significa nada para la base: es un entero de 0 a `TOPE_REINTENTO` y lo que no lo sea vale 0; al llegar al tope vuelve a 1, así el enlace nunca
 * repite la URL en que ya está.
 */
export const TOPE_REINTENTO = 99;

/** El valor crudo de `?reintento=` (texto, lista o nada) como entero de 0 a `TOPE_REINTENTO`: solo dígitos; un exceso se acota; lo demás, 0. */
export function leerReintento(valor: unknown): number {
  if (typeof valor !== "string" || !/^\d+$/.test(valor)) return 0;
  return Math.min(Number(valor), TOPE_REINTENTO);
}

/** El enlace de «Reintentar» desde el intento `actual`. */
export const enlaceDeReintento = (especie: string, actual: number): string =>
  `/operar?especie=${encodeURIComponent(especie)}&reintento=${(actual % TOPE_REINTENTO) + 1}#hoja`;
