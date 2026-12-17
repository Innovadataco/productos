// Apoyo de matriz-privilegios.test.ts: corre la matriz-candado (scripts/verificar-privilegios.sql) contra el catálogo REAL de PostgreSQL, tras romper algo.
// Todo dentro de UNA transacción que SIEMPRE se deshace (CREATE ROLE, ALTER … OWNER, GRANT y REVOKE son transaccionales) y que no deja nada en el clúster
// (los roles son de todo el clúster: `instantanea` compara pg_roles, pg_auth_members, pg_db_role_setting, la base y las ACL antes y después).
// Solo la base *_test. Solo nombres ficticios. No es una prueba (no termina en .test.ts).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { PrismaClient } from "@prisma/client";
import { funcion, ruta008 } from "../../unit/produccion/falsos";

export type Tx = Pick<PrismaClient, "$executeRawUnsafe" | "$queryRawUnsafe">;

/**
 * El texto de la matriz, tal cual está en scripts/. Para medir que cada regla tiene su prueba se puede apuntar a una copia mutada FUERA del repo con
 * INV_MATRIZ_SQL (ruta absoluta de un archivo suelto); sin la variable, que es lo normal y lo del CI, es siempre el del repo.
 */
export const MATRIZ = readFileSync(process.env.INV_MATRIZ_SQL ?? fileURLToPath(new URL("../../../scripts/verificar-privilegios.sql", import.meta.url)), "utf8");

/**
 * Las consultas de solo lectura que el encabezado de la matriz deja listas para pegar (extensiones instaladas y sus funciones miembro): las líneas del encabezado
 * que empiezan con «--» y tres espacios, partidas por «;». Cada una sin el «;» final.
 */
export function consultasDeExtensiones(matriz: string = MATRIZ): string[] {
  const encabezado = matriz.slice(0, matriz.search(/^DO\s+\$\$/m));
  const cuerpo = encabezado
    .split("\n")
    .filter((l) => l.startsWith("--   "))
    .map((l) => l.slice(5))
    .join("\n");
  return cuerpo
    .split(";")
    .map((q) => q.trim())
    .filter((q) => q !== "");
}

const SQL_ROLES = readFileSync(ruta008("scripts/crear-roles-prod.sql"), "utf8");
const SQL_PRIVILEGIOS = readFileSync(ruta008("docker/migrador/privilegios.sql"), "utf8");

/** Las plantillas SQL de crear-roles-prod.sh que crean los cinco roles opcionales (la misma lectura que roles-lectura-local.test.ts). */
const PLANTILLAS = ["sql_rol_precios", "sql_rol_ia", "sql_rol_alertas", "sql_rol_lectura", "sql_rol_respaldo"] as const;
const sqlDePlantilla = (nombre: string): string => {
  const r = funcion(ruta008("scripts/crear-roles-prod.sh"), nombre, { PATH: process.env.PATH });
  if (r.status !== 0) throw new Error(`${nombre}: ${r.stderr}`);
  return r.stdout;
};

/** Parte un SQL (sin comentarios) en sentencias, sin cortar dentro de un cuerpo $$ … $$. */
export function sentencias(texto: string): string[] {
  const sinComentarios = texto.replace(/--.*$/gm, "");
  const salida: string[] = [];
  let actual = "";
  let dentro = false;
  for (let i = 0; i < sinComentarios.length; i += 1) {
    if (sinComentarios.startsWith("$$", i)) {
      dentro = !dentro;
      actual += "$$";
      i += 1;
    } else if (sinComentarios[i] === ";" && !dentro) {
      if (actual.trim() !== "") salida.push(actual.trim());
      actual = "";
    } else {
      actual += sinComentarios[i];
    }
  }
  if (actual.trim() !== "") salida.push(actual.trim());
  return salida;
}

async function correr(tx: Tx, texto: string): Promise<void> {
  for (const s of sentencias(texto)) await tx.$executeRawUnsafe(s);
}

/**
 * Pasa el dueño de TODA relación y secuencia de public (y del esquema) a inv_dueno, como lo es en producción quien migra, y el de TODA función propia de public
 * (las que no son de una extensión: los disparadores de las migraciones). Medido: la base de pruebas se migra con el superusuario de la conexión, así que sus 45
 * disparadores nacen con ese dueño y con el ACL nulo (EXECUTE implícito a PUBLIC); en producción los crea inv_dueno. Las funciones de extensión no se tocan.
 */
