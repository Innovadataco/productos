-- 010 · borrar lo leído borra también lo analizado: todo lo de un cliente, o una publicación. La aplica vs010_migrador.
-- Reemplaza dos cuerpos de la 0045; `CREATE OR REPLACE` conserva dueño y permisos.

-- El análisis va antes que las publicaciones: su bloqueo queda tomado hasta el final. Quien estaba encolando termina
-- primero y sus filas se van aquí; quien llegue después ya no encuentra publicaciones. Se pide `vs010:lectura` y luego
-- `vs010:analisis`, nunca al revés.
CREATE OR REPLACE FUNCTION vs010_borrar_lo_leido(p_cliente uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:lectura:' || p_cliente::text, 0));
  PERFORM 1 FROM public.lectura_cliente AS l WHERE l.cliente_id = p_cliente FOR UPDATE;
  PERFORM public.vs010_analisis_borrar(p_cliente);
  -- Sus cifras y sus ids de terceros caen en cascada.
  DELETE FROM public.publicacion AS p WHERE p.cliente_id = p_cliente;
  DELETE FROM public.cuenta_seguidores AS s WHERE s.cliente_id = p_cliente;
  DELETE FROM public.lectura_fuente AS f WHERE f.cliente_id = p_cliente;
  UPDATE public.lectura_cliente AS l SET turno_id = NULL, turno_vence_en = NULL, relectura_hora_hasta = NULL,
    relectura_hora_no_antes_de = NULL, hora_acierto_en = NULL, hora_sin_acierto_desde = NULL, dia_acierto_en = NULL,
    dia_sin_acierto_desde = NULL, seguidores_acierto_en = NULL, seguidores_sin_acierto_desde = NULL
  WHERE l.cliente_id = p_cliente;
END
$$;

-- Olvidar una publicación se lleva su análisis en la misma transacción: si venciera antes de la pasada del agente,
-- quedaría contada en los totales. Se pide `vs010:lectura` y luego `vs010:analisis`, y el análisis se borra antes que
-- la publicación, que es por donde se le encuentra.
CREATE OR REPLACE FUNCTION vs010_olvidar_publicacion(p_x_id text, p_huella bytea, p_motivo text) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_cliente constant uuid := public.vs010_cliente_actual();
BEGIN
  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_motivo IS NULL OR p_motivo NOT IN ('eliminada_en_x', 'solicitud') THEN
    RAISE EXCEPTION 'el motivo del borrado no es válido' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:lectura:' || v_cliente::text, 0));
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:analisis:' || v_cliente::text, 0));
  -- Pudo estar esperando a la baja: se vuelve a mirar, o dejaría la huella de un cliente que ya no está.
  IF public.vs010_cliente_actual() IS DISTINCT FROM v_cliente THEN
    RAISE EXCEPTION 'no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.publicacion_huella AS h (cliente_id, huella, motivo, vence_en)
  VALUES (v_cliente, p_huella, p_motivo, pg_catalog.clock_timestamp() + interval '8 days')
  ON CONFLICT (cliente_id, huella) DO UPDATE SET motivo = excluded.motivo,
    vence_en = GREATEST(h.vence_en, excluded.vence_en);
  DELETE FROM public.analisis_mencion AS a USING public.publicacion AS p
  WHERE a.cliente_id = v_cliente AND p.cliente_id = v_cliente AND a.publicacion_id = p.id AND p.x_id = p_x_id;
  DELETE FROM public.publicacion AS p WHERE p.cliente_id = v_cliente AND p.x_id = p_x_id;
END
$$;
