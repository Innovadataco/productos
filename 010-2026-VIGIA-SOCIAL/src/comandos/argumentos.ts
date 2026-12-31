import { parseArgs } from "node:util";
import type { DatosDeAlta } from "./alta";
import type { DatosDeAcceso } from "./cuenta/acceso";
import type { DatosDeAltaAdmin } from "./cuenta/alta-admin";
import { ErrorComando } from "./errores";

export const USO = `Uso:
  alta --nombre <nombre> --correo <correo> --rol ejecutivo [--administrador-idc]
  baja --cliente <id>
  alta-admin --correo <correo> [--operador <correo>]
  acceso --correo <correo> --operador <correo>`;

export type Orden =
  | { comando: "alta"; datos: DatosDeAlta }
  | { comando: "baja"; clienteId: string }
  | { comando: "alta-admin"; datos: DatosDeAltaAdmin }
  | { comando: "acceso"; datos: DatosDeAcceso };

const OPCIONES = {
  alta: {
    nombre: { type: "string" },
    correo: { type: "string" },
    rol: { type: "string" },
    "administrador-idc": { type: "boolean" },
  },
  baja: { cliente: { type: "string" } },
  cuenta: { correo: { type: "string" }, operador: { type: "string" } },
} as const;

function valores(args: string[], opciones: (typeof OPCIONES)[keyof typeof OPCIONES]) {
  try {
    return parseArgs({ args, options: opciones, strict: true, allowPositionals: false }).values as Record<
      string,
      string | boolean | undefined
    >;
  } catch {
    throw new ErrorComando(USO);
  }
}

export function leerArgumentos([comando, ...resto]: string[]): Orden {
  if (comando === "alta") {
    const { nombre, correo, rol, "administrador-idc": admin } = valores(resto, OPCIONES.alta);
    if (typeof nombre === "string" && typeof correo === "string" && typeof rol === "string") {
      return { comando, datos: { nombre, correo, rol, administrador: admin === true } };
    }
  }
  if (comando === "baja") {
    const { cliente } = valores(resto, OPCIONES.baja);
    if (typeof cliente === "string") return { comando, clienteId: cliente };
  }
  if (comando === "alta-admin" || comando === "acceso") {
    const { correo, operador } = valores(resto, OPCIONES.cuenta) as { correo?: string; operador?: string };
    if (comando === "alta-admin" && correo !== undefined) return { comando, datos: { correo, operador } };
    if (comando === "acceso" && correo !== undefined && operador !== undefined) {
      return { comando, datos: { correo, operador } };
    }
  }
  throw new ErrorComando(USO);
}
