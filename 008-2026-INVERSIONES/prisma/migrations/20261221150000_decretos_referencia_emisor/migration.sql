-- INV-SPEC-17 / D-042 · la referencia oficial de un decreto puede ser la página del emisor de la especie, y la especie guarda su dominio.
-- Se escribió a mano: Prisma no modela los CHECK. La columna sí está en schema.prisma (Instrumento.dominioEmisor).
--
-- VA SIN CARGAS EN CURSO y la despliega el Líder de Fábrica con desplegar-prod.sh, no esta sesión de desarrollo. NO se pausa antes: desplegar-prod.sh se
-- niega si existe la marca de pausa. El propio despliegue toma el candado propio (una carga en curso lo tiene: el despliegue no arranca) y, al migrar, baja
-- la app y el respaldo diario (docs/despliegue/produccion.md, §4 paso 3 y §10). Solo se detienen la app y el respaldo (scripts/desplegar-prod.sh, líneas
-- 1208 y 1215): siguen corriendo ia, alertas, precios y vigía, y una transacción larga suya sobre «instrumento» puede agotar los 5 s del lock_timeout; entonces
-- la migración revierte entera, el despliegue queda P3009 y se reintenta tras el procedimiento de §10. El ADD CONSTRAINT revisa toda la tabla de decretos y,
-- como las demás migraciones, falla si no consigue el candado en 5 s (lock_timeout) en vez de dejar esperando a las escrituras. Una sola transacción: o entra
-- todo o no entra nada. Orden de bloqueos: esta migración toma «instrumento» y luego «dividendo_decretado»; NO reordenarla (el servicio de alertas toma
-- «instrumento» y luego «dividendo_decretado» al insertar en «alerta»).
--
-- (a) instrumento."dominioEmisor": texto NULO y SIN valor por omisión (la gran mayoría de las especies no tiene dominio; un fondo nunca lo tiene).
--     Lo escribe SOLO el dueño de la base (inv_dueno, un UPDATE puntual del Líder con autorización de Jelk); inv_app lo LEE con su SELECT general
--     y no tiene UPDATE ni INSERT sobre instrumento. SIN GRANT nuevos (docker/migrador/privilegios.sql solo gana su comentario de riesgo
--     residual): inv_ia, inv_alertas e inv_precios leen instrumento por columna y ninguna es esta.
-- (b) instrumento_dominio_emisor_chk: nulo, o de una ACCION con el formato de un dominio (minúsculas, etiquetas LDH de 1 a 63, al menos dos, la
--     última solo de letras, sin punycode «xn--», hasta 253 caracteres). Solo FORMATO: la heurística de los sufijos genéricos (com.co, gov.co…)
--     es de la app (src/datos-oficiales/decretos/dominio-emisor.ts).
-- (c) dividendo_decretado_referencia_chk pasa de «solo la SFC o la BVC» a un CHECK de FORMATO: hasta 500 caracteres y un https genérico (host en
--     minúscula con punto, sin usuario, puerto ni IP, y ruta no vacía) o el radicado de la SFC (sfc:<radicado>). Es un SUPERCONJUNTO del anterior:
--     Aun así el ADD CONSTRAINT SÍ valida TODAS las filas de la tabla (con un candado fuerte mientras lo hace: por eso va con las cargas detenidas)
--     y las cumplen porque el nuevo es superconjunto del anterior; no cambia ninguna fila. Qué dominio respalda cada referencia (SFC, BVC o el del
--     emisor de la especie) lo decide el camino de escritura (src/datos-oficiales/decretos/guardar.ts), que conoce la especie.
--
-- Riesgo residual (declarado en docker/migrador/privilegios.sql): SIN función ni disparador que compare la referencia con el dominio de la especie.
-- Con la clave de inv_app se puede insertar un decreto con un https de formato válido de OTRO dominio (la base lo acepta; lo rechaza la app al
-- escribir y sale como texto al pintar). Tampoco hay historial del dominio.
-- Los patrones de aquí son los mismos, carácter por carácter, de src/datos-oficiales/decretos/filas.ts (REFERENCIAS_OFICIALES) y de
-- src/datos-oficiales/decretos/dominio-emisor.ts; tests/unit/datos-oficiales/decretos/espejo-check.test.ts los compara. El guardián
-- (scripts/verificar-esquema.sql) exige las dos definiciones exactas.
SET LOCAL lock_timeout = '5s';

-- (a)
ALTER TABLE "instrumento" ADD COLUMN "dominioEmisor" TEXT;

-- (b)
ALTER TABLE "instrumento" ADD CONSTRAINT "instrumento_dominio_emisor_chk"
  CHECK ("dominioEmisor" IS NULL OR (
    tipo = 'ACCION'
    AND "dominioEmisor" ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'
    AND position('xn--' in "dominioEmisor") = 0
    AND char_length("dominioEmisor") <= 253));

-- (c)
ALTER TABLE "dividendo_decretado" DROP CONSTRAINT "dividendo_decretado_referencia_chk";
ALTER TABLE "dividendo_decretado" ADD CONSTRAINT "dividendo_decretado_referencia_chk"
  CHECK (char_length("referenciaOficial") <= 500 AND (
    "referenciaOficial" ~ '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}/[A-Za-z0-9._~/?=&%#:+-]+$'
    OR "referenciaOficial" ~ '^sfc:[A-Za-z0-9._-]{1,60}$'));
