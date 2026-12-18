#!/usr/bin/env bash
# Inversiones · crea o actualiza los 7 roles inv_dueno, inv_app, inv_precios, inv_ia, inv_alertas, inv_lectura e inv_respaldo en la base de producción (idempotente).
#
# Uso (en el VPS, desde el clon, ANTES del primer despliegue y cada vez que se roten sus claves):
#   sudo <raíz>/repo/008-2026-INVERSIONES/scripts/crear-roles-prod.sh   (<raíz>: ver ESTADO en la gestión)
#
# Las claves salen del único archivo de producción (<raíz>/.env.inversiones.production,
# 600 de root): de INV_DUENO_DATABASE_URL e INV_APP_DATABASE_URL (y de INV_PRECIOS_DATABASE_URL, INV_IA_DATABASE_URL e INV_ALERTAS_DATABASE_URL, si están). Nunca de
# una migración (el repo es público). Llegan a psql SOLO por la entrada estándar: printf es interno de bash, así que
# no aparecen en los argumentos de ningún proceso (`ps`). Antes de fijarlas se apaga el registro de sentencias con
# error, para que una clave nunca termine en el log de PostgreSQL.
#
# inv_precios (el servicio de precios) existe SIEMPRE desde la primera corrida (decisión del CEO): así los GRANT de
# inv_precios que traiga un respaldo encuentran el rol en la restauración (pg_restore --exit-on-error, produccion.md §6).
#  - sin la línea INV_PRECIOS_DATABASE_URL en el archivo, queda NOLOGIN y sin clave, también si ya tenía LOGIN: quitar
#    la línea lo desactiva (las conexiones abiertas siguen hasta que se cierren);
#  - con la línea, recibe LOGIN y su clave en una sola sentencia;
#  - con la línea vacía, mal formada o con la clave de otro rol, aborta sin tocar Docker (ni rota las otras claves).
# Sus privilegios de tablas no salen de aquí: los da el migrador (privilegios.sql) en el siguiente despliegue; hasta
# entonces no lee nada.
#
# inv_ia (el servicio de los resúmenes con IA, fase E) sigue la misma regla que inv_precios: existe SIEMPRE desde la
# primera corrida; sin la línea INV_IA_DATABASE_URL queda NOLOGIN y sin clave (también si ya tenía LOGIN); con ella, LOGIN
# y su clave en una sola sentencia; vacía, mal formada o con la clave de otro rol, aborta sin tocar Docker. Sus permisos
# (por columna: lee lo que necesitan los armadores de hechos e inserta en resumen_ia) los da privilegios.sql.
#
# inv_alertas (el servicio de las alertas, contenedor propio) sigue la misma regla: existe SIEMPRE desde la primera corrida; sin la
# línea INV_ALERTAS_DATABASE_URL queda NOLOGIN y sin clave (también si ya tenía LOGIN); con ella, LOGIN y su clave en una sola
# sentencia; vacía, mal formada o con la clave de otro rol, aborta sin tocar Docker. Sus permisos (por columna: lee lo que
# necesita el motor e inserta solo en alerta) los da privilegios.sql.
#
# inv_lectura (D-038, el rol de lectura del Líder; VB del Líder 04-12) NO lleva secreto: existe SIEMPRE y es NOLOGIN, sin clave, NOINHERIT y miembro de ningún
# rol, en cada corrida (también si alguien le dio LOGIN, una clave o una membresía a mano: se le quitan). El Líder lo usa con SET ROLE desde una sesión suya,
# como cinturón contra un error y no como frontera. Sin ninguna URL y sin tope de conexiones (no abre sesiones propias). Su único permiso de tabla (SELECT de
# simulacion_guardada) lo da privilegios.sql; aquí solo el esquema (USAGE). Los roles son de TODO el clúster: se crea idempotente.
set -euo pipefail
# Con `source` (desplegar-prod.sh carga estas funciones en su paso 0) el rótulo de los mensajes sigue siendo el de quien las carga.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then INV_SCRIPT=crear-roles-prod; fi
# shellcheck source=produccion-comun.sh
source "$(dirname "${BASH_SOURCE[0]}")/produccion-comun.sh"

# Clave de una URL postgresql://<usuario>:<clave>@inv-008-db:5432/inversiones[?...], validada:
# el usuario esperado, el host y la base de Inversiones, y 32 o más caracteres sin reservar (hex o
# base64url): así no hace falta codificarla en la URL y no hay comillas que escapar en psql.
clave_de_url() {
  local url="$1" usuario="$2"
  local patron='^postgresql://([a-z_]+):([A-Za-z0-9._~-]+)@inv-008-db:5432/inversiones(\?.*)?$'
  [[ "$url" =~ $patron ]] || morir "la URL de $usuario no tiene la forma postgresql://$usuario:<clave>@inv-008-db:5432/inversiones (clave solo con letras, números y . _ ~ -)"
  [ "${BASH_REMATCH[1]}" = "$usuario" ] || morir "la URL de $usuario trae otro usuario"
  [ "${#BASH_REMATCH[2]}" -ge 32 ] || morir "la clave de $usuario debe tener 32 caracteres o más"
  printf '%s' "${BASH_REMATCH[2]}"
}

