-- 010 · funciones del acceso con llave: el único camino a sus tablas. La aplica vs010_migrador; todas corren como él
-- (DEFINER) y quién ejecuta cada una lo dice privilegios.sql. Reciben huellas, nunca el enlace, el reto ni el token.
--
-- Un rechazo es SIEMPRE una excepción V1001 con el mismo mensaje, nunca NULL ni falso: así se deshace todo lo que la
-- función ya había hecho y quien llama no distingue por qué.
--
-- Orden de candados: el usuario primero (FOR SHARE al entrar; FOR NO KEY UPDATE al crear un enlace o revocar), luego
-- enlace o llave, reto y sesión.

-- Interna. Un reto se gasta una sola vez, sin vencer y sin más de 10 minutos por delante (así la purga puede olvidarlo).
CREATE FUNCTION vs010_reto_gastar(p_reto bytea, p_proposito text, p_vence timestamptz) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF p_vence IS NULL
     OR p_vence <= pg_catalog.clock_timestamp()
     OR p_vence > pg_catalog.clock_timestamp() + interval '10 minutes' THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  INSERT INTO public.reto_gastado (huella, proposito, vence_en) VALUES (p_reto, p_proposito, p_vence)
  ON CONFLICT (huella) DO NOTHING;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
END
$$;
REVOKE ALL ON FUNCTION vs010_reto_gastar(bytea, text, timestamptz) FROM PUBLIC;

-- La de antes abría con solo el id del usuario. Se retira; la nueva es interna y exige una llave suya.
DROP FUNCTION vs010_sesion_abrir(uuid, bytea, integer, integer);

CREATE FUNCTION vs010_sesion_abrir(p_usuario uuid, p_llave uuid, p_huella bytea, p_vida_min integer,
                                   p_inactividad_min integer)
  RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_ahora timestamptz;
  v_sesion uuid;
  v_vence timestamptz;
BEGIN
  PERFORM 1 FROM public.usuario AS u WHERE u.id = p_usuario AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  PERFORM 1 FROM public.llave_acceso AS l WHERE l.id = p_llave AND l.usuario_id = p_usuario;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  v_ahora := pg_catalog.clock_timestamp();
  INSERT INTO public.sesion (usuario_id, llave_id, huella, creada_en, ultimo_uso, vence_en, inactividad_min)
  VALUES (p_usuario, p_llave, p_huella, v_ahora, v_ahora, v_ahora + pg_catalog.make_interval(mins => p_vida_min),
          p_inactividad_min)
  RETURNING id, vence_en INTO v_sesion, v_vence;
  INSERT INTO public.auditoria_cuenta (usuario_id, sesion_id, llave_id, accion)
  VALUES (p_usuario, v_sesion, p_llave, 'SESION_ABIERTA');
  RETURN v_vence;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_abrir(uuid, uuid, bytea, integer, integer) FROM PUBLIC;

-- Una fila si el enlace sirve; ninguna en cualquier otro caso. No escribe: mirar no gasta.
CREATE FUNCTION vs010_enlace_mirar(p_enlace bytea, p_rp_id text)
  RETURNS TABLE (identificador bytea, excluidas bytea[])
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT (SELECT l.identificador FROM public.llave_acceso AS l
            WHERE l.usuario_id = e.usuario_id
            ORDER BY l.creada_en DESC, l.id LIMIT 1),
           ARRAY(SELECT l.credencial FROM public.llave_acceso AS l
                 WHERE l.usuario_id = e.usuario_id AND l.rp_id = p_rp_id AND l.revocada_en IS NULL
                 ORDER BY l.creada_en, l.id)
    FROM public.enlace_acceso AS e
    WHERE e.huella = p_enlace
      AND e.cerrado_en IS NULL
      AND e.vence_en > pg_catalog.clock_timestamp()
      AND EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = e.usuario_id AND u.estado = 'activo')
  $$;
REVOKE ALL ON FUNCTION vs010_enlace_mirar(bytea, text) FROM PUBLIC;

