/**
 * La pieza de permiso, inyectada: quien la implementa guarda y renueva los tokens. Aquí solo se usa lo que
 * entrega, y eso no se escribe en JSON, plantillas, `inspect` ni el registro.
 */
import { ErrorMostrable } from "@/errores";
import type { CuentaPropia } from "@/x/contador";
import { Secreto } from "@/x/secreto";

export interface PermisoVigente {
  readonly token: Secreto;
  readonly cuenta: CuentaPropia;
  /** Identifica el token entregado: con ella se pide renovar el que X rechazó. */
  readonly version: string;
}

/** Tiene plazo propio: `obtener` y `renovar` no pueden quedarse esperando más que el turno de lectura. */
export interface PiezaPermiso {
  readonly clienteId: string;
  /** `null`: no hay permiso vigente. */
  obtener(senal?: AbortSignal): Promise<PermisoVigente | null>;
  renovar(rechazada: string, senal?: AbortSignal): Promise<PermisoVigente | null>;
}

const oculto = (): string => "[permiso]";

export function sellarPermiso({ token, cuenta, version }: PermisoVigente): PermisoVigente {
  if (!(token instanceof Secreto)) throw new ErrorMostrable("El permiso no trae el token protegido.");
  const datos = { token, cuenta: Object.freeze({ ...cuenta }), version };
  // No enumerables: copiar el permiso no arrastra estas funciones como si fueran datos.
  return Object.freeze(
    Object.defineProperties(datos, {
      toJSON: { value: oculto },
      toString: { value: oculto },
      [Symbol.for("nodejs.util.inspect.custom")]: { value: oculto },
    }),
  );
}
