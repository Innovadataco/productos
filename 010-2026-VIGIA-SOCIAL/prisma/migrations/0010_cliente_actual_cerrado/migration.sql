-- 010 · el cliente activo falla cerrado: cliente y usuario activos y con relación. La aplica vs010_migrador.
--
-- Las políticas publicadas ya usan (SELECT vs010_cliente_actual()): no se reescriben, se evalúa en cada sentencia.
-- SECURITY DEFINER porque la app no lee administrador_idc y el agente no lee cliente ni usuario. Corre como el
-- migrador, que lee esas cuatro tablas por sus políticas (USING true), así que no hay recursión.
--
-- Exentos de tener usuario: una lista explícita, comparada con session_user (dentro de una DEFINER current_user es el
-- dueño). Cualquier otro rol, también uno futuro, necesita usuario.
--   · vs010_agente: es un proceso, no una persona; no hay usuario que fijar. El cliente tiene que seguir activo.
-- vs010_migrador no está: ningún comando ni función suya como sesión necesita el cliente activo (sus políticas no lo
-- usan). CREATE OR REPLACE conserva el dueño y los permisos.
CREATE OR REPLACE FUNCTION vs010_cliente_actual() RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT c.id FROM public.cliente AS c
    WHERE c.id = NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid
      AND c.estado = 'activo'
      AND (session_user IN ('vs010_agente')
           OR EXISTS (
             SELECT 1 FROM public.usuario AS u
             WHERE u.id = public.vs010_usuario_actual()
               AND u.estado = 'activo'
               AND (EXISTS (SELECT 1 FROM public.usuario_cliente AS r WHERE r.cliente_id = c.id AND r.usuario_id = u.id)
                    OR EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = u.id))))
  $$;
REVOKE ALL ON FUNCTION vs010_cliente_actual() FROM PUBLIC;

-- El autor, además, tiene que estar activo.
CREATE OR REPLACE FUNCTION vs010_autor_habilitado() RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT EXISTS (
      SELECT 1 FROM public.usuario AS u
      WHERE u.id = public.vs010_usuario_actual()
        AND u.estado = 'activo'
        AND (EXISTS (SELECT 1 FROM public.usuario_cliente AS r
                     WHERE r.cliente_id = (SELECT public.vs010_cliente_actual()) AND r.usuario_id = u.id)
             OR EXISTS (SELECT 1 FROM public.administrador_idc AS a WHERE a.usuario_id = u.id)))
  $$;
