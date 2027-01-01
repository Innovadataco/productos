/**
 * Los clientes de Prisma del proceso, uno por rol. Fuera de src/db no se importa (ESLint y el candado de
 * tests/unit/db): quien lo usara sin `conCliente` no tendría cliente fijado.
 * Sin `import "server-only"`: el agente corre fuera de Next, donde ese paquete lanza al importarse.
 */
import { PrismaClient } from "@prisma/client";
import { ErrorMostrable } from "@/errores";
import { codigoEntreParentesis, comprobarRol, RolInesperado, type RolDeBase } from "./comprobar-rol";

/** La app y el agente son procesos distintos y cada uno trae la suya; si trae la de otro rol, falla. */
const VARIABLE_DE_URL: Readonly<Record<RolDeBase, "DATABASE_URL" | "VIGIA_URL_INGRESO">> = {
  vs010_app: "DATABASE_URL",
  vs010_agente: "DATABASE_URL",
  vs010_ingreso: "VIGIA_URL_INGRESO",
};

/**
 * Límites de cada conexión, en segundos (Prisma 5.22): abrirla, esperar una libre del pool y esperar la respuesta de una
 * consulta. Los plazos del rol los corta la base; estos valen cuando la base no contesta, y por eso `socket_timeout` va
 * por encima de `statement_timeout`. Mandan sobre lo que traiga la URL. En la app y el agente solo faltaba el último: los
 * otros dos ya tienen omisión (5 s y 10 s).
 *
 * `pgbouncer` en la app y en el ingreso no es un límite y no usamos PgBouncer: está para que ninguna sentencia preparada
 * pase de una persona a otra en una conexión reutilizada (Prisma las descarta antes de cada uso). Sin él, un SQL metido
 * las reemplaza: por la app ve el pase y la huella de quien use después la conexión; por el ingreso le abre la sesión con
 * un token ajeno o le deja una llave ajena en la cuenta. El agente no atiende a personas y no lo lleva.
 */
export const LIMITES_DE_CONEXION: Readonly<Record<RolDeBase, Readonly<Record<string, string>>>> = {
  vs010_ingreso: { connect_timeout: "3", pool_timeout: "4", socket_timeout: "7", pgbouncer: "true" },
  vs010_app: { socket_timeout: "20", pgbouncer: "true" },
  vs010_agente: { socket_timeout: "20" },
};

function conLimites(url: string, rol: RolDeBase): string {
  const limites = Object.entries(LIMITES_DE_CONEXION[rol]);
  if (limites.length === 0) return url;
  const conellos = new URL(url);
  for (const [nombre, valor] of limites) conellos.searchParams.set(nombre, valor);
  return conellos.toString();
}

const comprobadas = new Map<RolDeBase, Promise<PrismaClient>>();

/**
 * El cliente del rol pedido, creado y comprobado al primer uso (importar este módulo no exige la base, p. ej. en el
 * build). Basta comprobarlo una vez: todas las conexiones de su pool usan la misma URL. Un fallo no se recuerda.
 */
export function baseDe(rol: RolDeBase): Promise<PrismaClient> {
  const guardada = comprobadas.get(rol);
  if (guardada) return guardada;
  const nueva = abrir(rol);
  comprobadas.set(rol, nueva);
  nueva.catch(() => comprobadas.delete(rol));
  return nueva;
}

/** Para salir limpio. Un fallo se dice y no impide salir. */
export async function desconectarTodas(): Promise<void> {
  const abiertas = [...comprobadas.values()];
  comprobadas.clear();
  const cerrar = async (abierta: Promise<PrismaClient>) => (await abierta).$disconnect();
  const resultados = await Promise.allSettled(abiertas.map(cerrar));
  if (resultados.some((r) => r.status === "rejected")) process.stderr.write("Aviso: no se pudo desconectar de la base.\n");
}

async function abrir(rol: RolDeBase): Promise<PrismaClient> {
  const variable = VARIABLE_DE_URL[rol];
  const url = process.env[variable];
  // Ningún mensaje lleva la URL: trae la clave.
  if (!url) throw new ErrorMostrable(`Falta ${variable}: la base se usa con el rol ${rol}.`);
  const db = crear(url, rol);
  try {
    await conectar(db, rol);
    await comprobarRol(db, rol);
    return db;
  } catch (error) {
    // Un fallo al desconectar no debe tapar el motivo.
    await db.$disconnect().catch(() => process.stderr.write("Aviso: no se pudo desconectar de la base.\n"));
    throw error;
  }
}

/** Aparte de la primera consulta: solo así Prisma dice el código (clave mala, base caída) de una conexión fallida. */
async function conectar(db: PrismaClient, rol: RolDeBase): Promise<void> {
  try {
    await db.$connect();
  } catch (error) {
    throw new RolInesperado(rol, `no se pudo conectar con la base${codigoEntreParentesis(error)}`);
  }
}

function crear(url: string, rol: RolDeBase): PrismaClient {
  try {
    return new PrismaClient({ datasourceUrl: conLimites(url, rol) });
  } catch (error) {
    throw new RolInesperado(rol, `no se pudo preparar la conexión${codigoEntreParentesis(error)}`);
  }
}
