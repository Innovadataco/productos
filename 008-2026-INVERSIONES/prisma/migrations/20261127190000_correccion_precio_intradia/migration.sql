-- Las correcciones registradas del pedido final: la tabla correccion_precio_intradia. ADITIVA: una tabla, su índice único, su llave, cuatro
-- CHECK, dos funciones y dos disparadores; no toca ninguna tabla que ya exista (precio_intradia sigue igual, ni una columna ni un disparador).
--
-- A las 17:10 COT el servicio hace un pedido final: trae otra vez las barras del día y las coteja con lo guardado. Si Yahoo ya publica para una
-- barra guardada un precio DISTINTO, la barra original NO se toca (precio_intradia es de solo inserción): aquí queda una fila nueva con el precio
-- anterior y el nuevo. El precio vigente de una barra es el de su última corrección (la de mayor `secuencia`); sin correcciones, el de la barra.
-- Las alertas ya emitidas no se tocan: leen el vigente a partir de ahora.
--
-- Una fila: la barra (`precioIntradiaId`, llave RESTRICT), su instante (copia VERIFICADA por la base contra el de la barra), la secuencia (≥ 1, la
-- última de esa barra más 1), el precio anterior (el vigente en ese momento) y el nuevo (DECIMAL(20,6), con el mismo tope que precio_intradia), la
-- fuente (siempre `yahoo`) y la hora en que se observó (`observadaEn`, la pone la base). La escribe el servicio de precios (inv_precios: INSERT por
-- columna sin "observadaEn"), la lee la app (el SELECT general de inv_app) y el servicio de las alertas (inv_alertas, SELECT de tres columnas); la
-- IA no la lee. docker/migrador/privilegios.sql.
--
-- La cadena tiene tope: la secuencia va de 1 a 10 (CHECK), así que un servicio comprometido no puede encadenar correcciones sin fin.
--
-- Cadena lineal y sin duplicados: UNIQUE (precioIntradiaId, secuencia) más el disparador de la inserción. Dos pedidos a la vez sobre la misma barra
-- se serializan con un candado de transacción por barra (pg_advisory_xact_lock): el segundo ve lo que dejó el primero y la base lo rechaza por
-- secuencia, no por duplicado. (SELECT … FOR UPDATE de la barra no sirve: pide UPDATE sobre precio_intradia y el servicio no lo tiene.)
--
-- Solo inserción, con la salida de la retención: el disparador correccion_precio_intradia_retiro (función inv_correccion_precio_intradia_retiro)
-- rechaza todo UPDATE y todo DELETE salvo el de una fila de más de 60 días (por el instante de la barra, el mismo corte de la retención de las
-- barras) y la corrección del dueño, con `SET LOCAL inv.reversion = 'on'` (la marca sola no basta, hace falta ser el dueño). La retención borra
-- con DELETE de tabla, que inv_precios recibe por esa razón (no existe DELETE por columna); es la tercera y última tabla con un privilegio de
-- tabla completa. Orden obligado: primero las correcciones y después las barras (la llave es RESTRICT); depurar.ts lo hace en una transacción.
--
-- La inserción (inv_correccion_precio_intradia_insercion), para todo rol que NO tenga los privilegios del dueño de la tabla (pg_has_role … 'USAGE';
-- hoy inv_precios, mañana cualquier rol nuevo con escritura: falla cerrada): la hora de observación la pone la base; la fuente solo puede ser
-- `yahoo`; la barra existe y es de Yahoo, es de hoy o de ayer (día de Colombia, UTC-5 fijo: no hay horario de verano) y su instante es el de la fila; la secuencia
-- es la última de esa barra más 1 y el precio anterior es el vigente. Es SECURITY INVOKER a propósito (dentro de una SECURITY DEFINER,
-- current_user sería el dueño y la regla no se aplicaría a nadie) y con search_path fijo, con pg_temp al final. El dueño (inv_dueno) y el
-- superusuario quedan fuera: pueden desactivar un disparador, así que no son la frontera; el guardián del esquema (scripts/verificar-esquema.sql)
-- detiene el siguiente despliegue si algo de esto falta o cambia.
--
-- Riesgo residual (lo mismo dice privilegios.sql): con la clave de inv_precios se pueden registrar correcciones falsas de las barras de hoy o de ayer
-- de cualquier especie (la base no puede comparar contra Yahoo), cada una encadenada; no puede fechar la observación, editar nada ni borrar lo
-- reciente. Una corrección falsa de MENOS de 60 días no se retira (solo el dueño puede) y manda como precio vigente; el guardián no la detecta.
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "correccion_precio_intradia" (
    "id" TEXT NOT NULL,
    "precioIntradiaId" TEXT NOT NULL,
    "instante" TIMESTAMPTZ(6) NOT NULL,
    "secuencia" INTEGER NOT NULL,
    "precioAnterior" DECIMAL(20,6) NOT NULL,
    "precio" DECIMAL(20,6) NOT NULL,
    "fuente" TEXT NOT NULL,
    "observadaEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "correccion_precio_intradia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "correccion_precio_intradia_precioIntradiaId_secuencia_key" ON "correccion_precio_intradia"("precioIntradiaId", "secuencia");

-- AddForeignKey
ALTER TABLE "correccion_precio_intradia" ADD CONSTRAINT "correccion_precio_intradia_precioIntradiaId_fkey" FOREIGN KEY ("precioIntradiaId") REFERENCES "precio_intradia"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano: Prisma no modela CHECK ni disparadores ─────────────
-- El tope del precio es el de precio_cierre, precio_intradia, precio_negocio y yahoo.ts (PRECIO_MAXIMO_COP): por encima, el dato se considera corrupto.
ALTER TABLE "correccion_precio_intradia" ADD CONSTRAINT "correccion_precio_intradia_precio_chk" CHECK ("precio" > 0 AND "precio" <= 10000000 AND "precioAnterior" > 0 AND "precioAnterior" <= 10000000);
ALTER TABLE "correccion_precio_intradia" ADD CONSTRAINT "correccion_precio_intradia_secuencia_chk" CHECK ("secuencia" BETWEEN 1 AND 10);
ALTER TABLE "correccion_precio_intradia" ADD CONSTRAINT "correccion_precio_intradia_cambio_chk" CHECK ("precio" <> "precioAnterior");
ALTER TABLE "correccion_precio_intradia" ADD CONSTRAINT "correccion_precio_intradia_fuente_chk" CHECK ("fuente" ~ '^[a-z][a-z0-9:_.-]{0,39}$');

-- La retención: UPDATE nunca; DELETE solo de lo de más de 60 días. Una sola salida: el rol DUEÑO de la tabla, dentro de una transacción con
-- `SET LOCAL inv.reversion = 'on'` (el procedimiento de corrección, documentado en produccion.md).
CREATE FUNCTION "inv_correccion_precio_intradia_retiro"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF current_setting('inv.reversion', true) = 'on'
     AND pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' AND OLD."instante" < now() - interval '60 days' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'La tabla correccion_precio_intradia es de solo inserción: no se edita y solo se borra lo de más de 60 días (la retención)'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "correccion_precio_intradia_retiro" BEFORE UPDATE OR DELETE ON "correccion_precio_intradia" FOR EACH ROW EXECUTE FUNCTION "inv_correccion_precio_intradia_retiro"();

-- Una corrección del servicio: la hora de observación la pone la base, la fuente es yahoo, la barra existe y es de hoy o de ayer, el instante es el de
-- la barra, la secuencia es la siguiente de la cadena y el precio anterior es el vigente. Las lecturas van calificadas con public.
CREATE FUNCTION "inv_correccion_precio_intradia_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  instante_barra timestamptz;
  precio_barra numeric;
  secuencia_ultima integer;
  precio_vigente numeric;
BEGIN
  IF pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  NEW."observadaEn" := clock_timestamp();
  IF NEW."fuente" IS DISTINCT FROM 'yahoo' THEN
    RAISE EXCEPTION 'correccion_precio_intradia: el servicio solo guarda correcciones de yahoo' USING ERRCODE = 'check_violation';
  END IF;
  -- Un candado por barra hasta el final de la transacción (en su propio espacio de candados: el primer entero es fijo): dos correcciones de la misma barra
  -- no se calculan a la vez.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('correccion_precio_intradia'), pg_catalog.hashtext(NEW."precioIntradiaId"));
  SELECT p."instante", p."precio" INTO instante_barra, precio_barra FROM public."precio_intradia" p WHERE p."id" = NEW."precioIntradiaId" AND p."fuente" = 'yahoo';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'correccion_precio_intradia: la barra no existe' USING ERRCODE = 'check_violation';
  END IF;
  IF ((instante_barra AT TIME ZONE 'UTC') - interval '5 hours')::date < ((now() AT TIME ZONE 'UTC') - interval '5 hours')::date - 1 THEN
    RAISE EXCEPTION 'correccion_precio_intradia: la barra debe ser de hoy o de ayer (día de Colombia)' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."instante" IS DISTINCT FROM instante_barra THEN
    RAISE EXCEPTION 'correccion_precio_intradia: el instante debe ser el de la barra' USING ERRCODE = 'check_violation';
  END IF;
  SELECT c."secuencia", c."precio" INTO secuencia_ultima, precio_vigente
    FROM public."correccion_precio_intradia" c WHERE c."precioIntradiaId" = NEW."precioIntradiaId" ORDER BY c."secuencia" DESC LIMIT 1;
  IF NOT FOUND THEN
    secuencia_ultima := 0;
    precio_vigente := precio_barra;
  END IF;
  IF NEW."secuencia" IS DISTINCT FROM secuencia_ultima + 1 THEN
    RAISE EXCEPTION 'correccion_precio_intradia: la secuencia debe ser la siguiente de la cadena de la barra' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."precioAnterior" IS DISTINCT FROM precio_vigente THEN
    RAISE EXCEPTION 'correccion_precio_intradia: el precio anterior debe ser el vigente de la barra' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "correccion_precio_intradia_insercion" BEFORE INSERT ON "correccion_precio_intradia" FOR EACH ROW EXECUTE FUNCTION "inv_correccion_precio_intradia_insercion"();
