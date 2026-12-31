-- 010 · borrar todo lo analizado de un cliente, y lo que la baja borra sola. La aplica vs010_migrador.

-- Toma el mismo bloqueo del cliente que toda escritura del análisis. Quien ya tiene `vs010:lectura` puede pedir este;
-- nunca al revés. Queda `persona_vigilada`: es configuración de IDC, no algo leído. Solo la ejecuta vs010_migrador.
CREATE FUNCTION vs010_analisis_borrar(p_cliente uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:analisis:' || p_cliente::text, 0));
  DELETE FROM public.analisis_mencion AS a WHERE a.cliente_id = p_cliente;
  DELETE FROM public.analisis_total_dia AS t WHERE t.cliente_id = p_cliente;
END
$$;
REVOKE ALL ON FUNCTION vs010_analisis_borrar(uuid) FROM PUBLIC;

-- Corre después de `cliente_baja_borra_lectura` (van por orden alfabético) y se basta sola: no cuenta con que la otra
-- haya borrado el análisis. Si queda una sola fila, la baja no se confirma.
CREATE FUNCTION vs010_baja_borra_persona() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un cliente solo se hace en READ COMMITTED: en otro nivel podría no ver lo recién analizado'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  PERFORM public.vs010_analisis_borrar(NEW.id);
  DELETE FROM public.persona_vigilada AS p WHERE p.cliente_id = NEW.id;
  IF EXISTS (SELECT 1 FROM public.analisis_mencion AS a WHERE a.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.analisis_total_dia AS t WHERE t.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.persona_vigilada AS p WHERE p.cliente_id = NEW.id) THEN
    RAISE EXCEPTION 'quedó algo analizado del cliente: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_baja_borra_persona() FROM PUBLIC;
CREATE TRIGGER cliente_baja_borra_persona AFTER UPDATE OF estado ON cliente
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado = 'activo')
  EXECUTE FUNCTION vs010_baja_borra_persona();
