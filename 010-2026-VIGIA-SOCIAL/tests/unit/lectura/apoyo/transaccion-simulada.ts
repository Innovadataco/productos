/** Anota cada sentencia con sus valores y contesta lo que diga `responder`: filas o cuántas cambió. */
import type { Transaccion } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";

type Responder = (sql: string) => unknown;

const porOmision: Responder = () => 1;

export function baseSimulada(responder: Responder = porOmision) {
  const anotadas: Array<{ readonly sql: string; readonly valores: readonly unknown[] }> = [];
  let abiertas = 0;
  const correr = (esConsulta: boolean) => async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const sql = partes.join("?").replace(/\s+/g, " ").trim();
    anotadas.push({ sql, valores });
    const respuesta = responder(sql);
    if (!esConsulta) return typeof respuesta === "number" ? respuesta : 1;
    return Array.isArray(respuesta) ? respuesta : [];
  };
  const tx = { $queryRaw: correr(true), $executeRaw: correr(false) } as unknown as Transaccion;
  const enTransaccion: EnTransaccion = (fn) => ((abiertas += 1), fn(tx));
  const texto = (valores: readonly unknown[]) => valores.map((v) => (typeof v === "string" ? v : JSON.stringify(v))).join(" ");
  return {
    enTransaccion,
    get sentencias() {
      return anotadas.map((a) => a.sql);
    },
    transacciones: () => abiertas,
    valores: () => anotadas.flatMap((a) => a.valores),
    /** Los valores de las sentencias que casan, en un solo texto. */
    de: (patron: RegExp) => texto(anotadas.filter((a) => patron.test(a.sql)).flatMap((a) => a.valores)),
  };
}