# SQL puro del rol inv_precios (sin clave ni metacomandos de psql), en un heredoc entre comillas: no se expande nada.
# Nace NOLOGIN; el LOGIN no se toca aquí (lo decide el secreto, más abajo), así no hay vaivén en un rol que ya entra.
# Solo CONNECT a la base y USAGE del esquema; sin privilegios por defecto: cada permiso de tabla, por columna,
# lo da privilegios.sql (que lo corre el migrador como inv_dueno). Topes por sesión de 60 s por sentencia y 30 s de
# transacción quieta (revisión de base del servicio de precios, M3). 4 conexiones: dos veces el pool de su URL
# (connection_limit=2); con inv_dueno (5), inv_app (10), inv_ia (2), inv_alertas (2) e inv_respaldo (2) suman 25 de las 30 de la base. Lo prueba el CI contra una PostgreSQL 16 real
# (tests/unit/produccion/roles-base.test.ts).
sql_rol_precios() {
  cat <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_precios') THEN
    CREATE ROLE inv_precios NOLOGIN;
  END IF;
END
$$;
ALTER ROLE inv_precios WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 4;
-- Topes por sesión: si el servicio mata a un hijo a mitad (plazo o SIGTERM), su backend no ocupa el CONNECTION LIMIT 4
-- más de lo que dure su sentencia o su transacción quieta. Las del servicio son cortas (sin red dentro).
ALTER ROLE inv_precios SET statement_timeout = '60s';
ALTER ROLE inv_precios SET idle_in_transaction_session_timeout = '30s';
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_precios', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO inv_precios;
SQL
}

# Sin el secreto: sin LOGIN y sin clave (también si los tenía).
sql_precios_sin_login() {
  printf '%s\n' "ALTER ROLE inv_precios WITH NOLOGIN PASSWORD NULL;"
}

# SQL puro del rol inv_ia (el servicio de los resúmenes con IA), igual que el de inv_precios: nace NOLOGIN (el LOGIN lo
# decide su secreto, más abajo), NOINHERIT, solo CONNECT a la base y USAGE del esquema, sin privilegios por defecto (cada
# permiso de tabla, por columna, lo da privilegios.sql) y con los mismos topes por sesión. 2 conexiones: el servicio hace
# un pedido a la vez (su URL lleva connection_limit=1) y queda una de margen; con inv_dueno (5), inv_app (10), inv_precios (4),
# inv_alertas (2) e inv_respaldo (2) suman 25 de las 30 de la base. Lo prueba el CI contra una PostgreSQL 16 real
# (tests/unit/produccion/roles-base.test.ts).
sql_rol_ia() {
  cat <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_ia') THEN
    CREATE ROLE inv_ia NOLOGIN;
  END IF;
END
$$;
ALTER ROLE inv_ia WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 2;
-- Topes por sesión: una corrida del servicio que se corta a mitad no ocupa el CONNECTION LIMIT 2 más de lo que dure su
-- sentencia o su transacción quieta (el pedido al modelo va fuera de toda transacción).
ALTER ROLE inv_ia SET statement_timeout = '60s';
ALTER ROLE inv_ia SET idle_in_transaction_session_timeout = '30s';
-- Una fila que la base le rechaza trae en el DETAIL la fila entera (el texto y los hechos, con cifras del portafolio):
-- con terse, el registro de PostgreSQL no guarda el DETAIL de sus errores.
ALTER ROLE inv_ia SET log_error_verbosity = 'terse';
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_ia', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO inv_ia;
SQL
}

# Sin el secreto: sin LOGIN y sin clave (también si los tenía).
sql_ia_sin_login() {
  printf '%s\n' "ALTER ROLE inv_ia WITH NOLOGIN PASSWORD NULL;"
}

# SQL puro del rol inv_alertas (el servicio de las alertas), igual que el de inv_ia: nace NOLOGIN (el LOGIN lo decide su
# secreto, más abajo), NOINHERIT, solo CONNECT a la base y USAGE del esquema, sin privilegios por defecto (cada permiso de
# tabla, por columna, lo da privilegios.sql) y con los mismos topes por sesión. 2 conexiones: el servicio evalúa de a una vez
# (su URL lleva connection_limit=1) y queda una de margen; con inv_dueno (5), inv_app (10), inv_precios (4), inv_ia (2) e inv_respaldo (2)
# suman 25 de las 30 de la base. Lo prueba el CI contra una PostgreSQL 16 real (tests/unit/produccion/roles-base.test.ts).
sql_rol_alertas() {
  cat <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_alertas') THEN
    CREATE ROLE inv_alertas NOLOGIN;
  END IF;
END
$$;
ALTER ROLE inv_alertas WITH NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT CONNECTION LIMIT 2;
-- Topes por sesión: una corrida del servicio que se corta a mitad no ocupa el CONNECTION LIMIT 2 más de lo que dure su
-- sentencia o su transacción quieta.
ALTER ROLE inv_alertas SET statement_timeout = '60s';
ALTER ROLE inv_alertas SET idle_in_transaction_session_timeout = '30s';
-- Una fila que la base le rechaza trae en el DETAIL la fila entera (especie, precios): con terse, el registro de PostgreSQL
-- no guarda el DETAIL de sus errores.
ALTER ROLE inv_alertas SET log_error_verbosity = 'terse';
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_alertas', current_database());
END
$$;
GRANT USAGE ON SCHEMA public TO inv_alertas;
SQL
}

