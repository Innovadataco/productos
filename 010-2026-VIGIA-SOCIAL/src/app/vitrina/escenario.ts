/** Qué escenario pide la dirección de la vitrina. El parámetro es texto de fuera: solo vale uno de la lista. */
import { NOMBRES_ESCENARIO, type NombreEscenario } from "./ejemplos.ficticio";

const POR_OMISION: NombreEscenario = "calma";

/** Ausente, desconocido o repetido (llega como arreglo): calma. */
export function elegirEscenario(valor: string | readonly string[] | undefined): NombreEscenario {
  return NOMBRES_ESCENARIO.find((nombre) => nombre === valor) ?? POR_OMISION;
}
