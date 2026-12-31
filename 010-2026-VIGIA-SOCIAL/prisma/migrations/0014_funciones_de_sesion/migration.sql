-- 010 · funciones de sesión: el único camino a `sesion`. La aplica vs010_migrador; todas corren como él (DEFINER) y
-- quién ejecuta cada una lo dice privilegios.sql. Reciben huellas, nunca el token.

-- El único usuario que puede quedar con un cliente activo: miembro suyo o administrador de IDC, y el cliente activo.
CREATE FUNCTION vs010_cliente_admitido(p_usuario uuid, p_cliente uuid) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.cliente AS c
      WHERE c.id = p_cliente
        AND c.estado = 'activo'
        AND (EXISTS (SELECT 1 FROM public.usuario_cliente AS r WHERE r.cliente_id = c.id AND r.usuario_id = p_usuario)
             OR EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = p_usuario)))
  $$;
REVOKE ALL ON FUNCTION vs010_cliente_admitido(uuid, uuid) FROM PUBLIC;

-- FOR SHARE choca con el UPDATE de la baja: o abrir espera y ve al usuario de baja, o la baja espera y la cierra. La
-- llave foránea sola (FOR KEY SHARE) no la frena.
CREATE FUNCTION vs010_sesion_abrir(p_usuario uuid, p_huella bytea, p_vida_min integer, p_inactividad_min integer)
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
  -- El mismo mensaje para quien no existe y para quien está de baja.
  IF NOT FOUND THEN
    RAISE EXCEPTION 'no se puede abrir una sesión para ese usuario' USING ERRCODE = 'insufficient_privilege';
  END IF;
  v_ahora := pg_catalog.clock_timestamp();
  INSERT INTO public.sesion (usuario_id, huella, creada_en, ultimo_uso, vence_en, inactividad_min)
  VALUES (p_usuario, p_huella, v_ahora, v_ahora, v_ahora + pg_catalog.make_interval(mins => p_vida_min), p_inactividad_min)
  RETURNING id, vence_en INTO v_sesion, v_vence;
  INSERT INTO public.auditoria_cuenta (usuario_id, sesion_id, accion) VALUES (p_usuario, v_sesion, 'SESION_ABIERTA');
  RETURN v_vence;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_abrir(uuid, bytea, integer, integer) FROM PUBLIC;

-- Interna: nadie la ejecuta. Es la única definición de sesión viva. Devuelve 0 filas si no existe, está cerrada o
-- vencida, o su usuario no está activo; `inactiva` dice si, además de eso, pasó su plazo sin uso. No toma candado.
CREATE FUNCTION vs010_sesion_viva(p_huella bytea)
  RETURNS TABLE (sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamptz, inactiva boolean)
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT s.id, s.usuario_id, s.cliente_activo, s.vence_en,
           s.ultimo_uso + pg_catalog.make_interval(mins => s.inactividad_min) <= pg_catalog.clock_timestamp()
    FROM public.sesion AS s
    WHERE s.huella = p_huella
      AND s.cerrada_en IS NULL
      AND s.vence_en > pg_catalog.clock_timestamp()
      AND EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = s.usuario_id AND u.estado = 'activo')
  $$;
REVOKE ALL ON FUNCTION vs010_sesion_viva(bytea) FROM PUBLIC;

-- Interna: la viva, para cambiarla. Primero bloquea la fila por su huella y DESPUÉS la evalúa, en una sentencia nueva:
-- así ve lo que confirmó la transacción a la que esperó (un cierre, una rotación o la baja de su usuario).
CREATE FUNCTION vs010_sesion_tomar(p_huella bytea)
  RETURNS TABLE (sesion uuid, de_usuario uuid, en_cliente uuid, vence_el timestamptz, inactiva boolean)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM 1 FROM public.sesion AS s WHERE s.huella = p_huella FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT * FROM public.vs010_sesion_viva(p_huella);
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_tomar(bytea) FROM PUBLIC;

