/**
 * El salto de precio, en un solo lugar para las dos zonas de /operar que lo mencionan (la decisión y la tabla de ±2 %): la etiqueta del
 * rótulo y el aviso del borde. Dice un hecho: la tabla del salto de precio se infirió de la historia (src/bolsa/tick.ts) y en los bordes
 * (5.000 y 10.000) y sobre $ 100.000 se usó el paso mayor, que no está verificado. Sin imports: lo usan componentes de cliente.
 */
export const ETIQUETA_TICK = "Tabla del salto de precio";
export const AVISO_TICK_EN_BORDE =
  "Un precio cae en un borde de la tabla del salto de precio (5.000 o 10.000) o pasa de $ 100.000: se usó el paso mayor, que no está verificado.";
