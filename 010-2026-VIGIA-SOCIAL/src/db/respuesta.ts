/** Lo que se le exige a la respuesta de una función de sesión. Con otra forma, falla: nunca se adivina. */

/** No lleva datos de la respuesta ni del pedido: es un defecto, no algo que corregir desde fuera. */
export class RespuestaDeSesionInesperada extends Error {
  constructor() {
    super("La base respondió a una función de sesión con una forma que no es la acordada.");
    this.name = "RespuestaDeSesionInesperada";
  }
}

/** Las filas, si son una lista de `maximo` objetos como mucho. */
export function filasDe(respuesta: unknown, maximo = 1): ReadonlyArray<Record<string, unknown>> {
  if (!Array.isArray(respuesta) || respuesta.length > maximo) throw new RespuestaDeSesionInesperada();
  if (respuesta.some((fila) => typeof fila !== "object" || fila === null)) throw new RespuestaDeSesionInesperada();
  return respuesta as Array<Record<string, unknown>>;
}

export function unaFila(respuesta: unknown): Record<string, unknown> {
  const [fila] = filasDe(respuesta);
  if (!fila) throw new RespuestaDeSesionInesperada();
  return fila;
}

export function esFecha(valor: unknown): valor is Date {
  return valor instanceof Date && !Number.isNaN(valor.getTime());
}
