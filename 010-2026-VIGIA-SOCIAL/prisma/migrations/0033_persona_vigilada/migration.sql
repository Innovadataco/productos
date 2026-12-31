-- 010 · a quién se vigila: nombres y cuentas adicionales, cifrados con la llave del cliente. La aplica vs010_migrador.

CREATE TABLE persona_vigilada (
  -- Lo genera el código: a él queda atado el sobre.
  id            uuid        NOT NULL,
  cliente_id    uuid        NOT NULL,
  -- Para qué cuenta de X se cargó. Vale solo si es la conectada: al cambiar de cuenta deja de valer sola.
  cuenta_x_id   text        NOT NULL,
  version       integer     NOT NULL,
  sobre         jsonb       NOT NULL,
  llave_version integer     NOT NULL,
  autor_id      uuid        NOT NULL,
  creada_en     timestamptz NOT NULL DEFAULT transaction_timestamp(),
  CONSTRAINT persona_vigilada_pkey PRIMARY KEY (id),
  CONSTRAINT persona_vigilada_una_por_cliente UNIQUE (cliente_id),
  CONSTRAINT persona_vigilada_cuenta_valida CHECK (cuenta_x_id ~ '^[0-9]{1,19}$'),
  CONSTRAINT persona_vigilada_version_valida CHECK (version > 0),
  CONSTRAINT persona_vigilada_llave_version_valida CHECK (llave_version > 0),
  CONSTRAINT persona_vigilada_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT persona_vigilada_autor_id_fkey FOREIGN KEY (autor_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE persona_vigilada ENABLE ROW LEVEL SECURITY;
ALTER TABLE persona_vigilada FORCE ROW LEVEL SECURITY;

CREATE POLICY persona_vigilada_inquilino_lee ON persona_vigilada FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
-- La carga un comando de IDC. No se cambia: se borra y se vuelve a cargar.
CREATE POLICY persona_vigilada_migrador_lee ON persona_vigilada FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY persona_vigilada_migrador_alta ON persona_vigilada FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY persona_vigilada_migrador_borra ON persona_vigilada FOR DELETE TO vs010_migrador USING (true);

-- El mismo comando carga los temas. De los parámetros, el migrador no alcanza ningún otro.
CREATE POLICY parametro_migrador_lee_temas ON parametro FOR SELECT TO vs010_migrador USING (clave = 'temas');
CREATE POLICY parametro_migrador_alta_temas ON parametro FOR INSERT TO vs010_migrador WITH CHECK (clave = 'temas');
