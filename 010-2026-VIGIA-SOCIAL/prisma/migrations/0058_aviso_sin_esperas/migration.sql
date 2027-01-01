-- 010 · avisos: nadie espera y todo se borra. La aplica vs010_migrador.

-- ---------------------------------------------------------------------------------------------------------------------
-- El candado de los topes pasa a ser una fila. El de nombre lo podía retener cualquier rol, la web incluida; esta no la
-- alcanza ningún rol de servicio.
CREATE TABLE aviso_candado (
  id smallint NOT NULL,
  CONSTRAINT aviso_candado_pkey PRIMARY KEY (id),
  CONSTRAINT aviso_candado_una_fila CHECK (id = 1)
);
-- Antes de forzar RLS: después nadie puede ponerla.
INSERT INTO aviso_candado (id) VALUES (1);
ALTER TABLE aviso_candado ENABLE ROW LEVEL SECURITY;
ALTER TABLE aviso_candado FORCE ROW LEVEL SECURITY;
CREATE POLICY aviso_candado_migrador_lee ON aviso_candado FOR SELECT TO vs010_migrador USING (true);
-- Sin la de cambio, el FOR UPDATE da cero filas sin error.
CREATE POLICY aviso_candado_migrador_cambio ON aviso_candado FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);

-- Interna. Por esta fila sí se espera: quien la tiene no espera a ninguna otra, así que no hay cruce.
CREATE FUNCTION vs010_aviso_candado() RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'vs010: los topes solo se cuentan en READ COMMITTED: en otro nivel sería con una foto vieja'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  PERFORM 1 FROM public.aviso_candado AS k WHERE k.id = 1 FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: falta la fila del candado de avisos';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_candado() FROM PUBLIC;

-- Sin ellas, pedir la fila con candado da cero sin error y no se borraría ni se marcaría nada.
CREATE POLICY aviso_despedida_migrador_cambio ON aviso_despedida FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);
CREATE POLICY aviso_tope_migrador_cambio ON aviso_tope FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);

-- Desde cuándo está el número, contado a través de «pedir otro código»: sin esto, copiarlo cada día lo dejaría para
-- siempre. Lo pone la base.
ALTER TABLE aviso_solicitud ADD COLUMN numero_desde timestamptz;
UPDATE aviso_solicitud SET numero_desde = pedida_en;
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
    -- Una aceptación de antes no vale: lo apagado no revive.
    IF NOT EXISTS (SELECT 1 FROM public.aviso_aceptacion AS a
                   WHERE a.id = NEW.aceptacion_id AND a.aceptada_en >= pg_catalog.transaction_timestamp()) THEN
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

-- El tope de cinco sin revisar pasa a ser de la persona en el cliente. Por solicitud no acotaba nada: cada solicitud nueva
-- abría cinco más, y evaluar recorre lo atrasado con el candado de todos puesto.
CREATE OR REPLACE FUNCTION vs010_aviso_intento_tope() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM public.aviso_solicitud AS s WHERE s.id = NEW.solicitud_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM public.aviso_intento AS i
      WHERE i.cliente_id = NEW.cliente_id AND i.usuario_id = NEW.usuario_id AND i.evaluado_en IS NULL) > 5 THEN
    RAISE EXCEPTION 'vs010:aviso_espere: hay códigos sin revisar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END
$$;

-- Para que la purga no recorra las tablas enteras.
CREATE INDEX aviso_solicitud_pedida_idx ON aviso_solicitud (pedida_en);
CREATE INDEX aviso_intento_escrito_idx ON aviso_intento (escrito_en);

-- ---------------------------------------------------------------------------------------------------------------------
-- La purga, aparte: sin cliente activo ni llaves, y sin esperar a nadie. Lo tomado queda para la pasada siguiente.
CREATE FUNCTION vs010_aviso_purgar() RETURNS integer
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
REVOKE ALL ON FUNCTION vs010_aviso_purgar() FROM PUBLIC;

