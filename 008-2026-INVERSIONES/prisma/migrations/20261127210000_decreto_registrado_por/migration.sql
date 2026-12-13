-- D1 · el formulario de decretos (/edicion/decretos): «quién registró» cada versión de un decreto, y los instantes que
-- escribe el camino único con la clave de la app pasan a ponerlos la BASE. Escrita a mano (nunca `migrate dev`).
-- ADITIVA: una columna nullable, su llave foránea y su índice, y dos DEFAULT; no toca ni revisa filas.
--
-- 1. dividendo_decretado."registradoPorId" (D-032): nullable POR OBLIGACIÓN. La tabla es de solo inserción y retiro
--    (inv_solo_retiro compara la fila entera salvo "reemplazadoEn"): lo ya registrado no se puede rellenar. Las filas
--    viejas quedan en NULL; la pantalla las muestra como el dueño de la carga o «—». Lo nuevo lo obliga guardar.ts (una
--    prueba), no la base: un CHECK sobre las filas nuevas rompería las viejas. ON DELETE/UPDATE RESTRICT, como el resto.
--    Al retirar una versión, to_jsonb(NEW) - 'reemplazadoEn' no cambia: la columna nueva no estorba a inv_solo_retiro.
-- 2. Los instantes: dividendo_decretado."registradoEn" lo pisa el disparador inv_solo_retiro con now() en cada INSERT (para
--    todo rol, aunque el cliente mande otra hora), así que su DEFAULT queda solo por paridad con Prisma: con
--    `dbgenerated("clock_timestamp()")` el cliente deja de mandar la columna y inv_app no necesita nombrarla (privilegios.sql
--    la deja fuera del GRANT: 42501 si alguien vuelve a `now()`). carga_archivo."cargadoEn" sí la pone el DEFAULT (no hay
--    disparador): lo dejaba Prisma (`@default(now())` lo manda desde el cliente) y ahora lo pone la base.
--    clock_timestamp() y no now(): now() es el inicio de la transacción (60 s en una carga de decretos).
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "dividendo_decretado" ADD COLUMN "registradoPorId" TEXT;
ALTER TABLE "dividendo_decretado" ALTER COLUMN "registradoEn" SET DEFAULT clock_timestamp();
ALTER TABLE "carga_archivo" ALTER COLUMN "cargadoEn" SET DEFAULT clock_timestamp();

-- CreateIndex
CREATE INDEX "dividendo_decretado_registradoPorId_idx" ON "dividendo_decretado"("registradoPorId");

-- AddForeignKey
ALTER TABLE "dividendo_decretado" ADD CONSTRAINT "dividendo_decretado_registradoPorId_fkey" FOREIGN KEY ("registradoPorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
