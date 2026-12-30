-- 010 · llave de datos por cliente y baja de clientes. La aplica vs010_migrador.

-- La llave de datos, solo envuelta con la clave maestra (que no está en la base).
CREATE TABLE llave_cliente (
  cliente_id   uuid        NOT NULL,
  version      integer     NOT NULL,
  sobre        jsonb,
  kid_maestra  text        NOT NULL,
  creada_en    timestamptz NOT NULL DEFAULT now(),
  destruida_en timestamptz,
  CONSTRAINT llave_cliente_pkey PRIMARY KEY (cliente_id, version),
  CONSTRAINT llave_cliente_version_valida CHECK (version > 0),
  CONSTRAINT llave_cliente_destruida_sin_sobre CHECK (destruida_en IS NULL OR sobre IS NULL),
  CONSTRAINT llave_cliente_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE FUNCTION vs010_llave_sin_revivir() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF (OLD.sobre IS NULL AND NEW.sobre IS NOT NULL) OR (OLD.destruida_en IS NOT NULL AND NEW.destruida_en IS NULL) THEN
    RAISE EXCEPTION 'una llave destruida no revive';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_llave_sin_revivir() FROM PUBLIC;
CREATE TRIGGER llave_cliente_sin_revivir BEFORE UPDATE ON llave_cliente
  FOR EACH ROW EXECUTE FUNCTION vs010_llave_sin_revivir();

-- La llave ya no existe: un cliente dado de baja no vuelve.
CREATE FUNCTION vs010_baja_sin_vuelta() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF (OLD.estado = 'baja' AND NEW.estado <> 'baja') OR (OLD.baja_en IS NOT NULL AND NEW.baja_en IS NULL) THEN
    RAISE EXCEPTION 'la baja de un cliente no se revierte';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_baja_sin_vuelta() FROM PUBLIC;
CREATE TRIGGER cliente_baja_sin_vuelta BEFORE UPDATE ON cliente
  FOR EACH ROW EXECUTE FUNCTION vs010_baja_sin_vuelta();

ALTER TABLE llave_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE llave_cliente FORCE ROW LEVEL SECURITY;

CREATE POLICY llave_cliente_inquilino_lee ON llave_cliente FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY llave_cliente_migrador_alta ON llave_cliente FOR INSERT TO vs010_migrador WITH CHECK (true);
-- Un UPDATE con WHERE necesita además la de lectura: sin ella toca 0 filas sin error.
CREATE POLICY llave_cliente_migrador_lee ON llave_cliente FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY llave_cliente_migrador_baja ON llave_cliente FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY cliente_migrador_baja ON cliente FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
