-- Comisión de dividendo de Trii (INV-SPEC-28): la categoría de caja del ajuste que descuenta la comisión que Trii cobra
-- de cada dividendo (COMISION_DIVIDENDO_TRII: ajuste de caja atado a su dividendo por referenciaEvidencia; no toca la
-- tabla dividendo) y el tipo de fuente del CSV del dueño con los netos reales (REGISTRO_COMISION_DIVIDENDOS). Van solos,
-- en su propia migración, como en C1 y en los rendimientos del fondo: un valor nuevo de un enum no se puede usar en la
-- misma transacción en que nace, y la migración siguiente (20261227230100_comision_dividendo_check) lo usa en un CHECK.
-- AlterEnum
ALTER TYPE "CategoriaAjusteCaja" ADD VALUE 'COMISION_DIVIDENDO_TRII';

-- AlterEnum
ALTER TYPE "TipoFuente" ADD VALUE 'REGISTRO_COMISION_DIVIDENDOS';
