-- El historial de dividendos de Yahoo: la tabla dividendo_yahoo. ADITIVA: una tabla, su índice único, su llave, dos CHECK, dos
-- funciones y dos disparadores; no toca ninguna tabla que ya exista.
--
-- Yahoo trae, con `events=div` y `range=5y` (una vez al día, tras el cierre), los dividendos de cada especie: la hora exacta del evento
-- (epoch en segundos, `instante`; suele ser la fecha ex, por verificar con datos reales) y su valor por acción. Es una fuente NO oficial:
-- la pantalla /dividendos lo muestra como «por verificar» y contra lo cobrado y lo decretado, nunca como dato del dueño. Una fila es ese
-- evento: la especie, el instante, el valor SIN ajustar (hasta 6 decimales), la fuente (siempre `yahoo:div`) y la hora en que se trajo
-- (`traidoEn`). La escribe el servicio de precios (inv_precios: INSERT por columna sin "traidoEn"); la lee la app (el SELECT general de
-- inv_app); la IA y las alertas no la leen. docker/migrador/privilegios.sql.
--
-- Sin sobrescribir: el índice único incluye el valor, así que si Yahoo corrige un evento (mismo instante, otro valor) entra una fila NUEVA
-- y la vieja no se toca; la lectura toma la de `traidoEn` más reciente y marca «Yahoo cambió el valor» cuando hay más de un valor. Traer el
-- mismo evento otra vez no escribe nada (el servicio inserta con ON CONFLICT DO NOTHING). Lo que Yahoo deje de publicar no se borra.
--
-- Solo inserción y PERMANENTE (sin retención, a diferencia de precio_negocio): el disparador dividendo_yahoo_retiro rechaza todo UPDATE y
-- todo DELETE. Una sola salida: el rol DUEÑO de la tabla, dentro de una transacción con `SET LOCAL inv.reversion = 'on'` (la marca sola no
-- basta, hace falta ser el dueño; el procedimiento de corrección está en produccion.md). Por eso inv_precios no recibe DELETE ni UPDATE.
--
-- La inserción (inv_dividendo_yahoo_insercion), para todo rol que NO tenga los privilegios del dueño de la tabla (pg_has_role … 'USAGE';
-- hoy inv_precios, mañana cualquier rol nuevo con escritura: falla cerrada): la hora de traída la pone la base, la fuente solo puede ser
-- `yahoo:div`, el evento no puede ser del futuro (con un minuto de tolerancia de reloj) ni tener más de 6 años (el pedido es de 5), un mismo
-- evento no puede acumular más de 5 valores distintos y una especie, más de 2.000 filas (serializado con pg_advisory_xact_lock por especie). Es
-- SECURITY INVOKER a propósito (dentro de una SECURITY DEFINER, current_user sería el dueño y la regla no se aplicaría a nadie) y con
-- search_path fijo, con pg_temp al final. El dueño (inv_dueno) y el superusuario quedan fuera: pueden desactivar un disparador, así que no
-- son la frontera; el guardián del esquema (scripts/verificar-esquema.sql) detiene el siguiente despliegue si algo de esto falta o cambia.
--
-- Riesgo residual (lo mismo dice privilegios.sql): con la clave de inv_precios se pueden insertar dividendos falsos de cualquier especie,
-- dentro de los topes del valor y de la antigüedad (la base no puede comparar contra Yahoo), y NO se corrigen sin el dueño (no hay
-- retención ni borrado). No puede fechar la traída, editar nada ni borrar. Es el mismo riesgo de precio_negocio, con una diferencia: aquí
-- lo sembrado no caduca. La pantalla lo trata como «por verificar» y lo cruza contra lo cobrado y lo decretado; el guardián no lo detecta.
SET LOCAL lock_timeout = '5s';

