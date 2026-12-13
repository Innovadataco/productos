-- REVERSIÓN (a mano, con la base respaldada; Postgres no deja quitar un valor de un enum con DROP VALUE: se recrea el tipo):
-- 1. Anular o borrar los decretos en USD (como dueño): ninguna fila de dividendo_decretado puede quedar con moneda USD.
-- 2. DROP de los 6 CHECK «*_moneda_cop_chk» (instrumento, movimiento_caja, orden, dividendo, ajuste_caja y precio_cierre).
-- 3. Recrear el enum Moneda solo con COP (CREATE TYPE con un nombre nuevo), con ALTER COLUMN … USING en las 7 tablas (las 6 de arriba y dividendo_decretado), soltando y reponiendo el DEFAULT 'COP' de cada columna.
-- 4. Borrar el tipo viejo (DROP TYPE) y darle al nuevo el nombre «Moneda».
-- 5. Dejar el guardián de esquema (scripts/verificar-esquema.sql, etiquetas del enum Moneda) en ['COP'].
-- ADVERTENCIA: no aplicar la primera migración sin la segunda con la app activa (sin los CHECK, la base deja guardar un precio, una orden o un cobro «en USD» que ningún código convierte).
-- DIV-USD: el USD es SOLO de los decretos de dividendo (dividendo_decretado). Las demás tablas con "moneda" (instrumento, movimiento_caja, orden,
-- dividendo, ajuste_caja y precio_cierre) siguen siendo en pesos: todo el código que las lee y las suma supone COP, y con el enum ampliado la
-- base dejaría guardar un precio, una orden o un cobro «en USD» sin que nadie lo convirtiera. Cada una lleva su CHECK; las filas de hoy son
-- todas COP (el enum solo tenía COP), así que nacen validadas. dividendo_decretado no lleva CHECK: su enum son COP y USD.
ALTER TABLE "instrumento" ADD CONSTRAINT "instrumento_moneda_cop_chk" CHECK ("moneda" = 'COP');
ALTER TABLE "movimiento_caja" ADD CONSTRAINT "movimiento_caja_moneda_cop_chk" CHECK ("moneda" = 'COP');
ALTER TABLE "orden" ADD CONSTRAINT "orden_moneda_cop_chk" CHECK ("moneda" = 'COP');
ALTER TABLE "dividendo" ADD CONSTRAINT "dividendo_moneda_cop_chk" CHECK ("moneda" = 'COP');
ALTER TABLE "ajuste_caja" ADD CONSTRAINT "ajuste_caja_moneda_cop_chk" CHECK ("moneda" = 'COP');
ALTER TABLE "precio_cierre" ADD CONSTRAINT "precio_cierre_moneda_cop_chk" CHECK ("moneda" = 'COP');
