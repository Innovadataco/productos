-- El último negocio de la meta de Yahoo: la tabla precio_negocio. ADITIVA: una tabla, su índice único, su llave, dos CHECK, dos
-- funciones y dos disparadores; no toca ninguna tabla que ya exista (precio_intradia sigue igual).
--
-- Yahoo trae, junto a las barras de 1 minuto, el último negocio de la especie en `meta.regularMarketTime` (segundos enteros) y
-- `meta.regularMarketPrice`. Las especies de poca liquidez no tienen una barra por minuto y quedaban sin precio de hoy: este es su
-- precio. Una fila es ese negocio: la hora exacta (`instante`, con segundos), su precio sin ajustar, la fuente (siempre
-- `yahoo:negocio`) y la hora en que se trajo (`traidoEn`). Sin `conRetraso`: todo lo de Yahoo trae retraso y se lee como verdadero.
-- La escribe el servicio de precios (inv_precios: INSERT por columna sin "traidoEn"), la lee la app (el SELECT general de inv_app) y
-- el servicio de las alertas (inv_alertas, SELECT por columna); la IA no la lee. docker/migrador/privilegios.sql.
--
-- Sin duplicados: una fila por (especie, instante, fuente); el servicio inserta con ON CONFLICT DO NOTHING, así que traer el mismo
-- negocio otra vez no escribe nada. Ese índice único sirve también a las consultas por especie y por instante.
--
-- Solo inserción, con la salida de la retención: el disparador precio_negocio_retiro (función inv_precio_negocio_retiro) rechaza todo
-- UPDATE y todo DELETE salvo el de una fila de más de 60 días (y la corrección del dueño, con `SET LOCAL inv.reversion = 'on'`: la
-- marca sola no basta, hace falta ser el dueño). La retención borra con DELETE de tabla, que inv_precios recibe por esa razón (no
-- existe DELETE por columna); es, con precio_intradia, la segunda y última tabla con un privilegio de tabla completa.
--
-- La inserción (inv_precio_negocio_insercion), para todo rol que NO tenga los privilegios del dueño de la tabla (pg_has_role … 'USAGE';
-- hoy inv_precios, mañana cualquier rol nuevo con escritura: falla cerrada): la hora de traída la pone la base, la fuente solo puede
-- ser `yahoo:negocio`, el negocio no puede ser del futuro (con un minuto de tolerancia de reloj) y su día de Colombia (UTC-5 fijo: no
-- hay horario de verano; la misma aritmética de inv_alerta_insercion) tiene que ser el de hoy. Es SECURITY INVOKER a propósito (dentro
-- de una SECURITY DEFINER, current_user sería el dueño y la regla no se aplicaría a nadie) y con search_path fijo, con pg_temp al final.
-- El dueño (inv_dueno) y el superusuario quedan fuera: pueden desactivar un disparador, así que no son la frontera; el guardián del
-- esquema (scripts/verificar-esquema.sql) detiene el siguiente despliegue si algo de esto falta o cambia.
--
-- Riesgo residual (lo mismo dice privilegios.sql): con la clave de inv_precios se pueden insertar negocios falsos de hoy de cualquier
-- especie dentro del tope (la base no puede comparar contra Yahoo) y borrar lo de más de 60 días; no puede fechar la traída, editar
-- nada ni borrar lo reciente. Un negocio falso sembrado así no se corrige durante 60 días (solo el dueño puede) y gana sobre el real
-- del mismo instante; el guardián no lo detecta.
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "precio_negocio" (
    "id" TEXT NOT NULL,
    "instrumentoId" TEXT NOT NULL,
    "instante" TIMESTAMPTZ(6) NOT NULL,
    "precio" DECIMAL(20,6) NOT NULL,
    "fuente" TEXT NOT NULL,
    "traidoEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "precio_negocio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "precio_negocio_instrumentoId_instante_fuente_key" ON "precio_negocio"("instrumentoId", "instante", "fuente");

-- AddForeignKey
ALTER TABLE "precio_negocio" ADD CONSTRAINT "precio_negocio_instrumentoId_fkey" FOREIGN KEY ("instrumentoId") REFERENCES "instrumento"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano: Prisma no modela CHECK ni disparadores ─────────────
-- El tope del precio es el de precio_cierre, precio_intradia y yahoo.ts (PRECIO_MAXIMO_COP): por encima, el dato se considera corrupto.
ALTER TABLE "precio_negocio" ADD CONSTRAINT "precio_negocio_precio_chk" CHECK ("precio" > 0 AND "precio" <= 10000000);
ALTER TABLE "precio_negocio" ADD CONSTRAINT "precio_negocio_fuente_chk" CHECK ("fuente" ~ '^[a-z][a-z0-9:_.-]{0,39}$');

-- La retención: UPDATE nunca; DELETE solo de lo de más de 60 días. Una sola salida: el rol DUEÑO de la tabla, dentro de una
-- transacción con `SET LOCAL inv.reversion = 'on'` (el procedimiento de corrección, documentado en produccion.md).
CREATE FUNCTION "inv_precio_negocio_retiro"() RETURNS trigger LANGUAGE plpgsql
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
  RAISE EXCEPTION 'La tabla precio_negocio es de solo inserción: no se edita y solo se borra lo de más de 60 días (la retención)'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "precio_negocio_retiro" BEFORE UPDATE OR DELETE ON "precio_negocio" FOR EACH ROW EXECUTE FUNCTION "inv_precio_negocio_retiro"();

-- Un negocio del servicio: la hora de traída la pone la base, la fuente es yahoo:negocio, no es del futuro y es de hoy en Colombia.
CREATE FUNCTION "inv_precio_negocio_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  NEW."traidoEn" := clock_timestamp();
  IF NEW."fuente" IS DISTINCT FROM 'yahoo:negocio' THEN
    RAISE EXCEPTION 'precio_negocio: el servicio solo guarda precios de yahoo:negocio' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."instante" > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'precio_negocio: no hay negocios del futuro' USING ERRCODE = 'check_violation';
  END IF;
  IF ((NEW."instante" AT TIME ZONE 'UTC') - interval '5 hours')::date <> ((now() AT TIME ZONE 'UTC') - interval '5 hours')::date THEN
    RAISE EXCEPTION 'precio_negocio: el negocio debe ser de hoy (día de Colombia)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "precio_negocio_insercion" BEFORE INSERT ON "precio_negocio" FOR EACH ROW EXECUTE FUNCTION "inv_precio_negocio_insercion"();
