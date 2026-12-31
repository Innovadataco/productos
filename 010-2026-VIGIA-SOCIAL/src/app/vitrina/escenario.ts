/** Qué escenario pide la dirección de la vitrina. El parámetro es texto de fuera: solo vale uno de la lista. */
import { NOMBRES_VITRINA, type NombreVitrina } from "./ejemplos.ficticio";

const POR_OMISION: NombreVitrina = "calma";

/** Ausente, desconocido o repetido (llega como arreglo): calma. */
export function elegirEscenario(valor: string | readonly string[] | undefined): NombreVitrina {
  return NOMBRES_VITRINA.find((nombre) => nombre === valor) ?? POR_OMISION;
}
