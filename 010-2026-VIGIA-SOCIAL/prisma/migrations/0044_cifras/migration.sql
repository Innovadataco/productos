-- 010 · las cifras de cada publicación, una fila por vez que se tomaron, y la de seguidores por día. La aplica
-- vs010_migrador.

CREATE TABLE publicacion_cifras (
  id             uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id     uuid        NOT NULL,
  publicacion_id uuid        NOT NULL,
  leida_en       timestamptz NOT NULL,
  vistas         bigint      NOT NULL,
  me_gusta       bigint      NOT NULL,
  reposts        bigint      NOT NULL,
  citas          bigint      NOT NULL,
  respuestas     bigint      NOT NULL,
  CONSTRAINT publicacion_cifras_pkey PRIMARY KEY (id),
  CONSTRAINT publicacion_cifras_no_negativas CHECK (
    vistas >= 0 AND me_gusta >= 0 AND reposts >= 0 AND citas >= 0 AND respuestas >= 0),
  CONSTRAINT publicacion_cifras_cliente_id_publicacion_id_fkey FOREIGN KEY (cliente_id, publicacion_id)
    REFERENCES publicacion (cliente_id, id) ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT publicacion_cifras_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX publicacion_cifras_publicacion_idx ON publicacion_cifras (publicacion_id, leida_en);

CREATE TABLE cuenta_seguidores (
  cliente_id uuid        NOT NULL,
  dia        date        NOT NULL,
  seguidores bigint      NOT NULL,
  leida_en   timestamptz NOT NULL,
  CONSTRAINT cuenta_seguidores_pkey PRIMARY KEY (cliente_id, dia),
  CONSTRAINT cuenta_seguidores_no_negativos CHECK (seguidores >= 0),
  CONSTRAINT cuenta_seguidores_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE publicacion_cifras ENABLE ROW LEVEL SECURITY;
ALTER TABLE publicacion_cifras FORCE ROW LEVEL SECURITY;
ALTER TABLE cuenta_seguidores ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuenta_seguidores FORCE ROW LEVEL SECURITY;

-- Para la web, solo las de publicaciones que ella puede ver: la subconsulta pasa por sus políticas.
CREATE POLICY publicacion_cifras_web_lee ON publicacion_cifras FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual())
    AND EXISTS (SELECT 1 FROM publicacion p WHERE p.id = publicacion_cifras.publicacion_id));
CREATE POLICY publicacion_cifras_agente_lee ON publicacion_cifras FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY publicacion_cifras_agente_alta ON publicacion_cifras FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));

CREATE POLICY cuenta_seguidores_inquilino_lee ON cuenta_seguidores FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY cuenta_seguidores_inquilino_alta ON cuenta_seguidores FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