CREATE FUNCTION vs010_registro_completar(
  p_enlace bytea, p_reto bytea, p_reto_vence timestamptz, p_credencial bytea, p_clave_publica bytea,
  p_algoritmo integer, p_contador bigint, p_identificador bytea, p_rp_id text, p_equipo text, p_sincronizable boolean,
  p_sesion bytea, p_vida_min integer, p_inactividad_min integer)
  RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_usuario uuid;
  v_enlace uuid;
  v_llave uuid;
  v_vence timestamptz;
BEGIN
  -- El dueño de un enlace no cambia: se puede leer antes de bloquearlo.
  SELECT e.usuario_id INTO v_usuario FROM public.enlace_acceso AS e WHERE e.huella = p_enlace;
  PERFORM 1 FROM public.usuario AS u WHERE u.id = v_usuario AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  -- Condicionado: de dos registros a la vez, el segundo espera, ve el cierre y no toca nada.
  UPDATE public.enlace_acceso AS e SET cerrado_en = pg_catalog.clock_timestamp(), cierre = 'usado'
  WHERE e.huella = p_enlace AND e.cerrado_en IS NULL AND e.vence_en > pg_catalog.clock_timestamp()
  RETURNING e.id INTO v_enlace;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  -- Un identificador es de una sola persona, y cada persona tiene uno.
  IF EXISTS (SELECT 1 FROM public.llave_acceso AS l
             WHERE l.identificador = p_identificador AND l.usuario_id <> v_usuario)
     OR EXISTS (SELECT 1 FROM public.llave_acceso AS l
                WHERE l.usuario_id = v_usuario AND l.identificador <> p_identificador) THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  PERFORM public.vs010_reto_gastar(p_reto, 'registro', p_reto_vence);
  INSERT INTO public.llave_acceso (usuario_id, credencial, clave_publica, algoritmo, contador, identificador, rp_id,
                                   equipo, sincronizable)
  VALUES (v_usuario, p_credencial, p_clave_publica, p_algoritmo, p_contador, p_identificador, p_rp_id, p_equipo,
          p_sincronizable)
  ON CONFLICT (credencial) DO NOTHING
  RETURNING id INTO v_llave;
  IF v_llave IS NULL THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  v_vence := public.vs010_sesion_abrir(v_usuario, v_llave, p_sesion, p_vida_min, p_inactividad_min);
  INSERT INTO public.auditoria_cuenta (usuario_id, llave_id, enlace_id, accion)
  VALUES (v_usuario, v_llave, v_enlace, 'LLAVE_REGISTRADA');
  RETURN v_vence;
END
$$;
REVOKE ALL ON FUNCTION vs010_registro_completar(bytea, bytea, timestamptz, bytea, bytea, integer, bigint, bytea, text,
  text, boolean, bytea, integer, integer) FROM PUBLIC;

-- Solo una llave viva, del dominio pedido y de un usuario activo.
CREATE FUNCTION vs010_llave_leer(p_credencial bytea, p_rp_id text)
  RETURNS TABLE (clave_publica bytea, contador bigint, identificador bytea)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT l.clave_publica, l.contador, l.identificador
    FROM public.llave_acceso AS l
    WHERE l.credencial = p_credencial
      AND l.rp_id = p_rp_id
      AND l.revocada_en IS NULL
      AND EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = l.usuario_id AND u.estado = 'activo')
  $$;
REVOKE ALL ON FUNCTION vs010_llave_leer(bytea, text) FROM PUBLIC;

CREATE FUNCTION vs010_entrada_completar(
  p_credencial bytea, p_rp_id text, p_reto bytea, p_reto_vence timestamptz, p_contador bigint, p_sesion bytea,
  p_vida_min integer, p_inactividad_min integer)
  RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_usuario uuid;
  v_llave uuid;
