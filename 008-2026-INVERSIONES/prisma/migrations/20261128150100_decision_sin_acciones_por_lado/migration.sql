-- REGLA DURA POR LADO: NO_COMPRAR, NO_VENDER y NO_TOCAR son acciones de una REGLA del plan, no de una DECISIÓN (la decisión se toma sobre
-- COMPRAR, VENDER o NO_ACTUAR). Este CHECK lo exige en la base. Va aparte y DESPUÉS de la migración que agrega los valores al enum
-- (20261128150000_accion_plan_no_comprar_vender_tocar): un valor nuevo de un enum no se usa en la transacción en que nace. Ninguna fila
-- existente puede violarlo: los valores son nuevos y ninguna decisión los tiene.
-- REVERSIÓN: ALTER TABLE "decision" DROP CONSTRAINT "decision_accion_no_prohibe_chk"; y quitar su fila del guardián (scripts/verificar-esquema.sql).
ALTER TABLE "decision" ADD CONSTRAINT "decision_accion_no_prohibe_chk" CHECK ("accion" NOT IN ('NO_COMPRAR', 'NO_VENDER', 'NO_TOCAR'));
