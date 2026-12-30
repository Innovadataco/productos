-- 010 · parámetros por cliente, versionados y de solo inserción (ADR_004). La aplica vs010_migrador.

CREATE TABLE parametro (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id uuid        NOT NULL,
  clave      text        NOT NULL,
  valor      jsonb       NOT NULL,
  version    integer     NOT NULL,
  autor_id   uuid        NOT NULL,
  motivo     text        NOT NULL,
  -- La hora la pone la base (ver la migración de auditoría): la app no tiene permiso sobre esta columna.
  creado_en  timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT parametro_pkey PRIMARY KEY (id),
  CONSTRAINT parametro_clave_valida CHECK (clave <> ''),
  CONSTRAINT parametro_version_valida CHECK (version > 0),
  CONSTRAINT parametro_motivo_valido CHECK (char_length(motivo) BETWEEN 1 AND 500),
  CONSTRAINT parametro_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT parametro_autor_id_fkey FOREIGN KEY (autor_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE UNIQUE INDEX parametro_cliente_id_clave_version_key ON parametro (cliente_id, clave, version);

CREATE TRIGGER parametro_sin_cambios BEFORE UPDATE OR DELETE ON parametro
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();
CREATE TRIGGER parametro_sin_vaciado BEFORE TRUNCATE ON parametro
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();

ALTER TABLE parametro ENABLE ROW LEVEL SECURITY;
ALTER TABLE parametro FORCE ROW LEVEL SECURITY;

CREATE POLICY parametro_inquilino_alta ON parametro FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY parametro_inquilino_lee ON parametro FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
