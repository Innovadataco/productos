// INV-SPEC-18 · F4 · VERDE (ALTO-1) · complemento de unidos-trm.test.ts sobre la lectura de la TRM oficial en src/esperados/unidos.ts:
//   · SOLO se lee valorSerieOficial si algún esperado ESPERADO trae `trmDesde`; sin él, cero lecturas (y las bases falsas que no la conocen siguen sirviendo);
//   · la lectura va con el MISMO cliente que recibe `leerEsperadosUnidos` (si es la transacción de solo lectura, esa; ningún otro) y es UNA;
//   · el `where` acota el `desde` a los que dicen los esperados (una clave `desde` con los días distintos, sin repetir) y el `select` es exactamente {desde, hasta, valor};
//   · un `hasta` nulo (vigencia abierta) llega tal cual al mapa de la unión y el esperado se une.
// Solo datos ficticios; bases falsas propias de solo lectura.
import { describe, expect, it, vi } from "vitest";
import { leerEsperadosUnidos, leerTodosLosEsperadosUnidos } from "@/esperados/unidos";
import type { EsperadoGuardado } from "@/esperados/planificar";
import type { DecretoDeEsperado } from "@/esperados/tipos";
import { D, dia } from "./apoyo";
import { HOY, RETENCION_8, SIN_RETENCION_ESTIMADA, TRM_DEL_PAGO, decretoBase, decretoUsd, esperadoConMontos, esperadoDe, trmDelPago } from "./apoyo-union";

type Fila = Record<string, unknown>;
interface VigenciaFila {
  readonly desde: Date;
  readonly hasta: Date | null;
  readonly valor: ReturnType<typeof D>;
}

const filaDe = (e: EsperadoGuardado): Fila => {
  const { etiquetas: _etiquetas, ...fila } = e;
  return { ...fila, calculadoEn: new Date("2028-03-16T15:00:00Z") };
};

/** Una base falsa (cliente o transacción): cada modelo es un espía; lo que no existe lanza al usarse. */
function clienteFalso(p: { esperados: readonly EsperadoGuardado[]; decretos: readonly DecretoDeEsperado[]; trm: readonly VigenciaFila[] }) {
  const todos = (filas: readonly Fila[]) => vi.fn(async (_args?: unknown): Promise<Fila[]> => filas.map((x) => ({ ...x })));
  const modelos = {
    movimientoEsperado: { findMany: todos(p.esperados.map(filaDe)) },
    dividendoDecretado: { findMany: todos(p.decretos as unknown as readonly Fila[]) },
    valorSerieOficial: { findMany: vi.fn(async (_args?: { where?: Fila; select?: Fila }): Promise<Fila[]> => p.trm.map((x) => ({ ...x }))) },
  };
  const cliente = new Proxy(modelos as Record<string, unknown>, {
    get: (m, prop) => {
      if (typeof prop === "string" && prop in m) return m[prop];
      if (typeof prop === "symbol" || prop === "then") return undefined;
      return new Proxy({}, { get: (_o, metodo) => () => { throw new Error(`consulta inesperada: db.${prop}.${String(metodo)}`); } });
    },
  }) as never;
  return { cliente, modelos, trm: modelos.valorSerieOficial.findMany };
}

const usd = decretoUsd();
const OFICIAL: readonly VigenciaFila[] = [{ desde: dia("2028-03-17"), hasta: dia("2028-03-20"), valor: D(TRM_DEL_PAGO) }];
const conTrm = (): EsperadoGuardado => esperadoConMontos(usd, trmDelPago(), RETENCION_8);

describe("solo se lee la TRM si algún ESPERADO trae trmDesde", () => {
  it("sin trmDesde en ningún esperado: cero lecturas de valorSerieOficial (COP, USD sin TRM) y la unión sigue", async () => {
    const dCop = decretoBase({ id: "fict-decreto-cop" });
    const f = clienteFalso({ esperados: [esperadoConMontos(dCop, null, RETENCION_8), esperadoConMontos(usd, null, SIN_RETENCION_ESTIMADA)], decretos: [dCop, usd], trm: OFICIAL });
    const r = await leerEsperadosUnidos(f.cliente, [dCop.instrumentoId], HOY);
    expect(r.unidos).toHaveLength(2);
    expect(f.trm).not.toHaveBeenCalled();
  });

  it("con trmDesde solo en un esperado que NO es ESPERADO (SIN_DERECHO, REVISAR, ANULADO): cero lecturas", async () => {
    const otros = ["SIN_DERECHO", "REVISAR", "ANULADO"].map((estado, i) => esperadoDe(usd, { ...conTrm(), estado, cuota: i + 2 }));
    const f = clienteFalso({ esperados: otros, decretos: [usd], trm: OFICIAL });
    await leerEsperadosUnidos(f.cliente, [usd.instrumentoId], HOY);
    expect(f.trm).not.toHaveBeenCalled();
  });

  it("con UN solo esperado con trmDesde entre muchos sin él: exactamente una lectura", async () => {
    const dCop = decretoBase({ id: "fict-decreto-cop" });
    const f = clienteFalso({ esperados: [esperadoConMontos(dCop, null, RETENCION_8), conTrm()], decretos: [dCop, usd], trm: OFICIAL });
    expect((await leerEsperadosUnidos(f.cliente, [usd.instrumentoId], HOY)).unidos).toHaveLength(2);
    expect(f.trm).toHaveBeenCalledTimes(1);
  });
});

