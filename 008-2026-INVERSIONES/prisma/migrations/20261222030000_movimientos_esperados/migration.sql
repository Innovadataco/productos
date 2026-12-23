-- INV-SPEC-18 (D-041) · los movimientos ESPERADOS y su parámetro. ADITIVA: dos tablas nuevas, dos índices únicos parciales (los vigentes por clave y por clave natural), cuatro llaves (tres hacia tablas que ya
-- existen), veintiocho CHECK (veintidós en los esperados y seis en el parámetro), tres funciones, cuatro disparadores de la tabla de esperados (uno de ellos diferido), uno del parámetro y la siembra de
-- la v1; no toca ninguna fila ni ninguna tabla que ya exista (solo toma, al crear sus llaves, el candado corto de las tablas que referencia). Se escribió a mano sobre lo que Prisma genera (schema.prisma, modelos
-- MovimientoEsperado y ParametroEsperadosVersion): Prisma no modela los CHECK, los índices parciales ni los disparadores.
--
--  movimiento_esperado         una ESTIMACIÓN (nunca caja ni parte de un total: la SPEC 20 la confirma) calculada desde el decreto VIGENTE, nunca desde Yahoo. Genérica:
--                              `tipo` = 'DIVIDENDO' por CHECK (texto, no enum: otro tipo será otra migración). `clave` es el sha256 (hex) de la clave natural SIN la versión;
--                              `version` >= 1. De SOLO INSERCIÓN y retiro: inv_solo_retiro('calculadoEn') para TODOS los roles, el dueño y el superusuario incluidos (lo que se
--                              inserta nace vigente y con la hora de la base; nada se borra ni se edita; lo único que cambia es el retiro, una vez, sin tocar nada más; lo
--                              retirado no se reabre). Una sola versión vigente por (tipo, clave) (índice parcial) y también una sola por clave NATURAL (tipo, instrumento, tipo de dividendo,
--                              fecha de anuncio y cuota: otro índice parcial, porque dos hash distintos podrían describir lo mismo) y la misma versión no se repite (índice único). La
--                              versión de lo que inserta un rol que NO sea el dueño la exige la base (inv_esperados_version_secuencia: la siguiente a la mayor de la clave, contando las
--                              retiradas) y la versión tiene un tope (version <= 100000) para todos: sin eso, con la clave de inv_app se inserta una fila vigente con la versión
--                              2147483647 y el recálculo de esa clave desborda el INTEGER para siempre. Una versión nueva retira a la anterior en la MISMA transacción: para todo rol que NO tenga los privilegios del dueño, un CONSTRAINT TRIGGER
--                              diferido exige, al cerrar, la versión siguiente vigente de la misma clave (copia de inv_decretos_retiro_sucesor).
--                              La `clave` de lo que inserta un rol que NO sea el dueño la exige la base igual que la versión: inv_esperados_clave_natural (disparador movimiento_esperado_clave_natural, BEFORE
--                              INSERT por fila) rechaza con check_violation (23514, «la clave no corresponde a sus campos naturales») toda fila cuya `clave` no sea el sha256 (hex) del JSON canónico de
--                              ["DIVIDENDO", instrumentoId, tipoDividendo, fechaAnuncio 'AAAA-MM-DD', cuota], idéntico byte a byte al de `claveDeEsperado` (src/esperados/planificar.ts). Sin esto, con la clave
--                              de inv_app se inserta una fila con la clave REAL de un dividendo y los campos de otro, y el recálculo del primero choca para siempre con el índice de la vigente por clave
--                              (23505, CONFLICTO_CONCURRENTE; guardarPlan es una sola transacción y no escribe ningún esperado). El dueño y el superusuario quedan exentos y reparan como siempre: retirando la fila falsa.
--                              CERO columnas cifradas: no hay nada privado (ni cantidades reales en las pruebas); la cantidad es la tenencia, no un dato personal de la fila.
--                              `monedaDecreto` y NO `moneda`: la moneda del decreto (COP o USD) no es la «moneda» de las demás tablas, que la migración *_moneda_usd_solo_decretos
--                              deja en COP con un CHECK `<tabla>_moneda_cop_chk`. Ese sufijo está RESERVADO: tests/unit/datos-oficiales/decretos/espejo-check.test.ts exige una sola
--                              migración con él y tests/integracion/reglas-datos-oficiales.test.ts lista cada restricción `%_moneda_cop_chk` de la base; por eso la de aquí se llama
--                              `movimiento_esperado_moneda_decreto_chk`.
--                              `movimientoRealId` (el movimiento real que confirmará la SPEC 20) nace con un CHECK IS NULL y SIN llave: la SPEC 20 lo cambia en su migración.
--                              `retencionDividendoId` (el pago real del que se aprendió la tasa) va SIN llave a propósito: la reversión de una carga puede borrar ese pago y una
--                              llave RESTRICT la bloquearía; es solo trazabilidad. inv_app NO la inserta (ni con NULL) hasta que la SPEC 20 la use: no tiene el privilegio.
--  parametro_esperados_version la banda de tolerancia para confirmar (la usa la SPEC 20: toleranciaPct, 2,00 %, o toleranciaPesos, $2.000) y la retención por defecto en %
--                              (NULA en la v1: «sin dato», nunca un número fijo en el código). Versionada, de SOLO INSERCIÓN (inv_solo_insercion), con quién (autorId, nulo SOLO en
--                              la v1 sembrada: el CHECK parametro_esperados_version_autor_chk exige autor a toda versión >= 2) y por qué (motivo), como las demás tablas de versión. La v1 la SIEMBRA ESTA MIGRACIÓN (sin autor). Una versión nueva la inserta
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
-- Coherencia de los montos (M-2): un ESPERADO en COP trae brutoCop (`_cop_bruto_chk`); los pesos (brutoCop, retencionCop, netoCop) tienen a lo sumo centavos (`_pesos_centavos_chk`: la columna guarda seis
-- decimales, pero el módulo ya redondea a centavos y un monto con tres decimales no lo escribió él); un ESPERADO tiene bruto POSITIVO (`_bruto_positivo_chk`; sin derecho es otro estado); y la tenencia
-- negativa (REVISAR por TENENCIA_NEGATIVA) es una cantidad negativa (`_tenencia_negativa_chk`). El tope de la versión es `_version_tope_chk` (version <= 100000, para todos los roles).
--
-- Orden de bloqueos: las llaves se crean en este orden: instrumento, dividendo_decretado (lo que ya hacen el servicio de alertas y la migración de decretos), después la tabla de parámetros
-- (nueva) y, al final, usuario. NO reordenarla. Una sola transacción: o entra todo o no entra nada. lock_timeout de 5 s: si una carga en curso retiene «instrumento» o
-- «dividendo_decretado», la migración revierte entera (P3009; produccion.md §10) en vez de dejar esperando a las escrituras.
--
-- Las funciones inv_esperados_retiro_sucesor, inv_esperados_version_secuencia e inv_esperados_clave_natural son SECURITY INVOKER (dentro de una función que corre con los privilegios de su dueño, current_user sería el dueño y nadie quedaría alcanzado) y con search_path fijo, con
-- pg_temp al final. El dueño (inv_dueno: el migrador y el CLI) y el superusuario quedan fuera: pueden desactivar un disparador, así que no son la frontera; el guardián del esquema
-- (scripts/verificar-esquema.sql) detiene el siguiente despliegue si algo de esto falta, cambia o queda deshabilitado, o si inv_app, inv_ia, inv_precios, inv_alertas o inv_lectura
-- son miembros del dueño. El guardián vigila además cada columna NOT NULL de las dos tablas (los CHECK de estado, provisional y monedaDecreto tratan NULL como válido: sin el NOT NULL dejarían de defender)
-- y la siembra v1 del parámetro, también por sus VALORES (toleranciaPct 2,00, toleranciaPesos 2000 y retención por defecto nula, además de id, versión 1 y sin autor).
--
-- Privilegios (docker/migrador/privilegios.sql; lista única de la prueba: scripts/verificar-privilegios.sql): inv_dueno es el dueño; inv_app lee (el SELECT general), inserta por
-- COLUMNA (29 de las 33: sin calculadoEn, reemplazadoEn, movimientoRealId ni retencionDividendoId; nombrar cualquiera da 42501), y actualiza solo reemplazadoEn (el retiro); del parámetro, solo lee. Nadie tiene DELETE, TRUNCATE ni REFERENCES.
-- inv_precios, inv_alertas, inv_ia e inv_lectura NO reciben NADA (si el ciclo diario de precios llega a escribir esperados, será otra migración y otra decisión).
--
-- Ventana de la migración: al crear sus llaves toma SHARE ROW EXCLUSIVE sobre `instrumento`, `dividendo_decretado` y `usuario` (en ese orden; un SHARE ROW EXCLUSIVE no deja escribir en esas tablas
-- mientras dura, aunque sea corto): se corre sin cargas en curso (ni de decretos ni de movimientos) y con el lock_timeout de 5 s de abajo.
--
-- `calculadoEn` es la hora de inicio de la transacción (now()), no la del INSERT: inv_solo_retiro('calculadoEn') la fija con now() para TODO INSERT, de modo que todos los esperados que escribe una misma
-- transacción llevan el mismo instante; el DEFAULT clock_timestamp() de la columna solo sirve a quien no pase por el disparador (nadie, mientras el disparador exista).
--
-- Reversa: una migración aditiva no se revierte con Prisma. Si falla a medias, queda en P3009 (Prisma la marca fallida y no sigue): como es UNA transacción, no queda nada a medias en la base;
-- se corrige la causa, se corre `prisma migrate resolve --rolled-back 20261222030000_movimientos_esperados` (la marca revertida) y se repite el despliegue. Para deshacerla YA APLICADA, como dueño:
--   DROP TABLE movimiento_esperado;  DROP TABLE parametro_esperados_version;  DROP FUNCTION inv_esperados_retiro_sucesor();  DROP FUNCTION inv_esperados_version_secuencia();  DROP FUNCTION inv_esperados_clave_natural();
--   DELETE FROM _prisma_migrations WHERE migration_name='20261222030000_movimientos_esperados';
-- (sin ese DELETE, Prisma da la migración por aplicada: «Database schema is up to date!» y `migrate resolve --rolled-back` da P3012.)
-- DROP TABLE movimiento_esperado PIERDE todos los esperados vigentes (y los retirados: son el historial); se regeneran con el CLI `recalcular-esperados` desde los decretos y los movimientos, que no se tocan.
-- (Hay que quitar también sus filas del guardián del esquema y de la matriz de privilegios, que de lo contrario detendrían el siguiente despliegue.)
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
-- Toda versión >= 2 trae autor (quién la puso): una fila sin responsable no entra. La v1 sembrada (sin autor) pasa porque el CHECK la exime por su número.
ALTER TABLE "parametro_esperados_version" ADD CONSTRAINT "parametro_esperados_version_autor_chk" CHECK ("version" = 1 OR "autorId" IS NOT NULL);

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

