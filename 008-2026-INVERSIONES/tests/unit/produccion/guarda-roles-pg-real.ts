// Guarda POSITIVA de INV_ROLES_PG_REAL=1 (solo apoyo de pruebas): roles-base crea roles, que son del servidor entero,
// y borra bases. Fuera de CI solo puede correr contra el clúster efímero conocido: no se excluyen puertos malos, se
// acepta únicamente lo esperado. Falla cerrado (lanza, nunca salta) y sus mensajes no llevan la URL ni la clave:
// a lo sumo el nombre de la base y el puerto. El guion de la corrida usa estas mismas constantes.
export const PUERTO_EFIMERO = "5448";
export const BASE_EFIMERA = "inv_efimera_test";
/** Bases que puede tener el clúster. inv_roles_test entra por si quedó de una corrida anterior. */
export const BASES_PERMITIDAS: readonly string[] = ["postgres", "template0", "template1", BASE_EFIMERA, "inv_roles_test"];
const HOSTS_LOOPBACK: ReadonlySet<string> = new Set(["127.0.0.1", "localhost", "[::1]"]);
/** Único parámetro de URL que no mueve la conexión. */
const PARAMETRO_PERMITIDO = "schema";

function leerUrl(url: string | undefined): URL {
  if (!url) throw new Error("DATABASE_URL_TEST falta: la guarda de INV_ROLES_PG_REAL cierra");
  try {
    return new URL(url);
  } catch {
    throw new Error("DATABASE_URL_TEST no es una URL válida: la guarda de INV_ROLES_PG_REAL cierra");
  }
}

export function validarUrlPgReal(url: string | undefined): void {
  const u = leerUrl(url);
  for (const nombre of u.searchParams.keys()) {
    if (nombre !== PARAMETRO_PERMITIDO) throw new Error("DATABASE_URL_TEST trae un parámetro que puede mover la conexión: solo se admite schema");
  }
  if (!HOSTS_LOOPBACK.has(u.hostname)) throw new Error("el host de DATABASE_URL_TEST no es loopback: la guarda de INV_ROLES_PG_REAL cierra");
  if (u.port !== PUERTO_EFIMERO) throw new Error(`el puerto de DATABASE_URL_TEST no es ${PUERTO_EFIMERO} (el único permitido)`);
  const base = decodeURIComponent(u.pathname.slice(1));
  if (base !== BASE_EFIMERA) throw new Error(`la base ${base} no es ${BASE_EFIMERA} (la única permitida)`);
}

export function validarClusterPgReal(bases: readonly string[]): void {
  const extra = bases.filter((b) => !BASES_PERMITIDAS.includes(b));
  if (extra.length > 0) throw new Error(`el clúster tiene otras bases además de las permitidas: ${extra.join(", ")}`);
}

export async function guardaPgReal(url: string | undefined, listarBases: () => Promise<readonly string[]>): Promise<void> {
  validarUrlPgReal(url);
  let bases: readonly string[];
  try {
    bases = await listarBases();
  } catch {
    throw new Error("no se pudo listar pg_database: la guarda de INV_ROLES_PG_REAL cierra");
  }
  validarClusterPgReal(bases);
}
