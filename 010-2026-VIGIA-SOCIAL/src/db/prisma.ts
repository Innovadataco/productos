/**
 * El único cliente de Prisma del proceso. Fuera de src/db no se importa (ESLint y el candado de
 * tests/unit/db): quien lo usara sin `conCliente` no tendría cliente fijado.
 * Sin `import "server-only"`: el agente corre fuera de Next, donde ese paquete lanza al importarse.
 */
import { PrismaClient } from "@prisma/client";

let clienteUnico: PrismaClient | undefined;

/** Se crea al primer uso, para que importar este módulo no exija la base (p. ej. en el build). */
export function obtenerPrisma(): PrismaClient {
  const url = process.env.DATABASE_URL;
  // El mensaje no lleva la URL: trae la clave.
  if (!url) throw new Error("Falta DATABASE_URL: la base se usa con el rol de la app o el del agente.");
  clienteUnico ??= new PrismaClient({ datasourceUrl: url });
  return clienteUnico;
}
