-- 010 · entrada solo del usuario activo, nombre sin controles de dirección y autor del cliente. La aplica vs010_migrador.

-- p_usuario tiene que ser el usuario activo (con NULL la comparación no es verdadera y cae al error, sin huella). La app
-- fija ese usuario: mismo límite que app.cliente_id. CREATE OR REPLACE conserva el dueño y los permisos.
CREATE OR REPLACE FUNCTION vs010_entrar_cliente(p_cliente uuid, p_usuario uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF p_usuario = public.vs010_usuario_actual()
     AND EXISTS (SELECT 1 FROM public.cliente AS c WHERE c.id = p_cliente AND c.estado = 'activo')
     AND EXISTS (SELECT 1 FROM public.usuario AS u WHERE u.id = p_usuario AND u.estado = 'activo') THEN
    IF EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = p_usuario) THEN
      INSERT INTO public.auditoria (cliente_id, actor_id, accion) VALUES (p_cliente, p_usuario, 'ENTRADA_ADMIN');
      RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM public.usuario_cliente AS r WHERE r.cliente_id = p_cliente AND r.usuario_id = p_usuario) THEN
      RETURN;
    END IF;
  END IF;
  RAISE EXCEPTION 'usuario sin derecho a entrar a ese cliente' USING ERRCODE = 'insufficient_privilege';
END
$$;

-- Separadores de línea y controles de dirección del texto: permiten que un nombre se lea distinto de como es.
ALTER TABLE cliente ADD CONSTRAINT cliente_nombre_sin_direccion
  CHECK (nombre !~ '[\u200e\u200f\u2028-\u202e\u2066-\u2069]');

-- El autor tiene que ser miembro del cliente actual o administrador de IDC. Es una función porque la app no lee
-- administrador_idc; no recibe argumentos: solo contesta sobre el cliente y el usuario activos.
CREATE FUNCTION vs010_autor_habilitado() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT EXISTS (SELECT 1 FROM public.usuario_cliente AS r
                   WHERE r.cliente_id = public.vs010_cliente_actual() AND r.usuario_id = public.vs010_usuario_actual())
        OR EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = public.vs010_usuario_actual())
  $$;
REVOKE ALL ON FUNCTION vs010_autor_habilitado() FROM PUBLIC;

DROP POLICY parametro_inquilino_alta ON parametro;
CREATE POLICY parametro_inquilino_alta ON parametro FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual())
              AND autor_id = (SELECT vs010_usuario_actual())
              AND (SELECT vs010_autor_habilitado()));