-- Coherencia de los montos (M-2, F3c). Cada uno nace con su nombre; ver el encabezado.
-- Un ESPERADO en COP trae su bruto en pesos (con esperado_chk, también el neto).
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_cop_bruto_chk" CHECK ("estado" <> 'ESPERADO' OR "monedaDecreto" = 'USD' OR "brutoCop" IS NOT NULL);
-- Los pesos, a lo sumo con centavos (un valor escrito con seis decimales pero de centavos exactos, como 3791.500000, pasa).
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_pesos_centavos_chk"
  CHECK (("brutoCop" IS NULL OR "brutoCop" = round("brutoCop", 2)) AND ("retencionCop" IS NULL OR "retencionCop" = round("retencionCop", 2)) AND ("netoCop" IS NULL OR "netoCop" = round("netoCop", 2)));
-- Un ESPERADO tiene bruto positivo (cantidad > 0 y valor > 0); lo que no cobra es SIN_DERECHO.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_bruto_positivo_chk" CHECK ("estado" <> 'ESPERADO' OR "bruto" > 0);
-- La tenencia negativa es una cantidad negativa.
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_tenencia_negativa_chk" CHECK ("motivo" IS DISTINCT FROM 'TENENCIA_NEGATIVA' OR "cantidad" < 0);
-- El tope de la versión, para todos los roles (el dueño incluido).
ALTER TABLE "movimiento_esperado" ADD CONSTRAINT "movimiento_esperado_version_tope_chk" CHECK ("version" <= 100000);