const PASAR_DUENO = `
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT c.relname::text AS nombre,
           CASE c.relkind WHEN 'S' THEN 'SEQUENCE' WHEN 'v' THEN 'VIEW' WHEN 'm' THEN 'MATERIALIZED VIEW' WHEN 'f' THEN 'FOREIGN TABLE' ELSE 'TABLE' END AS tipo
    FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
      AND c.relowner <> 'inv_dueno'::regrole
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a', 'i') AND c.relkind = 'S')
  LOOP
    EXECUTE format('ALTER %s public.%I OWNER TO inv_dueno', r.tipo, r.nombre);
  END LOOP;
  -- Las secuencias de una columna cambian de dueño con su tabla; las sueltas, arriba. Si queda alguna, se dice.
  IF EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S') AND c.relowner <> 'inv_dueno'::regrole) THEN
    RAISE EXCEPTION 'preludio: quedó una relación de public con un dueño que no es inv_dueno';
  END IF;
  FOR r IN
    SELECT 'public.' || quote_ident(p.proname) || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS firma,
           CASE p.prokind WHEN 'p' THEN 'PROCEDURE' WHEN 'a' THEN 'AGGREGATE' ELSE 'FUNCTION' END AS tipo
    FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proowner <> 'inv_dueno'::regrole
      AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
  LOOP
    EXECUTE format('ALTER %s %s OWNER TO inv_dueno', r.tipo, r.firma);
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proowner <> 'inv_dueno'::regrole
             AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')) THEN
    RAISE EXCEPTION 'preludio: quedó una función propia de public con un dueño que no es inv_dueno';
  END IF;
END
$$`;

/**
 * El preludio común, DENTRO de la transacción (como el que ya validó el Líder a mano): los roles de producción (crear-roles-prod.sql y las cinco plantillas
 * de crear-roles-prod.sh), el dueño del esquema public y de cada relación y secuencia pasa a inv_dueno, se limpia el residuo de otras pruebas
 * (pg_signal_backend con USAGE sobre public) y se corre privilegios.sql con SET ROLE inv_dueno, como el migrador. Pide superusuario.
 */
export async function preludio(tx: Tx): Promise<void> {
  await correr(tx, SQL_ROLES);
  for (const p of PLANTILLAS) await correr(tx, sqlDePlantilla(p));
  await tx.$executeRawUnsafe(PASAR_DUENO);
  await tx.$executeRawUnsafe("REVOKE ALL ON SCHEMA public FROM pg_signal_backend");
  await tx.$executeRawUnsafe("SET LOCAL ROLE inv_dueno");
  await correr(tx, SQL_PRIVILEGIOS);
  await tx.$executeRawUnsafe("RESET ROLE");
}

class Deshacer extends Error {}

/** Lo que es de TODO el clúster (o de la base) y estos casos podrían tocar. Debe ser idéntico antes y después. */
export async function instantanea(db: PrismaClient): Promise<string> {
  const consultas = [
    "SELECT to_jsonb(r)::text AS j FROM pg_roles r ORDER BY rolname",
    "SELECT jsonb_build_array(roleid::regrole::text, member::regrole::text, grantor::regrole::text, admin_option, inherit_option, set_option)::text AS j FROM pg_auth_members ORDER BY 1",
    "SELECT jsonb_build_array(setdatabase, setrole::regrole::text, setconfig)::text AS j FROM pg_db_role_setting ORDER BY 1",
    "SELECT jsonb_build_array(datname, datdba::regrole::text, datacl)::text AS j FROM pg_database ORDER BY 1",
    // Funciones de public (propias y de extensión): dueño, ACL y si son SECURITY DEFINER; y los esquemas que hay (sin los temporales de otras sesiones).
    `SELECT jsonb_build_array(p.oid::regprocedure::text, p.proowner::regrole::text, p.proacl, p.prosecdef)::text AS j
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace ORDER BY 1`,
    `SELECT jsonb_build_array(nspname, nspowner::regrole::text, nspacl)::text AS j FROM pg_namespace
     WHERE nspname NOT LIKE 'pg\\_temp\\_%' AND nspname NOT LIKE 'pg\\_toast\\_temp\\_%' ORDER BY nspname`,
    // Las ACL, dueños y ACL de columna de todo lo de public: un digest por objeto.
    `SELECT jsonb_build_array(c.relname, c.relkind, c.relowner::regrole::text, c.relacl,
              (SELECT jsonb_agg(jsonb_build_array(a.attname, a.attacl) ORDER BY a.attnum) FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attacl IS NOT NULL))::text AS j
     FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace ORDER BY c.relname`,
  ];
  const partes: string[][] = [];
  for (const q of consultas) partes.push((await db.$queryRawUnsafe<{ j: string }[]>(q)).map((f) => f.j));
  return JSON.stringify(partes);
}

/** Corre `pasos` con el preludio hecho, en UNA transacción que siempre se deshace, y exige el clúster idéntico antes y después. */
export async function enRollback(db: PrismaClient, pasos: (tx: Tx) => Promise<void>): Promise<void> {
  const antes = await instantanea(db);
  try {
    await db.$transaction(
      async (tx) => {
        const t = tx as unknown as Tx;
        await preludio(t);
        await pasos(t);
        throw new Deshacer();
      },
      { timeout: 180_000, maxWait: 60_000 },
    );
  } catch (e) {
    if (!(e instanceof Deshacer)) throw e;
  }
  if ((await instantanea(db)) !== antes) throw new Error("el clúster (roles, membresías, ajustes, base, esquemas, funciones o ACL de los objetos de public) quedó distinto tras el ROLLBACK");
}

