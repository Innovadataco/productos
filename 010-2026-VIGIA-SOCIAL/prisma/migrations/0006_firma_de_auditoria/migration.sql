-- 010 · cada rol audita solo lo suyo, y a un cliente de baja no entra nadie. La aplica vs010_migrador.

-- Lista cerrada de acciones. La app y el agente tienen cada uno las suyas (políticas de abajo); la entrada del
-- administrador, las altas y las bajas las escriben solo el migrador y las funciones DEFINER, que corren como él.
ALTER TABLE auditoria DROP CONSTRAINT auditoria_accion_valida;
ALTER TABLE auditoria ADD CONSTRAINT auditoria_accion_valida
  CHECK (accion IN ('ENTRADA_ADMIN', 'ALTA_CLIENTE', 'ALTA_USUARIO', 'ALTA_ADMIN', 'BAJA_CLIENTE',
                    'CAMBIO_PARAMETRO', 'LECTURA_EJECUTADA'));

DROP POLICY auditoria_inquilino_alta ON auditoria;
-- La app firma siempre con su usuario activo (sin usuario fijado no escribe). El usuario lo fija ella: protege contra
-- un olvido en el código, no contra una app comprometida.
CREATE POLICY auditoria_app_alta ON auditoria FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual())
              AND accion IN ('CAMBIO_PARAMETRO')
              AND actor_id = (SELECT vs010_usuario_actual()));
-- El agente no es un usuario: no firma por ninguno.
CREATE POLICY auditoria_agente_alta ON auditoria FOR INSERT TO vs010_agente
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual())
              AND accion IN ('LECTURA_EJECUTADA')
              AND actor_id IS NULL);

-- Igual que la de la migración de auditoría, y además exige que el cliente esté activo, para miembros y
-- administradores. El mensaje es el mismo: no dice si el cliente existe o está de baja. CREATE OR REPLACE conserva
-- el dueño y los permisos.
CREATE OR REPLACE FUNCTION vs010_entrar_cliente(p_cliente uuid, p_usuario uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cliente AS c WHERE c.id = p_cliente AND c.estado = 'activo')
     AND EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = p_usuario AND u.estado = 'activo') THEN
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
