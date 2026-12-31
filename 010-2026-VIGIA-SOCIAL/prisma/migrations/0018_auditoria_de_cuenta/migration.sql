-- 010 · quién hizo qué sobre la cuenta, con qué llave o enlace. La aplica vs010_migrador.

-- El actor es quien corrió el comando (declarado, no demostrado). La llave y el enlace, sin llave foránea: la purga de
-- enlaces viejos no toca la auditoría.
ALTER TABLE auditoria_cuenta ADD COLUMN actor_id uuid;
ALTER TABLE auditoria_cuenta ADD COLUMN llave_id uuid;
ALTER TABLE auditoria_cuenta ADD COLUMN enlace_id uuid;
ALTER TABLE auditoria_cuenta ADD CONSTRAINT auditoria_cuenta_actor_id_fkey FOREIGN KEY (actor_id)
  REFERENCES usuario (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE auditoria_cuenta DROP CONSTRAINT auditoria_cuenta_accion_valida;
ALTER TABLE auditoria_cuenta ADD CONSTRAINT auditoria_cuenta_accion_valida
  CHECK (accion IN ('SESION_ABIERTA', 'SESION_CERRADA', 'SESIONES_CERRADAS_POR_BAJA', 'ALTA_ADMIN', 'ENLACE_CREADO',
                    'LLAVE_REGISTRADA', 'LLAVES_REVOCADAS', 'USUARIO_BAJA', 'SESIONES_CERRADAS_POR_REVOCACION',
                    'SESIONES_CERRADAS_POR_ADMIN'));
