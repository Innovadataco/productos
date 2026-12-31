-- 010 · la cuenta fija de X de cada cliente y el intento de autorizar, de un solo uso. La aplica vs010_migrador.

CREATE TABLE x_cuenta (
  cliente_id       uuid        NOT NULL,
  cuenta_x_id      text        NOT NULL,
  fijada_en        timestamptz NOT NULL DEFAULT transaction_timestamp(),
  -- Si consta que es la dueña de la app (tarifa propia). Solo lo marca un comando.
  es_duena         boolean     NOT NULL DEFAULT false,
  duena_marcada_en timestamptz,
  CONSTRAINT x_cuenta_pkey PRIMARY KEY (cliente_id),
  CONSTRAINT x_cuenta_id_valido CHECK (cuenta_x_id ~ '^[0-9]{1,19}$'),
  CONSTRAINT x_cuenta_duena_con_fecha CHECK (es_duena = (duena_marcada_en IS NOT NULL)),
  CONSTRAINT x_cuenta_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

-- Cambiar de cuenta es borrar e insertar: así la marca de dueña no pasa a otra.
CREATE FUNCTION vs010_x_cuenta_fija() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF ROW(NEW.cliente_id, NEW.cuenta_x_id) IS DISTINCT FROM ROW(OLD.cliente_id, OLD.cuenta_x_id) THEN
    RAISE EXCEPTION 'vs010: la cuenta fija no cambia: se borra y se vuelve a fijar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_cuenta_fija() FROM PUBLIC;
CREATE TRIGGER x_cuenta_fija BEFORE UPDATE ON x_cuenta
  FOR EACH ROW EXECUTE FUNCTION vs010_x_cuenta_fija();

-- Del `state` y de la sesión, solo huellas. La hora la pone quien llama.
CREATE TABLE x_intento (
  id                uuid        NOT NULL,
  cliente_id        uuid        NOT NULL,
  usuario_id        uuid        NOT NULL,
  state_huella      bytea       NOT NULL,
  sesion_huella     bytea       NOT NULL,
  verificador_sobre jsonb       NOT NULL,
  llave_version     integer     NOT NULL,
  creado_en         timestamptz NOT NULL,
  vence_en          timestamptz NOT NULL,
  CONSTRAINT x_intento_pkey PRIMARY KEY (id),
  CONSTRAINT x_intento_state_unico UNIQUE (state_huella),
  CONSTRAINT x_intento_huellas CHECK (octet_length(state_huella) = 32 AND octet_length(sesion_huella) = 32),
  CONSTRAINT x_intento_llave_version_valida CHECK (llave_version > 0),
  CONSTRAINT x_intento_plazo CHECK (vence_en > creado_en AND EXTRACT(EPOCH FROM (vence_en - creado_en)) <= 600),
  -- El verificador mide siempre 43 caracteres: su sobre ronda los 150 bytes.
  CONSTRAINT x_intento_verificador_largo CHECK (octet_length(verificador_sobre::text) <= 512),
  CONSTRAINT x_intento_creado_en_legible
    CHECK (creado_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_intento_vence_en_legible
    CHECK (vence_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'),
  CONSTRAINT x_intento_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT x_intento_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX x_intento_cliente_idx ON x_intento (cliente_id, vence_en);

ALTER TABLE x_cuenta ENABLE ROW LEVEL SECURITY;
ALTER TABLE x_cuenta FORCE ROW LEVEL SECURITY;
ALTER TABLE x_intento ENABLE ROW LEVEL SECURITY;
ALTER TABLE x_intento FORCE ROW LEVEL SECURITY;

CREATE POLICY x_cuenta_inquilino_lee ON x_cuenta FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_cuenta_inquilino_alta ON x_cuenta FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
-- Marcar dueña, cambiar de cuenta y la baja: del migrador (los comandos).
CREATE POLICY x_cuenta_migrador_lee ON x_cuenta FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY x_cuenta_migrador_alta ON x_cuenta FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY x_cuenta_migrador_cambio ON x_cuenta FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY x_cuenta_migrador_borra ON x_cuenta FOR DELETE TO vs010_migrador USING (true);

CREATE POLICY x_intento_web_lee ON x_intento FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_intento_web_alta ON x_intento FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()) AND usuario_id = (SELECT vs010_usuario_actual()));
CREATE POLICY x_intento_web_borra ON x_intento FOR DELETE TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_intento_agente_lee ON x_intento FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_intento_agente_borra ON x_intento FOR DELETE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_intento_migrador_lee ON x_intento FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY x_intento_migrador_borra ON x_intento FOR DELETE TO vs010_migrador USING (true);
