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
    return new PrismaClient({ datasourceUrl: url });
  } catch (error) {
    throw new RolInesperado(rol, `no se pudo preparar la conexión${codigoEntreParentesis(error)}`);
  }
}
