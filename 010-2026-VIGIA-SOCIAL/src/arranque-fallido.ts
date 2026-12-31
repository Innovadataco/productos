/**
 * Termina la web que no puede arrancar: no basta con lanzar, porque el servidor sigue atendiendo y responde 500. Solo
 * importa `errores`, que no importa nada, para que cargue aunque lo demás no; va aparte para que `process.exit` no llegue
 * al empaquetado de edge.
 */
import { motivoMostrable } from "@/errores";

export function noArrancar(error: unknown): void {
  process.stderr.write(`La web no arranca: ${motivoMostrable(error)}\n`);
  process.exit(1);
}
