/** Lo que PostgreSQL haría con las consultas de filas vivas: la condición, el orden y el `LIMIT`. */
export type FilaSimulada = Record<string, unknown>;

const ABIERTAS = ["canjeando", "identificando", "por_confirmar", "vigente"];
const yaPaso = (fecha: unknown, ahora: unknown): boolean =>
  !fecha || (fecha as Date).getTime() <= new Date(ahora as string).getTime();

/** `valores[0]` es el cliente; el segundo, si lo hay, el de la condición. */
export function vivasSegun(filas: readonly FilaSimulada[], sql: string, valores: readonly unknown[]): FilaSimulada[] {
  const valor = valores[1];
  const condiciones: ReadonlyArray<readonly [string, (f: FilaSimulada) => boolean]> = [
    ["a.id = $2", (f) => f.id === valor],
    ["a.turno_id = $2", (f) => f.turnoId === valor],
    ["a.turno_aplicado = $2", (f) => f.turnoAplicado === valor],
    ["a.estado IN (", (f) => ABIERTAS.includes(f.estado as string)],
    ["a.estado = 'por_retirar'", (f) =>
      f.estado === "por_retirar" && yaPaso(f.turnoVenceEn, valor) && yaPaso(f.proximoEn, valor)],
  ];
  const vivas = filas.filter((f) => f.estado !== "cerrada" && condiciones.every(([t, vale]) => !sql.includes(t) || vale(f)));
  return /LIMIT 1\b/.test(sql) ? vivas.slice(0, 1) : vivas;
}
