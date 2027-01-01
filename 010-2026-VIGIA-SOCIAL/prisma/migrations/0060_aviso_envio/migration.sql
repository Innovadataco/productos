-- 010 · avisos: enviar. La aplica vs010_migrador. Aquí no hay número ni texto: ids, estados, horas y un motivo de una
-- lista cerrada. El agente no toca ninguna tabla; solo ejecuta funciones, sobre el cliente que tiene activo.

-- ---------------------------------------------------------------------------------------------------------------------
-- Desde cuándo se envía por cada canal: lo anterior no sale. La pone la base una vez y no hay política para cambiarla.
CREATE TABLE aviso_encendido (
  canal text        NOT NULL,
  en    timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT aviso_encendido_pkey PRIMARY KEY (canal),
  CONSTRAINT aviso_encendido_canal CHECK (canal IN ('simulado'))
);

-- Terminado: ya no puede salir nunca.
ALTER TABLE aviso_cola ADD COLUMN terminado_en timestamptz;
ALTER TABLE aviso_cola ADD CONSTRAINT aviso_cola_de_quien UNIQUE (id, cliente_id);
CREATE INDEX aviso_cola_vivo_idx ON aviso_cola (cliente_id) WHERE terminado_en IS NULL;
CREATE POLICY aviso_cola_migrador_cambio ON aviso_cola FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);

