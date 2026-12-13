-- D-038 · simulaciones guardadas: la tabla simulacion_guardada. ADITIVA: una tabla, su índice único, su llave, 15 CHECK, dos funciones y tres
-- disparadores; no toca ninguna tabla que ya exista (solo la llave hacia usuario).
--
-- Una fila por cada «Simular» del DUEÑO que termina bien, como auditoría: las entradas, el precio usado con su fuente, las versiones, el resultado
-- de las dos pestañas, la semilla y la huella. El número (`SIM-000123`) es un BIGSERIAL de la base (secuencia simulacion_guardada_numero_seq; UNIQUE;
-- una transacción que falla deja un hueco, y no se oculta) y la hora sale de clock_timestamp() en la misma transacción. El contenido va en claro
-- (jsonb), como las órdenes: hoy solo se cifran identificadores y secretos, y el simulador no lee ninguno.
--
-- Solo inserción, de verdad: el disparador simulacion_guardada_solo_insercion rechaza todo UPDATE y todo DELETE (por fila) y simulacion_guardada_sin_truncate
-- rechaza TRUNCATE (por sentencia; un UPDATE masivo o un TRUNCATE CASCADE desde usuario también se frenan). Es PROPIO, no inv_solo_insercion: SIN la
-- salida `inv.reversion` (ni siquiera el dueño la usa: para corregir algo se hace una simulación nueva) y con un mensaje FIJO, sin NEW ni OLD (el DETAIL
-- de Postgres traería la fila al registro). El dueño de la tabla (inv_dueno) y el superusuario pueden desactivar un disparador, así que no son la
-- frontera: el guardián del esquema (scripts/verificar-esquema.sql) detiene el siguiente despliegue si algo de esto falta, cambia o se deshabilita, y
-- los permisos (privilegios.sql) no le dan UPDATE, DELETE ni TRUNCATE a nadie: inv_app inserta POR COLUMNA, sin numero ni creadaEn.
--
-- La inserción (inv_simulacion_guardada_insercion): el usuario debe ser el DUEÑO de la cuenta (rol DUENO); la familia simula sin guardar, así que
-- nunca llega a insertar (es un cinturón). Para todo rol que no tenga los privilegios del dueño de la tabla, la hora la pone la base
-- (clock_timestamp()), aunque llegue otra. SECURITY INVOKER a propósito y con search_path fijo, con pg_temp al final.
--
-- Sin llaves hacia las tablas de precios: precio_negocio y precio_intradia se borran por retención (depurar.ts), así que el precio y sus horas se COPIAN
-- al jsonb `precio`. instrumentoId va sin llave (limpiar-especies); lo único con llave es usuarioId (RESTRICT): no se borra un usuario con auditoría.
--
-- Los CHECK de forma, de tope y de tamaño espejan los topes de src/operar/simulador/validar.ts y la forma de entrada.ts (la especie, `^[a-z0-9-]{1,64}$`).
-- Quién lee: inv_lectura (el rol de lectura del Líder) solo esta tabla; la escribe inv_app. docker/migrador/privilegios.sql.
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "simulacion_guardada" (
    "id" TEXT NOT NULL,
    "numero" BIGSERIAL NOT NULL,
    "creadaEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "usuarioId" TEXT NOT NULL,
    "instrumentoId" TEXT NOT NULL,
    "nemotecnico" TEXT NOT NULL,
    "lado" TEXT NOT NULL,
    "cantidad" BIGINT NOT NULL,
    "precioLimite" DECIMAL(20,6) NOT NULL,
    "comisionista" TEXT NOT NULL,
    "saldo" DECIMAL(20,6),
    "fuentePrecio" TEXT NOT NULL,
    "precioUsado" DECIMAL(20,6),
    "semilla" INTEGER NOT NULL,
    "trayectorias" INTEGER NOT NULL,
    "huella" TEXT NOT NULL,
    "formato" TEXT NOT NULL,
    "entradas" JSONB NOT NULL,
    "precio" JSONB NOT NULL,
    "versiones" JSONB NOT NULL,
    "resultado" JSONB NOT NULL,

    CONSTRAINT "simulacion_guardada_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "simulacion_guardada_numero_key" ON "simulacion_guardada"("numero");

-- CreateIndex
CREATE INDEX "simulacion_guardada_usuarioId_creadaEn_idx" ON "simulacion_guardada"("usuarioId", "creadaEn");

-- AddForeignKey
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano: Prisma no modela CHECK ni disparadores ─────────────
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_numero_chk" CHECK ("numero" >= 1);
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_lado_chk" CHECK ("lado" IN ('COMPRAR', 'VENDER'));
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_comisionista_chk" CHECK ("comisionista" IN ('TRII', 'AV'));
-- Los topes son los del simulador (validar.ts): por encima de 10^13 el dato se considera corrupto.
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_cantidad_chk" CHECK ("cantidad" > 0 AND "cantidad" < 10000000000000);
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_precio_limite_chk" CHECK ("precioLimite" > 0 AND "precioLimite" < 10000000000000);
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_saldo_chk" CHECK ("saldo" IS NULL OR ("saldo" >= 0 AND "saldo" < 10000000000000));
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_fuente_chk" CHECK ("fuentePrecio" IN ('ESCRITO_TRII', 'YAHOO', 'ULTIMO_CIERRE', 'SIN_CIERRE'));
-- Sin cierre no hay precio usado, y con una fuente sí: el nulo y SIN_CIERRE van juntos.
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_precio_usado_chk" CHECK (("fuentePrecio" = 'SIN_CIERRE') = ("precioUsado" IS NULL) AND ("precioUsado" IS NULL OR ("precioUsado" > 0 AND "precioUsado" < 10000000000000)));
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_instrumento_chk" CHECK ("instrumentoId" ~ '^[a-z0-9-]{1,64}$');
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_nemotecnico_chk" CHECK (char_length("nemotecnico") BETWEEN 1 AND 40);
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_huella_chk" CHECK ("huella" ~ '^[0-9a-f]{64}$');
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_formato_chk" CHECK ("formato" ~ '^simulacion-guardada-v[1-9][0-9]{0,2}$');
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_reproduccion_chk" CHECK ("semilla" >= 0 AND "trayectorias" BETWEEN 1 AND 100000);
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_json_chk" CHECK (jsonb_typeof("entradas") = 'object' AND jsonb_typeof("precio") = 'object' AND jsonb_typeof("versiones") = 'object' AND jsonb_typeof("resultado") = 'object');
-- Tope de tamaño de cada jsonb (en bytes de su texto): 8 KiB las entradas, 4 KiB el precio, 8 KiB las versiones y 64 KiB el resultado.
ALTER TABLE "simulacion_guardada" ADD CONSTRAINT "simulacion_guardada_tamano_chk" CHECK (octet_length("entradas"::text) <= 8192 AND octet_length("precio"::text) <= 4096 AND octet_length("versiones"::text) <= 8192 AND octet_length("resultado"::text) <= 65536);

-- Solo inserción: UPDATE y DELETE por fila, TRUNCATE por sentencia. Sin salida. El mensaje es fijo (ni NEW ni OLD: no lleva datos).
CREATE FUNCTION "inv_simulacion_guardada_inmutable"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'La tabla simulacion_guardada es de solo inserción: no se edita, no se borra ni se vacía (para corregir, se simula de nuevo)'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "simulacion_guardada_solo_insercion" BEFORE UPDATE OR DELETE ON "simulacion_guardada" FOR EACH ROW EXECUTE FUNCTION "inv_simulacion_guardada_inmutable"();
CREATE TRIGGER "simulacion_guardada_sin_truncate" BEFORE TRUNCATE ON "simulacion_guardada" FOR EACH STATEMENT EXECUTE FUNCTION "inv_simulacion_guardada_inmutable"();

-- La inserción: solo del dueño de la cuenta (rol DUENO) y con la hora de la base (para todo rol que no sea el dueño de la tabla).
CREATE FUNCTION "inv_simulacion_guardada_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."usuario" u WHERE u."id" = NEW."usuarioId" AND u."rol" = 'DUENO') THEN
    RAISE EXCEPTION 'simulacion_guardada: solo el dueño guarda simulaciones' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    NEW."creadaEn" := clock_timestamp();
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "simulacion_guardada_insercion" BEFORE INSERT ON "simulacion_guardada" FOR EACH ROW EXECUTE FUNCTION "inv_simulacion_guardada_insercion"();
