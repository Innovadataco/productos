import { parseArgs, type ParseArgsConfig } from "node:util";
import type { DatosDeAlta } from "./alta";
import type { DatosDeCarga } from "./aviso/cargar";
import type { DatosDeAcceso } from "./cuenta/acceso";
import type { DatosDeAltaAdmin } from "./cuenta/alta-admin";
import type { DatosDeBajaDeCuenta } from "./cuenta/baja";
import type { DatosDeLlaves } from "./cuenta/llaves";
import type { DatosDePurga } from "./cuenta/purgar";
import type { DatosDeRevocacion } from "./cuenta/revocar";
import { ErrorComando } from "./errores";
import type { DatosDeDuena } from "./x/duena";
import type { Confirmable } from "./x/lo-leido";

export const USO = `Uso:
  alta --nombre <nombre> --correo <correo> --rol ejecutivo [--administrador-idc]
  baja --cliente <id> [--aunque-x-no-responda]
  duena --cliente <id> --usuario <usuario de X>
  cambiar-cuenta --cliente <id> [--confirmar <id>]
  borrar-lo-leido --cliente <id> [--confirmar <id>]
  alta-admin --correo <correo> [--operador <correo>]
  acceso --correo <correo> --operador <correo>
  llaves --correo <correo> --operador <correo>
  revocar-llaves --correo <correo> --operador <correo> (--llave <id> | --todas)
  baja-cuenta --correo <correo> --operador <correo>
  purgar --operador <correo>
  clave-comprobar [--version v<n>]
  aviso-cargar --cliente <id> --correo <correo> --operador <correo>   (el número se pide aparte)`;

export type Orden =
  | { comando: "alta"; datos: DatosDeAlta }
  | { comando: "baja"; clienteId: string; aunqueXNoResponda?: boolean }
  | { comando: "duena"; datos: DatosDeDuena }
  | { comando: "cambiar-cuenta" | "borrar-lo-leido"; datos: Confirmable }
  | { comando: "alta-admin"; datos: DatosDeAltaAdmin }
  | { comando: "acceso"; datos: DatosDeAcceso }
  | { comando: "llaves"; datos: DatosDeLlaves }
  | { comando: "revocar-llaves"; datos: DatosDeRevocacion }
  | { comando: "baja-cuenta"; datos: DatosDeBajaDeCuenta }
  | { comando: "purgar"; datos: DatosDePurga }
  | { comando: "aviso-cargar"; datos: DatosDeCarga }
  | { comando: "clave-comprobar"; datos: { version?: string } };

const CUENTA = { correo: { type: "string" }, operador: { type: "string" } } as const;

function valores(args: string[], options: NonNullable<ParseArgsConfig["options"]>) {
  try {
    const leido = parseArgs({ args, options, strict: true, allowPositionals: false, tokens: true });
    // parseArgs deja ganar a la última: una opción repetida se rechaza.
    const nombres = leido.tokens.flatMap((t) => (t.kind === "option" ? [t.name] : []));
    if (new Set(nombres).size === nombres.length) {
      return leido.values as Record<string, string | boolean | undefined>;
    }
  } catch {
    // Opción desconocida o mal escrita: mismo error que la repetida.
  }
  throw new ErrorComando(USO);
}

function ordenDeCliente(comando: string | undefined, resto: string[]): Orden | undefined {
  if (comando === "alta") {
    const { nombre, correo, rol, "administrador-idc": admin } = valores(resto, {
      nombre: { type: "string" },
      correo: { type: "string" },
      rol: { type: "string" },
      "administrador-idc": { type: "boolean" },
    });
    if (typeof nombre === "string" && typeof correo === "string" && typeof rol === "string") {
      return { comando, datos: { nombre, correo, rol, administrador: admin === true } };
    }
  }
  if (comando === "baja") {
    const { cliente, "aunque-x-no-responda": aunque } = valores(resto, {
      cliente: { type: "string" },
      "aunque-x-no-responda": { type: "boolean" },
    });
    if (typeof cliente !== "string") return undefined;
    return { comando, clienteId: cliente, ...(aunque === true ? { aunqueXNoResponda: true } : {}) };
  }
  return undefined;
}

function ordenDeX(comando: string | undefined, resto: string[]): Orden | undefined {
  if (comando === "duena") {
    const { cliente, usuario } = valores(resto, { cliente: { type: "string" }, usuario: { type: "string" } });
    if (typeof cliente !== "string" || typeof usuario !== "string") return undefined;
    return { comando, datos: { clienteId: cliente, usuario } };
  }
  if (comando !== "cambiar-cuenta" && comando !== "borrar-lo-leido") return undefined;
  const { cliente, confirmar } = valores(resto, { cliente: { type: "string" }, confirmar: { type: "string" } });
  if (typeof cliente !== "string") return undefined;
  return { comando, datos: { clienteId: cliente, ...(typeof confirmar === "string" ? { confirmar } : {}) } };
}

function ordenDeRevocacion(resto: string[]): Orden | undefined {
  const { correo, operador, llave, todas } = valores(resto, {
    ...CUENTA,
    llave: { type: "string" },
    todas: { type: "boolean" },
  }) as { correo?: string; operador?: string; llave?: string; todas?: boolean };
  // Exactamente uno: olvidar --llave no debe revocarlo todo.
  if (correo === undefined || operador === undefined || (llave !== undefined) === (todas === true)) return undefined;
  const datos = llave === undefined ? { correo, operador } : { correo, operador, llave };
  return { comando: "revocar-llaves", datos };
}

function ordenDeCuenta(comando: string | undefined, resto: string[]): Orden | undefined {
  if (comando === "revocar-llaves") return ordenDeRevocacion(resto);
  if (comando === "purgar") {
    const { operador } = valores(resto, { operador: CUENTA.operador });
    return typeof operador === "string" ? { comando, datos: { operador } } : undefined;
  }
  if (comando !== "alta-admin" && comando !== "acceso" && comando !== "llaves" && comando !== "baja-cuenta") {
    return undefined;
  }
  const { correo, operador } = valores(resto, CUENTA) as { correo?: string; operador?: string };
  if (correo === undefined) return undefined;
  if (comando === "alta-admin") return { comando, datos: { correo, operador } };
  return operador === undefined ? undefined : { comando, datos: { correo, operador } };
}

function ordenDeAviso(comando: string | undefined, resto: string[]): Orden | undefined {
  if (comando !== "aviso-cargar") return undefined;
  const { cliente, correo, operador } = valores(resto, { ...CUENTA, cliente: { type: "string" } });
  if (typeof cliente !== "string" || typeof correo !== "string" || typeof operador !== "string") return undefined;
  return { comando, datos: { clienteId: cliente, correo, operador } };
}

function ordenDeClave(comando: string | undefined, resto: string[]): Orden | undefined {
  if (comando !== "clave-comprobar") return undefined;
  const { version } = valores(resto, { version: { type: "string" } });
  return { comando, datos: typeof version === "string" ? { version } : {} };
}

export function leerArgumentos([comando, ...resto]: string[]): Orden {
  const orden = ordenDeCliente(comando, resto) ?? ordenDeX(comando, resto) ?? ordenDeCuenta(comando, resto)
    ?? ordenDeAviso(comando, resto) ?? ordenDeClave(comando, resto);
  if (!orden) throw new ErrorComando(USO);
  return orden;
}
