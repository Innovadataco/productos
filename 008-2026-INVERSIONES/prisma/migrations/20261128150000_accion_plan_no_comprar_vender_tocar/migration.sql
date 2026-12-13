-- REGLA DURA POR LADO (veredicto S4): tres acciones nuevas del plan. NO_COMPRAR frena la compra de la especie, NO_VENDER frena la venta
-- (salvo que se cumpla una condicional VENDER de la misma especie) y NO_TOCAR frena las dos. NO_ACTUAR se queda por compatibilidad
-- («mantener hasta…», también se registra y se mide) y para el motor del veredicto es «sin efecto».
-- Va SOLO (sin otra sentencia que use los valores): un valor nuevo de un enum no se puede usar en la transacción en que nace. Ningún dato se mapea.
-- REVERSIÓN (a mano, con la base respaldada; Postgres no deja quitar un valor de un enum con DROP VALUE: se recrea el tipo):
-- 1. Cambiar o borrar (como dueño) toda fila de regla_plan y de decision cuya accion sea NO_COMPRAR, NO_VENDER o NO_TOCAR.
-- 2. Recrear el enum AccionPlan solo con COMPRAR, VENDER y NO_ACTUAR (CREATE TYPE con un nombre nuevo), con ALTER COLUMN … USING en regla_plan y decision.
--    Si algún CHECK menciona 'NO_ACTUAR'::"AccionPlan" (decision_cantidad_chk), soltarlo antes y reponerlo después.
-- 3. Borrar el tipo viejo (DROP TYPE) y darle al nuevo el nombre «AccionPlan».
-- 4. Dejar el guardián de esquema (scripts/verificar-esquema.sql) con el enum AccionPlan en ['COMPRAR', 'VENDER', 'NO_ACTUAR'].
-- AlterEnum
ALTER TYPE "AccionPlan" ADD VALUE 'NO_COMPRAR';
ALTER TYPE "AccionPlan" ADD VALUE 'NO_VENDER';
ALTER TYPE "AccionPlan" ADD VALUE 'NO_TOCAR';
