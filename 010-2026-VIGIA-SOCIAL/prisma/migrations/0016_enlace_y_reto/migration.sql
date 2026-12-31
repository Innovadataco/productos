-- 010 · enlaces de un solo uso y retos ya gastados. La aplica vs010_migrador.
-- Del enlace y del reto solo se guarda la huella SHA-256: quien lea la base no puede presentarlos.

CREATE TABLE enlace_acceso (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  usuario_id uuid        NOT NULL,
  huella     bytea       NOT NULL,
  creado_en  timestamptz NOT NULL DEFAULT transaction_timestamp(),
  vence_en   timestamptz NOT NULL,
  cerrado_en timestamptz,
  cierre     text,
  CONSTRAINT enlace_acceso_pkey PRIMARY KEY (id),
  CONSTRAINT enlace_acceso_huella_32 CHECK (octet_length(huella) = 32),
  CONSTRAINT enlace_acceso_vida_positiva CHECK (vence_en > creado_en),
  CONSTRAINT enlace_acceso_vida_tope CHECK (vence_en - creado_en <= interval '30 minutes'),
  CONSTRAINT enlace_acceso_cierre_completo CHECK ((cerrado_en IS NULL) = (cierre IS NULL)),
  CONSTRAINT enlace_acceso_cierre_lista CHECK (cierre IN ('usado', 'reemplazado', 'revocado')),
  CONSTRAINT enlace_acceso_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX enlace_acceso_huella_key ON enlace_acceso (huella);
CREATE INDEX enlace_acceso_usuario_id_idx ON enlace_acceso (usuario_id);
-- Un solo enlace abierto por persona. Prisma no expresa un índice parcial: vive solo aquí.
CREATE UNIQUE INDEX enlace_acceso_uno_abierto ON enlace_acceso (usuario_id) WHERE cerrado_en IS NULL;

CREATE FUNCTION vs010_enlace_no_cambia() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.usuario_id IS DISTINCT FROM OLD.usuario_id
     OR NEW.huella IS DISTINCT FROM OLD.huella
     OR NEW.creado_en IS DISTINCT FROM OLD.creado_en
     OR NEW.vence_en IS DISTINCT FROM OLD.vence_en
     OR (OLD.cerrado_en IS NOT NULL
         AND (NEW.cerrado_en IS DISTINCT FROM OLD.cerrado_en OR NEW.cierre IS DISTINCT FROM OLD.cierre)) THEN
    RAISE EXCEPTION 'un enlace no se cambia ni se reabre';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_enlace_no_cambia() FROM PUBLIC;
CREATE TRIGGER enlace_acceso_no_cambia BEFORE UPDATE ON enlace_acceso
  FOR EACH ROW EXECUTE FUNCTION vs010_enlace_no_cambia();

CREATE TABLE reto_gastado (
  huella    bytea       NOT NULL,
  proposito text        NOT NULL,
  vence_en  timestamptz NOT NULL,
  CONSTRAINT reto_gastado_pkey PRIMARY KEY (huella),
  CONSTRAINT reto_gastado_huella_32 CHECK (octet_length(huella) = 32),
  CONSTRAINT reto_gastado_proposito_lista CHECK (proposito IN ('registro', 'entrada'))
);

ALTER TABLE enlace_acceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE enlace_acceso FORCE ROW LEVEL SECURITY;
ALTER TABLE reto_gastado ENABLE ROW LEVEL SECURITY;
ALTER TABLE reto_gastado FORCE ROW LEVEL SECURITY;
CREATE POLICY enlace_acceso_migrador_lee ON enlace_acceso FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY enlace_acceso_migrador_alta ON enlace_acceso FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY enlace_acceso_migrador_cambio ON enlace_acceso FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
CREATE POLICY reto_gastado_migrador_lee ON reto_gastado FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY reto_gastado_migrador_alta ON reto_gastado FOR INSERT TO vs010_migrador WITH CHECK (true);
