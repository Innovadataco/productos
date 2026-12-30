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

-- La app: su cliente activo, su usuario y las relaciones. Altas y bajas de clientes y usuarios van por comando, con
-- el migrador. Nada en administrador_idc.
GRANT SELECT ON TABLE cliente, usuario TO vs010_app;
GRANT SELECT, INSERT ON TABLE usuario_cliente TO vs010_app;

-- El agente, menos que la app: ninguna tabla. Solo los ids de los clientes activos.
GRANT EXECUTE ON FUNCTION vs010_clientes_activos() TO vs010_agente;

COMMIT;