-- Lo que hay que atender del cliente activo. Ya no purga.
CREATE OR REPLACE FUNCTION vs010_aviso_por_atender()
  RETURNS TABLE (solicitud uuid, usuario uuid, sobre jsonb, llave_version integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT s.id, s.usuario_id, s.numero_sobre, s.llave_version FROM public.aviso_solicitud AS s
    WHERE s.cliente_id = v_cliente AND s.estado = 'pedida' ORDER BY s.pedida_en;
END
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- Emitir y evaluar: después del candado no esperan a nadie. Lo que otro tiene tomado se salta sin marcar.

CREATE OR REPLACE FUNCTION vs010_aviso_emitir(p_solicitud uuid, p_numero_huella bytea, p_ultimos text,
    p_codigo_huella bytea)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_usuario uuid;
  v_pedida timestamptz;
  v_ahora timestamptz;
  v_real boolean;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  -- Los topes se cuentan de a uno.
  PERFORM public.vs010_aviso_candado();
  SELECT s.usuario_id INTO v_usuario FROM public.aviso_solicitud AS s
  WHERE s.id = p_solicitud AND s.cliente_id = v_cliente;
  -- Las tres antes de escribir. Si falta una, sigue pedida.
  PERFORM 1 FROM public.usuario AS u WHERE u.id = v_usuario AND u.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT s.pedida_en INTO v_pedida FROM public.aviso_solicitud AS s
  WHERE s.id = p_solicitud AND s.estado = 'pedida' FOR NO KEY UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN false; END IF;
  v_ahora := pg_catalog.clock_timestamp();

  -- Los de la persona, en todos sus clientes: 5 solicitudes o 10 fallos por hora, y 10 códigos en 24 h, señuelos
  -- incluidos.
  IF (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario AND s.estado <> 'por_aceptar'
        AND s.pedida_en > v_ahora - interval '1 hour' AND s.pedida_en <= v_pedida) > 5
     OR (SELECT coalesce(sum(5 - s.restantes), 0) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario
        AND s.emitida_en > v_ahora - interval '1 hour') >= 10
     OR (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.usuario_id = v_usuario
        AND s.emitida_en > v_ahora - interval '24 hours') >= 10 THEN
    UPDATE public.aviso_solicitud AS s SET estado = 'muchos' WHERE s.id = p_solicitud;
    RETURN false;
  END IF;

  v_real := p_numero_huella IS NOT NULL
    AND (SELECT count(*) FROM public.aviso_solicitud AS s WHERE s.cliente_id = v_cliente
          AND s.emitida_en > v_ahora - interval '24 hours') < 20
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.numero_huella = p_numero_huella AND t.clase = 'codigo'
          AND t.en > v_ahora - interval '24 hours') < 5
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.numero_huella = p_numero_huella AND t.clase = 'fallo'
          AND t.en > v_ahora - interval '24 hours') < 15
    AND (SELECT count(*) FROM public.aviso_tope AS t WHERE t.clase = 'codigo'
          AND t.en > v_ahora - interval '24 hours') < 100;

  -- La huella guardada suma la del número, que la web no conoce. La del señuelo es al azar.
  UPDATE public.aviso_solicitud AS s SET estado = 'enviada', numero_huella = p_numero_huella, ultimos = p_ultimos,
    codigo_huella = CASE WHEN v_real THEN pg_catalog.sha256(p_codigo_huella || p_numero_huella)
      ELSE pg_catalog.sha256(pg_catalog.convert_to(
        pg_catalog.gen_random_uuid()::text || pg_catalog.gen_random_uuid()::text, 'UTF8')) END,
    emitida_en = v_ahora, vence_en = v_ahora + interval '10 minutes'
  WHERE s.id = p_solicitud;
  IF v_real THEN
    INSERT INTO public.aviso_tope (numero_huella, clase) VALUES (p_numero_huella, 'codigo');
  END IF;
  RETURN v_real;
