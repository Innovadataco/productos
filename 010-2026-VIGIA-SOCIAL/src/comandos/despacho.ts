/**
 * Qué corre cada orden y qué escribe. El resultado va en una línea JSON por `escribir`; los avisos, por `avisar`, para
 * no romperla. `cuenta:acceso` escribe su propio texto.
 */
import { setTimeout as pausa } from "node:timers/promises";
import type { ReglaDeNumero } from "@/avisos/numero";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { altaEnTransaccion } from "./alta";
import type { Orden } from "./argumentos";
import { cargarAvisoEnTransaccion } from "./aviso/cargar";
import { darDeBajaCliente, type DepsBajaCliente } from "./baja-cliente";
import { comprobarClaveEnTransaccion } from "./clave";
import { crearAcceso } from "./cuenta/acceso";
import { altaAdminEnTransaccion } from "./cuenta/alta-admin";
import { AVISO_DE_BAJA, bajaDeCuentaEnTransaccion } from "./cuenta/baja";
import { llavesEnTransaccion } from "./cuenta/llaves";
import { purgarCuentas } from "./cuenta/purgar";
import { revocarEnTransaccion } from "./cuenta/revocar";
import { borrarLoLeidoEnTransaccion } from "./x/borrar-lo-leido";
import { cambiarCuentaEnTransaccion } from "./x/cambiar-cuenta";
import type { Salida } from "./x/comun";
import { duenaEnTransaccion } from "./x/duena";

export const AVISO_DE_ASCENSO =
  "Falta crear el enlace nuevo con cuenta:acceso para que la persona registre su equipo.";

export const AVISO_DE_CARGA = "La persona tiene que aceptarlo y confirmarlo en Vigía.";

type Dependencias = Readonly<{
  env: Record<string, string | undefined>;
  /** Devuelve solo después de confirmar; si no se confirma, lanza. */
  transaccion: <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
  llavero: () => Llavero;
  leerNumero: () => Promise<string>;
  /** Solo las pruebas la cambian: no usan números reales. */
  regla?: ReglaDeNumero;
  escribir: (texto: string) => unknown;
  avisar: (texto: string) => unknown;
  /** Con lo que la baja espera al agente. */
  reloj?: Pick<DepsBajaCliente, "ahora" | "esperar">;
}>;

const RELOJ: Pick<DepsBajaCliente, "ahora" | "esperar"> = { ahora: () => new Date(), esperar: (ms) => pausa(ms) };

/** `fallo`: el resultado se escribe igual, pero el comando sale con error. */
async function correr(
  orden: Exclude<Orden, { comando: "acceso" }>,
  deps: Dependencias,
): Promise<Salida & { readonly fallo?: boolean }> {
  const { transaccion } = deps;
  switch (orden.comando) {
    case "alta": {
      const llavero = deps.llavero();
      return { resultado: await transaccion((tx) => altaEnTransaccion(tx, orden.datos, llavero)) };
    }
    case "baja": {
      const { comando: _, ...pedido } = orden;
      return darDeBajaCliente(pedido, { transaccion, avisar: deps.avisar, ...(deps.reloj ?? RELOJ) });
    }
    case "duena":
      return transaccion((tx) => duenaEnTransaccion(tx, orden.datos));
    case "cambiar-cuenta":
      return transaccion((tx) => cambiarCuentaEnTransaccion(tx, orden.datos));
    case "borrar-lo-leido":
      return transaccion((tx) => borrarLoLeidoEnTransaccion(tx, orden.datos));
    case "alta-admin": {
      const resultado = await transaccion((tx) => altaAdminEnTransaccion(tx, orden.datos));
      // Solo un ascenso trae la cuenta de llaves.
      return { resultado, aviso: resultado.llavesRevocadas === undefined ? undefined : AVISO_DE_ASCENSO };
    }
    case "llaves":
      return { resultado: await transaccion((tx) => llavesEnTransaccion(tx, orden.datos)) };
    case "revocar-llaves":
      return { resultado: await transaccion((tx) => revocarEnTransaccion(tx, orden.datos)) };
    case "baja-cuenta":
      return { resultado: await transaccion((tx) => bajaDeCuentaEnTransaccion(tx, orden.datos)), aviso: AVISO_DE_BAJA };
    case "aviso-cargar": {
      const llavero = deps.llavero();
      // Antes de abrir la transacción: quien escribe puede tardar.
      const numero = await deps.leerNumero();
      const resultado = await transaccion((tx) =>
        cargarAvisoEnTransaccion(tx, orden.datos, numero, llavero, deps.regla),
      );
      return { resultado, aviso: AVISO_DE_CARGA };
    }
    case "clave-comprobar": {
      const llavero = deps.llavero();
      const resultado = await transaccion((tx) => comprobarClaveEnTransaccion(tx, orden.datos, llavero));
      // Repetir el comando sobre lo ya comprobado no es un error.
      return { resultado, fallo: !["creada", "ya_comprobada"].includes(resultado.resultado) };
    }
    case "purgar":
      // Una transacción por tanda.
      return { resultado: await purgarCuentas(orden.datos, transaccion) };
  }
}

/** Se resuelve con el código de salida; los fallos previstos se lanzan. */
export async function despachar(orden: Orden, deps: Dependencias): Promise<number> {
  const { env, transaccion, escribir, avisar } = deps;
  if (orden.comando === "acceso") {
    await crearAcceso(orden.datos, { env, transaccion, escribir });
    return 0;
  }
  const { resultado, aviso, fallo } = await correr(orden, deps);
  escribir(`${JSON.stringify(resultado)}\n`);
  if (aviso !== undefined) avisar(`${aviso}\n`);
  return fallo ? 1 : 0;
}
