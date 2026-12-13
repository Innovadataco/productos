-- Recomendación con IA (frente R, R1): el tipo de resumen RECOMENDACION, la recomendación que la IA da al simular. Va SOLO, en su
-- propia migración: `prisma migrate deploy` corre cada migration.sql en una transacción y, en PostgreSQL 16, un valor nuevo de un
-- enum no se puede usar en la transacción que lo agrega. Lo que lo use va después. Precedente: 20261126200000_tipo_resumen_simulacion.
-- Escrita a mano (nunca `prisma migrate dev`). Candado: tests/unit/ia/registro/migracion-recomendacion.test.ts.
-- AlterEnum
ALTER TYPE "TipoResumenIa" ADD VALUE 'RECOMENDACION';
