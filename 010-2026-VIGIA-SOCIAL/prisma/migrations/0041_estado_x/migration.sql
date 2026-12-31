-- 010 · el estado de la lectura de X por cliente: pausa y freno. La aplica vs010_migrador.

CREATE TABLE x_estado (
  cliente_id    uuid        NOT NULL,
  fallas        integer     NOT NULL DEFAULT 0,
  hasta         timestamptz,
  motivo        text,
  freno_dia     date,
  freno_sondeos integer,
  freno_proximo timestamptz,
  CONSTRAINT x_estado_pkey PRIMARY KEY (cliente_id),
  CONSTRAINT x_estado_fallas_validas CHECK (fallas BETWEEN 0 AND 1000),
  -- La lista de src/gasto/pausa.ts; una prueba de unidad exige que coincidan.
  CONSTRAINT x_estado_motivo_valido CHECK (
    motivo IN ('caida', 'respuesta_invalida', 'rechazo', 'interno', 'limite', 'sin_creditos', 'sin_permiso')),
  CONSTRAINT x_estado_freno_entero CHECK (num_nulls(freno_dia, freno_sondeos, freno_proximo) IN (0, 3)),
  CONSTRAINT x_estado_sondeos_validos CHECK (freno_sondeos >= 0),
  CONSTRAINT x_estado_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

ALTER TABLE x_estado ENABLE ROW LEVEL SECURITY;
ALTER TABLE x_estado FORCE ROW LEVEL SECURITY;

CREATE POLICY x_estado_inquilino_lee ON x_estado FOR SELECT TO vs010_app, vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_estado_inquilino_alta ON x_estado FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY x_estado_inquilino_cambio ON x_estado FOR UPDATE TO vs010_agente
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
