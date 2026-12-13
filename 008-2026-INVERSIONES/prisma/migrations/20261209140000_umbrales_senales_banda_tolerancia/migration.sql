-- NOTA sobre la migración 20261207120000_umbrales_senales (la de F1, que NO se toca: su checksum es el de 56a7f02c6): sus comentarios dicen «cinco umbrales» y
-- «inv_app lee y inserta». Desde esta migración son SEIS umbrales (la tolerancia es el sexto, columna "puntasBandaToleranciaPct", con su CHECK de 0 a 1 en esta
-- migración y no en la de F1), y inv_app SOLO LEE la tabla: docker/migrador/privilegios.sql no le da INSERT hasta F6 (decisión #6 de F2).
-- D-039 E3' T1: la tolerancia de «coinciden» entre las puntas de Jelk y los límites de la banda (señal 7). GATE 1 #4.
-- PROVISIONAL: se valida con una captura de Jelk con el mercado abierto; si la contradice, se cambia el parámetro (una versión nueva de la tabla), no el código.
-- ADITIVA: una columna y una CHECK. La v1 (sembrada por 20261207120000_umbrales_senales, inmutable por disparador) recibe 0,50 por el DEFAULT de la columna;
-- el DEFAULT se retira al final: de la v2 en adelante la tolerancia la da quien edita (F6), sin valor por omisión. Sin UPDATE y sin tocar los cuatro
-- disparadores ni las tres funciones de la tabla (ninguno nombra columnas). Rango de 0 a 1 %: la banda mínima es 1 %, así que la tolerancia nunca la supera.
SET LOCAL lock_timeout = '5s';

ALTER TABLE "umbral_senal_version" ADD COLUMN "puntasBandaToleranciaPct" DECIMAL(5,2) NOT NULL DEFAULT 0.50;
ALTER TABLE "umbral_senal_version" ALTER COLUMN "puntasBandaToleranciaPct" DROP DEFAULT;
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_banda_tolerancia_chk"
  CHECK ("puntasBandaToleranciaPct" >= 0 AND "puntasBandaToleranciaPct" <= 1);
