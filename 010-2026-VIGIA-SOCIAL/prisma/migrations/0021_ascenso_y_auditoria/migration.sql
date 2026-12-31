-- 010 · el ascenso a administrador también revoca las llaves y audita el enlace que cierra; acción de la purga. La
-- aplica vs010_migrador.

ALTER TABLE auditoria_cuenta DROP CONSTRAINT auditoria_cuenta_accion_valida;
ALTER TABLE auditoria_cuenta ADD CONSTRAINT auditoria_cuenta_accion_valida
  CHECK (accion IN ('SESION_ABIERTA', 'SESION_CERRADA', 'SESIONES_CERRADAS_POR_BAJA', 'ALTA_ADMIN', 'ENLACE_CREADO',
                    'LLAVE_REGISTRADA', 'LLAVES_REVOCADAS', 'USUARIO_BAJA', 'SESIONES_CERRADAS_POR_REVOCACION',
                    'SESIONES_CERRADAS_POR_ADMIN', 'ENLACE_CERRADO_POR_ADMIN', 'PURGA'));

-- Quien pasa a administrador de IDC empieza de nuevo: ni un enlace, ni una llave, ni una sesión de antes heredan lo
-- que ahora puede. Sustituye lo que decía la 0020 sobre conservar las llaves: se revocan y se registra el equipo con un
-- enlace nuevo. Solo actúa en ascensos nuevos. Candados: la persona antes que enlace, llave y sesión.
CREATE OR REPLACE FUNCTION vs010_admin_cierra() RETURNS trigger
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
  WITH cerrado AS (
    UPDATE public.enlace_acceso AS e SET cerrado_en = pg_catalog.clock_timestamp(), cierre = 'revocado'
    WHERE e.usuario_id = NEW.usuario_id AND e.cerrado_en IS NULL AND e.vence_en > pg_catalog.clock_timestamp()
    RETURNING e.id)
  INSERT INTO public.auditoria_cuenta (usuario_id, enlace_id, accion)
  SELECT NEW.usuario_id, c.id, 'ENLACE_CERRADO_POR_ADMIN' FROM cerrado AS c;
  UPDATE public.llave_acceso AS l SET revocada_en = pg_catalog.clock_timestamp()
  WHERE l.usuario_id = NEW.usuario_id AND l.revocada_en IS NULL;
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.usuario_id, 'LLAVES_REVOCADAS');
  END IF;
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp()
  WHERE s.usuario_id = NEW.usuario_id AND s.cerrada_en IS NULL AND s.vence_en > pg_catalog.clock_timestamp();
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.usuario_id, 'SESIONES_CERRADAS_POR_ADMIN');
  END IF;
  RETURN NULL;
END
$$;
