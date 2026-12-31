-- 010 · la cola de análisis: cada fila es a la vez el trabajo y su resultado. La aplica vs010_migrador.
-- No nombra `publicacion`: en una base nueva esa tabla nace después (0042). `publicacion_id` va sin llave foránea a
-- propósito: la publicación dura 72 horas y su clasificación, 90 días.

CREATE TABLE analisis_mencion (
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  cliente_id            uuid        NOT NULL,
  -- NULL: la publicación ya se borró y no queda cómo volver a ella.
  publicacion_id        uuid,
  creada_en             timestamptz NOT NULL,
  leida_en              timestamptz,
  vence_en              timestamptz,
  estado                text        NOT NULL DEFAULT 'pendiente',
  -- Veces que esta mención estaba en el aire cuando algo falló.
  fallos_propios        smallint    NOT NULL DEFAULT 0,
  ultimo_intento_en     timestamptz,
  -- Desde cuándo se puede tomar. NULL: ya.
  proximo_en            timestamptz,
  turno_id              uuid,
  turno_vence_en        timestamptz,
  motivo                text,
  postura               text,
  tema                  text,
  gravedad              text,
  contexto              text,
  modelo                text,
  version_instrucciones text,
  duracion_ms           integer,
  cerrada_en            timestamptz,
  CONSTRAINT analisis_mencion_pkey PRIMARY KEY (id),
  CONSTRAINT analisis_mencion_publicacion_unica UNIQUE (cliente_id, publicacion_id),
  CONSTRAINT analisis_mencion_estado_valido
    CHECK (estado IN ('pendiente', 'clasificada', 'por_revisar', 'sin_texto', 'vencida')),
  -- Lo que no se analizó no lleva etiqueta alguna: nadie puede contarlo como neutro. Y lo analizado las lleva todas.
  CONSTRAINT analisis_mencion_etiquetas CHECK (
    num_nonnulls(postura, tema, gravedad, modelo, version_instrucciones)
      = CASE WHEN estado = 'clasificada' THEN 5 ELSE 0 END),
  CONSTRAINT analisis_mencion_detalle CHECK (num_nonnulls(contexto, duracion_ms)
      = CASE WHEN estado = 'clasificada' AND publicacion_id IS NOT NULL THEN 2 ELSE 0 END),
  CONSTRAINT analisis_mencion_postura_valida
    CHECK (postura IN ('a_favor', 'en_contra', 'sin_postura', 'no_habla_de_el')),
  CONSTRAINT analisis_mencion_gravedad_valida CHECK (gravedad IN ('baja', 'media', 'alta')),
  CONSTRAINT analisis_mencion_contexto_valido CHECK (contexto IN ('propia', 'sin_contexto', 'no_aplica')),
  CONSTRAINT analisis_mencion_tema_valido CHECK (char_length(tema) BETWEEN 2 AND 40),
  CONSTRAINT analisis_mencion_modelo_valido CHECK (modelo ~ '^[A-Za-z0-9._:-]{1,60}$'),
  CONSTRAINT analisis_mencion_version_valida CHECK (version_instrucciones ~ '^[A-Za-z0-9._:-]{1,40}$'),
  CONSTRAINT analisis_mencion_duracion_valida CHECK (duracion_ms >= 0),
  CONSTRAINT analisis_mencion_fallos_validos CHECK (fallos_propios BETWEEN 0 AND 3
    AND (fallos_propios < 3 OR estado <> 'pendiente')),
  CONSTRAINT analisis_mencion_motivo_segun_estado CHECK (CASE estado
    WHEN 'pendiente' THEN motivo IS NULL OR motivo IN ('modelo_no_responde', 'sin_saldo')
    WHEN 'por_revisar' THEN motivo IS NOT NULL
      AND motivo IN ('muy_larga', 'falla_con_este_texto', 'ordenes_escondidas', 'ilegible')
    ELSE motivo IS NULL END),
  CONSTRAINT analisis_mencion_turno CHECK ((turno_id IS NULL) = (turno_vence_en IS NULL)
    AND (turno_id IS NULL OR estado = 'pendiente')),
  CONSTRAINT analisis_mencion_espera CHECK (proximo_en IS NULL OR estado = 'pendiente'),
  CONSTRAINT analisis_mencion_cierre CHECK ((cerrada_en IS NULL) = (estado = 'pendiente')),
  -- Con vínculo, sus plazos. Sin él quedan las etiquetas, el modelo y la hora sin minutos: con el segundo exacto en que
  -- se publicó se vuelve a encontrar en X. Lo que falta por analizar o revisar no queda sin publicación: es `vencida`.
  CONSTRAINT analisis_mencion_vinculo CHECK (CASE WHEN publicacion_id IS NOT NULL
    THEN num_nonnulls(leida_en, vence_en) = 2 AND estado <> 'vencida'
    ELSE num_nonnulls(leida_en, vence_en, ultimo_intento_en) = 0 AND fallos_propios = 0
      AND estado NOT IN ('pendiente', 'por_revisar')
      -- Las horas en punto de todas las zonas caen en cuartos de hora de UTC.
      AND EXTRACT(EPOCH FROM creada_en) % 900 = 0 AND EXTRACT(EPOCH FROM cerrada_en) % 900 = 0 END),
  CONSTRAINT analisis_mencion_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
-- El orden en que se toman: primero las que nunca fallaron y, entre ellas, la más nueva.
CREATE INDEX analisis_mencion_cola_idx ON analisis_mencion (cliente_id, (fallos_propios > 0), creada_en DESC)
  WHERE estado = 'pendiente';
CREATE INDEX analisis_mencion_creada_idx ON analisis_mencion (cliente_id, creada_en);
CREATE INDEX analisis_mencion_vence_idx ON analisis_mencion (cliente_id, vence_en) WHERE publicacion_id IS NOT NULL;
-- Las pocas que están en el aire: cerrar, soltar y barrer turnos.
CREATE INDEX analisis_mencion_turno_idx ON analisis_mencion (cliente_id, turno_id) WHERE turno_id IS NOT NULL;

ALTER TABLE analisis_mencion ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_mencion FORCE ROW LEVEL SECURITY;

-- Lo vencido deja de verse en la web al instante, aunque todavía no se le haya cortado el vínculo.
CREATE POLICY analisis_mencion_web_lee ON analisis_mencion FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()) AND (vence_en IS NULL OR vence_en > now()));
CREATE POLICY analisis_mencion_agente_lee ON analisis_mencion FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_mencion_agente_alta ON analisis_mencion FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_mencion_agente_cambio ON analisis_mencion FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_mencion_agente_borra ON analisis_mencion FOR DELETE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_mencion_migrador_lee ON analisis_mencion FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY analisis_mencion_migrador_borra ON analisis_mencion FOR DELETE TO vs010_migrador USING (true);