export type Resultado = { error: string | null; codigo: string | null };

type OpcionesDeProbar = {
  /** La matriz que se corre (por omisión, la del archivo; los controles positivos pasan una mutada). */
  matriz?: string;
  /** El rol con que corre la matriz: por omisión inv_dueno, el rol con que la corre el migrador; null = el superusuario de la conexión. */
  como?: string | null;
  /** Corre la matriz dentro de SET TRANSACTION READ ONLY (por omisión sí: es un control de la prueba; el migrador la corre sin transacción, `prisma db execute --file`). */
  soloLectura?: boolean;
};

function errorDe(e: unknown): { mensaje: string; codigo: string | null } {
  const meta = (e as { meta?: { code?: string; message?: string } }).meta;
  return { mensaje: meta?.message ?? (e instanceof Error ? e.message : String(e)), codigo: meta?.code ?? null };
}

/**
 * Rompe algo (`romper`, como superusuario y en escritura), corre la matriz como inv_dueno y, además, dentro de READ ONLY (control de la prueba: el migrador la corre sin transacción) y deshace TODO con un
 * SAVEPOINT: dentro de la misma transacción se pueden probar varios casos seguidos. Devuelve el mensaje del error de la matriz (sin el texto de la consulta)
 * y su SQLSTATE, o null si pasó. Un NOTICE no se ve desde Prisma: para leer el texto del aviso final se corre una matriz con RAISE NOTICE → RAISE EXCEPTION.
 */
export async function probar(tx: Tx, romper: readonly string[] = [], opciones: OpcionesDeProbar = {}): Promise<Resultado> {
  const { matriz = MATRIZ, como = "inv_dueno", soloLectura = true } = opciones;
  let resultado: Resultado = { error: null, codigo: null };
  await tx.$executeRawUnsafe("SAVEPOINT matriz");
  try {
    for (const s of romper) await tx.$executeRawUnsafe(s);
    if (soloLectura) await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    if (como !== null) await tx.$executeRawUnsafe(`SET LOCAL ROLE ${como}`);
    // La prueba no distinguiría nada si no corriera como se dice: se comprueba desde dentro.
    const sesion = await tx.$queryRawUnsafe<{ rol: string; lectura: string }[]>("SELECT current_user::text AS rol, current_setting('transaction_read_only') AS lectura");
    if (sesion[0]?.lectura !== (soloLectura ? "on" : "off")) throw new Error(`la matriz no corre con transaction_read_only=${soloLectura ? "on" : "off"}`);
    if (como !== null && sesion[0]?.rol !== como) throw new Error(`la matriz no corre como ${como}`);
    try {
      await tx.$executeRawUnsafe(matriz);
    } catch (e) {
      const { mensaje, codigo } = errorDe(e);
      resultado = { error: mensaje, codigo };
    }
  } finally {
    // Tras un error la transacción está abortada: solo ROLLBACK TO la recupera (y deshace también el SET ROLE y el READ ONLY).
    await tx.$executeRawUnsafe("ROLLBACK TO SAVEPOINT matriz");
    await tx.$executeRawUnsafe("RELEASE SAVEPOINT matriz");
  }
  return resultado;
}

/** La matriz con su aviso final convertido en error: así Prisma deja ver el texto del NOTICE. Exige que haya exactamente uno. */
export function matrizConAvisoComoError(matriz: string = MATRIZ): string {
  const n = matriz.split("RAISE NOTICE").length - 1;
  if (n !== 1) throw new Error(`se esperaba exactamente un RAISE NOTICE en la matriz y hay ${n}`);
  return matriz.replace("RAISE NOTICE", "RAISE EXCEPTION");
}

/** Del mensaje de error de la matriz: lo que sobra y lo que falta, uno por uno («Sobran: a, b. Faltan: c»). */
export function listas(mensaje: string): { sobran: string[]; faltan: string[]; resumen: string } {
  const m = /^(?:ERROR:\s*)?(Matriz de privilegios: sobran (\d+) y faltan (\d+))\. Sobran: (.*)\. Faltan: (.*)$/s.exec(mensaje);
  if (!m) throw new Error(`mensaje con otra forma: ${mensaje.slice(0, 300)}`);
  const trozos = (t: string): string[] => (t === "" ? [] : t.split(", "));
  const sobran = trozos(m[4]!);
  const faltan = trozos(m[5]!);
  if (sobran.length !== Number(m[2]) || faltan.length !== Number(m[3])) throw new Error(`los conteos del encabezado no cuadran con las listas: ${mensaje.slice(0, 300)}`);
  return { sobran, faltan, resumen: m[1]! };
}
