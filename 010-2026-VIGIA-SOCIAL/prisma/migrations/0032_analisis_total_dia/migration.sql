-- 010 · lo que queda del análisis después de 90 días: cuántas por día, sin una fila por mención. La aplica
-- vs010_migrador.

CREATE TABLE analisis_total_dia (
  cliente_id uuid   NOT NULL,
  -- En la zona horaria del cliente.
  dia        date   NOT NULL,
  estado     text   NOT NULL,
  -- Vacías y no nulas cuando no hay etiqueta: con nulos, la llave única admitiría dos filas iguales.
  postura    text   NOT NULL,
  tema       text   NOT NULL,
  gravedad   text   NOT NULL,
  cantidad   bigint NOT NULL,
  CONSTRAINT analisis_total_dia_pkey PRIMARY KEY (cliente_id, dia, estado, postura, tema, gravedad),
  CONSTRAINT analisis_total_dia_estado_valido CHECK (estado IN ('clasificada', 'sin_texto', 'vencida')),
  CONSTRAINT analisis_total_dia_etiquetas CHECK (CASE WHEN estado = 'clasificada'
    THEN postura IN ('a_favor', 'en_contra', 'sin_postura', 'no_habla_de_el') AND gravedad IN ('baja', 'media', 'alta')
      AND char_length(tema) BETWEEN 2 AND 40
    ELSE postura = '' AND tema = '' AND gravedad = '' END),
  CONSTRAINT analisis_total_dia_cantidad_valida CHECK (cantidad > 0),
  CONSTRAINT analisis_total_dia_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE analisis_total_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE analisis_total_dia FORCE ROW LEVEL SECURITY;

CREATE POLICY analisis_total_dia_agente_lee ON analisis_total_dia FOR SELECT TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_total_dia_agente_alta ON analisis_total_dia FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_total_dia_agente_cambio ON analisis_total_dia FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY analisis_total_dia_migrador_lee ON analisis_total_dia FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY analisis_total_dia_migrador_borra ON analisis_total_dia FOR DELETE TO vs010_migrador USING (true);
