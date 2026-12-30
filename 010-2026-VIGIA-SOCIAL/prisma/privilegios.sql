-- 010 · privilegios de vs010_app y vs010_agente. Lo corre vs010_migrador después de cada `migrate deploy`.
-- Idempotente y en una sola transacción: quita todo y concede solo lo que hoy se usa.
BEGIN;

-- Funciones: nadie las ejecuta por omisión, ni las de ahora ni las que cree el migrador después.
-- (Sin `IN SCHEMA`: el permiso de PUBLIC por omisión es global y por esquema no se puede quitar.)
ALTER DEFAULT PRIVILEGES FOR ROLE vs010_migrador REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- Sin tablas temporales ni objetos propios.
DO $$ BEGIN EXECUTE format('REVOKE TEMPORARY ON DATABASE %I FROM PUBLIC', current_database()); END $$;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, vs010_app, vs010_agente;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, vs010_app, vs010_agente;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM vs010_app, vs010_agente;
REVOKE ALL ON SCHEMA public FROM vs010_app, vs010_agente;

GRANT USAGE ON SCHEMA public TO vs010_app, vs010_agente;
-- Las evalúan las políticas de fila con los permisos de quien consulta.
GRANT EXECUTE ON FUNCTION vs010_cliente_actual() TO vs010_app, vs010_agente;
GRANT EXECUTE ON FUNCTION vs010_usuario_actual() TO vs010_app;

-- La app: su cliente activo, su usuario y las relaciones, solo para leer. Altas y bajas de clientes, usuarios y
-- relaciones van por comando, con el migrador. Nada en administrador_idc.
GRANT SELECT ON TABLE cliente, usuario, usuario_cliente TO vs010_app;

-- El agente, menos que la app: ninguna tabla. Solo los ids de los clientes activos.
GRANT EXECUTE ON FUNCTION vs010_clientes_activos() TO vs010_agente;

-- Auditoría: solo se inserta (y nadie más que la base pone el id y la hora). La app lee la de su cliente.
GRANT INSERT (cliente_id, actor_id, accion, detalle) ON TABLE auditoria TO vs010_app, vs010_agente;
GRANT SELECT ON TABLE auditoria TO vs010_app;
GRANT EXECUTE ON FUNCTION vs010_entrar_cliente(uuid, uuid) TO vs010_app;

-- Parámetros: solo se insertan versiones nuevas. El agente solo los lee.
GRANT SELECT ON TABLE parametro TO vs010_app, vs010_agente;
GRANT INSERT (cliente_id, clave, valor, version, autor_id, motivo) ON TABLE parametro TO vs010_app;
-- La evalúa la política de alta: el autor es miembro del cliente actual o administrador de IDC.
GRANT EXECUTE ON FUNCTION vs010_autor_habilitado() TO vs010_app;

-- Llaves: la app y el agente solo leen la de su cliente.
GRANT SELECT ON TABLE llave_cliente TO vs010_app, vs010_agente;
-- La baja: el dueño se limita a las columnas que cambia. Puede volver a concedérselo, así que frena un error, no a
-- quien tenga su clave. Una migración que rellene otras columnas de estas tablas tendrá que concederlo y quitarlo.
REVOKE UPDATE ON TABLE cliente, llave_cliente FROM vs010_migrador;
GRANT UPDATE (estado, baja_en) ON TABLE cliente TO vs010_migrador;
GRANT UPDATE (sobre, destruida_en) ON TABLE llave_cliente TO vs010_migrador;

COMMIT;