-- ───────────── Generado por Prisma (schema.prisma), revisado a mano ─────────────
-- CreateTable
CREATE TABLE "dividendo_yahoo" (
    "id" TEXT NOT NULL,
    "instrumentoId" TEXT NOT NULL,
    "instante" TIMESTAMPTZ(6) NOT NULL,
    "valor" DECIMAL(20,6) NOT NULL,
    "fuente" TEXT NOT NULL,
    "traidoEn" TIMESTAMPTZ(6) NOT NULL DEFAULT clock_timestamp(),

    CONSTRAINT "dividendo_yahoo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dividendo_yahoo_instrumentoId_instante_valor_fuente_key" ON "dividendo_yahoo"("instrumentoId", "instante", "valor", "fuente");

-- AddForeignKey
ALTER TABLE "dividendo_yahoo" ADD CONSTRAINT "dividendo_yahoo_instrumentoId_fkey" FOREIGN KEY ("instrumentoId") REFERENCES "instrumento"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- ───────────── Escrito a mano: Prisma no modela CHECK ni disparadores ─────────────
-- El tope del valor es el de los precios (PRECIO_MAXIMO_COP): por encima, el dato se considera corrupto. Y un dividendo es positivo.
ALTER TABLE "dividendo_yahoo" ADD CONSTRAINT "dividendo_yahoo_valor_chk" CHECK ("valor" > 0 AND "valor" <= 10000000);
ALTER TABLE "dividendo_yahoo" ADD CONSTRAINT "dividendo_yahoo_fuente_chk" CHECK ("fuente" ~ '^[a-z][a-z0-9:_.-]{0,39}$');

-- Solo inserción y permanente: UPDATE nunca y DELETE nunca. Una sola salida: el rol DUEÑO de la tabla, dentro de una transacción con
-- `SET LOCAL inv.reversion = 'on'` (el procedimiento de corrección, documentado en produccion.md).
CREATE FUNCTION "inv_dividendo_yahoo_retiro"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF current_setting('inv.reversion', true) = 'on'
     AND pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'La tabla dividendo_yahoo es de solo inserción: no se edita ni se borra (el historial es permanente)'
    USING ERRCODE = 'restrict_violation';
END;
$$;

CREATE TRIGGER "dividendo_yahoo_retiro" BEFORE UPDATE OR DELETE ON "dividendo_yahoo" FOR EACH ROW EXECUTE FUNCTION "inv_dividendo_yahoo_retiro"();

-- Un evento del servicio: la hora de traída la pone la base, la fuente es yahoo:div, no es del futuro y no pasa de 6 años.
CREATE FUNCTION "inv_dividendo_yahoo_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  NEW."traidoEn" := clock_timestamp();
  IF NEW."fuente" IS DISTINCT FROM 'yahoo:div' THEN
    RAISE EXCEPTION 'dividendo_yahoo: el servicio solo guarda dividendos de yahoo:div' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."instante" > now() + interval '1 minute' THEN
    RAISE EXCEPTION 'dividendo_yahoo: no hay dividendos del futuro' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."instante" < now() - interval '6 years' THEN
    RAISE EXCEPTION 'dividendo_yahoo: el dividendo tiene más de 6 años' USING ERRCODE = 'check_violation';
  END IF;
  -- Topes de volumen, para que un servicio comprometido no pueda llenar la tabla (no hay DELETE): a lo sumo 5 valores distintos por (especie, instante) (una
  -- corrección de Yahoo es una fila nueva) y a lo sumo 2.000 filas por especie. La cifra: 200 eventos por respuesta (el tope del parser) × 5 valores = 1.000
  -- en el peor caso legítimo de una ventana de 5 años; 2.000 deja el doble de margen para lo que se acumula al deslizarse la ventana, y una especie real
  -- tiene decenas. Un candado de transacción POR ESPECIE (como correccion_precio_intradia, por barra) serializa las inserciones de esa especie: dos a la vez
  -- cuentan lo que dejó la otra y, como todas toman el mismo y único candado, no hay interbloqueo entre eventos. La base ve las filas anteriores del MISMO
  -- comando (la función es VOLATILE), así que un solo INSERT de seis valores también se rechaza. Repetir un valor ya guardado no cuenta (el servicio inserta con
  -- ON CONFLICT DO NOTHING y este disparador corre antes).
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('dividendo_yahoo'), pg_catalog.hashtext(NEW."instrumentoId"));
  IF NOT EXISTS (SELECT 1 FROM public."dividendo_yahoo" d WHERE d."instrumentoId" = NEW."instrumentoId" AND d."instante" = NEW."instante" AND d."valor" = NEW."valor" AND d."fuente" = NEW."fuente") THEN
    IF (SELECT count(*) FROM public."dividendo_yahoo" d WHERE d."instrumentoId" = NEW."instrumentoId" AND d."instante" = NEW."instante") >= 5 THEN
      RAISE EXCEPTION 'dividendo_yahoo: demasiados valores para el mismo evento (tope 5)' USING ERRCODE = 'check_violation';
    END IF;
    IF (SELECT count(*) FROM public."dividendo_yahoo" d WHERE d."instrumentoId" = NEW."instrumentoId") >= 2000 THEN
      RAISE EXCEPTION 'dividendo_yahoo: demasiadas filas para la especie (tope 2000)' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "dividendo_yahoo_insercion" BEFORE INSERT ON "dividendo_yahoo" FOR EACH ROW EXECUTE FUNCTION "inv_dividendo_yahoo_insercion"();