BEGIN
  SELECT l.usuario_id INTO v_usuario FROM public.llave_acceso AS l WHERE l.credencial = p_credencial;
  -- Antes de tocar la llave: revocar bloquea en este orden, y al revés habría interbloqueo.
  PERFORM 1 FROM public.usuario AS u WHERE u.id = v_usuario AND u.estado = 'activo' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  -- El contador avanza, o el equipo no lo lleva (0 y 0). Con dos entradas a la vez, la segunda lo vuelve a mirar.
  UPDATE public.llave_acceso AS l SET contador = p_contador, ultimo_uso = pg_catalog.clock_timestamp()
  WHERE l.credencial = p_credencial
    AND l.rp_id = p_rp_id
    AND l.revocada_en IS NULL
    AND (p_contador > l.contador OR (p_contador = 0 AND l.contador = 0))
  RETURNING l.id INTO v_llave;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  PERFORM public.vs010_reto_gastar(p_reto, 'entrada', p_reto_vence);
  RETURN public.vs010_sesion_abrir(v_usuario, v_llave, p_sesion, p_vida_min, p_inactividad_min);
END
$$;
REVOKE ALL ON FUNCTION vs010_entrada_completar(bytea, text, bytea, timestamptz, bigint, bytea, integer, integer)
  FROM PUBLIC;

-- Suma solo si la llave o el enlace existe: lo inventado no escribe filas.
CREATE FUNCTION vs010_intento_anotar(p_operacion text, p_motivo text, p_credencial bytea, p_enlace bytea)
  RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_llave uuid;
  v_enlace uuid;
BEGIN
  IF pg_catalog.num_nonnulls(p_credencial, p_enlace) <> 1 THEN
    RETURN false;
  END IF;
  SELECT l.id INTO v_llave FROM public.llave_acceso AS l WHERE l.credencial = p_credencial;
  SELECT e.id INTO v_enlace FROM public.enlace_acceso AS e WHERE e.huella = p_enlace;
  IF v_llave IS NULL AND v_enlace IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.intento_acceso AS i (hora, operacion, motivo, llave_id, enlace_id, cantidad)
  VALUES (pg_catalog.date_trunc('hour', pg_catalog.clock_timestamp()), p_operacion, p_motivo, v_llave, v_enlace, 1)
  ON CONFLICT (hora, operacion, motivo, llave_id, enlace_id) DO UPDATE SET cantidad = i.cantidad + 1;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION vs010_intento_anotar(text, text, bytea, bytea) FROM PUBLIC;

CREATE FUNCTION vs010_enlace_crear(p_usuario uuid, p_huella bytea, p_actor uuid) RETURNS timestamptz
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_ahora timestamptz;
  v_enlace uuid;
  v_vence timestamptz;
BEGIN
  PERFORM 1 FROM public.usuario AS u WHERE u.id = p_usuario AND u.estado = 'activo' FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  v_ahora := pg_catalog.clock_timestamp();
  UPDATE public.enlace_acceso AS e SET cerrado_en = v_ahora, cierre = 'reemplazado'
  WHERE e.usuario_id = p_usuario AND e.cerrado_en IS NULL;
  INSERT INTO public.enlace_acceso (usuario_id, huella, creado_en, vence_en)
  VALUES (p_usuario, p_huella, v_ahora, v_ahora + interval '30 minutes')
  RETURNING id, vence_en INTO v_enlace, v_vence;
  INSERT INTO public.auditoria_cuenta (usuario_id, actor_id, enlace_id, accion)
  VALUES (p_usuario, p_actor, v_enlace, 'ENLACE_CREADO');
  RETURN v_vence;
END
$$;
REVOKE ALL ON FUNCTION vs010_enlace_crear(uuid, bytea, uuid) FROM PUBLIC;

