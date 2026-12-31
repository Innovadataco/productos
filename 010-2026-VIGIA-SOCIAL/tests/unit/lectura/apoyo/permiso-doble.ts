/** Doble de la pieza de permiso: entrega lo que se le diga y anota qué se le pidió. */
import { sellarPermiso, type PermisoVigente, type PiezaPermiso } from "@/lectura/permiso";
import { Secreto } from "@/x/secreto";

export const permisoInventado = (version = "1"): PermisoVigente =>
  sellarPermiso({
    token: new Secreto(`token-inventado-${version}`),
    cuenta: { id: "7", esDuenoDeLaApp: true },
    version,
  });

export interface GuionPermiso {
  readonly vigente?: PermisoVigente | null;
  readonly renovado?: PermisoVigente | null;
}

export function crearPermisoDoble({ vigente = permisoInventado("1"), renovado = permisoInventado("2") }: GuionPermiso = {}) {
  const pedidos: string[] = [];
  let actual = vigente;
  const pieza: PiezaPermiso = {
    clienteId: "inventado",
    async obtener() {
      pedidos.push("obtener");
      return actual;
    },
    async renovar(rechazada) {
      pedidos.push(`renovar ${rechazada}`);
      // Si la rechazada ya no es la vigente, otro la renovó: se entrega la que hay.
      if (actual?.version === rechazada) actual = renovado;
      return actual;
    },
  };
  return { pieza, pedidos };
}
