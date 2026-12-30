-- 010 · usuarios, administradores de IDC y relación usuario–cliente, con seguridad por fila forzada.
-- La aplica vs010_migrador. Las políticas del migrador son solo las de lo que sus comandos hacen (sin FOR ALL).

-- Identidad del inquilino, la que el administrador necesita antes de que exista ningún parámetro. No es un valor
-- operativo. Sin omisión: todavía no hay filas en ninguna base.
ALTER TABLE cliente ADD COLUMN nombre text NOT NULL;
ALTER TABLE cliente ADD CONSTRAINT cliente_nombre_valido CHECK (char_length(nombre) BETWEEN 1 AND 120);

-- La política del inquilino de la migración inicial valía para todos los roles, también el migrador: queda solo para quien la usa.
ALTER POLICY cliente_del_inquilino ON cliente TO vs010_app, vs010_agente;

-- El usuario activo, con el mismo límite que vs010_cliente_actual(): la app puede fijarlo.
CREATE FUNCTION vs010_usuario_actual() RETURNS uuid
  LANGUAGE sql STABLE
  AS $$ SELECT NULLIF(pg_catalog.current_setting('app.usuario_id', true), '')::uuid $$;

CREATE TABLE usuario (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  correo     text        NOT NULL,
  clave_hash text,
  estado     text        NOT NULL DEFAULT 'activo',
  creado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usuario_pkey PRIMARY KEY (id),
  CONSTRAINT usuario_correo_valido CHECK (correo <> '' AND correo = lower(correo)),
  CONSTRAINT usuario_estado_valido CHECK (estado IN ('activo', 'baja'))
);
CREATE UNIQUE INDEX usuario_correo_key ON usuario (correo);

-- Condición global de IDC, no de un cliente. Ni la app ni el agente la leen ni la escriben.
CREATE TABLE administrador_idc (
  usuario_id uuid        NOT NULL,
  creado_en  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT administrador_idc_pkey PRIMARY KEY (usuario_id),
  CONSTRAINT administrador_idc_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE usuario_cliente (
  cliente_id uuid NOT NULL,
  usuario_id uuid NOT NULL,
  rol        text NOT NULL,
  CONSTRAINT usuario_cliente_pkey PRIMARY KEY (cliente_id, usuario_id),
  CONSTRAINT usuario_cliente_rol_valido CHECK (rol <> ''),
  CONSTRAINT usuario_cliente_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT usuario_cliente_usuario_id_fkey FOREIGN KEY (usuario_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX usuario_cliente_usuario_id_idx ON usuario_cliente (usuario_id);

ALTER TABLE usuario ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario FORCE ROW LEVEL SECURITY;
ALTER TABLE administrador_idc ENABLE ROW LEVEL SECURITY;
ALTER TABLE administrador_idc FORCE ROW LEVEL SECURITY;
ALTER TABLE usuario_cliente ENABLE ROW LEVEL SECURITY;
ALTER TABLE usuario_cliente FORCE ROW LEVEL SECURITY;

CREATE POLICY usuario_propio ON usuario FOR SELECT TO vs010_app USING (id = vs010_usuario_actual());
CREATE POLICY usuario_migrador_lee ON usuario FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY usuario_migrador_alta ON usuario FOR INSERT TO vs010_migrador WITH CHECK (true);

CREATE POLICY administrador_idc_migrador_lee ON administrador_idc FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY administrador_idc_migrador_alta ON administrador_idc FOR INSERT TO vs010_migrador WITH CHECK (true);

-- Escribir: solo en el cliente activo. Leer, además, las propias relaciones: la segunda política no tiene WITH CHECK,
-- así que nadie se inscribe solo en otro cliente.
CREATE POLICY usuario_cliente_del_inquilino ON usuario_cliente TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()))
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY usuario_cliente_propias ON usuario_cliente FOR SELECT TO vs010_app
  USING (usuario_id = (SELECT vs010_usuario_actual()));
CREATE POLICY usuario_cliente_migrador_lee ON usuario_cliente FOR SELECT TO vs010_migrador USING (true);
CREATE POLICY usuario_cliente_migrador_alta ON usuario_cliente FOR INSERT TO vs010_migrador WITH CHECK (true);

-- El agente necesita saber qué clientes atender sin poder leer la tabla. Corre como su dueño (el migrador, que con
-- FORCE solo lee por su política) y devuelve solo ids.
CREATE FUNCTION vs010_clientes_activos() RETURNS SETOF uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$ SELECT c.id FROM public.cliente AS c WHERE c.estado = 'activo' $$;

-- Desde que existen, sin permiso para PUBLIC (privilegios.sql corre después).
REVOKE ALL ON FUNCTION vs010_usuario_actual() FROM PUBLIC;
REVOKE ALL ON FUNCTION vs010_clientes_activos() FROM PUBLIC;
