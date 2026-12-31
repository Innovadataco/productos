/**
 * Revisiones del catálogo de PostgreSQL. Cada una devuelve la lista de problemas (vacía = cumple), para que la prueba
 * exija «sin problemas» y la mutación exija que el mismo código los vea.
 */
import type { Prisma, PrismaClient } from "@prisma/client";

/** El cliente o una transacción suya. */
type Consulta = PrismaClient | Prisma.TransactionClient;

export const ROL_MIGRADOR = "vs010_migrador";
export const ROLES_SIN_PROPIEDAD = ["vs010_app", "vs010_agente", "vs010_ingreso"] as const;

type Atributos = {
  rolsuper: boolean;
  rolbypassrls: boolean;
  rolcreaterole: boolean;
  rolcreatedb: boolean;
  rolinherit: boolean;
  rolreplication: boolean;
  membresias: number;
};

/** El rol con el que se está conectado: su nombre, sus atributos y sus membresías. */
export async function problemasDelRolConectado(db: PrismaClient, rol: string): Promise<string[]> {
  const [fila] = await db.$queryRaw<Array<Atributos & { actual: string }>>`
    SELECT current_user::text AS actual, r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb, r.rolinherit, r.rolreplication,
           (SELECT count(*)::int FROM pg_auth_members m WHERE m.member = r.oid) AS membresias
    FROM pg_roles r WHERE r.rolname = current_user`;
  if (!fila) return [`no se encontró el rol conectado (${rol})`];
  return [
    ...(fila.actual !== rol ? [`conectado como ${fila.actual}, no como ${rol}`] : []),
    ...(["rolsuper", "rolbypassrls", "rolcreaterole", "rolcreatedb", "rolinherit", "rolreplication"] as const)
      .filter((atributo) => fila[atributo])
      .map((atributo) => `${fila.actual} tiene ${atributo}`),
    ...(fila.membresias > 0 ? [`${fila.actual} es miembro de ${fila.membresias} rol(es)`] : []),
  ];
}

/** Todo objeto con dueño del esquema public es del migrador. */
export async function problemasDePropiedad(db: Consulta): Promise<string[]> {
  const filas = await db.$queryRaw<Array<{ nombre: string; dueno: string }>>`
    SELECT c.relname::text AS nombre, pg_get_userbyid(c.relowner)::text AS dueno
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
    ORDER BY 1`;
  if (filas.length === 0) return ["no hay tablas en public"];
  return filas.filter((f) => f.dueno !== ROL_MIGRADOR).map((f) => `${f.nombre} es de ${f.dueno}`);
}

/**
 * Objetos de los que el rol es dueño, de cualquier tipo (tablas, secuencias, funciones, tipos, esquemas y bases) y en
 * cualquier base del servidor: el catálogo de dependencias compartidas los anota todos.
 */
export async function objetosPropios(db: Consulta, rol: string): Promise<number> {
  const [fila] = await db.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM pg_shdepend d JOIN pg_roles r ON r.oid = d.refobjid
    WHERE d.refclassid = 'pg_authid'::regclass AND d.deptype = 'o' AND r.rolname = ${rol}`;
  return fila!.n;
}

/** Roles que saltan la seguridad por fila (superusuario o BYPASSRLS). */
export async function rolesQueSaltanRls(db: PrismaClient): Promise<string[]> {
  const filas = await db.$queryRaw<Array<{ rolname: string }>>`
    SELECT rolname::text AS rolname FROM pg_roles WHERE rolsuper OR rolbypassrls ORDER BY 1`;
  return filas.map((f) => f.rolname);
}

export async function problemasDeRls(db: Consulta, tabla: string): Promise<string[]> {
  const [fila] = await db.$queryRaw<Array<{ activa: boolean; forzada: boolean }>>`
    SELECT c.relrowsecurity AS activa, c.relforcerowsecurity AS forzada
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname = ${tabla}`;
  if (!fila) return [`no existe la tabla ${tabla}`];
  return [
    ...(fila.activa ? [] : [`${tabla} sin seguridad por fila`]),
    ...(fila.forzada ? [] : [`${tabla} sin FORCE ROW LEVEL SECURITY`]),
  ];
}