END
$$;

-- Evalúa lo escrito en el cliente activo, en orden. Vale la hora en que se escribió, no la de ahora.
CREATE OR REPLACE FUNCTION vs010_aviso_evaluar() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  SET lock_timeout = '3s'
  AS $$
DECLARE
  -- La pasada tiene plazo y retiene el candado. Lo saltado no cuenta.
  c_lote constant integer := 200;
  v_cliente constant uuid := public.vs010_cliente_actual();
  v_i record;
  v_s public.aviso_solicitud%ROWTYPE;
  v_vieja public.aviso_destino%ROWTYPE;
  v_hay_vieja boolean;
  v_despedidas uuid[];
  v_saltadas uuid[] := '{}';
  v_ahora timestamptz;
  v_fallos bigint;
  v_del_numero bigint;
  v_accion text;
  v_n integer := 0;
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM public.vs010_aviso_candado();
  PERFORM 1 FROM public.cliente AS c WHERE c.id = v_cliente AND c.estado = 'activo' FOR SHARE SKIP LOCKED;
  IF NOT FOUND THEN RETURN 0; END IF;
  FOR v_i IN SELECT i.id, i.solicitud_id, i.usuario_id, i.codigo_huella, i.escrito_en FROM public.aviso_intento AS i
             WHERE i.cliente_id = v_cliente AND i.evaluado_en IS NULL ORDER BY i.escrito_en, i.id LOOP
    EXIT WHEN v_n >= c_lote;
    -- Saltado uno, los demás de esa persona esperan: si no, se evaluarían en desorden.
    CONTINUE WHEN v_i.usuario_id = ANY (v_saltadas);
    -- Todo lo que va a tocar se pide antes de escribir. La persona cuenta como saltada hasta tenerlo entero.
    v_saltadas := v_saltadas || v_i.usuario_id;
    PERFORM 1 FROM public.usuario AS u WHERE u.id = v_i.usuario_id AND u.estado = 'activo' FOR SHARE SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    SELECT * INTO v_s FROM public.aviso_solicitud AS s WHERE s.id = v_i.solicitud_id FOR NO KEY UPDATE SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    PERFORM 1 FROM public.aviso_intento AS i WHERE i.id = v_i.id AND i.evaluado_en IS NULL FOR UPDATE SKIP LOCKED;
    CONTINUE WHEN NOT FOUND;
    -- «No existe» y «está tomado» no son lo mismo: se toma lo libre y después se mira si quedó algo.
    SELECT * INTO v_vieja FROM public.aviso_destino AS d
    WHERE d.cliente_id = v_cliente AND d.usuario_id = v_i.usuario_id FOR UPDATE SKIP LOCKED;
    v_hay_vieja := FOUND;
    CONTINUE WHEN NOT v_hay_vieja AND EXISTS (SELECT 1 FROM public.aviso_destino AS d
      WHERE d.cliente_id = v_cliente AND d.usuario_id = v_i.usuario_id);
    v_despedidas := ARRAY(SELECT d.id FROM public.aviso_despedida AS d
      WHERE d.numero_huella = v_s.numero_huella FOR UPDATE SKIP LOCKED);
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.aviso_despedida AS d
      WHERE d.numero_huella = v_s.numero_huella AND d.id <> ALL (v_despedidas));
    v_saltadas := pg_catalog.array_remove(v_saltadas, v_i.usuario_id);

    v_ahora := pg_catalog.clock_timestamp();
    UPDATE public.aviso_intento AS i SET evaluado_en = v_ahora WHERE i.id = v_i.id;
    v_n := v_n + 1;
    CONTINUE WHEN v_s.estado <> 'enviada';
    CONTINUE WHEN v_i.escrito_en < v_s.emitida_en OR v_i.escrito_en > v_s.vence_en;

    SELECT coalesce(sum(5 - s.restantes), 0) INTO v_fallos FROM public.aviso_solicitud AS s
    WHERE s.usuario_id = v_i.usuario_id AND s.emitida_en > v_ahora - interval '1 hour';
    SELECT count(*) INTO v_del_numero FROM public.aviso_tope AS t WHERE t.numero_huella = v_s.numero_huella
      AND t.clase = 'fallo' AND t.en > v_ahora - interval '24 hours';

    IF v_fallos >= 10 THEN
      UPDATE public.aviso_solicitud AS s SET estado = 'muchos', codigo_huella = NULL WHERE s.id = v_s.id;
    ELSIF v_del_numero < 15
        AND pg_catalog.sha256(v_i.codigo_huella || v_s.numero_huella) = v_s.codigo_huella THEN
      -- Otro número que el vigente: el anterior queda para un último mensaje.
      v_accion := CASE WHEN NOT v_hay_vieja THEN 'AVISOS_ENCENDIDOS'
        WHEN v_vieja.numero_huella <> v_s.numero_huella THEN 'AVISO_NUMERO_CAMBIADO' ELSE 'AVISO_CONFIRMADO' END;
      IF v_hay_vieja AND v_vieja.numero_huella <> v_s.numero_huella THEN
        INSERT INTO public.aviso_despedida (cliente_id, usuario_id, numero_sobre, llave_version, numero_huella,
          creada_en, vence_en)
        VALUES (v_cliente, v_i.usuario_id, v_vieja.numero_sobre, v_vieja.llave_version, v_vieja.numero_huella,
          v_ahora, v_ahora + interval '24 hours');
      END IF;
      -- Volvió a confirmarse: ya no hay de qué despedirse. Solo las ya tomadas.
      DELETE FROM public.aviso_despedida AS d WHERE d.id = ANY (v_despedidas);
      INSERT INTO public.aviso_destino AS d (cliente_id, usuario_id, numero_sobre, llave_version, ultimos,
        numero_huella, aceptacion_id, confirmado_en)
      VALUES (v_cliente, v_i.usuario_id, v_s.numero_sobre, v_s.llave_version, v_s.ultimos, v_s.numero_huella,
        v_s.aceptacion_id, v_ahora)
      ON CONFLICT (cliente_id, usuario_id) DO UPDATE SET numero_sobre = excluded.numero_sobre,
        llave_version = excluded.llave_version, ultimos = excluded.ultimos, numero_huella = excluded.numero_huella,
        aceptacion_id = excluded.aceptacion_id, confirmado_en = excluded.confirmado_en;
      UPDATE public.aviso_solicitud AS s SET estado = 'confirmada', codigo_huella = NULL WHERE s.id = v_s.id;
      INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (v_i.usuario_id, v_accion);
      INSERT INTO public.auditoria (cliente_id, actor_id, accion)
      VALUES (v_cliente, v_i.usuario_id, 'AVISO_CONFIRMADO');
    ELSE
      -- Con el número sobre su tope se cuenta como cualquier fallo: así no delata dónde se juntaron los otros.
      UPDATE public.aviso_solicitud AS s SET restantes = s.restantes - 1,
        estado = CASE WHEN s.restantes = 1 THEN 'agotada' WHEN v_fallos >= 9 THEN 'muchos' ELSE s.estado END,
        codigo_huella = CASE WHEN s.restantes = 1 OR v_fallos >= 9 THEN NULL ELSE s.codigo_huella END
      WHERE s.id = v_s.id;
      IF v_s.numero_huella IS NOT NULL THEN
        INSERT INTO public.aviso_tope (numero_huella, clase) VALUES (v_s.numero_huella, 'fallo');
      END IF;
    END IF;
  END LOOP;
  -- El margen deja llegar lo escrito a tiempo que aún no confirmaba su transacción.
  -- La que aún tiene algo escrito a tiempo sin revisar no vence.
  UPDATE public.aviso_solicitud AS s SET estado = 'vencida', codigo_huella = NULL
  WHERE s.id IN (SELECT v.id FROM public.aviso_solicitud AS v
    WHERE v.cliente_id = v_cliente AND v.estado = 'enviada'
      AND v.vence_en < pg_catalog.clock_timestamp() - interval '30 seconds'
      AND NOT EXISTS (SELECT 1 FROM public.aviso_intento AS i
        WHERE i.solicitud_id = v.id AND i.evaluado_en IS NULL AND i.escrito_en <= v.vence_en)
    FOR NO KEY UPDATE SKIP LOCKED);
  RETURN v_n;
