-- La TRM por el servicio de precios (tarea `trm`, PR series-trm): inv_precios inserta y retira vigencias de la TRM de la SFC en
-- valor_serie_oficial por el camino único (src/datos-oficiales/series/guardar.ts). Escrita a mano: schema.prisma no cambia (Prisma no
-- modela disparadores). ADITIVA: una función y un disparador; no toca ni revisa filas. Los GRANT por columna van en
-- docker/migrador/privilegios.sql (lista única: tests/unit/produccion/permisos-precios.ts).
--
-- A quién se aplica: a todo rol que NO tenga los privilegios del dueño de la tabla (pg_has_role … 'USAGE'), como en
-- *_precios_integridad: hoy, inv_precios; mañana, cualquier rol nuevo con escritura (falla cerrada). El dueño (inv_dueno: el migrador y
-- la vía B de importar-series) y el superusuario quedan fuera: pueden desactivar o borrar el disparador, así que no son la frontera; el
-- guardián del esquema (scripts/verificar-esquema.sql) detiene el siguiente despliegue si el disparador falta, cambia o queda
-- deshabilitado, si la función cambia, pasa a SECURITY DEFINER o pierde su search_path, o si inv_app o inv_precios son miembros del dueño.
-- SECURITY INVOKER a propósito: dentro de una SECURITY DEFINER, current_user sería el dueño y la regla no se aplicaría a nadie.
-- search_path = pg_catalog, pg_temp (no lee tablas de public; con pg_temp al final un objeto temporal nunca sombrea un operador).
-- Sin salida de escape por GUC: inv_precios podría fijar cualquiera con SET LOCAL. Los mensajes llevan solo el nombre de la regla,
-- nunca valores ni fechas.
--
-- Lo que acepta de inv_precios, y nada más (las constantes se copian de src/datos-oficiales/catalogo.ts; las compara
-- tests/unit/datos-oficiales/series-trm-migracion.test.ts):
--  - INSERT: serie TRM, fuente sfc:32sa-8pi3, valor entre 100 y 50000 (el rango de cordura del catálogo: un NaN, que PostgreSQL
--    ordena por encima de todo, también se frena), vigencia de a lo sumo 7 días contados (hasta − desde ≤ 6: MAX_DIAS_VIGENCIA_TRM
--    es 7), que empiece a lo sumo un día después de hoy (ADELANTO_TRM_DIAS es 1; hoy es el de Bogotá, UTC − 5 h, como en
--    *_precios_integridad), y nacida vigente. Otra serie u otra fuente es insufficient_privilege; lo demás, check_violation.
--    Cota inferior de fecha (40 días, sobre los 35 que la tarea `trm` vuelve a pedir: MARGEN_TRM_DIAS en
--    src/datos-oficiales/fuentes/actualizar-trm.ts): el INSERT rechaza hasta < hoy − 40 (check_violation) y el retiro rechaza una fila
--    vieja con hasta < hoy − 40 (insufficient_privilege). Sin esa cota, con la clave de inv_precios se podría retirar una TRM vigente de
--    cualquier fecha e insertar valores falsos en el hueco, y la tarea no lo corregiría nunca (solo reescribe hoy − 35 en adelante). El
--    retiro legítimo del planificador (los vigentes que solapan lo que reescribe) siempre tiene hasta ≥ hoy − 35, así que pasa con holgura.
--  - UPDATE: solo el retiro (inv_solo_retiro ya limita el UPDATE a marcar reemplazadoEn, una vez y con la hora de la base), solo de
--    filas de la TRM (el de otra serie es insufficient_privilege) y solo de filas con hasta ≥ hoy − 40. El retiro NO mira la fuente a
--    propósito: el planificador retira los vigentes solapados de cualquier fuente (p. ej. una TRM de BanRep cargada por la vía B), y sin eso
--    la exclusión impediría reemplazarla. Los permisos por columna ya le impiden cambiar otra cosa, y no tiene DELETE ni TRUNCATE.
-- Orden: PostgreSQL ejecuta los disparadores BEFORE por nombre, así que valor_serie_oficial_retiro corre antes que valor_serie_oficial_rol
-- (re va antes que ro); da igual, cada uno revisa lo suyo y ninguno depende de que el otro haya corrido.
--
-- Reversa por código (una migración aditiva no se revierte con Prisma; esto es lo que habría que correr como dueño):
--   DROP TRIGGER valor_serie_oficial_rol ON valor_serie_oficial;
--   DROP FUNCTION inv_valor_serie_oficial_rol();
-- (y quitar la fila de la función del guardián en scripts/verificar-esquema.sql, que de lo contrario detendría el siguiente despliegue).
--
-- Lo que NO cierra (riesgo residual): con la clave de inv_precios se puede insertar una TRM falsa dentro de la banda (100 a 50000), o
-- retirar TRM vigentes y dejar días sin vigencia (la historia queda, y la lectura los marca sin cubrir): la base no puede cotejar con la
-- SFC. Alcance real: se puede retirar y reemplazar por valores falsos dentro de la banda 100–50000 cualquier TRM de los últimos 40 días;
-- la tarea corrige lo de los últimos 35 días en su corrida siguiente, no lo más antiguo. La banda es un filtro de cordura, no una prueba
-- de verdad. Y una `hasta` falsa de hasta hoy + 7 (la vigencia admite 7 días contados) puede esconder la TRM atrasada hasta unos 10 días.
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION "inv_valor_serie_oficial_rol"() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, pg_temp AS $$
DECLARE
  hoy date := ((now() AT TIME ZONE 'UTC') - interval '5 hours')::date;
BEGIN
  IF pg_has_role((SELECT c.relowner FROM pg_catalog.pg_class c WHERE c.oid = TG_RELID), 'USAGE') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD."serie" IS DISTINCT FROM 'TRM' THEN
      RAISE EXCEPTION 'valor_serie_oficial: el servicio solo retira vigencias de la TRM' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF OLD."hasta" < hoy - 40 THEN
      RAISE EXCEPTION 'valor_serie_oficial: inv_precios solo retira vigencias de la TRM de los últimos 40 días' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."serie" IS DISTINCT FROM 'TRM' THEN
    RAISE EXCEPTION 'valor_serie_oficial: el servicio solo guarda la TRM' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."fuente" IS DISTINCT FROM 'sfc:32sa-8pi3' THEN
    RAISE EXCEPTION 'valor_serie_oficial: el servicio solo guarda la TRM de la SFC' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."reemplazadoEn" IS NOT NULL THEN
    RAISE EXCEPTION 'valor_serie_oficial: lo que se inserta nace vigente' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."valor" < 100 OR NEW."valor" > 50000 THEN
    RAISE EXCEPTION 'valor_serie_oficial: la TRM está fuera de la banda' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."hasta" - NEW."desde" > 6 THEN
    RAISE EXCEPTION 'valor_serie_oficial: la vigencia de la TRM es demasiado larga' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."desde" > hoy + 1 THEN
    RAISE EXCEPTION 'valor_serie_oficial: la TRM empieza más allá del adelanto permitido' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."hasta" < hoy - 40 THEN
    RAISE EXCEPTION 'valor_serie_oficial: la TRM es más antigua de lo que el servicio puede guardar' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "valor_serie_oficial_rol" BEFORE INSERT OR UPDATE ON "valor_serie_oficial" FOR EACH ROW EXECUTE FUNCTION "inv_valor_serie_oficial_rol"();
