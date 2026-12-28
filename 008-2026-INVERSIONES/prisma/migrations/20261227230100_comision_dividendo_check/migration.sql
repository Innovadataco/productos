-- Comisión de dividendo de Trii (INV-SPEC-28): todo ajuste de caja COMISION_DIVIDENDO_TRII lleva la referencia
-- dividendo:<id> (en minúsculas y dígitos, como los id de Prisma) y un monto que no sea NaN (NaN <> 0 es verdadero en
-- PostgreSQL y el CHECK monto <> 0 de la tabla lo dejaría pasar).
-- El IS NOT NULL va explícito: con referencia NULL la regex da NULL y un CHECK acepta NULL.
-- El signo NO se fija en la base: el ajuste estimado es negativo, pero una corrección sobre un estimado (el neto real
-- de Trii contra el estimado) puede ser positiva.
-- La tabla ya tiene filas: el CHECK nace NOT VALID y se valida en esta misma migración. Prisma aplica el archivo en una
-- sola transacción, así que el bloqueo del ADD CONSTRAINT se mantiene durante el VALIDATE: por eso el lock_timeout de 5 s
-- (si otra transacción tiene la tabla ocupada, la migración falla pronto en vez de dejar a los lectores esperando).
SET LOCAL lock_timeout = '5s';
ALTER TABLE "ajuste_caja" ADD CONSTRAINT "ajuste_caja_comision_dividendo_chk" CHECK ("categoria" <> 'COMISION_DIVIDENDO_TRII' OR ("referenciaEvidencia" IS NOT NULL AND "referenciaEvidencia" ~ '^dividendo:[a-z0-9]+$' AND "monto" <> 'NaN')) NOT VALID;
ALTER TABLE "ajuste_caja" VALIDATE CONSTRAINT "ajuste_caja_comision_dividendo_chk";
