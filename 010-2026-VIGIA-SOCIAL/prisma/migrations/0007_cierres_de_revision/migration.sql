-- 010 · cierres de la revisión del PR 2. La aplica vs010_migrador.

-- La app ya no inscribe a nadie en un cliente: inscribir a un administrador de IDC como miembro apagaba la huella de sus
-- entradas. Las relaciones las crean los comandos, con el migrador. privilegios.sql ya no concede el permiso; se quita
-- también aquí para que no quede vivo entre la migración y los privilegios.
REVOKE INSERT ON TABLE usuario_cliente FROM vs010_app;

-- Un administrador de IDC deja huella SIEMPRE, sea o no miembro. CREATE OR REPLACE conserva el dueño y los permisos.
CREATE OR REPLACE FUNCTION vs010_entrar_cliente(p_cliente uuid, p_usuario uuid) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cliente AS c WHERE c.id = p_cliente AND c.estado = 'activo')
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

-- El autor de un parámetro es el usuario activo, como en la auditoría (mismo límite: lo fija la app).
DROP POLICY parametro_inquilino_alta ON parametro;
CREATE POLICY parametro_inquilino_alta ON parametro FOR INSERT TO vs010_app
  WITH CHECK (cliente_id = (SELECT vs010_cliente_actual())
              AND autor_id = (SELECT vs010_usuario_actual()));

-- La versión es la anterior más uno (o 1): nadie puede insertar la máxima y dejar la clave sin poder cambiarse. Corre
-- como quien inserta, que ve las filas de su cliente. Dos cambios a la vez calculan la misma y la clave única frena uno.
CREATE FUNCTION vs010_parametro_version() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  IF NEW.version IS DISTINCT FROM (
    SELECT coalesce(max(p.version), 0) + 1::bigint FROM public.parametro AS p
    WHERE p.cliente_id = NEW.cliente_id AND p.clave = NEW.clave
  ) THEN
    RAISE EXCEPTION 'la versión de un parámetro es la anterior más uno';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_parametro_version() FROM PUBLIC;
CREATE TRIGGER parametro_version_consecutiva BEFORE INSERT ON parametro
  FOR EACH ROW EXECUTE FUNCTION vs010_parametro_version();

-- El nombre se muestra y se registra: sin caracteres de control.
ALTER TABLE cliente ADD CONSTRAINT cliente_nombre_sin_control CHECK (nombre !~ '[\x01-\x1f\x7f-\x9f]');
