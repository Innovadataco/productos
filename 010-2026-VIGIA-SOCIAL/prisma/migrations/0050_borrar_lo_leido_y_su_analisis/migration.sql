-- 010 · borrar todo lo leído de un cliente borra también lo analizado. La aplica vs010_migrador.
-- Reemplaza el cuerpo de la 0045; conserva dueño y permisos. Solo cambia la llamada a `vs010_analisis_borrar`.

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
