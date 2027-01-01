-- 010 · el cliente activo lo valida la base: a la web ya no se le cree quién es ni de qué cliente. Presenta un pase de
-- lectura (`app.sesion`) y las dos cosas salen de la fila de esa sesión. La aplica vs010_migrador. Las políticas no se
-- reescriben.
--
-- El pase es sha256(prefijo || huella): no es el token ni la huella, y no sirve donde se pide la huella. El prefijo es
-- «vs010|pase|», como bytea literal porque el índice exige un cálculo inmutable; la web hace el mismo
-- (`src/sesion/token.ts`).

-- Interna: nadie la ejecuta. Sin pase, 0 filas, antes de cualquier otra comprobación. Un pase mal escrito o que no es de
-- una sesión en uso (viva, no inactiva y de una persona activa) es un error con código propio, VS001: callar daría 0
-- filas y parecería que no hay datos. Con un cliente que ya no le toca: el usuario sí, el cliente nulo. Solo en READ
-- COMMITTED: en otro nivel podría darse por abierta una ya cerrada. El error no lleva el pase.
CREATE FUNCTION vs010_sesion_del_pase()
  RETURNS TABLE (usuario uuid, cliente uuid)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_pase constant text := NULLIF(pg_catalog.current_setting('app.sesion', true), '');
  v_cliente uuid;
BEGIN
  IF v_pase IS NULL THEN
    RETURN;
  END IF;
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'una sesión solo se valida en READ COMMITTED: en otro nivel podría darse por viva una ya cerrada'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  -- La forma se mira antes de convertir: un pase mal escrito da el mismo error y no uno de conversión.
  IF v_pase !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'vs010: la sesión no está en uso' USING ERRCODE = 'VS001';
  END IF;
  SELECT v.de_usuario, v.en_cliente INTO usuario, v_cliente
  FROM public.sesion AS s CROSS JOIN LATERAL public.vs010_sesion_viva(s.huella) AS v
  WHERE pg_catalog.sha256('\x76733031307c706173657c'::bytea || s.huella) = pg_catalog.decode(v_pase, 'hex')
    AND NOT v.inactiva;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'vs010: la sesión no está en uso' USING ERRCODE = 'VS001';
  END IF;
  IF public.vs010_cliente_admitido(usuario, v_cliente) THEN
    cliente := v_cliente;
  END IF;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_del_pase() FROM PUBLIC;

-- Solo el agente queda exento, por session_user, y no llega a mirar el pase. A él se le responde como antes. Cualquier
-- otro rol, también uno futuro, necesita sesión; el migrador no la tiene y recibe nulo. Pasa a SECURITY DEFINER porque
-- la web no ejecuta la función interna. CREATE OR REPLACE conserva el dueño y los permisos.
CREATE OR REPLACE FUNCTION vs010_usuario_actual() RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE WHEN session_user IN ('vs010_agente')
      THEN NULLIF(pg_catalog.current_setting('app.usuario_id', true), '')::uuid
      ELSE (SELECT p.usuario FROM public.vs010_sesion_del_pase() AS p)
    END
  $$;

CREATE OR REPLACE FUNCTION vs010_cliente_actual() RETURNS uuid
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
    SELECT CASE WHEN session_user IN ('vs010_agente')
      THEN (SELECT c.id FROM public.cliente AS c
            WHERE c.id = NULLIF(pg_catalog.current_setting('app.cliente_id', true), '')::uuid AND c.estado = 'activo')
      ELSE (SELECT p.cliente FROM public.vs010_sesion_del_pase() AS p)
    END
  $$;

-- La sesión se busca por el mismo cálculo. Por expresión y no por columna: una generada reescribe la tabla y una normal
-- puede divergir. Frena las escrituras en `sesion` mientras dura la migración: va al final y con tope de espera, menor
-- que el de la web (5 s), para que lo que quede en cola detrás no le venza.
SET LOCAL lock_timeout = '3s';
CREATE UNIQUE INDEX sesion_pase_key ON sesion ((pg_catalog.sha256('\x76733031307c706173657c'::bytea || huella)));
