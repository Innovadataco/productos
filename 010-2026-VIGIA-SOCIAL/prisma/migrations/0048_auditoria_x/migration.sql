-- 010 · lo que se audita de la conexión con X. La aplica vs010_migrador.

-- Las de 0006 y las de la conexión. X_CUENTA_CAMBIADA, X_DUENA_MARCADA y X_LEIDO_BORRADO las escriben los comandos.
ALTER TABLE auditoria DROP CONSTRAINT auditoria_accion_valida;
ALTER TABLE auditoria ADD CONSTRAINT auditoria_accion_valida
  CHECK (accion IN ('ENTRADA_ADMIN', 'ALTA_CLIENTE', 'ALTA_USUARIO', 'ALTA_ADMIN', 'BAJA_CLIENTE',
                    'CAMBIO_PARAMETRO', 'LECTURA_EJECUTADA', 'X_CONECTADA', 'X_RETIRO_PEDIDO', 'X_CERRADA',
                    'X_REVISAR_EN_X', 'X_PERMISO_SOBRANTE', 'X_DUENA_MARCADA', 'X_CUENTA_CAMBIADA',
                    'X_LEIDO_BORRADO'));

-- La escribe la base con el mismo cambio de la fila: no se puede olvidar ni, con la app o el agente, inventar (sus
-- políticas de alta no admiten estas acciones). El detalle lleva ids propios, motivo y sí o no.
CREATE FUNCTION vs010_x_audita() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  -- Lo vencido no lo hizo nadie, aunque lo mueva la petición de alguien.
  v_actor constant uuid := CASE WHEN session_user = 'vs010_app'
    AND COALESCE(NEW.motivo, '') NOT IN ('sin_respuesta', 'canje_incierto') THEN public.vs010_usuario_actual() END;
  v_detalle constant jsonb := pg_catalog.jsonb_build_object('autorizacion', NEW.id, 'motivo', NEW.motivo,
    'revisar_en_x', NEW.revisar_en_x, 'pudo_sobrar_permiso', NEW.permiso_sobrante);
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
      VALUES (NEW.cliente_id, v_actor, v_accion, v_detalle);
    END IF;
    IF NEW.estado = 'cerrada' AND NEW.revisar_en_x THEN
      INSERT INTO public.auditoria (cliente_id, actor_id, accion, detalle)
      VALUES (NEW.cliente_id, v_actor, 'X_REVISAR_EN_X', v_detalle);
    END IF;
  END IF;
  IF NEW.permiso_sobrante AND NOT OLD.permiso_sobrante THEN
    INSERT INTO public.auditoria (cliente_id, actor_id, accion, detalle)
    VALUES (NEW.cliente_id, v_actor, 'X_PERMISO_SOBRANTE', v_detalle);
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_audita() FROM PUBLIC;
CREATE TRIGGER x_autorizacion_audita AFTER UPDATE ON x_autorizacion
  FOR EACH ROW EXECUTE FUNCTION vs010_x_audita();