-- Viva: una fila con `motivo` nulo. Solo falla la inactividad: una fila con el motivo y nada más, sin renovarla. Lo
-- demás: 0 filas, sin decir por qué. No bloquea la sesión: solo escribe cuando toca renovar el último uso.
CREATE FUNCTION vs010_sesion_validar(p_huella bytea)
  RETURNS TABLE (motivo text, usuario uuid, cliente uuid, vence timestamptz)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
BEGIN
  -- Como mucho una escritura por minuto. Con un tope de un minuto, a la mitad: si no, moriría una sesión en uso.
  -- Va antes de la lectura: si otra transacción está cambiando la fila, espera y la condición se vuelve a mirar sobre
  -- lo que quedó (una cerrada o con otra huella no se toca), y la lectura de abajo ya lo ve.
  UPDATE public.sesion AS s SET ultimo_uso = pg_catalog.clock_timestamp()
  WHERE s.huella = p_huella
    AND s.cerrada_en IS NULL
    AND s.ultimo_uso <= pg_catalog.clock_timestamp()
        - LEAST(interval '1 minute', pg_catalog.make_interval(mins => s.inactividad_min) / 2)
    AND EXISTS (SELECT 1 FROM public.vs010_sesion_viva(p_huella) AS v WHERE NOT v.inactiva);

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
REVOKE ALL ON FUNCTION vs010_sesion_validar(bytea) FROM PUBLIC;

CREATE FUNCTION vs010_sesion_cerrar(p_huella bytea) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
  v_filas bigint;
BEGIN
  SELECT * INTO viva FROM public.vs010_sesion_tomar(p_huella);
  IF NOT FOUND OR viva.inactiva THEN
    RETURN false;
  END IF;
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp() WHERE s.id = viva.sesion;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas <> 1 THEN
    RAISE EXCEPTION 'no cambió exactamente una sesión';
  END IF;
  INSERT INTO public.auditoria_cuenta (usuario_id, sesion_id, accion)
  VALUES (viva.de_usuario, viva.sesion, 'SESION_CERRADA');
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_cerrar(bytea) FROM PUBLIC;

-- Elegir o cambiar el cliente de una sesión. La huella cambia en la misma fila (el token anterior muere; el vencimiento
-- no se mueve) y, si quien entra es administrador de IDC, sea o no miembro, queda ENTRADA_ADMIN en la misma transacción:
-- si se deshace una cosa, se deshace la otra. Falso en cualquier otro caso, sin decir cuál.
CREATE FUNCTION vs010_sesion_fijar_cliente(p_huella bytea, p_huella_nueva bytea, p_cliente uuid) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
  v_filas bigint;
BEGIN
  SELECT * INTO viva FROM public.vs010_sesion_tomar(p_huella);
  IF NOT FOUND OR viva.inactiva THEN
    RETURN false;
  END IF;
  IF p_huella_nueva IS NULL OR p_huella_nueva = p_huella THEN
    RETURN false;
  END IF;
  -- FOR SHARE choca con el UPDATE de la baja del cliente: o la baja espera y queda después de la entrada, o esta espera
  -- y ve al cliente de baja. La llave foránea sola (FOR KEY SHARE) no la frena. Sin interbloqueo: la baja no toca `sesion`.
  PERFORM 1 FROM public.cliente AS c WHERE c.id = p_cliente FOR SHARE;
  IF NOT public.vs010_cliente_admitido(viva.de_usuario, p_cliente) THEN
    RETURN false;
  END IF;
  UPDATE public.sesion AS s SET huella = p_huella_nueva, cliente_activo = p_cliente WHERE s.id = viva.sesion;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas <> 1 THEN
    RAISE EXCEPTION 'no cambió exactamente una sesión';
  END IF;
  IF EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = viva.de_usuario) THEN
    INSERT INTO public.auditoria (cliente_id, actor_id, accion) VALUES (p_cliente, viva.de_usuario, 'ENTRADA_ADMIN');
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_fijar_cliente(bytea, bytea, uuid) FROM PUBLIC;

-- El camino anterior: fijar el cliente es ahora la única entrada, y la única que escribe ENTRADA_ADMIN.
DROP FUNCTION vs010_entrar_cliente(uuid, uuid);
