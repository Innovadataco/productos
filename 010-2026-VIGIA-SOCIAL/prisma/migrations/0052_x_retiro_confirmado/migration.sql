-- 010 · lo que X contestó al retirar un permiso, y cuándo consta que dejó de servir. La aplica vs010_migrador.

ALTER TABLE x_autorizacion
  -- Cuándo X confirmó cada retiro con `revoked: true`, el último estado HTTP y el nombre del error (nunca su descripción).
  ADD COLUMN retiro_renovacion_en       timestamptz,
  ADD COLUMN retiro_renovacion_estado   smallint,
  ADD COLUMN retiro_renovacion_error    text,
  ADD COLUMN retiro_acceso_en           timestamptz,
  ADD COLUMN retiro_acceso_estado       smallint,
  ADD COLUMN retiro_acceso_error        text,
  -- La última pregunta a X con el acceso retirado. Con hora y sin estado, no se supo.
  ADD COLUMN retiro_comprobacion_en     timestamptz,
  ADD COLUMN retiro_comprobacion_estado smallint,
  ADD CONSTRAINT x_autorizacion_retiro_segun_estado CHECK (estado IN ('por_retirar', 'cerrada')
    OR num_nonnulls(retiro_renovacion_en, retiro_renovacion_estado, retiro_renovacion_error, retiro_acceso_en,
      retiro_acceso_estado, retiro_acceso_error, retiro_comprobacion_en, retiro_comprobacion_estado) = 0),
  ADD CONSTRAINT x_autorizacion_retiro_renovacion CHECK (
    (retiro_renovacion_en IS NULL
      OR (COALESCE(retiro_renovacion_estado BETWEEN 200 AND 299, false) AND retiro_renovacion_error IS NULL))
    AND (retiro_renovacion_estado IS NULL OR retiro_renovacion_estado BETWEEN 200 AND 599)
    AND (retiro_renovacion_error IS NULL
      OR (retiro_renovacion_error ~ '^[a-z_]{1,40}$' AND retiro_renovacion_estado IS NOT NULL))),
  ADD CONSTRAINT x_autorizacion_retiro_acceso CHECK (
    (retiro_acceso_en IS NULL
      OR (COALESCE(retiro_acceso_estado BETWEEN 200 AND 299, false) AND retiro_acceso_error IS NULL))
    AND (retiro_acceso_estado IS NULL OR retiro_acceso_estado BETWEEN 200 AND 599)
    AND (retiro_acceso_error IS NULL
      OR (retiro_acceso_error ~ '^[a-z_]{1,40}$' AND retiro_acceso_estado IS NOT NULL))),
  ADD CONSTRAINT x_autorizacion_retiro_comprobacion CHECK (retiro_comprobacion_estado IS NULL
    OR (retiro_comprobacion_estado BETWEEN 200 AND 599 AND retiro_comprobacion_en IS NOT NULL)),
  -- Una fecha que quien lee no puede convertir rompe la lectura de todas las filas del cliente (0047).
  ADD CONSTRAINT x_autorizacion_retiro_legible CHECK (
    (retiro_renovacion_en IS NULL OR retiro_renovacion_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00')
    AND (retiro_acceso_en IS NULL OR retiro_acceso_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00')
    AND (retiro_comprobacion_en IS NULL
      OR retiro_comprobacion_en BETWEEN '0001-01-01 00:00:00+00' AND '9999-12-31 23:59:59+00'));

-- Las mismas reglas que src/conexion-x/constancia.ts. Corre después de `x_autorizacion_paso` (los disparadores van por
-- nombre), así que aquí el paso de estado y la versión del permiso ya son válidos.
CREATE FUNCTION vs010_x_autorizacion_retiro() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
BEGIN
  -- Lo que se dijo de un permiso no vale para el siguiente, ni para un retiro que empieza. Subir la versión sin
  -- guardar otro permiso no es uno nuevo.
  IF NEW.estado = 'por_retirar' AND (OLD.estado <> 'por_retirar'
      OR (NEW.token_version > OLD.token_version AND NEW.permiso_sobre IS DISTINCT FROM OLD.permiso_sobre)) THEN
    NEW.retiro_renovacion_en := NULL;
    NEW.retiro_renovacion_estado := NULL;
    NEW.retiro_renovacion_error := NULL;
    NEW.retiro_acceso_en := NULL;
    NEW.retiro_acceso_estado := NULL;
    NEW.retiro_acceso_error := NULL;
    NEW.retiro_comprobacion_en := NULL;
    NEW.retiro_comprobacion_estado := NULL;
  ELSIF ROW(NEW.retiro_renovacion_en, NEW.retiro_renovacion_estado, NEW.retiro_renovacion_error, NEW.retiro_acceso_en,
      NEW.retiro_acceso_estado, NEW.retiro_acceso_error, NEW.retiro_comprobacion_en, NEW.retiro_comprobacion_estado)
    IS DISTINCT FROM ROW(OLD.retiro_renovacion_en, OLD.retiro_renovacion_estado, OLD.retiro_renovacion_error,
      OLD.retiro_acceso_en, OLD.retiro_acceso_estado, OLD.retiro_acceso_error, OLD.retiro_comprobacion_en,
      OLD.retiro_comprobacion_estado) THEN
    IF session_user <> 'vs010_agente' OR OLD.estado <> 'por_retirar' THEN
      RAISE EXCEPTION 'vs010: lo que X contestó a un retiro solo lo anota el agente' USING ERRCODE = 'check_violation';
    END IF;
    -- Lo confirmado solo se anula entero, y solo porque una comprobación nueva mostró que el acceso todavía sirve.
    IF ((OLD.retiro_renovacion_en IS NOT NULL AND ROW(NEW.retiro_renovacion_en, NEW.retiro_renovacion_estado)
          IS DISTINCT FROM ROW(OLD.retiro_renovacion_en, OLD.retiro_renovacion_estado))
        OR (OLD.retiro_acceso_en IS NOT NULL AND ROW(NEW.retiro_acceso_en, NEW.retiro_acceso_estado)
          IS DISTINCT FROM ROW(OLD.retiro_acceso_en, OLD.retiro_acceso_estado)))
       AND NOT COALESCE(NEW.retiro_renovacion_en IS NULL AND NEW.retiro_acceso_en IS NULL
         AND NEW.retiro_comprobacion_estado BETWEEN 200 AND 299
         AND NEW.retiro_comprobacion_en IS DISTINCT FROM OLD.retiro_comprobacion_en, false) THEN
      RAISE EXCEPTION 'vs010: un retiro confirmado no se borra' USING ERRCODE = 'check_violation';
    END IF;
    -- Y una comprobación nueva que muestra que sirve, obliga a anularlo.
    IF NEW.retiro_comprobacion_estado BETWEEN 200 AND 299
       AND ROW(NEW.retiro_comprobacion_en, NEW.retiro_comprobacion_estado)
         IS DISTINCT FROM ROW(OLD.retiro_comprobacion_en, OLD.retiro_comprobacion_estado)
       AND num_nonnulls(NEW.retiro_renovacion_en, NEW.retiro_acceso_en) > 0 THEN
      RAISE EXCEPTION 'vs010: si el acceso todavía sirve, lo confirmado no vale' USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  -- Sin comprobar, cerrar exige dejar dicho que hay que revisar en X. Los 5 minutos son el margen de
  -- AJUSTES_CONEXION: un acceso a punto de vencer da 401 por sí solo.
  IF OLD.estado = 'por_retirar' AND NEW.estado = 'cerrada' AND NOT NEW.revisar_en_x
     AND NOT COALESCE(NEW.retiro_comprobacion_estado = 401
       AND NEW.retiro_comprobacion_en >= NEW.retiro_renovacion_en
       AND NEW.retiro_comprobacion_en >= NEW.retiro_acceso_en
       AND NEW.retiro_comprobacion_en <= OLD.acceso_vence_en - interval '5 minutes', false) THEN
    RAISE EXCEPTION 'vs010: un retiro sin comprobar se cierra a revisar en X' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION vs010_x_autorizacion_retiro() FROM PUBLIC;
CREATE TRIGGER x_autorizacion_retiro BEFORE UPDATE ON x_autorizacion
  FOR EACH ROW EXECUTE FUNCTION vs010_x_autorizacion_retiro();
