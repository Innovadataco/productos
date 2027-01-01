-- 010 · la configuración no puede callar las alertas: la web deja de escribir parámetros y la base valida cada valor al
-- guardarlo, venga de quien venga. No toca lo ya guardado (la tabla es de solo inserción). La aplica vs010_migrador.

-- La web no escribe parámetros: sin sus políticas de alta y sin el permiso (privilegios.sql ya no lo concede). Con FORCE,
-- aunque alguien le devuelva el permiso, no hay política que le deje insertar.
DROP POLICY parametro_inquilino_alta ON parametro;
DROP POLICY parametro_dia_de_cobro_cerrado ON parametro;
DROP POLICY parametro_de_la_alerta_cerrados ON parametro;
REVOKE INSERT ON TABLE parametro FROM vs010_app;
-- Solo la usaba la política de alta.
DROP FUNCTION vs010_autor_habilitado();

-- Lista cerrada de claves con su forma: la misma de src/parametros/catalogo.ts, y una prueba exige que coincidan. Las
-- que solo salen del entorno y las desconocidas no se guardan. El error dice la clave y el rango, nunca el valor.
CREATE FUNCTION vs010_parametro_valor() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog, pg_temp
  AS $$
DECLARE
  v_minimo numeric;
  v_maximo numeric;
  v_numero numeric;
  v_zona text;
BEGIN
  SELECT r.minimo, r.maximo INTO v_minimo, v_maximo FROM (VALUES
    ('intervalo_lectura_min', 1, 1440),
    ('retencion_texto_horas', 1, 720),
    ('tope_x_ciclo_microusd', 0, 22000000),
    ('tope_x_propio_microusd', 0, 12000000),
    ('dudoso_x_dia_microusd', 1, 500000),
    ('pausa_x_fallas', 1, 3),
    ('pausa_x_inicial_min', 30, 360),
    ('pausa_x_maxima_min', 360, 1440),
    ('alerta_autores', 2, 1000),
    ('alerta_ventana_min', 15, 1440),
    ('retencion_clasificacion_dias', 7, 365)
  ) AS r(clave, minimo, maximo) WHERE r.clave = NEW.clave;

  IF v_minimo IS NOT NULL THEN
    -- Se compara el número, no su texto: 5.0 y 1e1 valen. Anidado: solo se convierte lo que ya es un número.
    IF jsonb_typeof(NEW.valor) = 'number' THEN
      v_numero := (NEW.valor #>> '{}')::numeric;
      IF v_numero = trunc(v_numero) AND v_numero BETWEEN v_minimo AND v_maximo THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'el parámetro «%» debe ser un entero entre % y %', NEW.clave, v_minimo, v_maximo
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.clave = 'zona_horaria' THEN
    IF jsonb_typeof(NEW.valor) = 'string' THEN
      v_zona := NEW.valor #>> '{}';
      -- Los nombres que PostgreSQL acepta y Node no, fuera.
      IF v_zona ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$'
         AND v_zona NOT IN ('localtime', 'posixrules', 'Factory')
         AND v_zona !~ '^(posix|right)/'
         AND EXISTS (SELECT 1 FROM pg_timezone_names AS z WHERE z.name = v_zona) THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'el parámetro «%» debe ser una zona horaria IANA', NEW.clave USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.clave = 'temas' THEN
    -- Aquí, la forma. Las palabras prohibidas las revisa la aplicación al leer.
    IF jsonb_typeof(NEW.valor) = 'array' THEN
      IF jsonb_array_length(NEW.valor) <= 20 AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(NEW.valor) AS t(tema)
        WHERE CASE WHEN jsonb_typeof(t.tema) <> 'string' THEN true
          ELSE char_length(btrim(regexp_replace(normalize(t.tema #>> '{}', NFC), ' {2,}', ' ', 'g'))) NOT BETWEEN 2 AND 40
        END
      ) THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'el parámetro «%» debe ser una lista de hasta 20 textos de 2 a 40 caracteres', NEW.clave
      USING ERRCODE = 'check_violation';
  END IF;

  RAISE EXCEPTION 'el parámetro «%» no se guarda en la base', NEW.clave USING ERRCODE = 'check_violation';
END
$$;
REVOKE ALL ON FUNCTION vs010_parametro_valor() FROM PUBLIC;
CREATE TRIGGER parametro_valor_valido BEFORE INSERT ON parametro
  FOR EACH ROW EXECUTE FUNCTION vs010_parametro_valor();
