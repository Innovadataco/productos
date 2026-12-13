-- Umbrales de las señales del simulador de /operar (D-039 F1): una tabla de SOLO INSERCIÓN, versionada. ADITIVA: una tabla, dos índices, una
-- llave, ocho CHECK, tres funciones, cuatro disparadores y la siembra de la v1; no toca ninguna tabla que ya exista.
--
--  umbral_senal_version  los cinco umbrales de las señales 1, 2, 5 y 7 (dividendo, comisión, historia, diferencia de las puntas y banda de la 7) que edita el dueño (F6). Versión
--                        única (>= 1) con su autor (un disparador exige que sea el dueño), su motivo y la hora de la BASE (copia de
--                        inv_umbral_version_instante). La vigente es la de mayor versión; sin ninguna, las señales con umbral salen SIN_DATO: el
--                        código NO trae valores por omisión. Las CHECK repiten RANGOS_UMBRALES_SENALES (src/operar/senales/umbrales.ts), con su
--                        prueba espejo: tests/unit/operar/senales/umbrales-esquema.test.ts.
--
-- puntasBandaPct (la banda de la señal 7, VB del Líder 07-12: 1 a 50 %, sembrada en 10, sin atarla a la diferencia de las puntas) es un valor GLOBAL
-- hoy: uno solo para todas las especies. La banda de la BVC puede variar por especie o por tipo de subasta; si Jelk ve otra banda en trii, pasa a ser
-- por especie (una tabla o columna por instrumento), y esa migración será otra.
--
-- Rangos aprobados (D-039 spec §2.3): días 1 a 60; comisión 0,10 a 5 %; distancia de la historia 1 a 50 %; diferencia de las puntas 0,10 a 20 %; banda de las puntas 1 a 50 %.
--
-- La siembra v1 (15 días, 1 %, 10 %, 2 % y banda 10 %) va SIN autor: es la única fila con "autorId" nulo. Lo garantizan dos cosas: la CHECK
-- «"autorId" IS NOT NULL OR "version" = 1» y el disparador del autor, que deja pasar el autor nulo solo al dueño de la tabla (el rol que migra).
--
-- Solo inserción: inv_solo_insercion (la función de siempre) rechaza todo UPDATE y DELETE. La hora (inv_umbral_senal_version_instante) la pone
-- la base para todo rol que NO tenga los privilegios del dueño de la tabla. Ambas funciones son SECURITY INVOKER a propósito (en una SECURITY
-- DEFINER, current_user sería el dueño y la regla no se aplicaría a nadie) y con search_path fijo, con pg_temp al final. El dueño (inv_dueno) y el
-- superusuario quedan fuera: pueden desactivar un disparador, así que no son la frontera; el guardián del esquema (scripts/verificar-esquema.sql)
-- detiene el siguiente despliegue si algo de esto falta o cambia.
--
-- Privilegios (docker/migrador/privilegios.sql): inv_app lee y inserta por columna sin "creadaEn"; inv_lectura, inv_ia, inv_precios e inv_alertas
-- NO reciben nada (el valor del umbral queda copiado en cada señal guardada, así que la auditoría no necesita leer esta tabla).
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "umbral_senal_version" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "dividendoDiasAviso" INTEGER NOT NULL,
    "comisionPctAviso" DECIMAL(5,2) NOT NULL,
    "historiaDistanciaPctAviso" DECIMAL(5,2) NOT NULL,
    "puntasDiferenciaPctAviso" DECIMAL(5,2) NOT NULL,
    "puntasBandaPct" DECIMAL(5,2) NOT NULL, -- global hoy (una banda para todas las especies); por especie si trii muestra otra
    "motivo" TEXT NOT NULL,
    "autorId" TEXT,
    "creadaEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "umbral_senal_version_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE UNIQUE INDEX "umbral_senal_version_version_key" ON "umbral_senal_version"("version");