# Sin el secreto: sin LOGIN y sin clave (también si los tenía).
sql_alertas_sin_login() {
  printf '%s\n' "ALTER ROLE inv_alertas WITH NOLOGIN PASSWORD NULL;"
}

# SQL puro del rol inv_lectura (el rol de lectura del Líder): sin clave ni LOGIN nunca (no hay secreto que se los dé), NOINHERIT, sin membresías y solo USAGE del
# esquema; sin CONNECT (no se conecta: se usa con SET ROLE) y sin privilegios por defecto (el SELECT de la tabla de simulaciones lo da privilegios.sql). Idempotente:
# los roles son de todo el clúster y en el de desarrollo conviven la base de trabajo y las de pruebas. Se prueba contra una PostgreSQL real de dos
# maneras: tests/unit/produccion/roles-base.test.ts (solo CI, con GITHUB_ACTIONS: el job app-008 de inv.yml) y, en local, la ejecución real con ROLLBACK de
# tests/integracion/roles-lectura-local.test.ts (base *_test, sin dejar ningún rol).
sql_rol_lectura() {
  cat <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_lectura') THEN
    CREATE ROLE inv_lectura NOLOGIN;
  END IF;
END
$$;
ALTER ROLE inv_lectura WITH NOLOGIN PASSWORD NULL NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT;
-- Miembro de ningún rol, y sin miembros: se le quita toda membresía en los dos sentidos. En PG16 un REVOKE sin GRANTED BY solo quita la concesión
-- hecha por el superusuario de arranque: se revoca con el otorgante (pg_auth_members.grantor), con CASCADE por las concesiones que dependen de un ADMIN OPTION.
DO $$
DECLARE
  m record;
BEGIN
  FOR m IN
    SELECT roleid::regrole::text AS rol, member::regrole::text AS miembro, grantor::regrole::text AS otorgante
    FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole
  LOOP
    EXECUTE format('REVOKE %s FROM %s GRANTED BY %s CASCADE', m.rol, m.miembro, m.otorgante);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = 'inv_lectura'::regrole OR roleid = 'inv_lectura'::regrole) THEN
    RAISE EXCEPTION 'inv_lectura: quedó una membresía (en cualquiera de los dos sentidos) que no se pudo quitar';
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO inv_lectura;
SQL
}

# SQL puro del rol inv_respaldo (el pg_dump -Fc diario, E3b-12; M2 de E3b): solo lectura por GRANT EXPLÍCITOS y SIN NINGUNA membresía (ni pg_read_all_data: con ella leía toda la
# base, también pg_authid). Tiene CONNECT a la base, USAGE del esquema public y SELECT (y nada más) de cada tabla, partición y secuencia de public, las que ya existen
# (GRANT … ON ALL TABLES / ON ALL SEQUENCES, que incluye _prisma_migrations) y las que cree inv_dueno después (ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public, de
# tablas y de secuencias: son los únicos 2 privilegios por defecto del rol; cambian el «sin privilegios por defecto» de E3b-12). Sin parámetros propios y sin BYPASSRLS. Nace NOLOGIN: el
# LOGIN y la clave los pone generar_entrada_psql (la línea INV_RESPALDO_DATABASE_URL es obligatoria). Idempotente: se lanza por entero en cada corrida. Las tablas de otro rol
# que no sea inv_dueno quedan sin SELECT hasta la siguiente corrida (los GRANT ON ALL los dan). Este es el ÚNICO escritor de estos permisos y privilegios.sql no los toca: el
# respaldo previo al despliegue (desplegar-prod.sh) corre con inv_respaldo ANTES del migrador. Cada paso se comprueba al final y la entrada se corta (RAISE EXCEPTION) si algo
# no es lo del diseño. 2 conexiones: un pg_dump serial usa 1; con inv_dueno (5), inv_app (10), inv_precios (4), inv_ia (2) e inv_alertas (2) suman 25 de las 30. Lo prueba el CI contra
# una PostgreSQL 16 real (tests/unit/produccion/roles-base.test.ts) y, en local, la ejecución real con ROLLBACK de tests/integracion/rol-respaldo-local.test.ts.
sql_rol_respaldo() {
  cat <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'inv_respaldo') THEN
    CREATE ROLE inv_respaldo NOLOGIN;
  END IF;
