-- 010 · comprobación de la clave maestra: un texto fijo sellado con cada versión. Con ella el agente sabe si la clave que
-- tiene cargada es la de las llaves guardadas, antes de tocar nada. La aplica vs010_migrador.

CREATE TABLE clave_maestra_comprobacion (
  version   text        NOT NULL,
  sobre     jsonb       NOT NULL,
  creada_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT clave_maestra_comprobacion_pkey PRIMARY KEY (version),
  CONSTRAINT clave_maestra_comprobacion_version CHECK (version ~ '^v[1-9][0-9]{0,5}$'),
  -- La forma del sobre y que su `kid` sea la versión. El COALESCE: un nulo dentro no puede pasar el CHECK.
  CONSTRAINT clave_maestra_comprobacion_sobre CHECK (COALESCE(
    jsonb_typeof(sobre) = 'object' AND octet_length(sobre::text) <= 512
    AND sobre ?& ARRAY['v', 'kid', 'iv', 'tag', 'ct'] AND sobre - ARRAY['v', 'kid', 'iv', 'tag', 'ct'] = '{}'::jsonb
    AND sobre -> 'v' = '1'::jsonb AND sobre ->> 'kid' = version AND jsonb_typeof(sobre -> 'iv') = 'string'
    AND jsonb_typeof(sobre -> 'tag') = 'string' AND jsonb_typeof(sobre -> 'ct') = 'string', false))
);

-- No se cambia ni se borra: quien pudiera reemplazarla haría pasar otra clave por buena.
CREATE TRIGGER clave_maestra_comprobacion_sin_cambios BEFORE UPDATE OR DELETE ON clave_maestra_comprobacion
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();
CREATE TRIGGER clave_maestra_comprobacion_sin_vaciado BEFORE TRUNCATE ON clave_maestra_comprobacion
  FOR EACH STATEMENT EXECUTE FUNCTION vs010_solo_insercion();

ALTER TABLE clave_maestra_comprobacion ENABLE ROW LEVEL SECURITY;
ALTER TABLE clave_maestra_comprobacion FORCE ROW LEVEL SECURITY;

CREATE POLICY clave_maestra_comprobacion_agente_lee ON clave_maestra_comprobacion FOR SELECT TO vs010_agente
  USING (true);
CREATE POLICY clave_maestra_comprobacion_migrador_alta ON clave_maestra_comprobacion FOR INSERT TO vs010_migrador
  WITH CHECK (true);
CREATE POLICY clave_maestra_comprobacion_migrador_lee ON clave_maestra_comprobacion FOR SELECT TO vs010_migrador
  USING (true);
