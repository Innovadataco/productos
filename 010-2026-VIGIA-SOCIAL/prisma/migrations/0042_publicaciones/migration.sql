-- 010 · publicaciones leídas de X, ids de terceros de lo propio y huellas. La aplica vs010_migrador.

CREATE TABLE publicacion (
  -- Lo genera el código: a él queda atado el texto cifrado.
  id                uuid        NOT NULL,
  cliente_id        uuid        NOT NULL,
  x_id              text        NOT NULL,
  origen            text        NOT NULL,
  autor_x_id        text,
  tipo              text        NOT NULL,
  conversacion_x_id text,
  responde_a_x_id   text,
  creada_en         timestamptz NOT NULL,
  -- La pone la base: nadie tiene permiso para escribirla.
  leida_en          timestamptz NOT NULL DEFAULT transaction_timestamp(),
  vence_en          timestamptz,
  texto_sobre       jsonb,
  llave_version     integer     NOT NULL,
  CONSTRAINT publicacion_pkey PRIMARY KEY (id),
  CONSTRAINT publicacion_x_id_unico UNIQUE (cliente_id, x_id),
  -- Para que lo que cuelga de una publicación sea, por la llave foránea, del mismo cliente.
  CONSTRAINT publicacion_cliente_id_unico UNIQUE (cliente_id, id),
  CONSTRAINT publicacion_x_id_valido CHECK (x_id ~ '^[0-9]{1,19}$'),
  CONSTRAINT publicacion_origen_valido CHECK (origen IN ('propia', 'mencion')),
  CONSTRAINT publicacion_tipo_valido CHECK (tipo IN ('original', 'respuesta', 'cita', 'republicacion')),
  -- Lo propio no vence ni guarda ids de terceros en la fila: van aparte, con su plazo. La conversación solo si la
  -- empezó ella misma.
  CONSTRAINT publicacion_propia_sin_terceros CHECK (origen <> 'propia' OR
    (num_nonnulls(autor_x_id, vence_en, responde_a_x_id) = 0
      AND (conversacion_x_id IS NULL OR conversacion_x_id = x_id))),
  CONSTRAINT publicacion_mencion_con_plazo CHECK (origen <> 'mencion' OR (autor_x_id IS NOT NULL
    AND vence_en IS NOT NULL AND vence_en > leida_en AND vence_en <= leida_en + interval '30 days')),
  CONSTRAINT publicacion_texto_segun_tipo CHECK ((texto_sobre IS NULL) = (origen = 'propia' AND tipo = 'republicacion')),
  CONSTRAINT publicacion_llave_version_valida CHECK (llave_version > 0),
  CONSTRAINT publicacion_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX publicacion_vence_en_idx ON publicacion (vence_en) WHERE vence_en IS NOT NULL;
CREATE INDEX publicacion_origen_idx ON publicacion (cliente_id, origen, creada_en);

-- A quién responde una propia, y la conversación si la empezó otro: ids de terceros, con 72 h.
CREATE TABLE publicacion_tercero (
  cliente_id        uuid        NOT NULL,
  publicacion_id    uuid        NOT NULL,
  responde_a_x_id   text,
  conversacion_x_id text,
  vence_en          timestamptz NOT NULL,
  CONSTRAINT publicacion_tercero_pkey PRIMARY KEY (publicacion_id),
  CONSTRAINT publicacion_tercero_cliente_id_publicacion_id_fkey FOREIGN KEY (cliente_id, publicacion_id)
    REFERENCES publicacion (cliente_id, id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT publicacion_tercero_vence_en_finito CHECK (isfinite(vence_en)),
  CONSTRAINT publicacion_tercero_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX publicacion_tercero_vence_en_idx ON publicacion_tercero (vence_en);

-- Lo que no debe volver a entrar. Puede nacer vencida (historia vieja).
CREATE TABLE publicacion_huella (
  cliente_id uuid        NOT NULL,
  huella     bytea       NOT NULL,
  motivo     text        NOT NULL,
  vence_en   timestamptz NOT NULL,
  CONSTRAINT publicacion_huella_pkey PRIMARY KEY (cliente_id, huella),
  CONSTRAINT publicacion_huella_largo CHECK (octet_length(huella) = 32),
  CONSTRAINT publicacion_huella_motivo_valido CHECK (motivo IN ('leida', 'eliminada_en_x', 'solicitud')),
  CONSTRAINT publicacion_huella_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX publicacion_huella_vence_en_idx ON publicacion_huella (vence_en);

ALTER TABLE publicacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE publicacion FORCE ROW LEVEL SECURITY;
ALTER TABLE publicacion_tercero ENABLE ROW LEVEL SECURITY;
ALTER TABLE publicacion_tercero FORCE ROW LEVEL SECURITY;
ALTER TABLE publicacion_huella ENABLE ROW LEVEL SECURITY;
ALTER TABLE publicacion_huella FORCE ROW LEVEL SECURITY;

-- La web deja de ver lo vencido aunque el borrado se haya detenido; el agente sí lo ve, para borrarlo.
CREATE POLICY publicacion_web_lee ON publicacion FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND (vence_en IS NULL OR vence_en > now()));
CREATE POLICY publicacion_agente_lee ON publicacion FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY publicacion_agente_alta ON publicacion FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY publicacion_agente_borra ON publicacion FOR DELETE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND origen = 'mencion' AND vence_en <= now());
-- FOR UPDATE SKIP LOCKED exige una política de cambio: deja bloquear solo lo borrable, y CHECK false impide cambiarlo.
CREATE POLICY publicacion_agente_bloquea ON publicacion FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND origen = 'mencion' AND vence_en <= now())
  WITH CHECK (false);

CREATE POLICY publicacion_tercero_agente_lee ON publicacion_tercero FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
-- Un id de tercero no se guarda más de 30 días, como el texto. Aquí y no en un CHECK: la fila no tiene su hora.
CREATE POLICY publicacion_tercero_agente_alta ON publicacion_tercero FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual())
    AND vence_en <= now() + interval '30 days');
CREATE POLICY publicacion_tercero_agente_borra ON publicacion_tercero FOR DELETE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND vence_en <= now());
CREATE POLICY publicacion_tercero_agente_bloquea ON publicacion_tercero FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND vence_en <= now())
  WITH CHECK (false);

CREATE POLICY publicacion_huella_agente_lee ON publicacion_huella FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY publicacion_huella_agente_alta ON publicacion_huella FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY publicacion_huella_agente_borra ON publicacion_huella FOR DELETE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND vence_en <= now());
CREATE POLICY publicacion_huella_agente_bloquea ON publicacion_huella FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND vence_en <= now())
  WITH CHECK (false);
