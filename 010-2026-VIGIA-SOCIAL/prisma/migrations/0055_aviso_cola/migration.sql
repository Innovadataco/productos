-- 010 · avisos: decidir y encolar. La aplica vs010_migrador. Aquí no se envía nada y no hay textos, cuentas ni nombres:
-- tipo, hora y pico. Las horas las pone la base.

-- El pico de alerta: uno abierto por cliente, para avisar una sola vez.
CREATE TABLE aviso_pico (
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id       uuid        NOT NULL,
  abierto_en       timestamptz NOT NULL,
  ultima_alerta_en timestamptz NOT NULL,
  cerrado_en       timestamptz,
  CONSTRAINT aviso_pico_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_pico_de_quien UNIQUE (id, cliente_id),
  CONSTRAINT aviso_pico_horas CHECK (ultima_alerta_en >= abierto_en AND cerrado_en >= abierto_en),
  CONSTRAINT aviso_pico_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX aviso_pico_abierto_idx ON aviso_pico (cliente_id) WHERE cerrado_en IS NULL;
CREATE INDEX aviso_pico_cerrado_idx ON aviso_pico (cliente_id, cerrado_en);

CREATE TABLE aviso_cola (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id uuid        NOT NULL,
  tipo       text        NOT NULL,
  en         timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Con él, el envío sabrá si el aviso del pico llegó a salir.
  pico_id    uuid,
  CONSTRAINT aviso_cola_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_cola_tipo_valido CHECK (tipo IN ('alerta', 'corte')),
  CONSTRAINT aviso_cola_pico_segun_tipo CHECK ((tipo = 'alerta') = (pico_id IS NOT NULL)),
  CONSTRAINT aviso_cola_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_cola_pico_fkey FOREIGN KEY (pico_id, cliente_id)
    REFERENCES aviso_pico (id, cliente_id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX aviso_cola_pico_idx ON aviso_cola (pico_id) WHERE pico_id IS NOT NULL;
CREATE INDEX aviso_cola_cliente_idx ON aviso_cola (cliente_id, en);

-- Ningún rol de servicio las toca: solo las funciones de abajo, que corren como el migrador y filtran por cliente.
ALTER TABLE aviso_pico ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_pico FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_cola ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_cola FORCE ROW LEVEL SECURITY;
CREATE POLICY aviso_pico_migrador_lee ON aviso_pico FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_pico_migrador_alta ON aviso_pico FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_pico_migrador_cambio ON aviso_pico FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY aviso_pico_migrador_borra ON aviso_pico FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_cola_migrador_lee ON aviso_cola FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_cola_migrador_alta ON aviso_cola FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_cola_migrador_borra ON aviso_cola FOR DELETE TO vs010_migrador USING (true);

-- El turno del ciclo sobre su cliente, antes de leerlo: `x:cambiar-cuenta` toma esa fila mientras borra lo leído y
-- cierra el pico, así que no se decide con lo de la cuenta anterior. Solo la toma, y dice si el cliente está activo.
CREATE FUNCTION vs010_aviso_turno() RETURNS boolean
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  -- Quien no lo alcance se reintenta al minuto sin frenar a los demás.
  SET lock_timeout = '3s'
  AS $$
BEGIN
  PERFORM 1 FROM public.cliente AS c WHERE c.id = public.vs010_cliente_actual() AND c.estado = 'activo' FOR SHARE;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_turno() FROM PUBLIC;

-- La regla entera, en una sola llamada sobre el cliente activo. Sin STRICT: el nivel NULL es «no se puede decir».
CREATE FUNCTION vs010_aviso_pico_anotar(p_nivel text, p_calma_min integer, p_cierre_min integer) RETURNS text
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  -- Solo espera filas de su cliente: cada espera, como mucho 3 s, y pueden sumar hasta los 5 s de la transacción.
  -- El que no alcance se reintenta al minuto sin frenar a los demás.
  SET lock_timeout = '3s'
  AS $$
DECLARE
  -- Más adelantada que esto, algún reloj saltó: ese pico no puede callar al siguiente.
  c_adelanto constant interval := interval '5 minutes';
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora timestamptz;
  v_id uuid;
  v_ultima timestamptz;
  v_hecho text := 'nada';
BEGIN
  IF (p_nivel IS NOT NULL AND p_nivel NOT IN ('alerta', 'calma'))
     OR p_calma_min IS NULL OR p_calma_min NOT BETWEEN 60 AND 1440
     OR p_cierre_min IS NULL OR p_cierre_min NOT BETWEEN 60 AND 1440 THEN
    RAISE EXCEPTION 'vs010: argumentos de aviso no válidos' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF v_cliente IS NULL THEN
    RETURN v_hecho;
  END IF;
  -- Una baja a medias espera a esta llamada, o esta ve la baja y no deja nada.
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RETURN v_hecho;
  END IF;
  SELECT p.id, p.ultima_alerta_en INTO v_id, v_ultima FROM public.aviso_pico AS p
  WHERE p.cliente_id = v_cliente AND p.cerrado_en IS NULL FOR UPDATE;
  -- Después de los candados: lo que se esperó también cuenta.
  v_ahora := pg_catalog.clock_timestamp();

  IF v_id IS NOT NULL AND (v_ahora - v_ultima >= pg_catalog.make_interval(mins => p_cierre_min)
                           OR v_ultima - v_ahora > c_adelanto) THEN
    UPDATE public.aviso_pico AS p SET cerrado_en = greatest(v_ahora, p.abierto_en)
    WHERE p.id = v_id AND p.cliente_id = v_cliente;
    v_id := NULL;
    v_hecho := 'cerrado';
  END IF;

  IF p_nivel = 'alerta' AND v_id IS NULL THEN
    INSERT INTO public.aviso_pico (cliente_id, abierto_en, ultima_alerta_en) VALUES (v_cliente, v_ahora, v_ahora)
    ON CONFLICT (cliente_id) WHERE cerrado_en IS NULL DO NOTHING RETURNING id INTO v_id;
    -- Otro agente lo abrió en este instante, y el aviso es suyo.
    IF v_id IS NULL THEN
      RETURN 'sigue';
    END IF;
    INSERT INTO public.aviso_cola (cliente_id, tipo, pico_id) VALUES (v_cliente, 'alerta', v_id);
    RETURN 'abierto';
  END IF;
  IF p_nivel = 'alerta' THEN
    UPDATE public.aviso_pico AS p SET ultima_alerta_en = greatest(p.ultima_alerta_en, v_ahora)
    WHERE p.id = v_id AND p.cliente_id = v_cliente;
    RETURN 'sigue';
  END IF;
  IF p_nivel = 'calma' AND v_id IS NOT NULL AND v_ahora - v_ultima >= pg_catalog.make_interval(mins => p_calma_min) THEN
    UPDATE public.aviso_pico AS p SET cerrado_en = greatest(v_ahora, p.abierto_en)
    WHERE p.id = v_id AND p.cliente_id = v_cliente;
    RETURN 'cerrado';
  END IF;
  RETURN v_hecho;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_pico_anotar(text, integer, integer) FROM PUBLIC;

-- Primero la cola, nunca la de un pico abierto; después, los picos cerrados que se quedaron sin filas.
CREATE FUNCTION vs010_aviso_cola_purgar() RETURNS integer
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  -- Solo espera filas de su cliente: cada espera, como mucho 3 s, y pueden sumar hasta los 5 s de la transacción.
  -- El que no alcance se reintenta al minuto sin frenar a los demás.
  SET lock_timeout = '3s'
  AS $$
DECLARE
  c_conservar constant interval := interval '30 days';
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_hasta constant timestamptz := pg_catalog.clock_timestamp() - c_conservar;
  v_cola integer;
  v_picos integer;
BEGIN
  DELETE FROM public.aviso_cola AS c WHERE c.cliente_id = v_cliente AND c.en < v_hasta
    AND NOT EXISTS (SELECT 1 FROM public.aviso_pico AS p
                    WHERE p.id = c.pico_id AND p.cliente_id = v_cliente AND p.cerrado_en IS NULL);
  GET DIAGNOSTICS v_cola = ROW_COUNT;
  DELETE FROM public.aviso_pico AS p WHERE p.cliente_id = v_cliente AND p.cerrado_en < v_hasta
    AND NOT EXISTS (SELECT 1 FROM public.aviso_cola AS c WHERE c.pico_id = p.id AND c.cliente_id = v_cliente);
  GET DIAGNOSTICS v_picos = ROW_COUNT;
  RETURN v_cola + v_picos;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_cola_purgar() FROM PUBLIC;

-- La baja del cliente no deja nada suyo, o no se confirma. Por nombre corre de último.
CREATE FUNCTION vs010_aviso_cola_baja() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un cliente solo se hace en READ COMMITTED: en otro nivel podría no ver un aviso recién anotado'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  DELETE FROM public.aviso_cola AS c WHERE c.cliente_id = NEW.id;
  DELETE FROM public.aviso_pico AS p WHERE p.cliente_id = NEW.id;
  IF EXISTS (SELECT 1 FROM public.aviso_cola AS c WHERE c.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.aviso_pico AS p WHERE p.cliente_id = NEW.id) THEN
    RAISE EXCEPTION 'quedaron avisos sin borrar: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_cola_baja() FROM PUBLIC;
CREATE TRIGGER cliente_baja_pico_aviso AFTER UPDATE OF estado ON cliente
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado = 'activo') EXECUTE FUNCTION vs010_aviso_cola_baja();

-- El corte de la conexión encola su aviso en la misma transacción: si no se puede guardar, tampoco se corta. Solo
-- inserta, sin motivo ni cuenta ni quién. No toma `cliente`: se cruzaría con la baja, que lo toma antes que la conexión.
CREATE FUNCTION vs010_aviso_corte() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  INSERT INTO public.aviso_cola (cliente_id, tipo) VALUES (NEW.cliente_id, 'corte');
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_corte() FROM PUBLIC;
-- Solo al dejar de estar vigente. El cierre que sigue a un retiro no repite, y el de la baja no avisa a quien se va.
CREATE TRIGGER x_autorizacion_corte_aviso AFTER UPDATE ON x_autorizacion
  FOR EACH ROW WHEN (OLD.estado = 'vigente' AND NEW.estado IN ('por_retirar', 'cerrada')
                     AND NEW.motivo IS DISTINCT FROM 'baja')
  EXECUTE FUNCTION vs010_aviso_corte();