describe("la lectura va con el MISMO cliente que recibe (la transacción de solo lectura cuando llega)", () => {
  it("con una transacción, las tres lecturas (esperados, decretos y TRM) salen de ELLA y de ningún otro cliente", async () => {
    const tx = clienteFalso({ esperados: [conTrm()], decretos: [usd], trm: OFICIAL });
    const otro = clienteFalso({ esperados: [conTrm()], decretos: [usd], trm: OFICIAL });
    const r = await leerEsperadosUnidos(tx.cliente, [usd.instrumentoId], HOY);
    expect(r.unidos).toHaveLength(1);
    expect(tx.trm).toHaveBeenCalledTimes(1);
    for (const m of Object.values(otro.modelos)) expect(m.findMany).not.toHaveBeenCalled();
  });

  it("leerTodosLosEsperadosUnidos también: una transacción, una lectura de la TRM", async () => {
    const tx = clienteFalso({ esperados: [conTrm()], decretos: [usd], trm: OFICIAL });
    expect((await leerTodosLosEsperadosUnidos(tx.cliente, HOY)).unidos).toHaveLength(1);
    expect(tx.trm).toHaveBeenCalledTimes(1);
  });
});

describe("la forma de la lectura de la TRM", () => {
  it("acota el desde a los días que dicen los esperados, sin repetirlos, con select {desde, hasta, valor}", async () => {
    const d2 = decretoUsd({ id: "fict-decreto-2", cuota: 2 });
    const d3 = decretoUsd({ id: "fict-decreto-3", cuota: 3 });
    const viejo = { valor: D("3999.5"), desde: dia("2028-03-15"), esDelDia: false };
    const f = clienteFalso({
      esperados: [conTrm(), esperadoConMontos(d2, trmDelPago(), RETENCION_8), esperadoConMontos(d3, viejo, SIN_RETENCION_ESTIMADA)], decretos: [usd, d2, d3], trm: OFICIAL,
    });
    await leerEsperadosUnidos(f.cliente, [usd.instrumentoId], HOY);
    const args = f.trm.mock.calls[0]![0] as { where: { serie: string; reemplazadoEn: null; desde: { in: Date[] } }; select: Fila };
    expect([args.where.serie, args.where.reemplazadoEn]).toEqual(["TRM", null]);
    expect(args.where.desde.in.map((x) => x.toISOString().slice(0, 10)).sort()).toEqual(["2028-03-15", "2028-03-17"]);
    expect(Object.keys(args.select).sort()).toEqual(["desde", "hasta", "valor"]);
  });
});

describe("un hasta nulo (vigencia abierta) llega tal cual a la unión", () => {
  it("el esperado legítimo con la vigencia abierta se une; ni lanza ni se descarta", async () => {
    const abierta: readonly VigenciaFila[] = [{ desde: dia("2028-03-17"), hasta: null, valor: D(TRM_DEL_PAGO) }];
    const f = clienteFalso({ esperados: [conTrm()], decretos: [usd], trm: abierta });
    const r = await leerEsperadosUnidos(f.cliente, [usd.instrumentoId], HOY);
    expect([r.unidos.length, r.descartados]).toEqual([1, []]);
  });

  it("un pago anterior al desde de esa vigencia abierta sigue descartándose (la lectura no la vuelve universal)", async () => {
    const d = decretoUsd({ fechaPago: dia("2028-03-16") });
    const e = esperadoConMontos(d, { valor: D(TRM_DEL_PAGO), desde: dia("2028-03-17"), esDelDia: true }, SIN_RETENCION_ESTIMADA);
    const f = clienteFalso({ esperados: [e], decretos: [d], trm: [{ desde: dia("2028-03-17"), hasta: null, valor: D(TRM_DEL_PAGO) }] });
    expect((await leerEsperadosUnidos(f.cliente, [d.instrumentoId], HOY)).descartados).toEqual(["TRM_INCOHERENTE"]);
  });
});
