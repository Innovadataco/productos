/** Lecturas de pg_catalog sobre el esquema public. Reciben el cliente o una transacción, para poder mutar y revisar. */
import type { Prisma, PrismaClient } from "@prisma/client";

type Consulta = PrismaClient | Prisma.TransactionClient;

async function textos(db: Consulta, sql: string): Promise<string[]> {
  const filas = await db.$queryRawUnsafe<Array<{ texto: string }>>(sql);
  return filas.map((f) => f.texto);
}

/**
 * Toda tabla con cliente_id lleva seguridad por fila forzada, cliente_id obligatorio y alguna política. Las que no lo
 * llevan son exactamente las de la lista cerrada.
 */
export async function problemasDeTablas(db: Consulta, sinClienteId: Record<string, { rls: boolean }>): Promise<string[]> {
  const tablas = await db.$queryRaw<
    Array<{ tabla: string; rls: boolean; forzada: boolean; columna: boolean; obligatoria: boolean; politicas: number }>
  >`
    SELECT c.relname::text AS tabla, c.relrowsecurity AS rls, c.relforcerowsecurity AS forzada,
           a.attname IS NOT NULL AS columna, coalesce(a.attnotnull, false) AS obligatoria,
           (SELECT count(*)::int FROM pg_policy p WHERE p.polrelid = c.oid) AS politicas
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'cliente_id' AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY 1`;
  const faltan = Object.keys(sinClienteId).filter((nombre) => !tablas.some((t) => t.tabla === nombre));
  return [
    ...faltan.map((nombre) => `${nombre} está en la lista cerrada y no existe`),
    ...tablas.flatMap((t) => {
      const excepcion = Object.hasOwn(sinClienteId, t.tabla) ? sinClienteId[t.tabla] : undefined;
      const conRls = [
        ...(t.rls ? [] : [`${t.tabla} sin seguridad por fila`]),
        ...(t.forzada ? [] : [`${t.tabla} sin FORCE`]),
        ...(t.politicas > 0 ? [] : [`${t.tabla} sin política`]),
      ];
      if (excepcion) {
        return [
          ...(t.columna ? [`${t.tabla} tiene cliente_id y sigue en la lista cerrada`] : []),
          ...(excepcion.rls ? conRls : []),
        ];
      }
      if (!t.columna) return [`${t.tabla} no tiene cliente_id ni está en la lista cerrada`];
      return [...conRls, ...(t.obligatoria ? [] : [`${t.tabla} admite cliente_id nulo`])];
    }),
  ];
}

/** Lo que podría saltarse las políticas o esconder datos: nada de esto se admite en public. */
export const objetosNoAdmitidos = (db: Consulta) =>
  textos(
    db,
    `SELECT c.relname::text || ' (' || c.relkind::text || ')' AS texto
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND (c.relkind IN ('m', 'f', 'p', 'S') OR c.relispartition
            OR (c.relkind = 'v' AND NOT coalesce(c.reloptions, '{}') @> ARRAY['security_invoker=true']))
     ORDER BY 1`,
  );

export const politicas = (db: Consulta) =>
  textos(
    db,
    `SELECT concat_ws(' | ', tablename, policyname, permissive, cmd, (SELECT string_agg(r::text, ',' ORDER BY r::text) FROM unnest(roles) AS r),
                      'USING ' || qual, 'CHECK ' || with_check) AS texto
     FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename COLLATE "C", policyname COLLATE "C"`,
  );

export const funcionesDefiner = (db: Consulta) =>
  textos(
    db,
    `SELECT concat_ws(' | ', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ') -> ' || pg_get_function_result(p.oid),
                      pg_get_userbyid(p.proowner), array_to_string(p.proconfig, ';')) AS texto
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.prosecdef ORDER BY 1`,
  );

/** Permisos de PUBLIC (grantee 0) en tablas, columnas y funciones, contando los que hay por omisión. */
export const permisosAPublic = (db: Consulta) =>
  textos(
    db,
    `SELECT c.relname::text || ': ' || a.privilege_type AS texto
     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace,
          aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a
     WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f') AND a.grantee = 0
     UNION ALL
     SELECT c.relname::text || '.' || t.attname::text || ': ' || a.privilege_type
     FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
          aclexplode(t.attacl) a
     WHERE n.nspname = 'public' AND a.grantee = 0
     UNION ALL
     SELECT p.proname::text || '(): ' || a.privilege_type
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace,
          aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
     WHERE n.nspname = 'public' AND a.grantee = 0
     ORDER BY 1`,
  );