END
$$;
ALTER ROLE inv_respaldo WITH NOSUPERUSER INHERIT NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
-- Ninguna membresía, en los dos sentidos: se quita toda fila de pg_auth_members que toque al rol (también la de pg_read_all_data que dejó la versión anterior) y no se vuelve a dar nada.
-- En PG16 un REVOKE sin GRANTED BY solo quita la concesión hecha por el superusuario de arranque: se revoca con el otorgante de cada fila (pg_auth_members.grantor),
-- con CASCADE por las concesiones que dependen de un ADMIN OPTION.
DO $$
DECLARE
  m record;
BEGIN
  FOR m IN
    SELECT roleid::regrole::text AS rol, member::regrole::text AS miembro, grantor::regrole::text AS otorgante
    FROM pg_auth_members WHERE member = 'inv_respaldo'::regrole OR roleid = 'inv_respaldo'::regrole
  LOOP
    EXECUTE format('REVOKE %s FROM %s GRANTED BY %s CASCADE', m.rol, m.miembro, m.otorgante);
  END LOOP;
END
$$;
DO $$
BEGIN
  EXECUTE format('GRANT CONNECT ON DATABASE %I TO inv_respaldo', current_database());
END
$$;
-- Lectura por GRANT: el esquema, lo que existe hoy y lo que cree inv_dueno (el migrador) mañana.
GRANT USAGE ON SCHEMA public TO inv_respaldo;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO inv_respaldo;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO inv_respaldo;
ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON TABLES TO inv_respaldo;
ALTER DEFAULT PRIVILEGES FOR ROLE inv_dueno IN SCHEMA public GRANT SELECT ON SEQUENCES TO inv_respaldo;
-- Comprobaciones: si algo no es lo del diseño, la entrada se corta (ON_ERROR_STOP).
DO $$
DECLARE
  r pg_roles%ROWTYPE;
BEGIN
  SELECT * INTO r FROM pg_roles WHERE rolname = 'inv_respaldo';
  IF NOT FOUND OR r.rolsuper OR NOT r.rolinherit OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls OR r.rolconnlimit <> 2 THEN
    RAISE EXCEPTION 'inv_respaldo: los atributos no son los del diseño (sin superusuario, con INHERIT, sin CREATEDB, CREATEROLE ni REPLICATION, sin saltar RLS, tope de 2 conexiones)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = r.oid OR roleid = r.oid) OR pg_has_role('inv_respaldo', 'pg_read_all_data', 'USAGE') THEN
    RAISE EXCEPTION 'inv_respaldo: la membresía debe ser ninguna, en ninguno de los dos sentidos, y le queda alguna (o hereda un rol predefinido de lectura)';
  END IF;
  IF NOT has_database_privilege('inv_respaldo', current_database(), 'CONNECT')
     OR (SELECT count(*) FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname = current_database() AND a.grantee = r.oid) <> 1
     OR NOT EXISTS (SELECT 1 FROM pg_database d, aclexplode(d.datacl) a
                    WHERE d.datname = current_database() AND a.grantee = r.oid AND a.privilege_type = 'CONNECT' AND NOT a.is_grantable) THEN
    RAISE EXCEPTION 'inv_respaldo: en la base solo debe tener CONNECT, sin opción de re-conceder';
  END IF;
  IF has_database_privilege('inv_respaldo', current_database(), 'CREATE') OR has_schema_privilege('inv_respaldo', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'inv_respaldo: puede crear objetos en la base o en public';
  END IF;
  IF has_table_privilege('inv_respaldo', 'pg_catalog.pg_authid', 'SELECT') THEN
    RAISE EXCEPTION 'inv_respaldo: puede leer pg_authid (las claves de los roles)';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c
             WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'S')
               AND ((SELECT array_agg(a.privilege_type ORDER BY a.privilege_type) FROM aclexplode(c.relacl) a WHERE a.grantee = r.oid) IS DISTINCT FROM ARRAY['SELECT']::text[]
                    OR EXISTS (SELECT 1 FROM aclexplode(c.relacl) a WHERE a.grantee = r.oid AND a.is_grantable)
                    OR EXISTS (SELECT 1 FROM pg_attribute t, aclexplode(t.attacl) a WHERE t.attrelid = c.oid AND a.grantee = r.oid))) THEN
    RAISE EXCEPTION 'inv_respaldo: cada tabla, partición y secuencia de public debe tener SELECT y nada más (sin opción de re-conceder ni permisos de columna), y alguna no lo cumple';
  END IF;
  -- Privilegio EFECTIVO: la ACL de arriba solo mira lo dado a inv_respaldo; un INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES o TRIGGER dado a PUBLIC (o un USAGE/UPDATE de secuencia, o un permiso de
  -- columna) no aparece en ella y sí lo puede usar. Aquí se pregunta lo que el rol puede hacer de verdad. El CREATE en public ya lo comprueba el chequeo de creación (has_schema_privilege).
  IF EXISTS (SELECT 1 FROM pg_class c
             WHERE c.relnamespace = 'public'::regnamespace
               AND ((c.relkind IN ('r', 'p')
                     AND (has_table_privilege('inv_respaldo', c.oid, 'INSERT') OR has_table_privilege('inv_respaldo', c.oid, 'UPDATE') OR has_table_privilege('inv_respaldo', c.oid, 'DELETE')
                          OR has_table_privilege('inv_respaldo', c.oid, 'TRUNCATE') OR has_table_privilege('inv_respaldo', c.oid, 'REFERENCES') OR has_table_privilege('inv_respaldo', c.oid, 'TRIGGER')
                          OR has_any_column_privilege('inv_respaldo', c.oid, 'INSERT') OR has_any_column_privilege('inv_respaldo', c.oid, 'UPDATE') OR has_any_column_privilege('inv_respaldo', c.oid, 'REFERENCES')))
                    OR (c.relkind = 'S' AND (has_sequence_privilege('inv_respaldo', c.oid, 'USAGE') OR has_sequence_privilege('inv_respaldo', c.oid, 'UPDATE'))))) THEN
    RAISE EXCEPTION 'inv_respaldo: privilegio efectivo de más (por PUBLIC, por herencia o por columna): en las tablas y secuencias de public solo puede leer (SELECT), sin escribir, truncar, referenciar, crear triggers ni usar las secuencias';
  END IF;
  IF (SELECT count(*) FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = r.oid) <> 1
     OR (SELECT array_agg(a.privilege_type ORDER BY a.privilege_type) FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = r.oid) IS DISTINCT FROM ARRAY['USAGE']::text[]
     OR EXISTS (SELECT 1 FROM pg_namespace n, aclexplode(n.nspacl) a WHERE n.nspname = 'public' AND a.grantee = r.oid AND a.is_grantable) THEN
    RAISE EXCEPTION 'inv_respaldo: en el esquema public solo debe tener USAGE, sin opción de re-conceder';
  END IF;
  IF (SELECT count(*) FROM pg_default_acl d, aclexplode(d.defaclacl) a WHERE a.grantee = r.oid) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_default_acl d, aclexplode(d.defaclacl) a
                    WHERE a.grantee = r.oid AND d.defaclobjtype = 'r' AND d.defaclrole = 'inv_dueno'::regrole AND d.defaclnamespace = 'public'::regnamespace
                      AND a.privilege_type = 'SELECT' AND NOT a.is_grantable)
     OR NOT EXISTS (SELECT 1 FROM pg_default_acl d, aclexplode(d.defaclacl) a
                    WHERE a.grantee = r.oid AND d.defaclobjtype = 'S' AND d.defaclrole = 'inv_dueno'::regrole AND d.defaclnamespace = 'public'::regnamespace
                      AND a.privilege_type = 'SELECT' AND NOT a.is_grantable) THEN
    RAISE EXCEPTION 'inv_respaldo: los privilegios por defecto deben ser exactamente 2 (SELECT en tablas y SELECT en secuencias, de inv_dueno en public)';
  END IF;
