/**
 * Entrada de los comandos (`npm run cliente:alta` y `cliente:baja`). Necesita VIGIA_URL_MIGRADOR y, para el alta, la
 * clave maestra. Escribe solo ids en una línea JSON.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { obtenerLlavero } from "@/cifrado/llavero";
import { conMigrador } from "@/db/migrador";
import { altaEnTransaccion } from "./alta";
import { leerArgumentos } from "./argumentos";
import { bajaEnTransaccion } from "./baja";
import { ErrorComando } from "./errores";

async function principal(): Promise<void> {
  const orden = leerArgumentos(process.argv.slice(2));
  let resultado: object;
  if (orden.comando === "alta") {
    const llavero = obtenerLlavero();
    resultado = await conMigrador((tx) => altaEnTransaccion(tx, orden.datos, llavero));
  } else {
    resultado = await conMigrador((tx) => bajaEnTransaccion(tx, orden.clienteId));
  }
  process.stdout.write(`${JSON.stringify(resultado)}\n`);
}

principal().catch((error: unknown) => {
  // Solo los mensajes propios: los de la base pueden repetir valores de las filas.
  const propio = error instanceof ErrorComando || error instanceof ErrorCifrado;
  const nombre = error instanceof Error ? error.name : "error desconocido";
  process.stderr.write(`${propio ? error.message : `El comando falló (${nombre}). No se cambió nada.`}\n`);
  process.exitCode = 1;
});