/**
 * Quién, además del dueño, puede ejecutar las funciones de PostgreSQL que toman un candado por nombre; «todos» es PUBLIC.
 * Una firma nueva nace abierta a todos: una versión que la traiga se ve aquí.
 */
export const candadosPorNombre = (db: Consulta) =>
  textos(
    db,
    `SELECT coalesce(r.rolname::text, 'todos') || ' ' || p.oid::regprocedure::text AS texto
     FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
          LEFT JOIN pg_roles r ON r.oid = a.grantee
     WHERE p.pronamespace = 'pg_catalog'::regnamespace AND p.proname LIKE '%advisory%' AND p.proname NOT LIKE '%unlock%'
       AND a.grantee <> p.proowner
     ORDER BY 1`,
  );

/** Todo lo que la app, el agente y el ingreso pueden hacer en public: tablas, columnas sueltas y funciones. */
export const permisosDeLosRolesDeServicio = (db: Consulta) =>
  textos(
    db,
    `WITH roles(rol) AS (VALUES ('vs010_agente'), ('vs010_app'), ('vs010_ingreso')),
     tablas AS (
       SELECT c.oid, c.relname::text AS nombre FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f')
     ),
     verbos(verbo, por_columna) AS (VALUES ('SELECT', true), ('INSERT', true), ('UPDATE', true), ('REFERENCES', true),
                                           ('DELETE', false), ('TRUNCATE', false), ('TRIGGER', false))
     SELECT rol || ' ' || verbo || ' ' || nombre AS texto FROM roles, tablas, verbos
     WHERE has_table_privilege(rol, oid, verbo)
     UNION ALL
     SELECT rol || ' ' || verbo || ' de columnas ' || nombre FROM roles, tablas, verbos
     WHERE por_columna AND NOT has_table_privilege(rol, oid, verbo)
       AND CASE WHEN por_columna THEN has_any_column_privilege(rol, oid, verbo) END
     UNION ALL
     SELECT rol || ' EXECUTE ' || p.proname::text FROM roles, pg_proc p
     JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND has_function_privilege(rol, p.oid, 'EXECUTE')
     ORDER BY 1`,
  );

/** Los disparadores propios (no los de las llaves foráneas), con su estado («O» es habilitado) y su definición. */
export const disparadores = (db: Consulta) =>
  textos(
    db,
    `SELECT concat_ws(' | ', c.relname::text, t.tgname::text, t.tgenabled::text, pg_get_triggerdef(t.oid)) AS texto
     FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND NOT t.tgisinternal
     ORDER BY c.relname::text COLLATE "C", t.tgname::text COLLATE "C"`,
  );

/** Los permisos concedidos columna por columna, con sus columnas, también los del migrador. */
export const permisosPorColumna = (db: Consulta) =>
  textos(
    db,
    `SELECT a.grantee::regrole::text || ' ' || a.privilege_type || ' ' || c.relname::text || ' (' ||
            string_agg(t.attname::text, ', ' ORDER BY t.attname::text) || ')' AS texto
     FROM pg_attribute t JOIN pg_class c ON c.oid = t.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace,
          aclexplode(t.attacl) a
     WHERE n.nspname = 'public'
     GROUP BY a.grantee, a.privilege_type, c.relname
     ORDER BY 1`,
  );

/** Esquemas que no son public ni del sistema (pg_temp_ es el de las tablas temporales de una sesión). */
export const esquemasPropios = (db: Consulta) =>
  textos(
    db,
    `SELECT nspname::text AS texto FROM pg_namespace
     WHERE nspname NOT IN ('public', 'pg_catalog', 'information_schema') AND nspname !~ '^pg_(toast|temp_)'
     ORDER BY 1`,
  );

/** md5 del cuerpo: disparadores, SECURITY DEFINER, las que leen quién está activo, la que borra lo leído y las internas de enviar. */
export const huellasDeFunciones = (db: Consulta) =>
  textos(
    db,
    `SELECT p.proname::text || ' | ' || rtrim(regexp_replace(md5(p.prosrc), '(.{3})', '\\1-', 'g'), '-') AS texto
     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public'
       AND (p.prosecdef OR p.prorettype = 'trigger'::regtype
            OR starts_with(p.proname, 'vs010_aviso_envio_')
            OR p.proname IN ('vs010_analisis_borrar', 'vs010_aviso_candado', 'vs010_aviso_espera_falla', 'vs010_aviso_texto', 'vs010_borrar_lo_leido', 'vs010_cliente_actual',
                        'vs010_usuario_actual'))
     ORDER BY p.proname::text COLLATE "C"`,
  );