END
$$;
SQL
}

# La entrada de psql. Con --transaccion (el paso 0 de desplegar-prod.sh) todo lo que cambia va dentro de BEGIN; … COMMIT; (CREATE/ALTER ROLE, GRANT, REVOKE, ALTER DATABASE OWNER y
# ALTER DEFAULT PRIVILEGES son transaccionales; los \set son de psql): con ON_ERROR_STOP, una sentencia que falla corta la sesión antes del COMMIT y la base queda como estaba.
# Como PRIMERA sentencia de la transacción va la guarda de LOGIN (sql_guarda_login). Sin la opción (el uso suelto) la entrada es la de siempre: sin BEGIN ni COMMIT.
generar_entrada_psql() {
  local transaccion=0
  [ "${1:-}" != "--transaccion" ] || transaccion=1
  printf '%s\n' '\set ON_ERROR_STOP on' '\set QUIET on' '\set VERBOSITY terse'
  # Corre como superusuario (-U postgres): con el search_path por omisión, un public.format(text, name) del dueño ganaría a pg_catalog.format dentro de los DO. Esta entrada es la ÚNICA de
  # todos los bloques de roles, así que se fija una vez, como primera sentencia, y ninguna otra la cambia (lo cubre crear-roles.test.ts).
  printf '%s\n' "SET search_path = pg_catalog, pg_temp;"
  printf '%s\n' "SET log_min_error_statement = 'panic';" "SET log_statement = 'none';"
  if [ "$transaccion" = 1 ]; then
    printf '%s\n' "BEGIN;"
    sql_guarda_login
  fi
  cat "$INV_DIR_008/scripts/crear-roles-prod.sql"
  printf "\\\\set clave_dueno '%s'\n" "$clave_dueno"
  printf "\\\\set clave_app '%s'\n" "$clave_app"
  printf '%s\n' "ALTER ROLE inv_dueno PASSWORD :'clave_dueno';" "ALTER ROLE inv_app PASSWORD :'clave_app';"
  printf '%s\n' '\unset clave_dueno' '\unset clave_app'
  # inv_precios va después: si su bloque fallara, las claves de los otros dos ya quedaron fijadas.
  sql_rol_precios
  if [ -n "$clave_precios" ]; then
    printf "\\\\set clave_precios '%s'\n" "$clave_precios"
    printf '%s\n' "ALTER ROLE inv_precios WITH LOGIN PASSWORD :'clave_precios';" '\unset clave_precios'
  else
    sql_precios_sin_login
  fi
  # inv_ia va al final, igual: si su bloque fallara, las claves de los otros tres ya quedaron fijadas.
  sql_rol_ia
  if [ -n "$clave_ia" ]; then
    printf "\\\\set clave_ia '%s'\n" "$clave_ia"
    printf '%s\n' "ALTER ROLE inv_ia WITH LOGIN PASSWORD :'clave_ia';" '\unset clave_ia'
  else
    sql_ia_sin_login
  fi
  # inv_alertas va al final, igual: si su bloque fallara, las claves de los otros cuatro ya quedaron fijadas.
  sql_rol_alertas
  if [ -n "$clave_alertas" ]; then
    printf "\\\\set clave_alertas '%s'\n" "$clave_alertas"
    printf '%s\n' "ALTER ROLE inv_alertas WITH LOGIN PASSWORD :'clave_alertas';" '\unset clave_alertas'
  else
    sql_alertas_sin_login
  fi
  # inv_lectura va al final de todos: sin secreto, sin LOGIN y sin clave siempre.
  sql_rol_lectura
  # inv_respaldo va al final: si su bloque fallara, las claves de los otros ya quedaron fijadas. Su URL es obligatoria y su clave ya se validó en main.
  sql_rol_respaldo
  printf "\\\\set clave_respaldo '%s'\n" "$clave_respaldo"
  printf '%s\n' "ALTER ROLE inv_respaldo WITH LOGIN PASSWORD :'clave_respaldo';" '\unset clave_respaldo'
  [ "$transaccion" = 0 ] || printf '%s\n' "COMMIT;"
  printf '%s\n' "SELECT 'roles listos: ' || string_agg(rolname || CASE WHEN NOT rolcanlogin THEN ' (sin LOGIN)' ELSE '' END, ', ' ORDER BY rolname) FROM pg_roles WHERE rolname IN ('inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_lectura', 'inv_respaldo');"
}

