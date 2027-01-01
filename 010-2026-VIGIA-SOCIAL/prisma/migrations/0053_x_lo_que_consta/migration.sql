-- 010 · lo que consta de un permiso al cerrarlo o al dar de baja, y la baja no borra uno que X muestra vivo. La aplica
-- vs010_migrador. Reemplaza dos cuerpos (0048 y 0049): `CREATE OR REPLACE` conserva dueño y permisos.

-- Los cierres llevan además el último estado HTTP de la comprobación y su hora, nada de lo que X escribió.
CREATE OR REPLACE FUNCTION vs010_x_audita() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  -- Lo vencido no lo hizo nadie, aunque lo mueva la petición de alguien.
  v_actor constant uuid := CASE WHEN session_user = 'vs010_app'
    AND COALESCE(NEW.motivo, '') NOT IN ('sin_respuesta', 'canje_incierto') THEN public.vs010_usuario_actual() END;
  v_detalle constant jsonb := pg_catalog.jsonb_build_object('autorizacion', NEW.id, 'motivo', NEW.motivo,
    'revisar_en_x', NEW.revisar_en_x, 'pudo_sobrar_permiso', NEW.permiso_sobrante);
  v_cierre constant jsonb := v_detalle || pg_catalog.jsonb_build_object(
    'comprobacion_estado', NEW.retiro_comprobacion_estado, 'comprobacion_en', NEW.retiro_comprobacion_en);
  v_accion text;
BEGIN
  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    v_accion := CASE
      WHEN NEW.estado = 'vigente' THEN 'X_CONECTADA'
      WHEN NEW.estado = 'por_retirar' AND session_user <> 'vs010_agente' THEN 'X_RETIRO_PEDIDO'
      WHEN NEW.estado = 'cerrada' THEN 'X_CERRADA'
    END;
    IF v_accion IS NOT NULL THEN
      INSERT INTO public.auditoria (cliente_id, actor_id, accion, detalle)
      VALUES (NEW.cliente_id, v_actor, v_accion, CASE WHEN v_accion = 'X_CERRADA' THEN v_cierre ELSE v_detalle END);
    END IF;
    IF NEW.estado = 'cerrada' AND NEW.revisar_en_x THEN
      INSERT INTO public.auditoria (cliente_id, actor_id, accion, detalle)
      VALUES (NEW.cliente_id, v_actor, 'X_REVISAR_EN_X', v_cierre);
    END IF;
  END IF;
  IF NEW.permiso_sobrante AND NOT OLD.permiso_sobrante THEN
    INSERT INTO public.auditoria (cliente_id, actor_id, accion, detalle)
    VALUES (NEW.cliente_id, v_actor, 'X_PERMISO_SOBRANTE', v_detalle);
  END IF;
  RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION vs010_x_baja() RETURNS trigger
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
  -- Con el bloqueo tomado: borrar la fila de un permiso que X muestra vivo dejaría sin quién lo retire.
  IF EXISTS (SELECT 1 FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id AND a.estado = 'por_retirar'
             AND a.retiro_comprobacion_estado BETWEEN 200 AND 299) THEN
    RAISE EXCEPTION 'vs010:x_baja_viva: X muestra vivo un permiso por retirar: la baja no se confirma';
  END IF;
  IF EXISTS (SELECT 1 FROM public.x_autorizacion AS a WHERE a.cliente_id = NEW.id AND a.estado <> 'cerrada'
             AND NOT (a.estado = 'por_retirar' AND a.retiros_enviados >= 1)) THEN
    RAISE EXCEPTION 'vs010:x_baja: el cliente tiene una conexión con X sin retirar: la baja no se confirma';
  END IF;
  -- Lo que X no confirmó queda constando antes de borrarse.
  INSERT INTO public.auditoria (cliente_id, accion, detalle)
  SELECT a.cliente_id, 'X_REVISAR_EN_X', pg_catalog.jsonb_build_object('autorizacion', a.id, 'motivo', a.motivo,
    'revisar_en_x', true, 'pudo_sobrar_permiso', a.permiso_sobrante,
    'comprobacion_estado', a.retiro_comprobacion_estado, 'comprobacion_en', a.retiro_comprobacion_en)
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

-- `cliente:baja` repetida vuelve a decir lo que quedó por revisar en X. Sin esto el migrador lee cero filas sin error;
-- de la auditoría solo alcanza esa acción.
CREATE POLICY auditoria_migrador_lee_revisar ON auditoria FOR SELECT TO vs010_migrador
  USING (accion = 'X_REVISAR_EN_X');
