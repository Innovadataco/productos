-- 010 · la baja de un cliente no deja un permiso de X sin intentar retirar ni una fila. La aplica vs010_migrador.
-- Orden en la baja (disparadores por nombre): lectura, análisis y conexión; con `vs010:conexion-x` tomado nadie pide `vs010:lectura` ni `vs010:analisis`.

CREATE FUNCTION vs010_x_baja() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un cliente solo se hace en READ COMMITTED: en otro nivel podría no ver una conexión recién abierta'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  -- El mismo bloqueo que toma cada paso del almacén de la conexión.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('vs010:conexion-x:' || NEW.id::text, 0));
  IF EXISTS (SELECT 1 FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id AND a.estado <> 'cerrada'
             AND NOT (a.estado = 'por_retirar' AND a.retiros_enviados >= 1)) THEN
    RAISE EXCEPTION 'vs010:x_baja: el cliente tiene una conexión con X sin retirar: la baja no se confirma';
  END IF;
  -- Lo que X no confirmó queda constando antes de borrarse.
  INSERT INTO public.auditoria (cliente_id, accion, detalle)
  SELECT a.cliente_id, 'X_REVISAR_EN_X', pg_catalog.jsonb_build_object('autorizacion', a.id, 'motivo', a.motivo,
    'revisar_en_x', true, 'pudo_sobrar_permiso', a.permiso_sobrante)
  FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id AND a.estado = 'por_retirar';
  DELETE FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id;
  DELETE FROM public.x_intento AS i WHERE i.cliente_id = NEW.id;
  DELETE FROM public.x_cuenta AS c WHERE c.cliente_id = NEW.id;
  IF EXISTS (SELECT 1 FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.x_intento AS i WHERE i.cliente_id = NEW.id)
     OR EXISTS (SELECT 1 FROM public.x_cuenta AS c WHERE c.cliente_id = NEW.id) THEN
    RAISE EXCEPTION 'vs010:x_baja: quedó algo de la conexión con X: la baja no se confirma';
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_baja() FROM PUBLIC;
CREATE TRIGGER cliente_baja_conexion_x AFTER UPDATE OF estado ON cliente
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado = 'activo')
  EXECUTE FUNCTION vs010_x_baja();