# Los seis roles con clave en el archivo de producción (inv_lectura no lleva clave) y, en el mismo orden, la variable clave_<nombre sin inv_> de cada uno.
ROLES_CON_CLAVE=(inv_dueno inv_app inv_precios inv_ia inv_alertas inv_respaldo)

# El SELECT de solo lectura de los roles que HOY tienen LOGIN entre los seis con clave, con su SET search_path (corre como superusuario). Sin comentarios `--`: desplegar-prod.sh
# lo aplana a una sola línea para `psql -c`.
sql_roles_con_login() {
  cat <<'SQL'
SET search_path = pg_catalog, pg_temp;
SELECT rolname FROM pg_roles WHERE rolcanlogin AND rolname IN ('inv_dueno', 'inv_app', 'inv_precios', 'inv_ia', 'inv_alertas', 'inv_respaldo') ORDER BY rolname;
SQL
}

# Los roles (de los seis) cuya línea falta en el archivo de producción, uno por línea: solo nombres, nunca claves. Una clave no definida cuenta como línea ausente.
roles_sin_linea() {
  local rol variable
  for rol in "${ROLES_CON_CLAVE[@]}"; do
    variable="clave_${rol#inv_}"
    [ -n "${!variable:-}" ] || printf '%s\n' "$rol"
  done
}

# La guarda de LOGIN dentro de la transacción del paso 0 (primera sentencia): un DO que corta con RAISE EXCEPTION, con SOLO los nombres, si algún rol sin línea en el archivo tiene
# LOGIN en el momento de aplicar. Cubre el hueco entre la lectura previa del shell (que solo da el mensaje temprano) y los ALTER. Sin roles sin línea no imprime nada.
sql_guarda_login() {
  local lista="" rol
  while IFS= read -r rol; do
    [ -n "$rol" ] || continue
    lista="${lista:+$lista, }'$rol'"
  done < <(roles_sin_linea)
  [ -n "$lista" ] || return 0
  printf '%s\n' \
    'DO $$' \
    'DECLARE' \
    '  perdidos text;' \
    'BEGIN' \
    "  SELECT string_agg(rolname::text, ', ' ORDER BY rolname) INTO perdidos FROM pg_roles WHERE rolcanlogin AND rolname IN ($lista);" \
    '  IF perdidos IS NOT NULL THEN' \
    "    RAISE EXCEPTION 'el despliegue dejaría sin LOGIN a: %. El archivo de producción no trae su línea. No se cambió ningún rol', perdidos;" \
    '  END IF;' \
    'END' \
    '$$;'
}