END
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- La despedida que no abre deja de ir primero.
ALTER TABLE aviso_despedida ADD COLUMN no_abre_en timestamptz;

CREATE FUNCTION vs010_aviso_despedida_no_abre(p_id uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  UPDATE public.aviso_despedida AS d SET no_abre_en = pg_catalog.clock_timestamp()
  WHERE d.id IN (SELECT o.id FROM public.aviso_despedida AS o
    WHERE o.id = p_id AND o.cliente_id = v_cliente FOR NO KEY UPDATE SKIP LOCKED);
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_despedida_no_abre(uuid) FROM PUBLIC;

-- Una por número, sea de quien sea: primero las sanas; entre marcadas, la que falló hace más.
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

-- ---------------------------------------------------------------------------------------------------------------------
-- El horario: al menos 4 horas, y cada cambio queda en la auditoría del cliente.

-- Una franja más corta ya guardada pasa a «a cualquier hora»: avisa de más y no de menos.
UPDATE aviso_destino SET horario_desde = NULL, horario_hasta = NULL
WHERE horario_hasta - horario_desde < interval '4 hours';
ALTER TABLE aviso_destino ADD CONSTRAINT aviso_destino_horario_minimo
  CHECK (horario_hasta - horario_desde >= interval '4 hours');

-- La lista vigente (0054) y una más. La escribe la base; las políticas de la web y del agente no la admiten.
ALTER TABLE auditoria DROP CONSTRAINT auditoria_accion_valida;
ALTER TABLE auditoria ADD CONSTRAINT auditoria_accion_valida
  CHECK (accion IN ('ENTRADA_ADMIN', 'ALTA_CLIENTE', 'ALTA_USUARIO', 'ALTA_ADMIN', 'BAJA_CLIENTE',
                    'CAMBIO_PARAMETRO', 'LECTURA_EJECUTADA', 'X_CONECTADA', 'X_RETIRO_PEDIDO', 'X_CERRADA',
                    'X_REVISAR_EN_X', 'X_PERMISO_SOBRANTE', 'X_DUENA_MARCADA', 'X_CUENTA_CAMBIADA',
                    'X_LEIDO_BORRADO', 'AVISOS_APAGADOS', 'AVISO_CONFIRMADO', 'AVISO_HORARIO_CAMBIADO'));

-- La web no puede omitirlo ni escribirlo sin un cambio. Una comprometida puede cambiar el de otra persona a su nombre.
CREATE FUNCTION vs010_aviso_horario_audita() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  INSERT INTO public.auditoria (cliente_id, actor_id, accion)
  VALUES (NEW.cliente_id, NEW.usuario_id, 'AVISO_HORARIO_CAMBIADO');
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_aviso_horario_audita() FROM PUBLIC;
CREATE TRIGGER aviso_destino_horario AFTER UPDATE OF horario_desde, horario_hasta ON aviso_destino
  FOR EACH ROW WHEN (OLD.horario_desde IS DISTINCT FROM NEW.horario_desde
                     OR OLD.horario_hasta IS DISTINCT FROM NEW.horario_hasta)
  EXECUTE FUNCTION vs010_aviso_horario_audita();