-- Sin p_llave, todas. Los enlaces vivos se cierran siempre: con uno se registraría otra llave. Solo en READ COMMITTED:
-- en otro nivel podría no ver una sesión recién abierta.
CREATE FUNCTION vs010_llaves_revocar(p_usuario uuid, p_llave uuid, p_actor uuid)
  RETURNS TABLE (llaves integer, enlaces integer, sesiones integer)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'revocar llaves solo se hace en READ COMMITTED: en otro nivel podría no ver una sesión recién abierta'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  PERFORM 1 FROM public.usuario AS u WHERE u.id = p_usuario FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  IF p_llave IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.llave_acceso AS l WHERE l.id = p_llave AND l.usuario_id = p_usuario) THEN
    RAISE EXCEPTION 'acceso rechazado' USING ERRCODE = 'V1001';
  END IF;
  UPDATE public.llave_acceso AS l SET revocada_en = pg_catalog.clock_timestamp()
  WHERE l.usuario_id = p_usuario AND l.revocada_en IS NULL AND (p_llave IS NULL OR l.id = p_llave);
  GET DIAGNOSTICS llaves = ROW_COUNT;
  UPDATE public.enlace_acceso AS e SET cerrado_en = pg_catalog.clock_timestamp(), cierre = 'revocado'
  WHERE e.usuario_id = p_usuario AND e.cerrado_en IS NULL AND e.vence_en > pg_catalog.clock_timestamp();
  GET DIAGNOSTICS enlaces = ROW_COUNT;
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp()
  WHERE s.usuario_id = p_usuario AND s.cerrada_en IS NULL AND s.vence_en > pg_catalog.clock_timestamp()
    AND (p_llave IS NULL OR s.llave_id = p_llave);
  GET DIAGNOSTICS sesiones = ROW_COUNT;
  IF llaves > 0 OR enlaces > 0 THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, actor_id, llave_id, accion)
    VALUES (p_usuario, p_actor, p_llave, 'LLAVES_REVOCADAS');
  END IF;
  IF sesiones > 0 THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, actor_id, llave_id, accion)
    VALUES (p_usuario, p_actor, p_llave, 'SESIONES_CERRADAS_POR_REVOCACION');
  END IF;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION vs010_llaves_revocar(uuid, uuid, uuid) FROM PUBLIC;

-- Los clientes que la persona de esa sesión puede elegir: sale de la huella, nunca de un id que diga quien llama.
CREATE FUNCTION vs010_sesion_clientes(p_huella bytea)
  RETURNS TABLE (cliente uuid, nombre_cliente text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
BEGIN
  SELECT * INTO viva FROM public.vs010_sesion_tomar(p_huella);
  IF NOT FOUND OR viva.inactiva THEN
    RETURN;
  END IF;
  RETURN QUERY
    SELECT c.id, c.nombre FROM public.cliente AS c
    WHERE public.vs010_cliente_admitido(viva.de_usuario, c.id)
    ORDER BY c.nombre, c.id;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_clientes(bytea) FROM PUBLIC;

-- Validar, ahora solo en READ COMMITTED, y sin renovar una sesión que cumplió su inactividad mientras esperaba: primero
-- bloquea la fila (si toca renovar) y DESPUÉS la evalúa, en una sentencia nueva con la hora de ese momento.
CREATE OR REPLACE FUNCTION vs010_sesion_validar(p_huella bytea)
  RETURNS TABLE (motivo text, usuario uuid, cliente uuid, vence timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'una sesión solo se valida en READ COMMITTED: en otro nivel podría darse por viva una ya cerrada'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  -- Como mucho una escritura por minuto. Con un tope de un minuto, a la mitad: si no, moriría una sesión en uso.
  PERFORM 1 FROM public.sesion AS s
  WHERE s.huella = p_huella
    AND s.cerrada_en IS NULL
    AND s.ultimo_uso <= pg_catalog.clock_timestamp()
        - LEAST(interval '1 minute', pg_catalog.make_interval(mins => s.inactividad_min) / 2)
  FOR NO KEY UPDATE;
  IF FOUND THEN
    UPDATE public.sesion AS s SET ultimo_uso = pg_catalog.clock_timestamp()
    WHERE s.huella = p_huella
      AND EXISTS (SELECT 1 FROM public.vs010_sesion_viva(p_huella) AS v WHERE NOT v.inactiva);
  END IF;

  SELECT * INTO viva FROM public.vs010_sesion_viva(p_huella);
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF viva.inactiva THEN
    motivo := 'inactividad';
    RETURN NEXT;
    RETURN;
  END IF;
  usuario := viva.de_usuario;
  vence := viva.vence_el;
  IF public.vs010_cliente_admitido(viva.de_usuario, viva.en_cliente) THEN
    cliente := viva.en_cliente;
  END IF;
  RETURN NEXT;
END
$$;
