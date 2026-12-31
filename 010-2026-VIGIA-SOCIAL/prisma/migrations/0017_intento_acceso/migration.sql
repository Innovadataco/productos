-- 010 · cuántas veces falló una llave o un enlace que existen, por hora. La aplica vs010_migrador.
-- No bloquea nada y no guarda direcciones ni nada de lo que llegó: solo ids y listas cerradas.

CREATE TABLE intento_acceso (
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  hora      timestamptz NOT NULL,
  operacion text        NOT NULL,
  motivo    text        NOT NULL,
  -- Sin llaves foráneas: la purga de enlaces no tiene que mirar aquí.
  llave_id  uuid,
  enlace_id uuid,
  cantidad  integer     NOT NULL,
  CONSTRAINT intento_acceso_pkey PRIMARY KEY (id),
  CONSTRAINT intento_acceso_operacion_lista CHECK (operacion IN ('registro', 'entrada')),
  -- La misma lista que `Motivo` en src/acceso/fallos.ts: tests/integracion/acceso-tablas.test.ts las compara.
  CONSTRAINT intento_acceso_motivo_lista CHECK (motivo IN (
    'configuracion', 'respuesta_no_valida', 'firma_no_valida', 'formato_no_admitido', 'origen_cruzado',
    'identidad_no_coincide', 'contador', 'equipo_no_sirve', 'forma', 'origen', 'reto', 'enlace', 'llave', 'cupo',
    'sin_respuesta', 'base', 'otro')),
  CONSTRAINT intento_acceso_un_solo_objeto CHECK (num_nonnulls(llave_id, enlace_id) = 1),
  CONSTRAINT intento_acceso_cantidad_positiva CHECK (cantidad > 0)
);
CREATE UNIQUE INDEX intento_acceso_unico ON intento_acceso (hora, operacion, motivo, llave_id, enlace_id)
  NULLS NOT DISTINCT;

ALTER TABLE intento_acceso ENABLE ROW LEVEL SECURITY;
ALTER TABLE intento_acceso FORCE ROW LEVEL SECURITY;
CREATE POLICY intento_acceso_migrador_lee ON intento_acceso FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY intento_acceso_migrador_alta ON intento_acceso FOR INSERT TO vs010_migrador WITH CHECK (true);
CREATE POLICY intento_acceso_migrador_cambio ON intento_acceso FOR UPDATE TO vs010_migrador USING (true) WITH CHECK (true);
