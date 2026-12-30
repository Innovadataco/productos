-- 010 · base mínima: la tabla de clientes (el inquilino) con seguridad por fila forzada.
-- La aplica vs010_migrador, dueño de todo; los roles existen antes (scripts/integracion.mjs).

-- Único sitio donde se lee el cliente activo. Sin fijar es NULL y no se ve ninguna fila; NULLIF porque, tras un
-- set_config local, la conexión reutilizada devuelve '' y no NULL.
-- Límite: la app puede fijar la variable; protege contra un olvido en el código, no contra una app comprometida.
CREATE FUNCTION vs010_cliente_actual() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid $$;

CREATE TABLE cliente (
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  estado    text        NOT NULL DEFAULT 'activo',
  creado_en timestamptz NOT NULL DEFAULT now(),
  baja_en   timestamptz,
  CONSTRAINT cliente_pkey PRIMARY KEY (id),
  CONSTRAINT cliente_estado_valido CHECK (estado IN ('activo', 'baja'))
);

ALTER TABLE cliente ENABLE ROW LEVEL SECURITY;
-- FORCE: el dueño también queda filtrado.
ALTER TABLE cliente FORCE ROW LEVEL SECURITY;

CREATE POLICY cliente_del_inquilino ON cliente
  USING (id = (SELECT vs010_cliente_actual()))
  WITH CHECK (id = (SELECT vs010_cliente_actual()));

-- Políticas del dueño, solo para lo que sus comandos hacen (sin FOR ALL).
CREATE POLICY cliente_migrador_lee ON cliente FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY cliente_migrador_alta ON cliente FOR INSERT TO vs010_migrador WITH CHECK (true);
