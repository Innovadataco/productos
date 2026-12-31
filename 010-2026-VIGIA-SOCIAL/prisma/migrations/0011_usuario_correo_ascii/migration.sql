-- 010 · el correo es solo ASCII imprimible y desaparece la clave: se entra sin contraseña. La aplica vs010_migrador.

-- Primero, los datos: con un correo guardado que no cumpla la forma nueva, la restricción de abajo fallaría sin decir por
-- qué. Se cuentan y no se muestra ninguno (la condición es la misma del CHECK). Para corregirlos hace falta el
-- superusuario: aquí vs010_migrador todavía no tiene política de UPDATE sobre usuario y tocaría 0 filas sin error.
DO $$
DECLARE
  v_malos bigint;
BEGIN
  SELECT count(*) INTO v_malos FROM usuario
  WHERE NOT (char_length(correo) <= 254 AND correo COLLATE "C" ~ '^[!-?A-~]+@[!-?A-~]+$');
  IF v_malos > 0 THEN
    RAISE EXCEPTION '0011: % correo(s) de usuario no cumplen la forma nueva (ASCII imprimible sin espacios, una arroba, hasta 254). Corríjalos como superusuario y repita la migración; no se muestran.', v_malos
      USING ERRCODE = 'check_violation';
  END IF;
END $$;

-- Ningún código la leyó ni la escribió nunca.
ALTER TABLE usuario DROP COLUMN clave_hash;

-- La forma nueva ya excluye controles, caracteres invisibles y de dirección: la restricción aparte sobra.
ALTER TABLE usuario DROP CONSTRAINT usuario_correo_sin_control;
ALTER TABLE usuario DROP CONSTRAINT usuario_correo_forma;

-- La expresión es la de src/validacion/correo.ts (tests/integracion/restricciones.test.ts exige que coincidan). Con
-- COLLATE "C" los rangos son por código de carácter y no dependen del orden de letras del servidor.
ALTER TABLE usuario ADD CONSTRAINT usuario_correo_forma
  CHECK (char_length(correo) <= 254 AND correo COLLATE "C" ~ '^[!-?A-~]+@[!-?A-~]+$');
