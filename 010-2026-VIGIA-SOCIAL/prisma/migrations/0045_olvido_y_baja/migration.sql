-- 010 · borrar por id, borrar todo lo leído y lo que la baja borra sola. La aplica vs010_migrador.
-- Las tres toman el mismo bloqueo del cliente que guardar una página: ninguna queda a medias con una lectura en curso.

CREATE POLICY publicacion_migrador_lee ON publicacion FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY publicacion_migrador_borra ON publicacion FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY publicacion_tercero_migrador_lee ON publicacion_tercero FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY publicacion_tercero_migrador_borra ON publicacion_tercero FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY publicacion_cifras_migrador_lee ON publicacion_cifras FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY publicacion_cifras_migrador_borra ON publicacion_cifras FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY cuenta_seguidores_migrador_lee ON cuenta_seguidores FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY cuenta_seguidores_migrador_borra ON cuenta_seguidores FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY lectura_fuente_migrador_lee ON lectura_fuente FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY lectura_fuente_migrador_borra ON lectura_fuente FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY lectura_cliente_migrador_lee ON lectura_cliente FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY lectura_cliente_migrador_borra ON lectura_cliente FOR DELETE TO vs010_migrador USING (true);
CREATE POLICY publicacion_huella_migrador_lee ON publicacion_huella FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY publicacion_huella_migrador_borra ON publicacion_huella FOR DELETE TO vs010_migrador USING (true);
-- FOR UPDATE sobre la fila del turno, y alargar una huella que ya estaba.
CREATE POLICY lectura_cliente_migrador_cambio ON lectura_cliente FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY publicacion_huella_migrador_alta ON publicacion_huella FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY publicacion_huella_migrador_cambio ON publicacion_huella FOR UPDATE TO vs010_migrador
  USING (true) WITH CHECK (true);

-- Borrar una publicación por su id y que no vuelva en 8 días. La llama el agente con su cliente fijado. La huella va
-- primero: queda aunque la publicación no exista todavía.
CREATE FUNCTION vs010_olvidar_publicacion(p_x_id text, p_huella bytea, p_motivo text) RETURNS void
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
  -- Pudo estar esperando a la baja: se vuelve a mirar, o dejaría la huella de un cliente que ya no está.
  IF public.vs010_cliente_actual() IS DISTINCT FROM v_cliente THEN
    RAISE EXCEPTION 'no hay un cliente activo' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO public.publicacion_huella AS h (cliente_id, huella, motivo, vence_en)
  VALUES (v_cliente, p_huella, p_motivo, pg_catalog.clock_timestamp() + interval '8 days')
  ON CONFLICT (cliente_id, huella) DO UPDATE SET motivo = excluded.motivo,
    vence_en = GREATEST(h.vence_en, excluded.vence_en);
  DELETE FROM public.publicacion AS p WHERE p.cliente_id = v_cliente AND p.x_id = p_x_id;
END
$$;
REVOKE ALL ON FUNCTION vs010_olvidar_publicacion(text, bytea, text) FROM PUBLIC;

-- Todo lo leído de un cliente y por dónde iba. Quien leía pierde el turno y este queda libre. Quedan las huellas, las
-- dos pausas, la espera de los extras, lo ya intentado hoy, el freno y el gasto. Solo la ejecuta vs010_migrador
-- (comando de IDC).
CREATE FUNCTION vs010_borrar_lo_leido(p_cliente uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:lectura:' || p_cliente::text, 0));
  PERFORM 1 FROM public.lectura_cliente AS l WHERE l.cliente_id = p_cliente FOR UPDATE;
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
REVOKE ALL ON FUNCTION vs010_borrar_lo_leido(uuid) FROM PUBLIC;

-- La baja borra además las huellas, y si queda una sola fila no se confirma.
CREATE FUNCTION vs010_baja_borra_lectura() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un cliente solo se hace en READ COMMITTED: en otro nivel podría no ver lo recién leído'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  PERFORM public.vs010_borrar_lo_leido(NEW.id);
  DELETE FROM public.publicacion_huella AS h WHERE h.cliente_id = NEW.id;
  DELETE FROM public.lectura_cliente AS l WHERE l.cliente_id = NEW.id;
  IF EXISTS (SELECT 1 FROM public.publicacion AS p WHERE p.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.publicacion_tercero AS t WHERE t.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.publicacion_cifras AS c WHERE c.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.publicacion_huella AS h WHERE h.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.cuenta_seguidores AS s WHERE s.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.lectura_fuente AS f WHERE f.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.lectura_cliente AS l WHERE l.cliente_id = NEW.id) THEN
    RAISE EXCEPTION 'quedó algo leído del cliente: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_baja_borra_lectura() FROM PUBLIC;
CREATE TRIGGER cliente_baja_borra_lectura AFTER UPDATE OF estado ON cliente
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado = 'activo')
  EXECUTE FUNCTION vs010_baja_borra_lectura();
