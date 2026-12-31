-- 010 · sesiones y auditoría de la cuenta, con seguridad por fila forzada. La aplica vs010_migrador.
-- Ningún rol de servicio toca estas tablas: todo pasa por las funciones de la migración siguiente.

CREATE TABLE sesion (
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  usuario_id      uuid        NOT NULL,
  -- SHA-256 del token. El token no está en la base: quien la lea no puede presentar una sesión.
  huella          bytea       NOT NULL,
  -- No se llama cliente_id: puede estar sin elegir, y la sesión es de la persona, no del cliente.
  cliente_activo  uuid,
  creada_en       timestamptz NOT NULL DEFAULT transaction_timestamp(),
  ultimo_uso      timestamptz NOT NULL DEFAULT transaction_timestamp(),
  vence_en        timestamptz NOT NULL,
  inactividad_min integer     NOT NULL,
  cerrada_en      timestamptz,
  CONSTRAINT sesion_pkey PRIMARY KEY (id),
  CONSTRAINT sesion_huella_32 CHECK (octet_length(huella) = 32),
  CONSTRAINT sesion_vida_positiva CHECK (vence_en > creada_en),
  CONSTRAINT sesion_vida_tope CHECK (vence_en - creada_en <= interval '8 hours'),
  CONSTRAINT sesion_inactividad_minima CHECK (inactividad_min >= 1),
  CONSTRAINT sesion_inactividad_tope CHECK (inactividad_min <= 30),
  CONSTRAINT sesion_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT sesion_cliente_activo_fkey FOREIGN KEY (cliente_activo)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX sesion_huella_key ON sesion (huella);
CREATE INDEX sesion_usuario_id_idx ON sesion (usuario_id);
CREATE INDEX sesion_cliente_activo_idx ON sesion (cliente_activo);

-- Los topes se ponen al crear: después nadie los mueve, ni el dueño ni el superusuario.
CREATE FUNCTION vs010_sesion_sin_alargar() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
     OR NEW.creada_en IS DISTINCT FROM OLD.creada_en
     OR NEW.vence_en IS DISTINCT FROM OLD.vence_en
     OR NEW.inactividad_min IS DISTINCT FROM OLD.inactividad_min
     OR (OLD.cerrada_en IS NOT NULL AND NEW.cerrada_en IS NULL)
     OR NEW.ultimo_uso < OLD.ultimo_uso THEN
    RAISE EXCEPTION 'una sesión no se alarga ni se reabre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_sin_alargar() FROM PUBLIC;
CREATE TRIGGER sesion_sin_alargar BEFORE UPDATE ON sesion
  FOR EACH ROW EXECUTE FUNCTION vs010_sesion_sin_alargar();

CREATE TABLE auditoria_cuenta (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  en         timestamptz NOT NULL DEFAULT transaction_timestamp(),
  usuario_id uuid        NOT NULL,
  -- Sin llave foránea: una purga de sesiones viejas no toca la auditoría.
  sesion_id  uuid,
  accion     text        NOT NULL,
  CONSTRAINT auditoria_cuenta_pkey PRIMARY KEY (id),
  CONSTRAINT auditoria_cuenta_accion_valida
    CHECK (accion IN ('SESION_ABIERTA', 'SESION_CERRADA', 'SESIONES_CERRADAS_POR_BAJA')),
  CONSTRAINT auditoria_cuenta_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX auditoria_cuenta_usuario_id_en_idx ON auditoria_cuenta (usuario_id, en);

CREATE TRIGGER auditoria_cuenta_sin_cambios BEFORE UPDATE OR DELETE ON auditoria_cuenta
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();
CREATE TRIGGER auditoria_cuenta_sin_vaciado BEFORE TRUNCATE ON auditoria_cuenta
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();

-- Al pasar un usuario a baja se cierran sus sesiones, venga de donde venga el cambio: al reactivarlo no reviven. Solo en
-- READ COMMITTED: en otro nivel la foto es la del inicio y una sesión recién abierta podría quedar sin cerrar.
CREATE FUNCTION vs010_usuario_baja_cierra() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'la baja de un usuario solo se hace en READ COMMITTED: en otro nivel podría no ver una sesión recién abierta'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  UPDATE public.sesion AS s SET cerrada_en = pg_catalog.clock_timestamp()
  WHERE s.usuario_id = NEW.id AND s.cerrada_en IS NULL AND s.vence_en > pg_catalog.clock_timestamp();
  IF FOUND THEN
    INSERT INTO public.auditoria_cuenta (usuario_id, accion) VALUES (NEW.id, 'SESIONES_CERRADAS_POR_BAJA');
  END IF;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION vs010_usuario_baja_cierra() FROM PUBLIC;
CREATE TRIGGER usuario_baja_cierra AFTER UPDATE OF estado ON usuario
  FOR EACH ROW WHEN (NEW.estado = 'baja' AND OLD.estado <> 'baja')
  EXECUTE FUNCTION vs010_usuario_baja_cierra();

ALTER TABLE sesion ENABLE ROW LEVEL SECURITY;
ALTER TABLE sesion FORCE ROW LEVEL SECURITY;
ALTER TABLE auditoria_cuenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria_cuenta FORCE ROW LEVEL SECURITY;

CREATE POLICY sesion_migrador_lee ON sesion FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY sesion_migrador_alta ON sesion FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY sesion_migrador_cambio ON sesion FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY auditoria_cuenta_migrador_alta ON auditoria_cuenta FOR INSERT TO vs010_migrador WITH CHECK (true);
