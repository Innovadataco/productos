-- 010 · el gasto en X por cliente y ciclo de cobro. La aplica vs010_migrador. Montos en microdólares.

CREATE TABLE gasto_ciclo (
  cliente_id     uuid        NOT NULL,
  servicio       text        NOT NULL,
  inicio         timestamptz NOT NULL,
  fin            timestamptz NOT NULL,
  -- El previo, lo confirmado, lo dudoso y las reservas abiertas al peor caso.
  total_micro    bigint      NOT NULL DEFAULT 0,
  -- Lo gastado antes de que Vigía contara. NULL: no registrado, y no se reserva. 0: registrado en cero.
  previo_micro   bigint,
  -- Segundo tope, el de lo propio de la cuenta, fijado en este ciclo para que no lo gaste todo y queden menciones.
  -- Nace con el parámetro `tope_x_propio_microusd` y solo puede bajar; subirlo rige desde el ciclo siguiente.
  tope_propio_micro bigint   NOT NULL,
  actualizado_en timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT gasto_ciclo_pkey PRIMARY KEY (cliente_id, servicio, inicio),
  CONSTRAINT gasto_ciclo_servicio_valido CHECK (servicio = 'x'),
  CONSTRAINT gasto_ciclo_total_valido CHECK (total_micro >= 0),
  CONSTRAINT gasto_ciclo_previo_valido CHECK (previo_micro >= 0),
  CONSTRAINT gasto_ciclo_tope_propio_valido CHECK (tope_propio_micro >= 0),
  -- En segundos: restar dos instantes no depende de la zona horaria de la conexión.
  CONSTRAINT gasto_ciclo_duracion CHECK (EXTRACT(EPOCH FROM (fin - inicio)) BETWEEN 28 * 86400 AND 62 * 86400),
  CONSTRAINT gasto_ciclo_a_medianoche CHECK (
    inicio = date_trunc('day', inicio AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'
    AND fin = date_trunc('day', fin AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),
  CONSTRAINT gasto_ciclo_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE gasto_reserva (
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id   uuid        NOT NULL,
  servicio     text        NOT NULL,
  ciclo_inicio timestamptz NOT NULL,
  -- Día UTC de apertura: el del gasto dudoso.
  dia          date        NOT NULL,
  abierta_en   timestamptz NOT NULL,
  peor_micro   bigint      NOT NULL,
  -- Si es de lo propio: cuenta además contra `gasto_ciclo.tope_propio_micro`. Las menciones, no. Sin omisión: quien
  -- reserva lo dice siempre.
  propio       boolean     NOT NULL,
  estado       text        NOT NULL DEFAULT 'abierta',
  costo_micro  bigint,
  cerrada_en   timestamptz,
  CONSTRAINT gasto_reserva_pkey PRIMARY KEY (id),
  CONSTRAINT gasto_reserva_servicio_valido CHECK (servicio = 'x'),
  CONSTRAINT gasto_reserva_peor_valido CHECK (peor_micro > 0),
  CONSTRAINT gasto_reserva_dia_de_apertura CHECK (dia = (abierta_en AT TIME ZONE 'UTC')::date),
  -- El costo puede pasar del peor caso: se apunta lo que X cobró.
  CONSTRAINT gasto_reserva_segun_estado CHECK (
    (estado = 'abierta' AND costo_micro IS NULL AND cerrada_en IS NULL)
    OR (estado = 'confirmada' AND costo_micro IS NOT NULL AND costo_micro >= 0 AND cerrada_en IS NOT NULL)
    OR (estado IN ('liberada', 'dudosa') AND costo_micro IS NULL AND cerrada_en IS NOT NULL)),
  CONSTRAINT gasto_reserva_cliente_id_servicio_ciclo_inicio_fkey FOREIGN KEY (cliente_id, servicio, ciclo_inicio)
    REFERENCES gasto_ciclo (cliente_id, servicio, inicio) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX gasto_reserva_dudosa_idx ON gasto_reserva (cliente_id, servicio, dia)
  WHERE estado IN ('abierta', 'dudosa');
CREATE INDEX gasto_reserva_propia_idx ON gasto_reserva (cliente_id, servicio, ciclo_inicio) WHERE propio;

-- Quién decide el previo es la base: el agente no puede escribir la columna. Un ciclo nace en 0 si el cliente ya
-- registró el de cualquiera anterior, pegado o no; si no, NULL. Quien sí pueda darle un valor, lo conserva. Lo que
-- se registre, al nacer o después, entra en el total aquí.
CREATE FUNCTION vs010_gasto_ciclo_previo() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.total_micro := NEW.total_micro + COALESCE(NEW.previo_micro, 0) - COALESCE(OLD.previo_micro, 0);
    RETURN NEW;
  END IF;
  IF NEW.previo_micro IS NULL AND EXISTS (
    SELECT 1 FROM public.gasto_ciclo AS c
    WHERE c.cliente_id = NEW.cliente_id AND c.servicio = NEW.servicio AND c.inicio < NEW.inicio
      AND c.previo_micro IS NOT NULL
  ) THEN
    NEW.previo_micro := 0;
  END IF;
  NEW.total_micro := NEW.total_micro + COALESCE(NEW.previo_micro, 0);
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_gasto_ciclo_previo() FROM PUBLIC;
CREATE TRIGGER gasto_ciclo_previo BEFORE INSERT OR UPDATE OF previo_micro ON gasto_ciclo
  FOR EACH ROW EXECUTE FUNCTION vs010_gasto_ciclo_previo();

-- El tope de lo propio fijado en un ciclo no sube.
CREATE FUNCTION vs010_gasto_ciclo_tope_fijo() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.tope_propio_micro > OLD.tope_propio_micro THEN
    RAISE EXCEPTION 'el tope de lo propio fijado en un ciclo no sube';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_gasto_ciclo_tope_fijo() FROM PUBLIC;
CREATE TRIGGER gasto_ciclo_tope_fijo BEFORE UPDATE OF tope_propio_micro ON gasto_ciclo
  FOR EACH ROW EXECUTE FUNCTION vs010_gasto_ciclo_tope_fijo();

-- Lo cerrado no cambia ni se reabre; de una abierta solo cambian estado, costo y cierre.
CREATE FUNCTION vs010_gasto_reserva_sin_reabrir() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF OLD.estado <> 'abierta'
     OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.cliente_id IS DISTINCT FROM OLD.cliente_id
     OR NEW.servicio IS DISTINCT FROM OLD.servicio
     OR NEW.ciclo_inicio IS DISTINCT FROM OLD.ciclo_inicio
     OR NEW.dia IS DISTINCT FROM OLD.dia
     OR NEW.abierta_en IS DISTINCT FROM OLD.abierta_en
     OR NEW.peor_micro IS DISTINCT FROM OLD.peor_micro
     OR NEW.propio IS DISTINCT FROM OLD.propio THEN
    RAISE EXCEPTION 'una reserva cerrada no cambia, y de una abierta solo se cierra';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_gasto_reserva_sin_reabrir() FROM PUBLIC;
CREATE TRIGGER gasto_reserva_sin_reabrir BEFORE UPDATE ON gasto_reserva
  FOR EACH ROW EXECUTE FUNCTION vs010_gasto_reserva_sin_reabrir();

ALTER TABLE gasto_ciclo ENABLE ROW LEVEL SECURITY;
ALTER TABLE gasto_ciclo FORCE ROW LEVEL SECURITY;
ALTER TABLE gasto_reserva ENABLE ROW LEVEL SECURITY;
ALTER TABLE gasto_reserva FORCE ROW LEVEL SECURITY;

CREATE POLICY gasto_ciclo_inquilino_lee ON gasto_ciclo FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY gasto_ciclo_inquilino_alta ON gasto_ciclo FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY gasto_ciclo_inquilino_cambio ON gasto_ciclo FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));

CREATE POLICY gasto_reserva_inquilino_lee ON gasto_reserva FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY gasto_reserva_inquilino_alta ON gasto_reserva FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY gasto_reserva_inquilino_cambio ON gasto_reserva FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));

-- El día de cobro de X no lo escribe la web: cambiarlo movería los ciclos y con ellos el tope. Se fija solo por la
-- variable de entorno, hasta que haya un comando. RESTRICTIVE: se suma a `parametro_inquilino_alta`, no la afloja.
-- Solo INSERT: la web no tiene UPDATE ni DELETE sobre `parametro`.
CREATE POLICY parametro_dia_de_cobro_cerrado ON parametro AS RESTRICTIVE FOR INSERT TO vs010_app
  WITH CHECK (clave <> 'ciclo_x_dia');
