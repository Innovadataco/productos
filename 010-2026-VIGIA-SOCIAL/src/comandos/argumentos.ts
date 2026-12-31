import { parseArgs } from "node:util";
import type { DatosDeAlta } from "./alta";
import { ErrorComando } from "./errores";

export const USO = `Uso:
  alta --nombre <nombre> --correo <correo> --rol ejecutivo [--administrador-idc]
  baja --cliente <id>`;

export type Orden = { comando: "alta"; datos: DatosDeAlta } | { comando: "baja"; clienteId: string };

const OPCIONES = {
  alta: {
    nombre: { type: "string" },
    correo: { type: "string" },
    rol: { type: "string" },
    "administrador-idc": { type: "boolean" },
  },
  baja: { cliente: { type: "string" } },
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
  throw new ErrorComando(USO);
}
