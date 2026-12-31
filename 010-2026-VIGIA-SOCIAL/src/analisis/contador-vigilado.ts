/**
 * Un fallo del contador no es del mensaje: con este envoltorio se distingue de una excepción al clasificar y el ciclo
 * se detiene sin contarle nada a la mención.
 */
import { ErrorMostrable } from "@/errores";
import type { ContadorGasto } from "@/ia/contador";

export class ErrorDelContador extends ErrorMostrable {
  constructor() {
    // Sin nada del error original: puede traer la consulta o la dirección de la base.
    super("El contador de gasto falló.");
    this.name = "ErrorDelContador";
  }
}

async function vigilado<T>(operacion: () => Promise<T>): Promise<T> {
  try {
    return await operacion();
  } catch {
    throw new ErrorDelContador();
  }
}

export function vigilarContador(contador: ContadorGasto): ContadorGasto {
  const envuelto: ContadorGasto = {
    reservar: (maximo) => vigilado(() => contador.reservar(maximo)),
    liquidar: (id, medida) => vigilado(() => contador.liquidar(id, medida)),
  };
  return Object.freeze(envuelto);
}
