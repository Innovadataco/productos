/**
 * Entrada de los comandos (`cliente:alta`, `cliente:baja`, `cuenta:alta-admin` y `cuenta:acceso`). Necesita
 * VIGIA_URL_MIGRADOR y, para el alta de cliente, la clave maestra. Escriben solo ids en una línea JSON, salvo
 * `cuenta:acceso`, que escribe el enlace (y exige VIGIA_RP_ID y VIGIA_ORIGEN).
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { obtenerLlavero } from "@/cifrado/llavero";
import { conMigrador } from "@/db/migrador";
import { ErrorMostrable } from "@/errores";
import { altaEnTransaccion } from "./alta";
import { leerArgumentos } from "./argumentos";
import { bajaEnTransaccion } from "./baja";
import { crearAcceso } from "./cuenta/acceso";
import { altaAdminEnTransaccion } from "./cuenta/alta-admin";

async function principal(): Promise<void> {
  const orden = leerArgumentos(process.argv.slice(2));
  if (orden.comando === "acceso") {
    const escribir = (texto: string) => process.stdout.write(texto);
    await crearAcceso(orden.datos, { env: process.env, transaccion: conMigrador, escribir });
    return;
  }
  let resultado: object;
  if (orden.comando === "alta") {
    const llavero = obtenerLlavero();
    resultado = await conMigrador((tx) => altaEnTransaccion(tx, orden.datos, llavero));
  } else if (orden.comando === "alta-admin") {
    resultado = await conMigrador((tx) => altaAdminEnTransaccion(tx, orden.datos));
  } else {
    resultado = await conMigrador((tx) => bajaEnTransaccion(tx, orden.clienteId));
  }
  process.stdout.write(`${JSON.stringify(resultado)}\n`);
}

principal().catch((error: unknown) => {
  // Solo los mensajes propios: los de la base pueden repetir valores de las filas. Ante uno ajeno no se sabe si la
  // transacción quedó confirmada (la conexión pudo caer justo al confirmar).
  const propio = error instanceof ErrorMostrable || error instanceof ErrorCifrado;
  const nombre = error instanceof Error ? error.name : "error desconocido";
  process.stderr.write(`${propio ? error.message : `El comando falló (${nombre}). No se pudo confirmar el cambio; verifique el estado antes de repetir.`}\n`);
  process.exitCode = 1;
});
