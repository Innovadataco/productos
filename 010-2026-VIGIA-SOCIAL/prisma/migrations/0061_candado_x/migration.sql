-- El candado de la conexión con X, para la web y el agente. scripts/preparar-base.mjs le quita a la web las funciones
-- de PostgreSQL que toman candados por nombre: con una retendría el de cualquier cliente. Esta no recibe cliente.

-- A la web no se le cree cuál es: sale de su sesión. Al agente sí, y también con el cliente ya inactivo: guardar tiene
-- que poder decir «turno_perdido» para que se retire el permiso nuevo. Sin cliente es un error: un candado sobre nulo no
-- toma nada y no avisa.
CREATE FUNCTION vs010_x_candado() RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente uuid;
BEGIN
  IF session_user = 'vs010_agente' THEN
    v_cliente := NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid;
  ELSE
    v_cliente := public.vs010_cliente_actual();
  END IF;
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'vs010: falta el cliente para el candado de la conexión con X';
  END IF;
  -- El mismo que toman la baja (vs010_x_baja) y los comandos.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:conexion-x:' || v_cliente::text, 0));
END
$$;
REVOKE ALL ON FUNCTION vs010_x_candado() FROM PUBLIC;

-- Gastar los intentos de conectar. Con `DELETE` sobre la tabla, PostgreSQL deja bloquearla entera (`LOCK TABLE`) sin
-- mirar la seguridad por fila, y eso frena la baja de cualquier cliente: la web ya no lo tiene y los gasta solo con estas
-- dos, que alcanzan los de la persona y el cliente de su sesión. Sin sesión esos dos son nulos y no borran nada.
-- La política `x_intento_web_borra` se queda: sin permiso no hace nada, y volver al código anterior la necesita.
CREATE FUNCTION vs010_x_olvidar_intento() RETURNS void
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    DELETE FROM public.x_intento AS i
    WHERE i.cliente_id = (SELECT public.vs010_cliente_actual()) AND i.usuario_id = (SELECT public.vs010_usuario_actual());
  $$;
REVOKE ALL ON FUNCTION vs010_x_olvidar_intento() FROM PUBLIC;

-- Un solo uso: lo borra y devuelve lo que guardaba. La hora la pone la web, como en el resto de la conexión.
CREATE FUNCTION vs010_x_tomar_intento(p_state bytea, p_sesion bytea, p_ahora timestamptz)
  RETURNS TABLE (id uuid, verificador_sobre jsonb, llave_version integer)
  LANGUAGE sql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    DELETE FROM public.x_intento AS i
    WHERE i.cliente_id = (SELECT public.vs010_cliente_actual()) AND i.usuario_id = (SELECT public.vs010_usuario_actual())
      AND i.state_huella = p_state AND i.sesion_huella = p_sesion AND i.vence_en > p_ahora
    RETURNING i.id, i.verificador_sobre, i.llave_version;
  $$;
REVOKE ALL ON FUNCTION vs010_x_tomar_intento(bytea, bytea, timestamptz) FROM PUBLIC;
