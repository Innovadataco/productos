-- D1 · integridad de lo que escribe inv_app para los decretos (ronda de seguridad). ADITIVA: cuatro funciones y cuatro
-- disparadores; no toca ni revisa filas.
--
-- A1 · inv_app tiene INSERT por columna en carga_archivo, fila_fuente y fila_de_carga (privilegios.sql) porque el camino único de
-- los decretos (src/datos-oficiales/decretos/guardar.ts) las escribe. Por columna no basta: podía insertar filas de CUALQUIER
-- fuente. Una fila_fuente sembrada con la llave natural de una fila futura de Trii o del FIC hace que la importación real la
-- trate como ya vista y la salte sin avisar (src/importacion/trii/guardar.ts, src/fondo/rendimientos/guardar.ts), y una carga
-- REVERTIDO o VALIDANDO confunde el estado de las cargas. Tres disparadores BEFORE INSERT lo cierran para todo rol que NO
-- tenga los privilegios del dueño de la tabla (el patrón de *_instantes_base: pg_has_role(relowner, 'USAGE')):
--   carga_archivo  · tipoFuente = REGISTRO_DECRETOS y estado = CARGADO;
--   fila_fuente    · tipoFuente = REGISTRO_DECRETOS y su primera carga también;
--   fila_de_carga  · la carga y la fila, de REGISTRO_DECRETOS.
-- El dueño (inv_dueno: el migrador, el CLI de decretos y las importaciones reales de Trii, A&V y el FIC por la vía B) y el
-- superusuario quedan fuera: pueden insertar lo de siempre. Ellos pueden deshabilitar o borrar un disparador, así que no son la
-- frontera: el guardián del esquema (scripts/verificar-esquema.sql) detiene el siguiente despliegue si un disparador falta,
-- cambia o queda deshabilitado, o si una función cambia, pasa a SECURITY DEFINER o recibe otro SET.
--
-- M1 · inv_app tiene UPDATE de "reemplazadoEn" en dividendo_decretado: con él podía retirar una versión vigente sin crear su
-- sucesora (el decreto desaparecería de las lecturas, que solo miran las vigentes). Un CONSTRAINT TRIGGER DEFERRABLE INITIALLY
-- DEFERRED AFTER UPDATE exige, al cerrar la transacción y para quien no es el dueño, una versión vigente con la misma clave y la
-- versión siguiente. El camino único retira e inserta la sucesora en la misma transacción: pasa; un UPDATE suelto, no.
--
-- M-1 (la fila sembrada por adelantado) · la llave natural de una fila cruda de decretos es determinista y sale de datos públicos
-- (sha256 de fuente, especie, tipo, anuncio, cuota y versión: guardar.ts). Con INSERT en fila_fuente, inv_app podía sembrar las
-- de las versiones N+1…N+k y el camino único (y el CLI) daría P2002 para siempre: es de solo inserción, no se deshace. Dos
-- candados: (1) la carga de una fila o de una «vista» debe ser de ESTA transacción (xmin de la carga = xid de la transacción
-- actual: una carga ya confirmada no sirve, y tampoco una fila colgada de ella); (2) un CONSTRAINT TRIGGER diferido exige, al
-- cerrar, un decreto que USE la fila (filaFuenteId) y cuya llave natural recalculada aquí (el mismo JSON y sha256 de guardar.ts)
-- sea la de la fila: no basta un decreto cualquiera para tapar una llave ajena. Lo que sí puede un inv_app comprometido es
-- insertar un decreto falso con esa llave (el riesgo residual de privilegios.sql), no bloquear en silencio el de otro.
--
-- SECURITY INVOKER a propósito (dentro de una SECURITY DEFINER, current_user sería el dueño y nadie quedaría alcanzado), con
-- search_path fijo (pg_catalog primero: ningún objeto de public o de pg_temp tapa un operador ni una función).
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION "inv_decretos_carga_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NEW."tipoFuente" IS DISTINCT FROM 'REGISTRO_DECRETOS' OR NEW.estado IS DISTINCT FROM 'CARGADO' THEN
    RAISE EXCEPTION '%: solo se inserta una carga CARGADO de REGISTRO_DECRETOS', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "inv_decretos_fila_fuente_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NEW."tipoFuente" IS DISTINCT FROM 'REGISTRO_DECRETOS' OR NOT EXISTS (
    SELECT 1 FROM public.carga_archivo k WHERE k.id = NEW."primeraCargaId" AND k."tipoFuente" = 'REGISTRO_DECRETOS'
      AND k.xmin OPERATOR(pg_catalog.=) pg_catalog.pg_current_xact_id()::pg_catalog.xid
  ) THEN
    RAISE EXCEPTION '%: solo se inserta una fila de REGISTRO_DECRETOS, de una carga de REGISTRO_DECRETOS de esta misma transacción', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "inv_decretos_fila_de_carga_insercion"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.carga_archivo k WHERE k.id = NEW."cargaId" AND k."tipoFuente" = 'REGISTRO_DECRETOS'
      AND k.xmin OPERATOR(pg_catalog.=) pg_catalog.pg_current_xact_id()::pg_catalog.xid
  ) OR (SELECT f."tipoFuente" FROM public.fila_fuente f WHERE f.id = NEW."filaFuenteId") IS DISTINCT FROM 'REGISTRO_DECRETOS' THEN
    RAISE EXCEPTION '%: solo se junta una carga de esta transacción con una fila de REGISTRO_DECRETOS', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION "inv_decretos_retiro_sucesor"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NULL;
  END IF;
  IF OLD."reemplazadoEn" IS NULL AND NEW."reemplazadoEn" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.dividendo_decretado s
    WHERE s."instrumentoId" = NEW."instrumentoId" AND s."fechaAnuncio" = NEW."fechaAnuncio" AND s.tipo = NEW.tipo AND s.cuota = NEW.cuota
      AND s.version = NEW.version + 1 AND s."reemplazadoEn" IS NULL
  ) THEN
    RAISE EXCEPTION '%: no se retira una versión sin crear la siguiente', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION "inv_decretos_fila_fuente_usada"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF pg_catalog.pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid OPERATOR(pg_catalog.=) TG_RELID), 'USAGE') THEN
    RETURN NULL;
  END IF;
  IF NEW."tipoFuente" = 'REGISTRO_DECRETOS' AND NOT EXISTS (
    SELECT 1 FROM public.dividendo_decretado d
    WHERE d."filaFuenteId" = NEW.id
      AND NEW."claveNatural" = encode(sha256(convert_to(
        '["REGISTRO_DECRETOS",' || to_json(d."instrumentoId")::text || ',' || to_json(d.tipo::text)::text || ','
        || to_json(to_char(d."fechaAnuncio", 'YYYY-MM-DD'))::text || ',' || d.cuota || ',' || d.version || ']', 'UTF8')), 'hex')
  ) THEN
    RAISE EXCEPTION '%: una fila de REGISTRO_DECRETOS solo existe si un decreto la usa con su llave natural', TG_TABLE_NAME USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "carga_archivo_decretos_insercion" BEFORE INSERT ON "carga_archivo" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_carga_insercion"();
CREATE TRIGGER "fila_fuente_decretos_insercion" BEFORE INSERT ON "fila_fuente" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_fuente_insercion"();
CREATE TRIGGER "fila_de_carga_decretos_insercion" BEFORE INSERT ON "fila_de_carga" FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_de_carga_insercion"();
CREATE CONSTRAINT TRIGGER "dividendo_decretado_retiro_sucesor"
  AFTER UPDATE ON "dividendo_decretado"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "inv_decretos_retiro_sucesor"();
CREATE CONSTRAINT TRIGGER "fila_fuente_decretos_usada"
  AFTER INSERT ON "fila_fuente"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "inv_decretos_fila_fuente_usada"();
