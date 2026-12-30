-- 010 · auditoría de solo inserción y entrada del administrador de IDC a un cliente. La aplica vs010_migrador.

-- Frena UPDATE, DELETE y TRUNCATE a cualquiera, también al dueño y al superusuario. Por sentencia: con FORCE, un
-- disparador por fila no salta si las políticas no dejan ver ninguna. El dueño solo puede quitarlo cambiando el
-- esquema, y eso va por una migración revisada.
CREATE FUNCTION vs010_solo_insercion() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$ BEGIN RAISE EXCEPTION '% es de solo inserción', TG_TABLE_NAME; END $$;
REVOKE ALL ON FUNCTION vs010_solo_insercion() FROM PUBLIC;

CREATE TABLE auditoria (
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  -- transaction_timestamp() es now() con otro nombre: así Prisma lo deja a la base y no manda la hora él mismo
  -- (la app no tiene permiso sobre esta columna).
  en         timestamptz NOT NULL DEFAULT transaction_timestamp(),
  cliente_id uuid        NOT NULL,
  actor_id   uuid,
  accion     text        NOT NULL,
  detalle    jsonb,
  CONSTRAINT auditoria_pkey PRIMARY KEY (id),
  CONSTRAINT auditoria_accion_valida
    CHECK (accion IN ('ENTRADA_ADMIN', 'ALTA_CLIENTE', 'ALTA_USUARIO', 'ALTA_ADMIN', 'BAJA_CLIENTE')),
  CONSTRAINT auditoria_cliente_id_fkey FOREIGN KEY (cliente_id)
    REFERENCES cliente (id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT auditoria_actor_id_fkey FOREIGN KEY (actor_id)
    REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT
);
CREATE INDEX auditoria_cliente_id_en_idx ON auditoria (cliente_id, en);

CREATE TRIGGER auditoria_sin_cambios BEFORE UPDATE OR DELETE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();
CREATE TRIGGER auditoria_sin_vaciado BEFORE TRUNCATE ON auditoria
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();

ALTER TABLE auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE auditoria FORCE ROW LEVEL SECURITY;

CREATE POLICY auditoria_inquilino_alta ON auditoria FOR INSERT TO vs010_app, vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual()));
CREATE POLICY auditoria_inquilino_lee ON auditoria FOR SELECT TO vs010_app
  USING (cliente_id = (SELECT vs010_cliente_actual()));
-- Los comandos y vs010_entrar_cliente dejan huella como el migrador.
CREATE POLICY auditoria_migrador_alta ON auditoria FOR INSERT TO vs010_migrador WITH CHECK (true);

-- Comprueba el derecho a entrar y, si es un administrador de IDC que no es miembro, deja la huella. No fija el
-- cliente: se llama en su propia transacción, se confirma, y el trabajo va en otra (conCliente). Así un ROLLBACK
-- del trabajo no borra la entrada. p_usuario lo dice la app: el mismo límite que app.cliente_id.
CREATE FUNCTION vs010_entrar_cliente(p_cliente uuid, p_usuario uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = p_usuario AND u.estado = 'activo') THEN
    IF EXISTS (SELECT 1 FROM public.usuario_cliente AS r WHERE r.cliente_id = p_cliente AND r.usuario_id = p_usuario) THEN
      RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = p_usuario) THEN
      INSERT INTO public.auditoria (cliente_id, actor_id, accion) VALUES (p_cliente, p_usuario, 'ENTRADA_ADMIN');
      RETURN;
    END IF;
  END IF;
  RAISE EXCEPTION 'usuario sin derecho a entrar a ese cliente' USING ERRCODE = 'insufficient_privilege';
END
$$;
REVOKE ALL ON FUNCTION vs010_entrar_cliente(uuid, uuid) FROM PUBLIC;
