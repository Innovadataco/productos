/**
 * Entrada de los comandos `cliente:*`, `cuenta:*`, `x:*`, `aviso:*` y `clave:*`: solo cablea el proceso (qué hace cada
 * uno, en `despacho.ts`).
 * Necesita VIGIA_URL_MIGRADOR; el alta de cliente, `clave:comprobar` y `aviso:cargar`, además, la clave maestra, y
 * `cuenta:acceso`, VIGIA_RP_ID y VIGIA_ORIGEN.
 */
import { ErrorCifrado } from "@/cifrado/errores";
import { obtenerLlavero } from "@/cifrado/llavero";
import { conMigrador } from "@/db/migrador";
import { ErrorMostrable } from "@/errores";
import { leerArgumentos } from "./argumentos";
import { leerNumero } from "./aviso/leer-numero";
import { despachar } from "./despacho";

async function principal(): Promise<void> {
  process.exitCode = await despachar(leerArgumentos(process.argv.slice(2)), {
    env: process.env,
    transaccion: conMigrador,
    llavero: obtenerLlavero,
    leerNumero: () => leerNumero(),
    escribir: (texto) => process.stdout.write(texto),
    avisar: (texto) => process.stderr.write(texto),
  });
}

principal().catch((error: unknown) => {
  // Solo los mensajes propios: los de la base pueden repetir valores de las filas. Ante uno ajeno no se sabe si la
  // transacción quedó confirmada (la conexión pudo caer justo al confirmar).
  const propio = error instanceof ErrorMostrable || error instanceof ErrorCifrado;
  const nombre = error instanceof Error ? error.name : "error desconocido";
  process.stderr.write(`${propio ? error.message : `El comando falló (${nombre}). No se pudo confirmar el cambio; verifique el estado antes de repetir.`}\n`);
  process.exitCode = 1;
});
