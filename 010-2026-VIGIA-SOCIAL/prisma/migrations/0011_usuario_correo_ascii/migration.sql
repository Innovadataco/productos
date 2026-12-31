-- 010 · el correo es solo ASCII imprimible y desaparece la clave: se entra sin contraseña. La aplica vs010_migrador.

-- Ningún código la leyó ni la escribió nunca.
ALTER TABLE usuario DROP COLUMN clave_hash;

-- La forma nueva ya excluye controles, caracteres invisibles y de dirección: la restricción aparte sobra.
ALTER TABLE usuario DROP CONSTRAINT usuario_correo_sin_control;
ALTER TABLE usuario DROP CONSTRAINT usuario_correo_forma;

-- La expresión es la de src/validacion/correo.ts (tests/integracion/restricciones.test.ts exige que coincidan). Con
-- COLLATE "C" los rangos son por código de carácter y no dependen del orden de letras del servidor.
ALTER TABLE usuario ADD CONSTRAINT usuario_correo_forma
  CHECK (char_length(correo) <= 254 AND correo COLLATE "C" ~ '^[!-?A-~]+@[!-?A-~]+$');
