/**
 * Aviso del calendario de la BVC faltante. Una orden de Trii cuya fecha de operación o de liquidación cae en un año sin filas
 * en `calendario_bvc` rechaza el archivo entero (CALENDARIO_BVC_INCOMPLETO, guardar.ts). Para que no sorprenda, desde el
 * 1-nov del año anterior se avisa del año siguiente; el año en curso se avisa siempre. Módulo puro: el día de hoy (Bogotá,
 * medianoche UTC) y los años cubiertos entran por parámetro; no lee reloj ni base.
 */
const MES_DEL_AVISO = 10; // noviembre (0 = enero)

export const textoFaltaCalendario = (anio: number): string =>
  `Falta el calendario BVC de ${anio}; las importaciones de ese año se rechazarán`;

/** Un texto por cada año sin calendario que ya hay que sembrar: el en curso y, desde el 1-nov, el siguiente. */
export function avisosCalendarioBvc(hoy: Date, aniosCubiertos: ReadonlySet<number>): readonly string[] {
  const anio = hoy.getUTCFullYear();
  const requeridos = hoy.getUTCMonth() >= MES_DEL_AVISO ? [anio, anio + 1] : [anio];
  return requeridos.filter((a) => !aniosCubiertos.has(a)).map(textoFaltaCalendario);
}