# Valida las claves del archivo de producción y las deja en clave_dueno, clave_app, clave_precios, clave_ia, clave_alertas y clave_respaldo (las opcionales,
# vacías si su línea falta). Aborta (sin tocar Docker) con cualquier línea vacía, mal formada o con la clave de otro rol. Va ANTES de los candados.
# Necesita INV_ENV_PROD (preparar_entorno).
validar_claves_roles() {
  # En el paso 0 (--sin-bajar-login) los avisos hablan en condicional: un rol con LOGIN hoy y sin línea no se deja pasar, aborta (aplicar_roles).
  local queda="queda" existe="existe"
  [ "${1:-}" != "--sin-bajar-login" ] || { queda="quedaría"; existe="existiría"; }
  local url_dueno url_app
  url_dueno="$(leer_variable_env "$INV_ENV_PROD" INV_DUENO_DATABASE_URL)" || morir "falta INV_DUENO_DATABASE_URL en $INV_ENV_PROD"
  url_app="$(leer_variable_env "$INV_ENV_PROD" INV_APP_DATABASE_URL)" || morir "falta INV_APP_DATABASE_URL en $INV_ENV_PROD"
  clave_dueno="$(clave_de_url "$url_dueno" inv_dueno)"
  clave_app="$(clave_de_url "$url_app" inv_app)"
  [ "$clave_dueno" != "$clave_app" ] || morir "inv_dueno e inv_app deben tener claves distintas"
  # inv_precios: sin la línea queda NOLOGIN y sin clave; con la línea, se valida como las otras (vacía o mal formada, aborta).
  local url_precios
  clave_precios=""
  if url_precios="$(leer_variable_env "$INV_ENV_PROD" INV_PRECIOS_DATABASE_URL)"; then
    clave_precios="$(clave_de_url "$url_precios" inv_precios)"
    [ "$clave_precios" != "$clave_dueno" ] && [ "$clave_precios" != "$clave_app" ] ||
      morir "inv_precios debe tener una clave distinta de las de inv_dueno e inv_app"
  else
    informar "⚠️  sin INV_PRECIOS_DATABASE_URL en el archivo de producción: inv_precios $queda sin LOGIN y sin clave (el rol existe igual, para los respaldos). El servicio de precios la necesita (produccion.md §2)"
  fi
  # inv_ia: igual que inv_precios; su clave, distinta de las otras tres.
  local url_ia
  clave_ia=""
  if url_ia="$(leer_variable_env "$INV_ENV_PROD" INV_IA_DATABASE_URL)"; then
    clave_ia="$(clave_de_url "$url_ia" inv_ia)"
    [ "$clave_ia" != "$clave_dueno" ] && [ "$clave_ia" != "$clave_app" ] && { [ -z "$clave_precios" ] || [ "$clave_ia" != "$clave_precios" ]; } ||
      morir "inv_ia debe tener una clave distinta de las de inv_dueno, inv_app e inv_precios"
  else
    informar "⚠️  sin INV_IA_DATABASE_URL en el archivo de producción: inv_ia $existe sin LOGIN y sin clave (para los respaldos). El servicio de los resúmenes con IA la necesita"
  fi
  # inv_alertas: igual; su clave, distinta de las otras cuatro.
  local url_alertas
  clave_alertas=""
  if url_alertas="$(leer_variable_env "$INV_ENV_PROD" INV_ALERTAS_DATABASE_URL)"; then
    clave_alertas="$(clave_de_url "$url_alertas" inv_alertas)"
    [ "$clave_alertas" != "$clave_dueno" ] && [ "$clave_alertas" != "$clave_app" ] && { [ -z "$clave_precios" ] || [ "$clave_alertas" != "$clave_precios" ]; } && { [ -z "$clave_ia" ] || [ "$clave_alertas" != "$clave_ia" ]; } ||
      morir "inv_alertas debe tener una clave distinta de las de inv_dueno, inv_app, inv_precios e inv_ia"
  else
    informar "⚠️  sin INV_ALERTAS_DATABASE_URL en el archivo de producción: inv_alertas $existe sin LOGIN y sin clave (para los respaldos). El servicio de las alertas la necesita"
  fi
  # inv_respaldo: obligatoria (el compose la exige con :?); su clave, distinta de las otras cinco.
  local url_respaldo
  url_respaldo="$(leer_variable_env "$INV_ENV_PROD" INV_RESPALDO_DATABASE_URL)" || morir "falta INV_RESPALDO_DATABASE_URL en $INV_ENV_PROD"
  clave_respaldo="$(clave_de_url "$url_respaldo" inv_respaldo)"
  [ "$clave_respaldo" != "$clave_dueno" ] && [ "$clave_respaldo" != "$clave_app" ] &&
    { [ -z "$clave_precios" ] || [ "$clave_respaldo" != "$clave_precios" ]; } &&
    { [ -z "$clave_ia" ] || [ "$clave_respaldo" != "$clave_ia" ]; } &&
    { [ -z "$clave_alertas" ] || [ "$clave_respaldo" != "$clave_alertas" ]; } ||
    morir "inv_respaldo debe tener una clave distinta de las de inv_dueno, inv_app, inv_precios, inv_ia e inv_alertas"
}

