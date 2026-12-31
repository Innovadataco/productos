-- 010 · lista cerrada de roles de cliente y forma de nombre, correo y rol en la base. La aplica vs010_migrador.
-- Se añaden restricciones; no se toca ninguna publicada. Los caracteres no admitidos son los de src/validacion/texto.ts
-- y los roles, los de src/validacion/rol.ts: tests/integracion/restricciones.test.ts exige que coincidan.

-- El administrador de IDC no es un rol de cliente (es administrador_idc). Un rol nuevo entra por migración.
ALTER TABLE usuario_cliente ADD CONSTRAINT usuario_cliente_rol_lista CHECK (rol IN ('ejecutivo'));
ALTER TABLE usuario_cliente ADD CONSTRAINT usuario_cliente_rol_forma
  CHECK (char_length(rol) <= 40 AND rol !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]');

ALTER TABLE usuario ADD CONSTRAINT usuario_correo_forma
  CHECK (char_length(correo) <= 254 AND correo ~ '^[^@]*@[^@]*$');
ALTER TABLE usuario ADD CONSTRAINT usuario_correo_sin_control CHECK (correo !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]');

-- Repite las dos anteriores del nombre y suma la marca árabe de dirección.
ALTER TABLE cliente ADD CONSTRAINT cliente_nombre_sin_marcas CHECK (nombre !~ '[\x01-\x1f\x7f-\x9f\u061c\u200e\u200f\u2028-\u202e\u2066-\u2069]');