-- CreateIndex
CREATE INDEX "umbral_senal_version_autorId_idx" ON "umbral_senal_version"("autorId");
-- AddForeignKey
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano: Prisma no modela CHECK ni disparadores ─────────────
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_version_chk" CHECK ("version" >= 1);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_dividendo_chk" CHECK ("dividendoDiasAviso" >= 1 AND "dividendoDiasAviso" <= 60);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_comision_chk" CHECK ("comisionPctAviso" >= 0.10 AND "comisionPctAviso" <= 5);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_historia_chk" CHECK ("historiaDistanciaPctAviso" >= 1 AND "historiaDistanciaPctAviso" <= 50);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_puntas_chk" CHECK ("puntasDiferenciaPctAviso" >= 0.10 AND "puntasDiferenciaPctAviso" <= 20);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_banda_chk" CHECK ("puntasBandaPct" >= 1 AND "puntasBandaPct" <= 50);
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_motivo_chk" CHECK ("motivo" ~ '[^[:space:]]' AND char_length("motivo") <= 2000);
-- El autor nulo solo cabe en la v1 (la siembra).
ALTER TABLE "umbral_senal_version" ADD CONSTRAINT "umbral_senal_version_autor_chk" CHECK ("autorId" IS NOT NULL OR "version" = 1);

-- Solo inserción, con la función de siempre.
CREATE TRIGGER "umbral_senal_version_solo_insercion" BEFORE UPDATE OR DELETE ON "umbral_senal_version" FOR EACH ROW EXECUTE FUNCTION "inv_solo_insercion"();

-- La hora de la versión, para todo rol que no tenga los privilegios del dueño (copia exacta de inv_umbral_version_instante).
CREATE FUNCTION "inv_umbral_senal_version_instante"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  NEW."creadaEn" := pg_catalog.clock_timestamp();
  RETURN NEW;
END;
$$;

CREATE TRIGGER "umbral_senal_version_instante" BEFORE INSERT ON "umbral_senal_version" FOR EACH ROW EXECUTE FUNCTION "inv_umbral_senal_version_instante"();

-- El autor de una versión es el dueño de la cuenta (rol DUENO): la familia no firma cambios (SECURITY INVOKER: inv_app lee usuario). Único caso sin
-- autor: la siembra de la v1, que solo inserta el dueño de la tabla (el rol que migra); la CHECK umbral_senal_version_autor_chk la limita a la v1.
CREATE FUNCTION "inv_umbral_senal_version_autor"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."autorId" IS NULL THEN
    IF NOT pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
      RAISE EXCEPTION 'umbral_senal_version: solo el dueño firma una versión de umbrales de las señales' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public."usuario" u WHERE u."id" = NEW."autorId" AND u."rol" = 'DUENO') THEN
    RAISE EXCEPTION 'umbral_senal_version: solo el dueño firma una versión de umbrales de las señales' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "umbral_senal_version_autor" BEFORE INSERT ON "umbral_senal_version" FOR EACH ROW EXECUTE FUNCTION "inv_umbral_senal_version_autor"();

-- La versión es SIEMPRE la siguiente a la mayor (mayor + 1; la v1 de la siembra, con la tabla vacía, es la 1). Sin esto, con la clave de inv_app se inserta la
-- versión 2147483647 (irrevocable: solo inserción), y la numeración queda quemada: el siguiente max+1 desborda el entero. Por eso NO hay un CHECK con tope: quien
-- inserte la versión del tope bloquearía para siempre las siguientes. Rige para todo rol, el dueño incluido. Dos inserciones concurrentes de la misma versión
-- pasan el disparador (ninguna ve a la otra) y la segunda cae en el índice único (23505). SECURITY INVOKER: inv_app lee la tabla con su SELECT general.
CREATE FUNCTION "inv_umbral_senal_version_secuencia"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW."version"::bigint IS DISTINCT FROM (SELECT COALESCE(MAX(u."version"), 0)::bigint + 1 FROM public."umbral_senal_version" u) THEN
    RAISE EXCEPTION 'umbral_senal_version: la versión debe ser la siguiente a la mayor' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "umbral_senal_version_secuencia" BEFORE INSERT ON "umbral_senal_version" FOR EACH ROW EXECUTE FUNCTION "inv_umbral_senal_version_secuencia"();

-- La siembra v1: sin autor, dentro de los rangos. Los umbrales viven en esta tabla, no en el código.
INSERT INTO "umbral_senal_version" ("id", "version", "dividendoDiasAviso", "comisionPctAviso", "historiaDistanciaPctAviso", "puntasDiferenciaPctAviso", "puntasBandaPct", "motivo", "autorId")
VALUES ('umbral-senal-v1', 1, 15, 1, 10, 2, 10, 'Siembra inicial de D-039: valores de partida aprobados, sin autor', NULL);
