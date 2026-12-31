-- 010 · mirar una sesión sin renovarla: para la actualización automática, que si no dejaría viva la sesión para siempre.
-- La aplica vs010_migrador.

-- Lo mismo que `vs010_sesion_validar` (0019) sin su parte de escritura: misma definición de viva, mismo cliente
-- admitido y mismo nivel exigido. STABLE: la base le prohíbe escribir y bloquear filas. Ve la foto de la sentencia que
-- la llama, y basta: a diferencia de validar, no espera a nadie antes de leer.
CREATE FUNCTION vs010_sesion_mirar(p_huella bytea)
  RETURNS TABLE (motivo text, usuario uuid, cliente uuid, vence timestamptz)
  LANGUAGE plpgsql STABLE SECURITY DEFINER
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  viva record;
BEGIN
  IF pg_catalog.current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'una sesión solo se valida en READ COMMITTED: en otro nivel podría darse por viva una ya cerrada'
      USING ERRCODE = 'feature_not_supported';
  END IF;
  SELECT * INTO viva FROM public.vs010_sesion_viva(p_huella);
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF viva.inactiva THEN
    motivo := 'inactividad';
    RETURN NEXT;
    RETURN;
  END IF;
  usuario := viva.de_usuario;
  vence := viva.vence_el;
  IF public.vs010_cliente_admitido(viva.de_usuario, viva.en_cliente) THEN
    cliente := viva.en_cliente;
  END IF;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION vs010_sesion_mirar(bytea) FROM PUBLIC;