# Roles con LOGIN hoy en la base cuya línea de claves no está en el archivo de producción (los nombres, uno por línea; nunca una clave). Solo lee pg_roles (sql_roles_con_login).
# Es el aviso temprano del shell; la guarda que manda va dentro de la transacción (sql_guarda_login). Necesita COMPOSE (armar_compose), la base arriba y las claves ya validadas.
roles_que_perderian_login() {
  local con_login rol sin_linea
  con_login="$("${COMPOSE[@]}" exec -T inv-008-db psql -X -q -tA -U postgres -d inversiones -c "$(sql_roles_con_login | tr '\n' ' ')")" ||
    morir "no pude leer qué roles tienen LOGIN: no se cambió ningún rol"
  sin_linea="$(roles_sin_linea)"
  while IFS= read -r rol; do
    [ -n "$rol" ] || continue
    case $'\n'"$sin_linea"$'\n' in *$'\n'"$rol"$'\n'*) printf '%s\n' "$rol" ;; esac
  done <<<"$con_login"
}

# Aplica los roles a la base YA levantada, con las claves ya validadas: no toma los candados (los tiene quien la llama) ni levanta nada.
#   aplicar_roles                    uso suelto (main): un opcional sin línea queda NOLOGIN y sin clave, como siempre.
#   aplicar_roles --sin-bajar-login  paso 0 de desplegar-prod.sh: ANTES de cambiar nada, aborta si algún rol con LOGIN hoy quedaría sin LOGIN
#                                    por una línea ausente del archivo (lectura previa del shell y, dentro de la transacción, la guarda de sql_guarda_login). Dice solo los
#                                    nombres de los roles, nunca claves, líneas ni URLs. La entrada va en UNA transacción (BEGIN … COMMIT): todo o nada. Al terminar borra las claves.
aplicar_roles() {
  local estricto=0
  case "${1:-}" in
    "") ;;
    --sin-bajar-login) estricto=1 ;;
    *) morir "aplicar_roles: opción desconocida" ;;
  esac
  if [ "$estricto" = 1 ]; then
    local afectados
    afectados="$(roles_que_perderian_login)"
    [ -z "$afectados" ] ||
      morir "el despliegue dejaría sin LOGIN a: $(printf '%s' "$afectados" | paste -sd ',' - | sed 's/,/, /g'). El archivo de producción no trae su línea. No se cambió ningún rol (si corría un sha anterior, la vuelta atrás vuelve a levantar su imagen): agregue la línea, o quite el LOGIN a mano con scripts/crear-roles-prod.sh si es a propósito"
  fi
  local precios="sin LOGIN"
  [ -z "$clave_precios" ] || precios="con su clave"
  informar "creando o actualizando inv_dueno, inv_app e inv_precios ($precios; claves por stdin)"
  local ia="sin LOGIN"
  [ -z "$clave_ia" ] || ia="con su clave"
  informar "creando o actualizando inv_ia ($ia; clave por stdin)"
  local alertas="sin LOGIN"
  [ -z "$clave_alertas" ] || alertas="con su clave"
  informar "creando o actualizando inv_alertas ($alertas; clave por stdin)"
  informar "creando o actualizando inv_respaldo (con su clave; clave por stdin)"
  if [ "$estricto" = 1 ]; then
    generar_entrada_psql --transaccion | "${COMPOSE[@]}" exec -T inv-008-db psql -X -q -v ON_ERROR_STOP=1 -U postgres -d inversiones -tA ||
      morir "la aplicación de los roles falló: va en una sola transacción, así que si cortó antes del COMMIT no cambió ningún rol"
    # Las claves no se quedan en la memoria del despliegue, que sigue por minutos.
    unset clave_dueno clave_app clave_precios clave_ia clave_alertas clave_respaldo
  else
    generar_entrada_psql | "${COMPOSE[@]}" exec -T inv-008-db psql -X -q -v ON_ERROR_STOP=1 -U postgres -d inversiones -tA
  fi
  informar "listo"
}

crear_roles_main() {
  [ $# -eq 0 ] || morir "no lleva argumentos"
  preparar_entorno
  revisar_arbol
  # Solo levanta la base: no necesita la carpeta de respaldos (sirve también en una restauración).
  armar_compose --sin-respaldos
  validar_claves_roles
  tomar_candado_propio
  tomar_candado_comun
  negarse_si_pausado

  informar "levantando solo la base de $INV_PROYECTO_ACTIVO"
  "${COMPOSE[@]}" up -d --wait inv-008-db
  aplicar_roles
}

if [ "${BASH_SOURCE[0]}" = "$0" ]; then
  crear_roles_main "$@"
fi