-- Una sola versión vigente por (tipo, clave); retirada la anterior, entra la siguiente. La misma versión no se repite (índice único de Prisma, arriba).
CREATE UNIQUE INDEX "movimiento_esperado_vigente_key" ON "movimiento_esperado" ("tipo", "clave") WHERE "reemplazadoEn" IS NULL;
-- Y una sola vigente por clave NATURAL (M-1): dos hash distintos (otra versión del decreto, otra huella) no pueden describir a la vez el mismo dividendo de la misma especie.
CREATE UNIQUE INDEX "movimiento_esperado_vigente_natural_key" ON "movimiento_esperado" ("tipo", "instrumentoId", "tipoDividendo", "fechaAnuncio", "cuota") WHERE "reemplazadoEn" IS NULL;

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

-- La versión de lo que inserta un rol que NO sea el dueño es SIEMPRE la siguiente a la mayor de su clave, contando las RETIRADAS (patrón de inv_umbral_senal_version_secuencia). Sin esto, con la clave de
-- inv_app se inserta una fila vigente con la versión 2147483647 (irrevocable: solo inserción y retiro) y el recálculo de esa clave desborda el INTEGER para siempre. El dueño (inv_dueno: el migrador y el CLI)
-- y el superusuario quedan exentos, como en inv_esperados_retiro_sucesor: pueden desactivar un disparador, no son la frontera, y siembran con la versión que quieran. El tope (version <= 100000) vale
-- para todos. Dos inserciones concurrentes de la misma versión pasan el disparador (ninguna ve a la otra) y la segunda cae en el índice único (23505). El camino único (retirar la vigente e insertar la
-- siguiente, que es el de guardarPlan) la cumple: la retirada cuenta. SECURITY INVOKER: inv_app lee la tabla con su SELECT general. No toca el disparador diferido del retiro con sucesora.
CREATE FUNCTION "inv_esperados_version_secuencia"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NEW."version"::bigint IS DISTINCT FROM (
    SELECT COALESCE(max(m."version"), 0)::bigint + 1 FROM public.movimiento_esperado m WHERE m.tipo = NEW.tipo AND m.clave = NEW.clave
  ) THEN
    RAISE EXCEPTION '%: la versión debe ser la siguiente a la mayor', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "movimiento_esperado_version_secuencia" BEFORE INSERT ON "movimiento_esperado" FOR EACH ROW EXECUTE FUNCTION "inv_esperados_version_secuencia"();

