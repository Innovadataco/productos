-- INV-SPEC-18 (D-041) · los movimientos ESPERADOS y su parámetro. ADITIVA: dos tablas nuevas, un índice único parcial, cuatro llaves (tres hacia tablas que ya
-- existen), veintidós CHECK (diecisiete en los esperados y cinco en el parámetro), una función, dos disparadores de la tabla de esperados, uno del parámetro y la siembra de
-- la v1; no toca ninguna fila ni ninguna tabla que ya exista (solo toma, al crear sus llaves, el candado corto de las tablas que referencia). Se escribió a mano sobre lo que Prisma genera (schema.prisma, modelos
-- MovimientoEsperado y ParametroEsperadosVersion): Prisma no modela los CHECK, el índice parcial ni los disparadores.
--
--  movimiento_esperado         una ESTIMACIÓN (nunca caja ni parte de un total: la SPEC 20 la confirma) calculada desde el decreto VIGENTE, nunca desde Yahoo. Genérica:
--                              `tipo` = 'DIVIDENDO' por CHECK (texto, no enum: otro tipo será otra migración). `clave` es el sha256 (hex) de la clave natural SIN la versión;
--                              `version` >= 1. De SOLO INSERCIÓN y retiro: inv_solo_retiro('calculadoEn') para TODOS los roles, el dueño y el superusuario incluidos (lo que se
--                              inserta nace vigente y con la hora de la base; nada se borra ni se edita; lo único que cambia es el retiro, una vez, sin tocar nada más; lo
--                              retirado no se reabre). Una sola versión vigente por (tipo, clave) (índice parcial) y la misma versión no se repite (índice único). Una
--                              versión nueva retira a la anterior en la MISMA transacción: para todo rol que NO tenga los privilegios del dueño, un CONSTRAINT TRIGGER
--                              diferido exige, al cerrar, la versión siguiente vigente de la misma clave (copia de inv_decretos_retiro_sucesor).
--                              CERO columnas cifradas: no hay nada privado (ni cantidades reales en las pruebas); la cantidad es la tenencia, no un dato personal de la fila.
--                              `monedaDecreto` y NO `moneda`: la moneda del decreto (COP o USD) no es la «moneda» de las demás tablas, que la migración *_moneda_usd_solo_decretos
--                              deja en COP con un CHECK `<tabla>_moneda_cop_chk`. Ese sufijo está RESERVADO: tests/unit/datos-oficiales/decretos/espejo-check.test.ts exige una sola
--                              migración con él y tests/integracion/reglas-datos-oficiales.test.ts lista cada restricción `%_moneda_cop_chk` de la base; por eso la de aquí se llama
--                              `movimiento_esperado_moneda_decreto_chk`.
--                              `movimientoRealId` (el movimiento real que confirmará la SPEC 20) nace con un CHECK IS NULL y SIN llave: la SPEC 20 lo cambia en su migración.
--                              `retencionDividendoId` (el pago real del que se aprendió la tasa) va SIN llave a propósito: la reversión de una carga puede borrar ese pago y una
--                              llave RESTRICT la bloquearía; es solo trazabilidad.
--  parametro_esperados_version la banda de tolerancia para confirmar (la usa la SPEC 20: toleranciaPct, 2,00 %, o toleranciaPesos, $2.000) y la retención por defecto en %
--                              (NULA en la v1: «sin dato», nunca un número fijo en el código). Versionada, de SOLO INSERCIÓN (inv_solo_insercion), con quién (autorId, nulo en
--                              la v1 sembrada) y por qué (motivo), como las demás tablas de versión. La v1 la SIEMBRA ESTA MIGRACIÓN (sin autor). Una versión nueva la inserta
--                              solo el dueño de la base (inv_dueno): inv_app solo lee (docker/migrador/privilegios.sql). El CHECK de la retención por defecto es 0 <= pct < 100
--                              (NO <= 100: con 100 el módulo ya la trata como «no informado»).
--
-- Tipos (los fijan tests/integracion/esperados-esquema.test.ts y scripts/verificar-esquema.sql, `tipos_columnas`): los montos NUMERIC(24,6) (18 cifras enteras y 6 decimales:
-- sobra para todo el PIB de Colombia, unos 2·10^15 pesos), la tasa NUMERIC(12,10) (sale del módulo redondeada a 10 decimales), el valor por acción NUMERIC(20,6) como el del decreto,
-- la cantidad BIGINT (el tope de la tenencia). Lo que no cabe se rechaza con «numeric field overflow» / «out of range»; nunca se redondea en silencio.
--
-- Coherencia por estado y moneda (CHECK): los estados que se guardan son ESPERADO, SIN_DERECHO, ANULADO y REVISAR («vencido» es una condición de lectura; CONFIRMADO llega con la
-- SPEC 20, que ampliará el CHECK en su migración). Solo REVISAR lleva motivo. SIN_DERECHO (cantidad 0), ANULADO y REVISAR no afirman ningún monto, ninguna retención ni ninguna TRM.
-- ESPERADO tiene cantidad > 0 y bruto; sus pesos son todos nulos (USD sin ninguna TRM, provisional) o brutoCop y netoCop juntos; netoCop = brutoCop − retencionCop. Un decreto
-- en COP no tiene TRM ni es provisional; uno en USD trae la TRM junto con los pesos, y sin TRM es provisional. Los montos son >= 0 y nunca NaN (NaN > 0 es verdadero en PostgreSQL).
-- Nada compara bruto con valorPorAccion × cantidad: el módulo lo calcula y la prueba de ida y vuelta lo ata; una columna que lo repita solo daría un segundo lugar donde fallar.
--
-- Orden de bloqueos: las llaves se crean en este orden: instrumento, dividendo_decretado (lo que ya hacen el servicio de alertas y la migración de decretos), después la tabla de parámetros
-- (nueva) y, al final, usuario. NO reordenarla. Una sola transacción: o entra todo o no entra nada. lock_timeout de 5 s: si una carga en curso retiene «instrumento» o
-- «dividendo_decretado», la migración revierte entera (P3009; produccion.md §10) en vez de dejar esperando a las escrituras.
--
-- La función inv_esperados_retiro_sucesor es SECURITY INVOKER (dentro de una SECURITY DEFINER, current_user sería el dueño y nadie quedaría alcanzado) y con search_path fijo, con
-- pg_temp al final. El dueño (inv_dueno: el migrador y el CLI) y el superusuario quedan fuera: pueden desactivar un disparador, así que no son la frontera; el guardián del esquema
-- (scripts/verificar-esquema.sql) detiene el siguiente despliegue si algo de esto falta, cambia o queda deshabilitado, o si inv_app, inv_ia, inv_precios, inv_alertas o inv_lectura
-- son miembros del dueño.
--
-- Privilegios (docker/migrador/privilegios.sql; lista única de la prueba: scripts/verificar-privilegios.sql): inv_dueno es el dueño; inv_app lee (el SELECT general), inserta por
-- COLUMNA sin calculadoEn, reemplazadoEn ni movimientoRealId, y actualiza solo reemplazadoEn (el retiro); del parámetro, solo lee. Nadie tiene DELETE, TRUNCATE ni REFERENCES.
-- inv_precios, inv_alertas, inv_ia e inv_lectura NO reciben NADA (si el ciclo diario de precios llega a escribir esperados, será otra migración y otra decisión).
--
-- Reversa por código (una migración aditiva no se revierte con Prisma; esto es lo que habría que correr como dueño, con las tablas vacías o sin ellas ya en uso):
--   DROP TABLE movimiento_esperado;  DROP TABLE parametro_esperados_version;  DROP FUNCTION inv_esperados_retiro_sucesor();
-- (y quitar sus filas del guardián del esquema y de la matriz de privilegios, que de lo contrario detendrían el siguiente despliegue).
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "parametro_esperados_version" (
    "id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "toleranciaPct" DECIMAL(5,2) NOT NULL,
    "toleranciaPesos" DECIMAL(20,2) NOT NULL,
    "retencionPorDefectoPct" DECIMAL(5,2),
    "motivo" TEXT NOT NULL,
    "autorId" TEXT,
    "creadaEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    CONSTRAINT "parametro_esperados_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "movimiento_esperado" (
    "id" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "clave" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "instrumentoId" TEXT NOT NULL,
    "tipoDividendo" "TipoDividendo" NOT NULL,
    "fechaAnuncio" DATE NOT NULL,
    "cuota" SMALLINT NOT NULL,
    "decretoId" TEXT NOT NULL,
    "decretoVersion" INTEGER NOT NULL,
    "estado" TEXT NOT NULL,
    "motivo" TEXT,
    "fechaDerecho" DATE NOT NULL,
    "fechaPago" DATE NOT NULL,
    "cantidad" BIGINT NOT NULL,
    "cantidadFija" BOOLEAN NOT NULL,
    "monedaDecreto" "Moneda" NOT NULL,
    "valorPorAccion" DECIMAL(20,6) NOT NULL,
    "bruto" DECIMAL(24,6),
    "brutoCop" DECIMAL(24,6),
    "retencionCop" DECIMAL(24,6),
    "netoCop" DECIMAL(24,6),
    "retencionOrigen" TEXT NOT NULL,
    "retencionTasa" DECIMAL(12,10),
    "retencionDividendoId" TEXT,
    "trmValor" DECIMAL(20,8),
    "trmDesde" DATE,
    "provisional" BOOLEAN NOT NULL,
    "parametrosVersionId" TEXT,
    "calculoVersion" INTEGER NOT NULL DEFAULT 1,
    "movimientoRealId" TEXT,
    "calculadoEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),
    "reemplazadoEn" TIMESTAMPTZ(6),
    CONSTRAINT "movimiento_esperado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parametro_esperados_version_version_key" ON "parametro_esperados_version"("version");
-- CreateIndex
CREATE INDEX "parametro_esperados_version_autorId_idx" ON "parametro_esperados_version"("autorId");
-- CreateIndex
CREATE UNIQUE INDEX "movimiento_esperado_version_key" ON "movimiento_esperado"("tipo", "clave", "version");
-- CreateIndex
CREATE INDEX "movimiento_esperado_instrumentoId_fechaPago_idx" ON "movimiento_esperado"("instrumentoId", "fechaPago");
-- CreateIndex
CREATE INDEX "movimiento_esperado_decretoId_idx" ON "movimiento_esperado"("decretoId");
-- CreateIndex
CREATE INDEX "movimiento_esperado_parametrosVersionId_idx" ON "movimiento_esperado"("parametrosVersionId");

-- AddForeignKey (en el orden de candados: instrumento, dividendo_decretado, el parámetro y, al final, usuario)
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_instrumentoId_fkey" FOREIGN KEY ("instrumentoId") REFERENCES "instrumento"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_decretoId_fkey" FOREIGN KEY ("decretoId") REFERENCES "dividendo_decretado"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_parametrosVersionId_fkey" FOREIGN KEY ("parametrosVersionId") REFERENCES "parametro_esperados_version"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "usuario"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano · parametro_esperados_version (tabla nueva: los CHECK nacen validados) ─────────────
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_version_chk" CHECK ("version" >= 1);
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_tolerancia_pct_chk" CHECK ("toleranciaPct" >= 0 AND "toleranciaPct" <= 100);
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_tolerancia_pesos_chk" CHECK ("toleranciaPesos" >= 0 AND "toleranciaPesos" <> 'NaN');
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_retencion_chk" CHECK ("retencionPorDefectoPct" IS NULL OR ("retencionPorDefectoPct" >= 0 AND "retencionPorDefectoPct" < 100));
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_motivo_chk" CHECK ("motivo" ~ '[^[:space:]]' AND char_length("motivo") <= 2000);

-- Solo inserción, con la función de siempre (inv_solo_insercion).
CREATE TRIGGER "parametro_esperados_version_solo_insercion" BEFORE UPDATE OR DELETE ON "parametro_esperados_version" FOR EACH ROW EXECUTE FUNCTION "inv_solo_insercion"();

-- La siembra v1: sin autor, dentro de los rangos. La banda de tolerancia (2,00 % o $2.000) vive en esta tabla, no en el código; la retención por defecto es NULA (sin dato).
INSERT INTO "parametro_esperados_version" ("id", "version", "toleranciaPct", "toleranciaPesos", "retencionPorDefectoPct", "motivo", "autorId")
VALUES ('parametro-esperados-v1', 1, 2.00, 2000, NULL, 'Siembra inicial de INV-SPEC-18: banda de tolerancia aprobada y retención por defecto sin dato, sin autor', NULL);

-- ───────────── Escrito a mano · movimiento_esperado ─────────────
-- Lo que identifica al esperado: tipo, clave (sha256 hexadecimal) y versiones >= 1.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_tipo_chk" CHECK ("tipo" = 'DIVIDENDO');
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_clave_chk" CHECK ("clave" ~ '^[0-9a-f]{64}$');
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_versiones_chk" CHECK ("version" >= 1 AND "decretoVersion" >= 1 AND "calculoVersion" >= 1);
-- Como el decreto: nunca la fracción de una escisión, cuota de 1 a 12 y fechas finitas y en orden (anuncio <= ex <= pago).
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_tipo_dividendo_chk" CHECK ("tipoDividendo" <> 'FRACCION_ESCISION');
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_cuota_chk" CHECK ("cuota" BETWEEN 1 AND 12);
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_fechas_chk"
  CHECK (isfinite("fechaAnuncio") AND isfinite("fechaDerecho") AND isfinite("fechaPago") AND "fechaAnuncio" <= "fechaDerecho" AND "fechaDerecho" <= "fechaPago");
-- El estado y el motivo: solo REVISAR lleva motivo, de una lista cerrada.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_estado_chk" CHECK ("estado" IN ('ESPERADO', 'SIN_DERECHO', 'ANULADO', 'REVISAR'));
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_motivo_chk"
  CHECK (("estado" = 'REVISAR') = ("motivo" IS NOT NULL) AND ("motivo" IS NULL OR "motivo" IN ('TENENCIA_NEGATIVA', 'DECRETO_REPETIDO')));
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_cantidad_chk"
  CHECK (("estado" <> 'ESPERADO' OR "cantidad" > 0) AND ("estado" <> 'SIN_DERECHO' OR "cantidad" = 0));
-- Los montos: positivo el valor, >= 0 los demás, y ninguno NaN.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_valores_chk"
  CHECK ("valorPorAccion" > 0 AND "valorPorAccion" <> 'NaN'
    AND ("bruto" IS NULL OR ("bruto" >= 0 AND "bruto" <> 'NaN'))
    AND ("brutoCop" IS NULL OR ("brutoCop" >= 0 AND "brutoCop" <> 'NaN'))
    AND ("retencionCop" IS NULL OR ("retencionCop" >= 0 AND "retencionCop" <> 'NaN'))
    AND ("netoCop" IS NULL OR ("netoCop" >= 0 AND "netoCop" <> 'NaN')));
-- Fuera de ESPERADO no se afirma ningún monto, ninguna retención ni ninguna TRM.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_sin_montos_chk"
  CHECK ("estado" = 'ESPERADO' OR ("bruto" IS NULL AND "brutoCop" IS NULL AND "retencionCop" IS NULL AND "netoCop" IS NULL AND "retencionTasa" IS NULL
    AND "retencionOrigen" = 'SIN_DATO' AND "retencionDividendoId" IS NULL AND "trmValor" IS NULL AND "trmDesde" IS NULL AND NOT "provisional"));
-- ESPERADO: con bruto; los pesos o todos nulos (USD sin ninguna TRM) o brutoCop y netoCop juntos; neto = bruto − retención.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_esperado_chk"
  CHECK ("estado" <> 'ESPERADO' OR ("bruto" IS NOT NULL AND ("brutoCop" IS NULL) = ("netoCop" IS NULL) AND ("brutoCop" IS NOT NULL OR "retencionCop" IS NULL)));
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_neto_chk"
  CHECK ("netoCop" IS NULL OR "netoCop" = "brutoCop" - COALESCE("retencionCop", 0));
-- La retención: de dónde sale y su tasa (fracción en [0, 1)); SIN_DATO es justo la que no trae tasa; hay retención en pesos justo cuando hay tasa y bruto en pesos; solo la
-- APRENDIDA apunta al pago real del que salió.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_retencion_chk"
  CHECK ("retencionOrigen" IN ('APRENDIDA', 'POR_DEFECTO', 'SIN_DATO')
    AND ("retencionOrigen" = 'SIN_DATO') = ("retencionTasa" IS NULL)
    AND ("retencionTasa" IS NULL OR ("retencionTasa" >= 0 AND "retencionTasa" < 1))
    AND ("retencionCop" IS NOT NULL) = ("retencionTasa" IS NOT NULL AND "brutoCop" IS NOT NULL)
    AND ("retencionDividendoId" IS NULL OR "retencionOrigen" = 'APRENDIDA'));
-- La moneda del decreto (DIV-USD): un decreto en COP no tiene TRM ni es provisional.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_moneda_decreto_chk"
  CHECK ("monedaDecreto" = 'USD' OR ("trmValor" IS NULL AND "trmDesde" IS NULL AND NOT "provisional"));
-- Uno en USD trae la TRM (positiva, con su desde) junto con los pesos; sin TRM, un ESPERADO es provisional.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_usd_trm_chk"
  CHECK ("monedaDecreto" = 'COP' OR (
    ("brutoCop" IS NOT NULL) = ("trmValor" IS NOT NULL)
    AND ("trmValor" IS NULL) = ("trmDesde" IS NULL)
    AND ("trmValor" IS NULL OR ("trmValor" > 0 AND "trmValor" <> 'NaN' AND isfinite("trmDesde")))
    AND ("estado" <> 'ESPERADO' OR "trmValor" IS NOT NULL OR "provisional")));
-- Preparado para la SPEC 20: hoy ningún esperado apunta a un movimiento real (sin llave).
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_movimiento_real_chk" CHECK ("movimientoRealId" IS NULL);

-- Una sola versión vigente por (tipo, clave); retirada la anterior, entra la siguiente. La misma versión no se repite (índice único de Prisma, arriba).
CREATE UNIQUE INDEX "movimiento_esperado_vigente_key" ON "movimiento_esperado" ("tipo", "clave") WHERE "reemplazadoEn" IS NULL;

-- Solo inserción y retiro para TODOS los roles (la función es la de la migración *_datos_oficiales; la hora del cálculo la pone la base).
CREATE TRIGGER "movimiento_esperado_retiro" BEFORE INSERT OR UPDATE OR DELETE ON "movimiento_esperado" FOR EACH ROW EXECUTE FUNCTION "inv_solo_retiro"('calculadoEn');

-- Un retiro de un no dueño trae su sucesora (copia de inv_decretos_retiro_sucesor): sin esto, con UPDATE de "reemplazadoEn" inv_app retiraría el esperado vigente sin
-- crear el siguiente y el esperado desaparecería de las lecturas (que solo miran los vigentes). Se comprueba al cerrar la transacción, para que el camino único pueda retirar
-- primero e insertar después. SECURITY INVOKER (inv_app lee la tabla con su SELECT general).
CREATE FUNCTION "inv_esperados_retiro_sucesor"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NULL;
  END IF;
  IF OLD."reemplazadoEn" IS NULL AND NEW."reemplazadoEn" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.movimiento_esperado s
    WHERE s.tipo = NEW.tipo AND s.clave = NEW.clave AND s.version = NEW.version + 1 AND s."reemplazadoEn" IS NULL
  ) THEN
    RAISE EXCEPTION '%: no se retira una versión sin crear la siguiente', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "movimiento_esperado_retiro_sucesor"
  AFTER UPDATE ON "movimiento_esperado"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "inv_esperados_retiro_sucesor"();