-- Una fila por aviso, persona y canal. Sin persona: la razón por la que el aviso no salió a nadie.
CREATE TABLE aviso_envio (
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id  uuid        NOT NULL,
  aviso_id    uuid        NOT NULL,
  usuario_id  uuid,
  canal       text        NOT NULL,
  estado      text        NOT NULL DEFAULT 'pendiente',
  motivo      text,
  intento     integer     NOT NULL DEFAULT 0,
  fallas      integer     NOT NULL DEFAULT 0,
  inciertos   integer     NOT NULL DEFAULT 0,
  proximo_en  timestamptz,
  cambiado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT aviso_envio_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_envio_una UNIQUE NULLS NOT DISTINCT (aviso_id, usuario_id, canal),
  CONSTRAINT aviso_envio_canal CHECK (canal IN ('simulado')),
  CONSTRAINT aviso_envio_estado CHECK (estado IN ('pendiente', 'enviando', 'enviado', 'fallo', 'incierto')),
  CONSTRAINT aviso_envio_motivo CHECK (motivo IN ('sin_destinatarios', 'fuera_de_horario', 'tope', 'sin_confirmar',
    'numero_no_abre', 'llave_no_abre', 'ya_no_seguia', 'anterior_a_encender', 'fallo_canal', 'numero_invalido',
    'incierto')),
  -- Lo que no es de nadie no se envía.
  CONSTRAINT aviso_envio_sin_persona CHECK (usuario_id IS NOT NULL OR estado = 'pendiente'),
  CONSTRAINT aviso_envio_aviso_fkey FOREIGN KEY (aviso_id, cliente_id)
    REFERENCES aviso_cola (id, cliente_id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT aviso_envio_usuario_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX aviso_envio_cliente_idx ON aviso_envio (cliente_id);
CREATE INDEX aviso_envio_usuario_idx ON aviso_envio (usuario_id);
CREATE INDEX aviso_envio_enviando_idx ON aviso_envio (cliente_id) WHERE estado = 'enviando';

-- Una fila por mensaje que se intentó: es lo que cuentan los topes.
CREATE TABLE aviso_mensaje (
  envio_id      uuid        NOT NULL,
  intento       integer     NOT NULL,
  cliente_id    uuid        NOT NULL,
  usuario_id    uuid        NOT NULL,
  tipo          text        NOT NULL,
  -- El día en la zona del cliente.
  dia           date        NOT NULL,
  en            timestamptz NOT NULL,
  -- Nulo mientras va. Todo lo que no sea «fallo» cuenta.
  resultado     text,
  -- Solo en el que dijo «Hoy ya no…»: hasta entonces no se le escribe más de ese cliente.
  callado_hasta timestamptz,
  frase         text,
  CONSTRAINT aviso_mensaje_pkey PRIMARY KEY (envio_id, intento),
  CONSTRAINT aviso_mensaje_tipo CHECK (tipo IN ('alerta', 'corte')),
  CONSTRAINT aviso_mensaje_resultado CHECK (resultado IN ('enviado', 'fallo', 'incierto')),
  CONSTRAINT aviso_mensaje_frase CHECK (frase IN ('unica', 'una_cuenta', 'algunas_cuentas')),
  CONSTRAINT aviso_mensaje_callado CHECK ((frase IS NULL) = (callado_hasta IS NULL)),
  CONSTRAINT aviso_mensaje_envio_fkey FOREIGN KEY (envio_id)
    REFERENCES aviso_envio (id) ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX aviso_mensaje_dia_idx ON aviso_mensaje (cliente_id, tipo, dia);
CREATE INDEX aviso_mensaje_total_idx ON aviso_mensaje (tipo, en);
CREATE INDEX aviso_mensaje_callado_idx ON aviso_mensaje (cliente_id, usuario_id) WHERE callado_hasta IS NOT NULL;

ALTER TABLE aviso_encendido ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_encendido FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_envio ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_envio FORCE ROW LEVEL SECURITY;
ALTER TABLE aviso_mensaje ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_mensaje FORCE ROW LEVEL SECURITY;

-- Solo el dueño. Sin la de cambio, pedir una fila con candado da cero sin error.
CREATE POLICY aviso_encendido_migrador_lee ON aviso_encendido FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_encendido_migrador_alta ON aviso_encendido FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_envio_migrador_lee ON aviso_envio FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_envio_migrador_alta ON aviso_envio FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_envio_migrador_cambio ON aviso_envio FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY aviso_envio_migrador_borra ON aviso_envio FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY aviso_mensaje_migrador_lee ON aviso_mensaje FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY aviso_mensaje_migrador_alta ON aviso_mensaje FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY aviso_mensaje_migrador_cambio ON aviso_mensaje FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY aviso_mensaje_migrador_borra ON aviso_mensaje FOR DELETE TO vs010_migrador USING (true);

-- ---------------------------------------------------------------------------------------------------------------------
-- Un corte no se avisa si después se confirmó otra conexión. Esa hora la escribía la web: con una futura, una web
-- comprometida callaba para siempre los cortes del cliente. Desde aquí la pone la base, y lo ya guardado se recorta.
ALTER TABLE x_autorizacion DISABLE TRIGGER USER;
UPDATE x_autorizacion SET confirmada_en = clock_timestamp() WHERE confirmada_en > clock_timestamp();
ALTER TABLE x_autorizacion ENABLE TRIGGER USER;
CREATE FUNCTION vs010_x_confirmada_sella() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  NEW.confirmada_en := pg_catalog.clock_timestamp();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_confirmada_sella() FROM PUBLIC;
-- Por el nombre va después de x_autorizacion_paso, que decide si se puede anotar.
CREATE TRIGGER x_autorizacion_sella BEFORE UPDATE ON x_autorizacion
  FOR EACH ROW WHEN (NEW.confirmada_en IS DISTINCT FROM OLD.confirmada_en)
  EXECUTE FUNCTION vs010_x_confirmada_sella();

-- ---------------------------------------------------------------------------------------------------------------------
-- Internas: ningún rol de servicio las ejecuta. Corren dentro de las de abajo, como el migrador.

-- La espera tras una falla segura.
CREATE FUNCTION vs010_aviso_espera_falla(p_fallas integer) RETURNS interval
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT pg_catalog.make_interval(mins => CASE p_fallas WHEN 1 THEN 1 WHEN 2 THEN 5 WHEN 3 THEN 15 ELSE 30 END)
  $$;
REVOKE ALL ON FUNCTION vs010_aviso_espera_falla(integer) FROM PUBLIC;

-- Por qué ese aviso no puede salir nunca más; nulo si todavía puede. La alerta de un pico abierto antes de encender
-- puede: espera a que «avisar» la confirme.
CREATE FUNCTION vs010_aviso_envio_caducado(p_aviso uuid, p_encendido timestamptz) RETURNS text
  LANGUAGE sql STABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE
      WHEN c.tipo = 'alerta' THEN CASE WHEN EXISTS (SELECT 1 FROM public.aviso_pico AS p
        WHERE p.id = c.pico_id AND p.cliente_id = c.cliente_id AND p.cerrado_en IS NULL) THEN NULL
        ELSE 'ya_no_seguia' END
      -- Sin hora de encendido no hay nada posterior a ella.
      WHEN p_encendido IS NULL OR c.en < p_encendido THEN 'anterior_a_encender'
      WHEN EXISTS (SELECT 1 FROM public.aviso_cola AS o WHERE o.cliente_id = c.cliente_id AND o.tipo = 'corte'
          AND (o.en, o.id) > (c.en, c.id))
        OR EXISTS (SELECT 1 FROM public.x_autorizacion AS x WHERE x.cliente_id = c.cliente_id
          AND (x.estado = 'vigente'
            OR coalesce(x.confirmada_en > c.en AND x.confirmada_en <= pg_catalog.clock_timestamp(), false)))
        THEN 'ya_no_seguia'
    END
    FROM public.aviso_cola AS c WHERE c.id = p_aviso
  $$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_caducado(uuid, timestamptz) FROM PUBLIC;

-- Un número confirmado después de que falló, o de que no abriera, empieza de cero. No tras un incierto.
CREATE FUNCTION vs010_aviso_envio_reinicia(p_estado text, p_motivo text, p_cambiado timestamptz,
    p_confirmado timestamptz)
  RETURNS boolean
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT coalesce((p_estado = 'fallo' OR (p_estado = 'pendiente' AND p_motivo = 'numero_no_abre'))
      AND p_confirmado > p_cambiado, false)
  $$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_reinicia(text, text, timestamptz, timestamptz) FROM PUBLIC;

-- La razón de un aviso que no es de nadie. No espera: la que otro tiene tomada queda para la pasada siguiente.
-- Dice si la escribió o la cambió.
CREATE FUNCTION vs010_aviso_envio_sin_persona(p_cliente uuid, p_aviso uuid, p_canal text, p_motivo text)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_altas integer;
  v_cambios integer;
BEGIN
  INSERT INTO public.aviso_envio (cliente_id, aviso_id, canal, motivo)
  VALUES (p_cliente, p_aviso, p_canal, p_motivo)
  ON CONFLICT (aviso_id, usuario_id, canal) DO NOTHING;
  GET DIAGNOSTICS v_altas = ROW_COUNT;
  UPDATE public.aviso_envio AS e SET motivo = p_motivo, cambiado_en = pg_catalog.clock_timestamp()
  WHERE e.id IN (SELECT x.id FROM public.aviso_envio AS x
    WHERE x.aviso_id = p_aviso AND x.usuario_id IS NULL AND x.canal = p_canal AND x.motivo IS DISTINCT FROM p_motivo
    FOR NO KEY UPDATE SKIP LOCKED);
  GET DIAGNOSTICS v_cambios = ROW_COUNT;
  RETURN v_altas + v_cambios > 0;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_sin_persona(uuid, uuid, text, text) FROM PUBLIC;

-- El resultado de un intento. Quien llama ya tiene tomada la fila, en «enviando».
CREATE FUNCTION vs010_aviso_envio_aplicar(p_envio uuid, p_intento integer, p_resultado text, p_definitivo boolean)
  RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_ahora constant timestamptz := pg_catalog.clock_timestamp();
  v_e public.aviso_envio%ROWTYPE;
  v_tipo text;
  v_terminado timestamptz;
  v_estado text := 'pendiente';
  v_motivo text;
  v_proximo timestamptz;
BEGIN
  SELECT * INTO v_e FROM public.aviso_envio AS e WHERE e.id = p_envio;
  SELECT c.tipo, c.terminado_en INTO v_tipo, v_terminado FROM public.aviso_cola AS c WHERE c.id = v_e.aviso_id;
  IF p_resultado = 'enviado' THEN
    v_estado := 'enviado';
  ELSIF p_resultado = 'fallo' AND coalesce(p_definitivo, false) THEN
    v_estado := 'fallo';
    v_motivo := 'numero_invalido';
  ELSIF p_resultado = 'fallo' THEN
    v_motivo := 'fallo_canal';
    v_e.fallas := v_e.fallas + 1;
    v_proximo := v_ahora + public.vs010_aviso_espera_falla(v_e.fallas);
  ELSE
    -- Se repite una sola vez.
    v_motivo := 'incierto';
    v_e.inciertos := v_e.inciertos + 1;
    IF v_e.inciertos >= 2 THEN
      v_estado := 'incierto';
    ELSE
      v_proximo := v_ahora + CASE WHEN v_tipo = 'alerta' THEN interval '2 minutes' ELSE interval '10 minutes' END;
    END IF;
  END IF;
  -- Terminó mientras salía: no habrá otro intento.
  IF v_estado = 'pendiente' AND v_terminado IS NOT NULL THEN
    v_motivo := 'ya_no_seguia';
    v_proximo := NULL;
  END IF;
  UPDATE public.aviso_mensaje AS m SET resultado = p_resultado WHERE m.envio_id = p_envio AND m.intento = p_intento;
  UPDATE public.aviso_envio AS e SET estado = v_estado, motivo = v_motivo, fallas = v_e.fallas,
    inciertos = v_e.inciertos, proximo_en = v_proximo, cambiado_en = v_ahora
  WHERE e.id = p_envio;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_aplicar(uuid, integer, text, boolean) FROM PUBLIC;

-- Los topes y lo callado. Se mira sin candado y otra vez con él: en una sentencia nueva, que ve lo ya confirmado.
-- Una sola excepción a los topes: el envío que dijo «Hoy ya no…» y no se sabe si llegó se repite una vez, ese mismo día
-- del cliente. Sin ella, a quien quedó callado no se le diría nunca.
CREATE FUNCTION vs010_aviso_envio_cupo(p_cliente uuid, p_usuario uuid, p_envio uuid, p_tipo text, p_dia date,
    p_ahora timestamptz, p_tope integer, p_total integer, p_reserva integer,
    OUT cabe boolean, OUT del_cliente bigint, OUT de_todos bigint)
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_repite boolean;
BEGIN
  SELECT count(*) INTO del_cliente FROM public.aviso_mensaje AS m
  WHERE m.cliente_id = p_cliente AND m.tipo = p_tipo AND m.dia = p_dia AND m.resultado IS DISTINCT FROM 'fallo';
  SELECT count(*) INTO de_todos FROM public.aviso_mensaje AS m
  WHERE m.tipo = p_tipo AND m.en > p_ahora - interval '24 hours' AND m.resultado IS DISTINCT FROM 'fallo';
  -- Dicha una vez, sin saberse: con la segunda ya no cumple. La que falló sin salir no se dijo.
  SELECT count(*) = 1 AND bool_and(m.resultado = 'incierto') INTO v_repite FROM public.aviso_mensaje AS m
  WHERE m.envio_id = p_envio AND m.callado_hasta > p_ahora AND m.resultado IS DISTINCT FROM 'fallo';
  -- A quien se le dijo «Hoy ya no…», nada más de ese cliente; solo la repetición de ese mismo envío.
  cabe := (coalesce(v_repite, false) OR (del_cliente < p_tope AND (de_todos < p_total OR del_cliente < p_reserva)))
    AND NOT EXISTS (SELECT 1 FROM public.aviso_mensaje AS m
      WHERE m.cliente_id = p_cliente AND m.usuario_id = p_usuario AND m.callado_hasta > p_ahora
        AND m.resultado IS DISTINCT FROM 'fallo' AND m.envio_id <> p_envio);
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_cupo(uuid, uuid, uuid, text, date, timestamptz, integer, integer, integer)
  FROM PUBLIC;

-- Cuál «Hoy ya no…» es cierto ahora: depende de si a esa persona ya se le dijo en los otros clientes de los que recibe.
-- «unica»: no tiene otros, o en todos está callada. «una_cuenta»: en ninguno. «algunas_cuentas»: en unos sí y en otros no.
-- Se mira con el candado de los topes puesto, así que dos clientes a la vez no eligen sin verse.
CREATE FUNCTION vs010_aviso_envio_frase(p_cliente uuid, p_usuario uuid, p_ahora timestamptz) RETURNS text
  LANGUAGE sql STABLE
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE
      WHEN count(*) FILTER (WHERE NOT o.callada) = 0 THEN 'unica'
      WHEN count(*) FILTER (WHERE o.callada) = 0 THEN 'una_cuenta'
      ELSE 'algunas_cuentas'
    END
    FROM (
      SELECT EXISTS (SELECT 1 FROM public.aviso_mensaje AS m
        WHERE m.cliente_id = a.cliente_id AND m.usuario_id = a.usuario_id AND m.callado_hasta > p_ahora
          AND m.resultado IS DISTINCT FROM 'fallo') AS callada
      FROM public.aviso_destino AS a
      JOIN public.cliente AS c ON c.id = a.cliente_id AND c.estado = 'activo'
      JOIN public.usuario_cliente AS r ON r.cliente_id = a.cliente_id AND r.usuario_id = a.usuario_id
      WHERE a.usuario_id = p_usuario AND a.cliente_id <> p_cliente
    ) AS o
  $$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_frase(uuid, uuid, timestamptz) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- Encender: la primera vez guarda la hora; después, devuelve la guardada. Es del canal, no de un cliente.
CREATE FUNCTION vs010_aviso_encender(p_canal text) RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_en timestamptz;
BEGIN
  INSERT INTO public.aviso_encendido (canal) VALUES (p_canal) ON CONFLICT (canal) DO NOTHING;
  SELECT a.en INTO v_en FROM public.aviso_encendido AS a WHERE a.canal = p_canal;
  RETURN v_en;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_encender(text) FROM PUBLIC;

-- Lo primero de cada pasada: cierra lo abandonado y lo que ya no puede salir, y dice qué parejas tocan. Sin motivo,
-- la pareja toca; con motivo, es lo que esta llamada escribió o cambió, solo para el registro.
CREATE FUNCTION vs010_aviso_envio_revisar(p_canal text, p_zona text)
  RETURNS TABLE (aviso uuid, tipo text, usuario uuid, motivo text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  c_abandonado constant interval := interval '1 minute';
  c_lote constant integer := 200;
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora constant timestamptz := pg_catalog.clock_timestamp();
  v_encendido timestamptz;
  v_dia date;
  v_a record;
  v_filas uuid[];
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_canal IS NULL OR p_zona IS NULL THEN
    RAISE EXCEPTION 'vs010: argumentos de envío no válidos' USING ERRCODE = 'invalid_parameter_value';
  END IF;

  FOR v_a IN SELECT e.id, e.intento, e.aviso_id, e.usuario_id,
               (SELECT c.tipo FROM public.aviso_cola AS c WHERE c.id = e.aviso_id) AS clase
             FROM public.aviso_envio AS e
             WHERE e.cliente_id = v_cliente AND e.canal = p_canal AND e.estado = 'enviando'
               AND e.cambiado_en < v_ahora - c_abandonado
             FOR UPDATE SKIP LOCKED LOOP
    PERFORM public.vs010_aviso_envio_aplicar(v_a.id, v_a.intento, 'incierto', false);
    aviso := v_a.aviso_id;
    tipo := v_a.clase;
    usuario := v_a.usuario_id;
    motivo := 'incierto';
    RETURN NEXT;
  END LOOP;

  -- Con el cliente tomado, una baja en curso no deja filas nuevas.
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT a.en INTO v_encendido FROM public.aviso_encendido AS a WHERE a.canal = p_canal;
  IF NOT FOUND THEN RETURN; END IF;

  FOR v_a IN SELECT x.id, x.tipo AS clase, x.razon FROM (
               SELECT c.id, c.en, c.tipo, public.vs010_aviso_envio_caducado(c.id, v_encendido) AS razon
               FROM public.aviso_cola AS c WHERE c.cliente_id = v_cliente AND c.terminado_en IS NULL) AS x
             WHERE x.razon IS NOT NULL ORDER BY x.en, x.id LOOP
    PERFORM 1 FROM public.aviso_cola AS c WHERE c.id = v_a.id AND c.terminado_en IS NULL FOR NO KEY UPDATE SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    v_filas := ARRAY(SELECT e.id FROM public.aviso_envio AS e
      WHERE e.aviso_id = v_a.id AND e.canal = p_canal AND e.estado = 'pendiente' FOR NO KEY UPDATE SKIP LOCKED);
    -- Con una fila tomada, se deja entero para la pasada siguiente: nadie se queda sin su razón.
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.aviso_envio AS e
      WHERE e.aviso_id = v_a.id AND e.canal = p_canal AND e.estado = 'pendiente' AND e.id <> ALL (v_filas));
    RETURN QUERY WITH cambiadas AS (
        UPDATE public.aviso_envio AS e SET motivo = v_a.razon, cambiado_en = v_ahora
        WHERE e.id = ANY (v_filas) AND e.usuario_id IS NOT NULL AND e.motivo IS DISTINCT FROM v_a.razon
        RETURNING e.usuario_id)
      SELECT v_a.id, v_a.clase, k.usuario_id, v_a.razon FROM cambiadas AS k;
    -- La razón sin persona es para quien se quedó sin fila. Si cada uno tiene la suya, sobra: diría que no salió.
    IF EXISTS (SELECT 1 FROM public.aviso_envio AS e
               WHERE e.aviso_id = v_a.id AND e.canal = p_canal AND e.usuario_id IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.vs010_aviso_destinos() AS d WHERE NOT EXISTS (
         SELECT 1 FROM public.aviso_envio AS e
         WHERE e.aviso_id = v_a.id AND e.canal = p_canal AND e.usuario_id = d.usuario)) THEN
      DELETE FROM public.aviso_envio AS e WHERE e.id = ANY (v_filas) AND e.usuario_id IS NULL;
    ELSIF public.vs010_aviso_envio_sin_persona(v_cliente, v_a.id, p_canal, v_a.razon) THEN
      aviso := v_a.id;
      tipo := v_a.clase;
      usuario := NULL;
      motivo := v_a.razon;
      RETURN NEXT;
    END IF;
    UPDATE public.aviso_cola AS c SET terminado_en = v_ahora WHERE c.id = v_a.id;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.vs010_aviso_destinos()) THEN
    FOR v_a IN SELECT c.id, c.tipo AS clase FROM public.aviso_cola AS c
               WHERE c.cliente_id = v_cliente AND c.terminado_en IS NULL
                 AND public.vs010_aviso_envio_caducado(c.id, v_encendido) IS NULL
               ORDER BY c.en, c.id LOOP
      IF public.vs010_aviso_envio_sin_persona(v_cliente, v_a.id, p_canal, 'sin_destinatarios') THEN
        aviso := v_a.id;
        tipo := v_a.clase;
        usuario := NULL;
        motivo := 'sin_destinatarios';
        RETURN NEXT;
      END IF;
    END LOOP;
    RETURN;
  END IF;

  v_dia := (v_ahora AT TIME ZONE p_zona)::date;
  -- Alertas primero; después, quien menos mensajes lleva hoy en este cliente.
  RETURN QUERY
    SELECT c.id, c.tipo, d.usuario, NULL::text
    FROM public.aviso_cola AS c
    CROSS JOIN public.vs010_aviso_destinos() AS d
    JOIN public.aviso_destino AS a ON a.cliente_id = v_cliente AND a.usuario_id = d.usuario
    LEFT JOIN public.aviso_envio AS e ON e.aviso_id = c.id AND e.usuario_id = d.usuario AND e.canal = p_canal
    WHERE c.cliente_id = v_cliente AND c.terminado_en IS NULL
      AND public.vs010_aviso_envio_caducado(c.id, v_encendido) IS NULL
      AND (e.id IS NULL
        OR (e.estado = 'pendiente' AND (e.proximo_en IS NULL OR e.proximo_en <= v_ahora))
        OR public.vs010_aviso_envio_reinicia(e.estado, e.motivo, e.cambiado_en, a.confirmado_en))
    ORDER BY (c.tipo = 'alerta') DESC,
      (SELECT count(*) FROM public.aviso_mensaje AS m WHERE m.cliente_id = v_cliente AND m.usuario_id = d.usuario
        AND m.dia = v_dia AND m.resultado IS DISTINCT FROM 'fallo'),
      d.usuario, c.en, c.id
    LIMIT c_lote;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_revisar(text, text) FROM PUBLIC;

-- Decide justo antes de enviar y deja anotado «enviando». Solo el candado de topes se espera, y va de último.
CREATE FUNCTION vs010_aviso_envio_tomar(p_aviso uuid, p_usuario uuid, p_canal text, p_zona text,
    p_tope_alerta integer, p_tope_corte integer, p_total_alerta integer, p_total_corte integer, p_reserva integer)
  RETURNS TABLE (sale boolean, motivo text, cambio boolean, envio uuid, intento integer, tipo text,
    desde timestamptz, dice_tope text, sobre jsonb, llave_version integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  -- Más vieja que esto, «avisar» no la ha vuelto a confirmar.
  c_confirmada constant interval := interval '3 minutes';
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora timestamptz;
  v_encendido timestamptz;
  v_c public.aviso_cola%ROWTYPE;
  v_p public.aviso_pico%ROWTYPE;
  v_e public.aviso_envio%ROWTYPE;
  v_d record;
  v_cupo record;
  v_reinicia boolean;
  v_motivo text;
  v_tope integer;
  v_total integer;
  v_reserva integer;
  v_dia date;
  v_hora time;
  v_frase text;
  v_quedan bigint;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Un tope nulo haría nula la comparación y dejaría pasar.
  IF p_canal IS NULL OR p_zona IS NULL
     OR pg_catalog.num_nulls(p_tope_alerta, p_tope_corte, p_total_alerta, p_total_corte, p_reserva) > 0
     OR least(p_tope_alerta, p_tope_corte, p_total_alerta, p_total_corte, p_reserva) < 0 THEN
    RAISE EXCEPTION 'vs010: argumentos de envío no válidos' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  sale := false;
  cambio := false;

  SELECT a.en INTO v_encendido FROM public.aviso_encendido AS a WHERE a.canal = p_canal;
  IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;

  -- 1. Lo que otro tiene tomado (una baja, un cambio de cuenta, «avisar») no se espera.
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;
  SELECT * INTO v_c FROM public.aviso_cola AS c
  WHERE c.id = p_aviso AND c.cliente_id = v_cliente AND c.terminado_en IS NULL;
  IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;
  IF v_c.tipo = 'alerta' THEN
    SELECT * INTO v_p FROM public.aviso_pico AS p
    WHERE p.id = v_c.pico_id AND p.cliente_id = v_cliente FOR SHARE SKIP LOCKED;
    IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;
  END IF;

  -- 2. La persona y el número se leen, no se bloquean: retenerlos no puede saltarse a nadie.
  SELECT d.sobre, d.llave_version, d.desde, d.hasta, a.confirmado_en INTO v_d
  FROM public.vs010_aviso_destinos() AS d
  JOIN public.aviso_destino AS a ON a.cliente_id = v_cliente AND a.usuario_id = d.usuario
  WHERE d.usuario = p_usuario;
  IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;

  -- 3. Su fila, tomada. Si otro agente la tiene, es suya.
  INSERT INTO public.aviso_envio (cliente_id, aviso_id, usuario_id, canal, proximo_en)
  VALUES (v_cliente, p_aviso, p_usuario, p_canal, pg_catalog.clock_timestamp())
  ON CONFLICT (aviso_id, usuario_id, canal) DO NOTHING;
  SELECT * INTO v_e FROM public.aviso_envio AS e
  WHERE e.aviso_id = p_aviso AND e.usuario_id = p_usuario AND e.canal = p_canal FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NEXT; RETURN; END IF;
  v_ahora := pg_catalog.clock_timestamp();
  v_reinicia := public.vs010_aviso_envio_reinicia(v_e.estado, v_e.motivo, v_e.cambiado_en, v_d.confirmado_en);
  IF v_reinicia THEN
    v_e.fallas := 0;
    v_e.inciertos := 0;
  ELSIF v_e.estado <> 'pendiente' OR coalesce(v_e.proximo_en > v_ahora, false) THEN
    RETURN NEXT;
    RETURN;
  END IF;

  -- 4. Sigue siendo cierto.
  IF v_c.tipo = 'alerta' THEN
    IF v_p.cerrado_en IS NOT NULL THEN
      v_motivo := 'ya_no_seguia';
    ELSIF v_p.ultima_alerta_en < v_ahora - c_confirmada OR v_p.ultima_alerta_en > v_ahora
        OR v_p.ultima_alerta_en <= v_encendido THEN
      v_motivo := 'sin_confirmar';
    END IF;
    v_tope := p_tope_alerta;
    v_total := p_total_alerta;
    v_reserva := p_reserva;
  ELSE
    v_motivo := public.vs010_aviso_envio_caducado(p_aviso, v_encendido);
    v_tope := p_tope_corte;
    v_total := p_total_corte;
    v_reserva := 0;
  END IF;

  -- 5. El horario de la persona, en la zona del cliente.
  v_hora := (v_ahora AT TIME ZONE p_zona)::time;
  IF v_motivo IS NULL AND v_d.desde IS NOT NULL AND v_d.hasta IS NOT NULL
     AND NOT (v_hora >= v_d.desde::time AND v_hora < v_d.hasta::time) THEN
    v_motivo := 'fuera_de_horario';
  END IF;

  -- 6 y 7. Los topes, primero sin candado: los que no caben no lo piden en cada pasada.
  IF v_motivo IS NULL THEN
    v_dia := (v_ahora AT TIME ZONE p_zona)::date;
    SELECT * INTO v_cupo FROM public.vs010_aviso_envio_cupo(v_cliente, p_usuario, v_e.id, v_c.tipo, v_dia, v_ahora,
      v_tope, v_total, v_reserva);
    IF v_cupo.cabe THEN
      PERFORM public.vs010_aviso_candado();
      -- Lo que se esperó también cuenta: la hora y el día son los de ahora.
      v_ahora := pg_catalog.clock_timestamp();
      v_dia := (v_ahora AT TIME ZONE p_zona)::date;
      SELECT * INTO v_cupo FROM public.vs010_aviso_envio_cupo(v_cliente, p_usuario, v_e.id, v_c.tipo, v_dia, v_ahora,
        v_tope, v_total, v_reserva);
    END IF;
    IF NOT v_cupo.cabe THEN
      v_motivo := 'tope';
    END IF;
  END IF;

  IF v_motivo IS NOT NULL THEN
    motivo := v_motivo;
    IF v_e.motivo IS DISTINCT FROM v_motivo THEN
      UPDATE public.aviso_envio AS e SET estado = 'pendiente', motivo = v_motivo, fallas = v_e.fallas,
        inciertos = v_e.inciertos, cambiado_en = v_ahora,
        proximo_en = CASE WHEN v_reinicia THEN v_ahora ELSE coalesce(e.proximo_en, v_ahora) END
      WHERE e.id = v_e.id;
      cambio := true;
    END IF;
    RETURN NEXT;
    RETURN;
  END IF;

  -- «Hoy ya no…»: lo lleva la repetición de un incierto que lo dijo, si sigue siendo ese día, y el mensaje tras el cual no
  -- cabe otra ronda. Cuál de las tres frases se elige en cada envío: la de antes pudo dejar de ser cierta.
  IF v_c.tipo = 'alerta' THEN
    -- Lo que quedará tras este: el cupo del cliente y, de él, lo que dejen el total o la reserva.
    v_quedan := least(v_tope - v_cupo.del_cliente - 1,
      greatest(v_total - v_cupo.de_todos - 1, v_reserva - v_cupo.del_cliente - 1));
    IF EXISTS (SELECT 1 FROM public.aviso_mensaje AS m
        WHERE m.envio_id = v_e.id AND m.resultado = 'incierto' AND m.callado_hasta > v_ahora)
      OR v_quedan < (SELECT count(*) FROM public.vs010_aviso_destinos()) THEN
      v_frase := public.vs010_aviso_envio_frase(v_cliente, p_usuario, v_ahora);
    END IF;
  END IF;

  -- 8. Anotado antes de salir: si el agente muere, queda «enviando» y cuenta.
  UPDATE public.aviso_envio AS e SET estado = 'enviando', motivo = NULL, intento = e.intento + 1, fallas = v_e.fallas,
    inciertos = v_e.inciertos, proximo_en = NULL, cambiado_en = v_ahora
  WHERE e.id = v_e.id;
  INSERT INTO public.aviso_mensaje (envio_id, intento, cliente_id, usuario_id, tipo, dia, en, callado_hasta, frase)
  VALUES (v_e.id, v_e.intento + 1, v_cliente, p_usuario, v_c.tipo, v_dia, v_ahora,
    CASE WHEN v_frase IS NOT NULL THEN (v_dia + 1)::timestamp AT TIME ZONE p_zona END, v_frase);

  sale := true;
  envio := v_e.id;
  intento := v_e.intento + 1;
  tipo := v_c.tipo;
  desde := CASE WHEN v_c.tipo = 'alerta' THEN v_p.abierto_en ELSE v_c.en END;
  dice_tope := v_frase;
  sobre := v_d.sobre;
  llave_version := v_d.llave_version;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_tomar(uuid, uuid, text, text, integer, integer, integer, integer, integer)
  FROM PUBLIC;

-- Solo si sigue «enviando» y es ese intento: una respuesta tardía no pisa otra.
CREATE FUNCTION vs010_aviso_envio_cerrar(p_envio uuid, p_intento integer, p_resultado text, p_definitivo boolean)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_resultado IS NULL OR p_resultado NOT IN ('enviado', 'fallo', 'incierto') THEN
    RAISE EXCEPTION 'vs010: ese resultado no existe' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM 1 FROM public.aviso_envio AS e WHERE e.id = p_envio AND e.cliente_id = v_cliente AND e.estado = 'enviando'
    AND e.intento = p_intento FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.vs010_aviso_envio_aplicar(p_envio, p_intento, p_resultado, p_definitivo);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_cerrar(uuid, integer, text, boolean) FROM PUBLIC;

-- En la misma transacción que «tomar»: no salió nada, así que no cuenta.
CREATE FUNCTION vs010_aviso_envio_no_abre(p_envio uuid, p_intento integer) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  c_espera constant interval := interval '30 minutes';
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora constant timestamptz := pg_catalog.clock_timestamp();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.aviso_envio AS e WHERE e.id = p_envio AND e.cliente_id = v_cliente AND e.estado = 'enviando'
    AND e.intento = p_intento FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM public.aviso_mensaje AS m WHERE m.envio_id = p_envio AND m.intento = p_intento;
  UPDATE public.aviso_envio AS e SET estado = 'pendiente', motivo = 'numero_no_abre', proximo_en = v_ahora + c_espera,
    cambiado_en = v_ahora
  WHERE e.id = p_envio;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_no_abre(uuid, integer) FROM PUBLIC;

-- La llave del cliente no abre: queda la razón en cada aviso vivo.
CREATE FUNCTION vs010_aviso_envio_sin_llave(p_canal text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_encendido timestamptz;
  v_a record;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT a.en INTO v_encendido FROM public.aviso_encendido AS a WHERE a.canal = p_canal;
  FOR v_a IN SELECT c.id FROM public.aviso_cola AS c
             WHERE c.cliente_id = v_cliente AND c.terminado_en IS NULL
               AND public.vs010_aviso_envio_caducado(c.id, v_encendido) IS NULL
             ORDER BY c.en, c.id LOOP
    PERFORM public.vs010_aviso_envio_sin_persona(v_cliente, v_a.id, p_canal, 'llave_no_abre');
  END LOOP;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_envio_sin_llave(text) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- El último mensaje al número anterior: sus intentos y su estado.
ALTER TABLE aviso_despedida
  ADD COLUMN intento    integer NOT NULL DEFAULT 0,
  ADD COLUMN fallas     integer NOT NULL DEFAULT 0,
  ADD COLUMN inciertos  integer NOT NULL DEFAULT 0,
  ADD COLUMN enviando_en timestamptz,
  ADD COLUMN proximo_en  timestamptz;

-- La elección por número no cambia. La elegida sale solo si no va en curso y ya le toca; si espera, no sale otra del
-- mismo número. Una en curso de más de 1 minuto se entrega para que «tomar» la cuente como incierta.
CREATE OR REPLACE FUNCTION vs010_aviso_despedidas()
  RETURNS TABLE (id uuid, usuario uuid, sobre jsonb, llave_version integer)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT d.id, d.usuario_id, d.numero_sobre, d.llave_version
    FROM public.aviso_despedida AS d
    JOIN public.usuario AS u ON u.id = d.usuario_id AND u.estado = 'activo'
    WHERE d.cliente_id = v_cliente AND d.vence_en > pg_catalog.now()
      AND (d.enviando_en IS NULL OR d.enviando_en < pg_catalog.now() - interval '1 minute')
      AND (d.proximo_en IS NULL OR d.proximo_en <= pg_catalog.now())
      AND NOT EXISTS (
        SELECT 1 FROM public.aviso_despedida AS o
        JOIN public.usuario AS ou ON ou.id = o.usuario_id AND ou.estado = 'activo'
        JOIN public.cliente AS oc ON oc.id = o.cliente_id AND oc.estado = 'activo'
        WHERE o.numero_huella = d.numero_huella AND o.vence_en > pg_catalog.now()
          -- Un nulo en la comparación dejaría pasar las dos.
          AND (coalesce(o.no_abre_en, '-infinity'), o.creada_en, o.id)
            < (coalesce(d.no_abre_en, '-infinity'), d.creada_en, d.id))
    ORDER BY d.no_abre_en NULLS FIRST, d.creada_en, d.id;
END
$$;

-- Nulo si no toca: otro la tiene, va en curso, espera o ya no es la elegida de su número.
CREATE FUNCTION vs010_aviso_despedida_tomar(p_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_d public.aviso_despedida%ROWTYPE;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_d FROM public.aviso_despedida AS d
  WHERE d.id = p_id AND d.cliente_id = v_cliente FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- Con la fila tomada y en otra sentencia: se ve lo que otro agente ya confirmó.
  IF NOT EXISTS (SELECT 1 FROM public.vs010_aviso_despedidas() AS e WHERE e.id = p_id) THEN RETURN NULL; END IF;
  -- Abandonada: es un incierto, y el segundo la cierra.
  IF v_d.enviando_en IS NOT NULL THEN
    IF v_d.inciertos >= 1 THEN
      DELETE FROM public.aviso_despedida AS d WHERE d.numero_huella = v_d.numero_huella;
    ELSE
      UPDATE public.aviso_despedida AS d SET inciertos = d.inciertos + 1, enviando_en = NULL,
        proximo_en = pg_catalog.clock_timestamp() + interval '2 minutes'
      WHERE d.id = p_id;
    END IF;
    RETURN NULL;
  END IF;
  UPDATE public.aviso_despedida AS d SET intento = d.intento + 1, enviando_en = pg_catalog.clock_timestamp()
  WHERE d.id = p_id;
  RETURN v_d.intento + 1;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_despedida_tomar(uuid) FROM PUBLIC;

-- Enviada o segundo incierto: se borra ese número en todos los clientes. Falla definitiva: solo esta, y sale otra.
CREATE FUNCTION vs010_aviso_despedida_resultado(p_id uuid, p_intento integer, p_resultado text, p_definitivo boolean)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_ahora constant timestamptz := pg_catalog.clock_timestamp();
  v_d public.aviso_despedida%ROWTYPE;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_resultado IS NULL OR p_resultado NOT IN ('enviado', 'fallo', 'incierto') THEN
    RAISE EXCEPTION 'vs010: ese resultado no existe' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  SELECT * INTO v_d FROM public.aviso_despedida AS d
  WHERE d.id = p_id AND d.cliente_id = v_cliente AND d.intento = p_intento AND d.enviando_en IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_resultado = 'enviado' OR (p_resultado = 'incierto' AND v_d.inciertos >= 1) THEN
    DELETE FROM public.aviso_despedida AS d WHERE d.numero_huella = v_d.numero_huella;
  ELSIF p_resultado = 'fallo' AND coalesce(p_definitivo, false) THEN
    DELETE FROM public.aviso_despedida AS d WHERE d.id = p_id;
  ELSIF p_resultado = 'fallo' THEN
    UPDATE public.aviso_despedida AS d SET fallas = d.fallas + 1, enviando_en = NULL,
      proximo_en = v_ahora + public.vs010_aviso_espera_falla(d.fallas + 1)
    WHERE d.id = p_id;
  ELSE
    UPDATE public.aviso_despedida AS d SET inciertos = d.inciertos + 1, enviando_en = NULL,
      proximo_en = v_ahora + interval '2 minutes'
    WHERE d.id = p_id;
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_despedida_resultado(uuid, integer, text, boolean) FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------------------------
-- La de 0058 con un solo cambio: cómo se sabe que la aceptación es nueva.
CREATE OR REPLACE FUNCTION vs010_aviso_solicitud_cuida() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  -- Lo mismo que dura un número cargado y no aceptado: ver la purga.
  c_sin_confirmar constant interval := interval '30 days';
  v_estado text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF ROW(NEW.id, NEW.cliente_id, NEW.usuario_id, NEW.aceptacion_id)
         IS DISTINCT FROM ROW(OLD.id, OLD.cliente_id, OLD.usuario_id, OLD.aceptacion_id)
       OR (NEW.numero_sobre IS DISTINCT FROM OLD.numero_sobre AND NEW.numero_sobre IS NOT NULL) THEN
      RAISE EXCEPTION 'vs010: ese dato de la solicitud no cambia' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  PERFORM 1 FROM public.usuario AS u WHERE u.id = NEW.usuario_id AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: esa persona no está activa' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = NEW.cliente_id AND c.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: ese cliente no está activo' USING ERRCODE = 'insufficient_privilege';
  END IF;

  NEW.restantes := 5;
  NEW.pedida_en := pg_catalog.clock_timestamp();
  NEW.numero_huella := NULL;
  NEW.codigo_huella := NULL;
  NEW.emitida_en := NULL;
  NEW.vence_en := NULL;
  NEW.numero_desde := NEW.pedida_en;
  IF session_user = 'vs010_migrador' THEN
    -- La carga el comando: la persona todavía no ha aceptado nada.
    NEW.estado := 'por_aceptar';
    NEW.aceptacion_id := NULL;
  ELSE
    NEW.estado := 'pedida';
    -- Una aceptación de antes no vale: lo apagado no revive. Es de ahora si la escribió esta misma transacción; por la
    -- hora, un reloj que retrocede rechazaba una buena. Escrita dentro de un SAVEPOINT no vale: quien pide no los usa.
    IF NOT EXISTS (SELECT 1 FROM public.aviso_aceptacion AS a
                   WHERE a.id = NEW.aceptacion_id AND a.xmin = pg_catalog.pg_current_xact_id()::xid) THEN
      RAISE EXCEPTION 'vs010: cada solicitud lleva una aceptación nueva' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- «Pedir otro código»: sin número, vale el de la última, con su fecha. Si se confirmó, empieza de nuevo.
  IF NEW.numero_sobre IS NULL THEN
    SELECT s.numero_sobre, s.llave_version, s.ultimos, s.numero_desde, s.estado
    INTO NEW.numero_sobre, NEW.llave_version, NEW.ultimos, NEW.numero_desde, v_estado
    FROM public.aviso_solicitud AS s
    WHERE s.cliente_id = NEW.cliente_id AND s.usuario_id = NEW.usuario_id
    ORDER BY s.pedida_en DESC LIMIT 1;
    IF v_estado = 'confirmada' THEN NEW.numero_desde := NEW.pedida_en; END IF;
    IF NEW.numero_sobre IS NULL OR coalesce(NEW.numero_desde < NEW.pedida_en - c_sin_confirmar, true) THEN
      RAISE EXCEPTION 'vs010:aviso_sin_numero: no hay un número anterior' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- La abierta deja de valer y no conserva el número.
  UPDATE public.aviso_solicitud AS s SET estado = 'anulada', numero_sobre = NULL, llave_version = NULL,
    numero_huella = NULL, codigo_huella = NULL
  WHERE s.cliente_id = NEW.cliente_id AND s.usuario_id = NEW.usuario_id
    AND s.estado IN ('por_aceptar', 'pedida', 'enviada');
  RETURN NEW;
END
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- El tope de cinco sin revisar es de la persona, pero tomar solo la solicitud nueva dejaba pasar dos altas a la vez
-- sobre dos solicitudes. Antes del alta se toma la persona: en el orden de las bajas y de apagar (persona y después
-- solicitudes), así no se cruza. Tomarla después del alta sí se cruzaría. Emitir y evaluar la saltan.
CREATE OR REPLACE FUNCTION vs010_aviso_intento_tope() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF TG_WHEN = 'BEFORE' THEN
    -- En otro nivel la foto es la del inicio: no vería los que otros confirmaron después.
    IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
      RAISE EXCEPTION 'vs010: un código solo se escribe en READ COMMITTED' USING ERRCODE = 'feature_not_supported';
    END IF;
    -- Solo la de la sesión: la política aún no ha corrido, y nadie debe tomar la de otro.
    PERFORM 1 FROM public.usuario AS u
    WHERE u.id = NEW.usuario_id AND u.id = public.vs010_usuario_actual() FOR NO KEY UPDATE;
    RETURN NEW;
  END IF;
  PERFORM 1 FROM public.aviso_solicitud AS s WHERE s.id = NEW.solicitud_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM public.aviso_intento AS i
      WHERE i.cliente_id = NEW.cliente_id AND i.usuario_id = NEW.usuario_id AND i.evaluado_en IS NULL) > 5 THEN
    RAISE EXCEPTION 'vs010:aviso_espere: hay códigos sin revisar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER aviso_intento_turno BEFORE INSERT ON aviso_intento
  FOR EACH ROW EXECUTE FUNCTION vs010_aviso_intento_tope();

-- ---------------------------------------------------------------------------------------------------------------------
-- Borrado: el envío se va antes que su aviso, y con la baja de su cliente o de su persona.

CREATE OR REPLACE FUNCTION vs010_aviso_cola_purgar() RETURNS integer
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
  v_viejos uuid[];
  v_cola integer;
  v_picos integer;
BEGIN
  v_viejos := ARRAY(SELECT c.id FROM public.aviso_cola AS c WHERE c.cliente_id = v_cliente AND c.en < v_hasta
    AND NOT EXISTS (SELECT 1 FROM public.aviso_pico AS p
                    WHERE p.id = c.pico_id AND p.cliente_id = v_cliente AND p.cerrado_en IS NULL));
  DELETE FROM public.aviso_envio AS e WHERE e.cliente_id = v_cliente AND e.aviso_id = ANY (v_viejos);
  DELETE FROM public.aviso_cola AS c WHERE c.cliente_id = v_cliente AND c.id = ANY (v_viejos);
  GET DIAGNOSTICS v_cola = ROW_COUNT;
  DELETE FROM public.aviso_pico AS p WHERE p.cliente_id = v_cliente AND p.cerrado_en < v_hasta
    AND NOT EXISTS (SELECT 1 FROM public.aviso_cola AS c WHERE c.pico_id = p.id AND c.cliente_id = v_cliente);
  GET DIAGNOSTICS v_picos = ROW_COUNT;
  RETURN v_cola + v_picos;
END
$$;

CREATE OR REPLACE FUNCTION vs010_aviso_cola_baja() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un cliente solo se hace en READ COMMITTED: en otro nivel podría no ver un aviso recién anotado'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  DELETE FROM public.aviso_envio AS e WHERE e.cliente_id = NEW.id;
  DELETE FROM public.aviso_cola AS c WHERE c.cliente_id = NEW.id;
  DELETE FROM public.aviso_pico AS p WHERE p.cliente_id = NEW.id;
  IF EXISTS (SELECT 1 FROM public.aviso_envio AS e WHERE e.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.aviso_mensaje AS m WHERE m.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.aviso_cola AS c WHERE c.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.aviso_pico AS p WHERE p.cliente_id = NEW.id) THEN
    RAISE EXCEPTION 'quedaron avisos sin borrar: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION vs010_aviso_baja() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  -- La fila es de un cliente o de una persona.
  v_cliente uuid;
  v_usuario uuid;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'vs010: la baja solo se hace en READ COMMITTED: en otro nivel podría no ver un número recién puesto'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  IF TG_TABLE_NAME = 'cliente' THEN v_cliente := NEW.id; ELSE v_usuario := NEW.id; END IF;
  DELETE FROM public.aviso_envio AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_intento AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_solicitud AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_destino AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_despedida AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  DELETE FROM public.aviso_aceptacion AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario;
  IF EXISTS (SELECT 1 FROM public.aviso_envio AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_mensaje AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_intento AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_solicitud AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_destino AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_despedida AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
     OR EXISTS (SELECT 1 FROM public.aviso_aceptacion AS x WHERE x.cliente_id = v_cliente OR x.usuario_id = v_usuario)
  THEN
    RAISE EXCEPTION 'vs010: quedó algo de los avisos: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;

-- La de 0058 y, además, lo que una baja simultánea pudo dejar: la persona no se bloquea al enviar.
CREATE OR REPLACE FUNCTION vs010_aviso_purgar() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  c_dia constant interval := interval '24 hours';
  -- Lo que cargó el comando y la persona no aceptó.
  c_sin_aceptar constant interval := interval '30 days';
  -- Por tabla y pasada: la transacción tiene plazo, y pasarse desharía todo cada vez. El resto sale al minuto.
  c_lote constant integer := 5000;
  v_ahora constant timestamptz := pg_catalog.clock_timestamp();
  v_vencidas uuid[];
  v_filas integer;
  v_total integer := 0;
BEGIN
  DELETE FROM public.aviso_envio AS e WHERE e.id = ANY (ARRAY(
    SELECT x.id FROM public.aviso_envio AS x
    WHERE EXISTS (SELECT 1 FROM public.cliente AS c WHERE c.id = x.cliente_id AND c.estado = 'baja')
       OR EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = x.usuario_id AND u.estado = 'baja')
    LIMIT c_lote FOR UPDATE SKIP LOCKED));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.aviso_despedida AS d WHERE d.id = ANY (ARRAY(
    SELECT x.id FROM public.aviso_despedida AS x WHERE x.vence_en <= v_ahora LIMIT c_lote FOR UPDATE SKIP LOCKED));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.aviso_tope AS t WHERE t.id = ANY (ARRAY(
    SELECT x.id FROM public.aviso_tope AS x WHERE x.en < v_ahora - c_dia LIMIT c_lote FOR UPDATE SKIP LOCKED));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.aviso_intento AS i WHERE i.id = ANY (ARRAY(
    SELECT x.id FROM public.aviso_intento AS x WHERE x.escrito_en < v_ahora - c_dia LIMIT c_lote FOR UPDATE SKIP LOCKED));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;

  -- Con la solicitud tomada no le entra un intento nuevo. Lo emitido en las últimas 24 h todavía cuenta para el tope.
  v_vencidas := ARRAY(
    SELECT s.id FROM public.aviso_solicitud AS s
    WHERE (s.estado <> 'por_aceptar' AND s.pedida_en < v_ahora - c_dia
           AND (s.emitida_en IS NULL OR s.emitida_en < v_ahora - c_dia))
       OR (s.estado = 'por_aceptar' AND s.pedida_en < v_ahora - c_sin_aceptar)
    ORDER BY s.pedida_en LIMIT c_lote FOR UPDATE SKIP LOCKED);
  DELETE FROM public.aviso_intento AS i WHERE i.id = ANY (ARRAY(
    SELECT x.id FROM public.aviso_intento AS x WHERE x.solicitud_id = ANY (v_vencidas)
    LIMIT c_lote FOR UPDATE SKIP LOCKED));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  -- La que aún tiene un intento, de otro lote o tomado por una baja a medias, se deja: borrarla lo esperaría.
  DELETE FROM public.aviso_solicitud AS s WHERE s.id = ANY (v_vencidas)
    AND NOT EXISTS (SELECT 1 FROM public.aviso_intento AS x WHERE x.solicitud_id = s.id);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_total + v_filas;
END
$$;