-- La clave de lo que inserta un rol que NO sea el dueño es SIEMPRE la de sus campos naturales (N1): el sha256 (hex) del texto UTF-8 de ["DIVIDENDO", instrumentoId, tipoDividendo, 'AAAA-MM-DD', cuota], sin espacios,
-- con los textos como to_json(texto)::text (comillas y escapes de JSON: lo mismo que JSON.stringify de claveDeEsperado en src/esperados/planificar.ts), la fecha con to_char(…, 'YYYY-MM-DD') y la cuota como entero.
-- Sin esto, con la clave de inv_app una fila lleva la clave REAL de un dividendo y los campos de otro: pasa el índice de la clave natural, la secuencia y el diferido de la sucesora, y el recálculo del primero choca
-- para siempre con el índice de la vigente por clave. Mismas reglas que inv_esperados_version_secuencia: el dueño (inv_dueno: el migrador y el CLI) y el superusuario quedan exentos (pueden desactivar un disparador,
-- no son la frontera), SECURITY INVOKER y search_path fijo con pg_temp al final; el rechazo es un check_violation (23514). Una `clave` o un campo nulo da otra clave y se rechaza aquí (el NOT NULL llega después).
-- El tipo es el de la fila (el CHECK movimiento_esperado_tipo_chk lo deja en 'DIVIDENDO'; otro tipo será otra migración y no tocará esta función).
CREATE FUNCTION "inv_esperados_clave_natural"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NEW."clave" IS DISTINCT FROM pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(
    '[' || pg_catalog.to_json(NEW."tipo")::text || ',' || pg_catalog.to_json(NEW."instrumentoId")::text || ',' || pg_catalog.to_json(NEW."tipoDividendo"::text)::text
    || ',' || pg_catalog.to_json(pg_catalog.to_char(NEW."fechaAnuncio", 'YYYY-MM-DD'))::text || ',' || NEW."cuota"::text || ']', 'UTF8')), 'hex') THEN
    RAISE EXCEPTION '%: la clave no corresponde a sus campos naturales', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "movimiento_esperado_clave_natural" BEFORE INSERT ON "movimiento_esperado" FOR EACH ROW EXECUTE FUNCTION "inv_esperados_clave_natural"();
