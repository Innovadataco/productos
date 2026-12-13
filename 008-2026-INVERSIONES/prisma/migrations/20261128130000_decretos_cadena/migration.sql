-- D1 · M-1b (re-revisión de seguridad): la cadena de versiones de un decreto siempre es 1..n. ADITIVA: una función y un
-- disparador; no toca ni revisa filas.
--
-- Con INSERT de "version" (privilegios.sql), inv_app podía insertar, en una sola transacción, una carga de REGISTRO_DECRETOS, una
-- fila cruda con la llave de la v2 y un decreto v2 vigente que la usa, en una clave SIN versiones: pasa todos los candados de
-- *_decretos_integridad. Desde ahí `vigenteDeCadenaSana` (src/datos-oficiales/decretos/guardar.ts) da CADENA_ROTA para siempre y
-- inv_solo_retiro (solo inserción y retiro) impide arreglarlo. Un BEFORE INSERT lo cierra: para todo rol que NO tenga los
-- privilegios del dueño de la tabla (el patrón de *_instantes_base y *_decretos_integridad) rechaza una versión mayor que 1 si no
-- existe la anterior de la MISMA clave (instrumento, fecha de anuncio, tipo y cuota; lo resuelve el índice único
-- dividendo_decretado_version_key). El camino único siempre inserta la v1 y después la n+1 con la n ya guardada: pasa. El dueño
-- (el migrador y el CLI de decretos) queda fuera; el guardián del esquema detiene el despliegue si el disparador o la función cambian.
-- SECURITY INVOKER a propósito (dentro de una SECURITY DEFINER, current_user sería el dueño y nadie quedaría alcanzado), con
-- search_path fijo.
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION "inv_decretos_version_previa"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NEW.version > 1 AND NOT EXISTS (
    SELECT 1 FROM public.dividendo_decretado p
    WHERE p."instrumentoId" = NEW."instrumentoId" AND p."fechaAnuncio" = NEW."fechaAnuncio" AND p.tipo = NEW.tipo AND p.cuota = NEW.cuota
      AND p.version = NEW.version - 1
  ) THEN
    RAISE EXCEPTION '%: no se inserta una versión sin la anterior de su clave', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "dividendo_decretado_version_previa" BEFORE INSERT ON "dividendo_decretado" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_version_previa"();
