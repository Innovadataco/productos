-- La «Fecha y hora» del CSV de Trii es la hora en que se PUSO la orden, no la de ejecución: la columna se llama como lo que es.
-- Solo renombra; no toca datos (las fechas ya guardadas se recalculan aparte, no aquí). Ninguna regla de acceso por columna nombra `ejecutadaEn`.
ALTER TABLE "orden" RENAME COLUMN "ejecutadaEn" TO "puestaEn";
