// El reloj de la base de pruebas (Postgres en la VM de Colima del Mac, que comparten dev y pruebas) no es continuo y puede ir hacia atrás.
// Medido el 07-12 en este Mac con una sonda de solo lectura: corre ~1,2 % rápido y retrocede de golpe entre 103 y 172 ms cada ~10 s
// (21 saltos en ~200 s). pg_sleep no se acortó: en 400 muestras el mínimo fue 253 ms para 250 ms.
// El Líder midió después la VM adelantada entre +180 y +340 ms, en diente de sierra. La spec (D-039 v1.7 §4) habla de un retroceso de hasta ~0,3 s.
// La exposición de una prueba está entre la primera lectura del reloj de la base y el comienzo del sueño, y entre el fin del sueño y la fila.
//
// Regla (spec D-039 v1.7 §4): ninguna prueba ni lógica del producto supone que now() o clock_timestamp() avanzan siempre hacia adelante
// en menos de 1 s. Las pruebas con tiempo usan márgenes o un reloj inyectado.

/** Margen de las pruebas frente a un salto del reloj de la base: 1 s, por la regla; lo medido no pasa de ~0,34 s (adelanto de +340 ms; saltos atrás medidos de 103 a 172 ms). */
export const MARGEN_RELOJ_BASE_MS = 1000;

/** Lo que debe separar la hora de la fila de la del inicio (now()) o de la sentencia (statement_timestamp()), que dan ~0 ms: ya no depende del salto. */
export const UMBRAL_SUENO_MS = 250;

/** Lo que una prueba duerme para que, aun con un salto de `MARGEN_RELOJ_BASE_MS`, la diferencia siga siendo ≥ `UMBRAL_SUENO_MS`. */
export const SUENO_MS = MARGEN_RELOJ_BASE_MS + UMBRAL_SUENO_MS;
