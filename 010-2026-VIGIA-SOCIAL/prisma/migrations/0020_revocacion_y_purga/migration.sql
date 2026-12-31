-- 010 · lo que la baja y el ascenso a administrador cierran solos, y la purga. La aplica vs010_migrador.

-- La baja de un usuario, venga de donde venga, cierra sus sesiones y sus enlaces vivos y revoca sus llaves: al
-- reactivarlo nada revive.
CREATE OR REPLACE FUNCTION vs010_usuario_baja_cierra() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un usuario solo se hace en READ COMMITTED: en otro nivel podría no ver una sesión recién abierta'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  UPDATE public.enlace_acceso AS e SET cerrado_en = pg_catalog.clock_timestamp(), cierre = 'revocado'
  WHERE e.usuario_id = NEW.id AND e.cerrado_en IS NULL AND e.vence_en > pg_catalog.clock_timestamp();
  UPDATE public.llave_acceso AS l SET revocada_en = pg_catalog.clock_timestamp()
  WHERE l.usuario_id = NEW.id AND l.revocada_en IS NULL;
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.id, 'LLAVES_REVOCADAS');
  END IF;
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp()
  WHERE s.usuario_id = NEW.id AND s.cerrada_en IS NULL AND s.vence_en > pg_catalog.clock_timestamp();
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.id, 'SESIONES_CERRADAS_POR_BAJA');
  END IF;
  RETURN NULL;
END
$$;

-- Quien pasa a administrador de IDC entra de nuevo: ni una sesión ni un enlace de antes heredan lo que ahora puede.
-- Con un enlace viejo, quien lo tenga registraría su equipo y entraría como administrador. Sus llaves sí se conservan:
-- son de la misma persona, que ya demostró tener el equipo, y para entrar con ellas hay que firmar otra vez.
CREATE FUNCTION vs010_admin_cierra() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'ascender a administrador solo se hace en READ COMMITTED: en otro nivel podría no ver una sesión recién abierta'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  -- Choca con el FOR SHARE de quien está entrando: o espera y ve su sesión, o la entrada espera al ascenso.
  PERFORM 1 FROM public.usuario AS u WHERE u.id = NEW.usuario_id FOR NO KEY UPDATE;
  UPDATE public.enlace_acceso AS e SET cerrado_en = pg_catalog.clock_timestamp(), cierre = 'revocado'
  WHERE e.usuario_id = NEW.usuario_id AND e.cerrado_en IS NULL AND e.vence_en > pg_catalog.clock_timestamp();
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp()
  WHERE s.usuario_id = NEW.usuario_id AND s.cerrada_en IS NULL AND s.vence_en > pg_catalog.clock_timestamp();
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.usuario_id, 'SESIONES_CERRADAS_POR_ADMIN');
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_admin_cierra() FROM PUBLIC;
CREATE TRIGGER administrador_idc_cierra AFTER INSERT ON administrador_idc
  FOR EACH ROW EXECUTE FUNCTION vs010_admin_cierra();

-- La purga busca por vencimiento (intento_acceso, por su índice único, que empieza por la hora).
CREATE INDEX sesion_vence_en_idx ON sesion (vence_en);
CREATE INDEX enlace_acceso_vence_en_idx ON enlace_acceso (vence_en);
CREATE INDEX reto_gastado_vence_en_idx ON reto_gastado (vence_en);

-- El plazo está aquí: ni el dueño de las tablas borra antes.
CREATE POLICY sesion_migrador_purga ON sesion FOR DELETE TO vs010_migrador
  USING (vence_en < pg_catalog.now() - interval '30 days');
CREATE POLICY enlace_acceso_migrador_purga ON enlace_acceso FOR DELETE TO vs010_migrador
  USING (vence_en < pg_catalog.now() - interval '30 days');
CREATE POLICY intento_acceso_migrador_purga ON intento_acceso FOR DELETE TO vs010_migrador
  USING (hora < pg_catalog.now() - interval '30 days');
CREATE POLICY reto_gastado_migrador_purga ON reto_gastado FOR DELETE TO vs010_migrador
  USING (vence_en < pg_catalog.now() - interval '1 hour');

-- Sin argumentos: nadie acorta el plazo. Por tandas, para que una entrada no pague una limpieza larga.
CREATE FUNCTION vs010_cuenta_purgar() RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  c_tanda constant integer := 500;
  v_filas integer;
  v_total integer := 0;
BEGIN
  DELETE FROM public.intento_acceso WHERE id IN (
    SELECT i.id FROM public.intento_acceso AS i WHERE i.hora < pg_catalog.now() - interval '30 days'
    ORDER BY i.hora, i.id LIMIT c_tanda);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.sesion WHERE id IN (
    SELECT s.id FROM public.sesion AS s WHERE s.vence_en < pg_catalog.now() - interval '30 days'
    ORDER BY s.vence_en, s.id LIMIT c_tanda);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.enlace_acceso WHERE id IN (
    SELECT e.id FROM public.enlace_acceso AS e WHERE e.vence_en < pg_catalog.now() - interval '30 days'
    ORDER BY e.vence_en, e.id LIMIT c_tanda);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  v_total := v_total + v_filas;
  DELETE FROM public.reto_gastado WHERE huella IN (
    SELECT r.huella FROM public.reto_gastado AS r WHERE r.vence_en < pg_catalog.now() - interval '1 hour'
    ORDER BY r.vence_en, r.huella LIMIT c_tanda);
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_total + v_filas;
END
$$;
REVOKE ALL ON FUNCTION vs010_cuenta_purgar() FROM PUBLIC;
