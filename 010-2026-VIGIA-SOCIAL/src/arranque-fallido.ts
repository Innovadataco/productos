/**
 * Termina la web que no puede arrancar: no basta con lanzar, porque el servidor sigue atendiendo y responde 500. Sin
 * importaciones, para que cargue aunque lo demás no; va aparte para que `process.exit` no llegue al empaquetado de edge.
 */
export function noArrancar(error: unknown): void {
  // Los mensajes propios no llevan la URL ni la clave.
  const motivo = error instanceof Error ? error.message : "error desconocido";
  process.stderr.write(`La web no arranca: ${motivo}\n`);
  process.exit(1);
}
