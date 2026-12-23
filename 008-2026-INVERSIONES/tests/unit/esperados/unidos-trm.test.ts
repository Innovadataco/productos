// INV-SPEC-18 · F4 · ROJO · arreglo de seguridad ALTO-1: `leerEsperadosUnidos` y `leerTodosLosEsperadosUnidos` (src/esperados/unidos.ts) leen la TRM OFICIAL UNA vez y se la pasan a
// `unirConDecreto` como cuarto parámetro. Contrato:
//   · UNA sola lectura constante de `valorSerieOficial.findMany` por llamada, nunca una por especie, por fila ni por fecha, y NINGUNA si ningún esperado ESPERADO trae `trmDesde`
//     (así las pantallas de solo pesos no pagan la consulta y las bases falsas que no la conocen siguen sirviendo);
//   · solo la serie TRM y las vigencias vigentes (reemplazadoEn nulo), con un `select` de las tres columnas que hacen falta (desde, hasta, valor);
//   · el mapa que llega a la unión es AAAA-MM-DD del `desde` → { valor, hasta }; el resultado conserva la forma { unidos, descartados, porRevisar };
//   · una lectura que falla se propaga (quien llama decide), y sin especies no se lee nada.
// Base falsa propia de solo lectura (no toca tests/unit/dividendos). Solo datos ficticios.
import { Prisma } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { leerEsperadosUnidos, leerTodosLosEsperadosUnidos } from "@/esperados/unidos";
import type { EsperadoGuardado } from "@/esperados/planificar";
import type { DecretoDeEsperado } from "@/esperados/tipos";
import { D, FICT_A, FICT_B, dia } from "./apoyo";
import { HOY, RETENCION_8, SIN_RETENCION_ESTIMADA, TRM_DEL_PAGO, decretoBase, decretoUsd, esperadoConMontos, esperadoDe, trmDelPago } from "./apoyo-union";

type Fila = Record<string, unknown>;
interface VigenciaFila {
  readonly desde: Date;
  readonly hasta: Date;
  readonly valor: Prisma.Decimal;
}
const CALCULADO_EN = new Date("2028-03-16T15:00:00Z");

/** La fila de la tabla de un esperado: sin las etiquetas (no se guardan) y con la hora de cálculo. */
const filaDe = (e: EsperadoGuardado): Fila => {
  const { etiquetas: _etiquetas, ...fila } = e;
  return { ...fila, calculadoEn: CALCULADO_EN };
};

const OFICIAL_FILAS: readonly VigenciaFila[] = [{ desde: dia("2028-03-17"), hasta: dia("2028-03-20"), valor: D(TRM_DEL_PAGO) }];

function cumple(fila: Fila, where: Fila | undefined): boolean {
  if (where === undefined) return true;
  return Object.entries(where).every(([campo, cond]) => {
    const v = fila[campo];
    if (cond === null) return v === null || v === undefined;
    if (typeof cond !== "object" || cond instanceof Date) return cond instanceof Date ? v instanceof Date && v.getTime() === cond.getTime() : v === cond;
    const c = cond as Fila;
    if (Array.isArray(c["in"])) return (c["in"] as unknown[]).includes(v);
    if ("not" in c) return v !== c["not"];
    return true;
  });
}

function baseFake(p: { esperados: readonly EsperadoGuardado[]; decretos: readonly DecretoDeEsperado[]; trm?: readonly VigenciaFila[]; fallaTrm?: Error }) {
  const consulta = (filas: readonly Fila[]) => vi.fn(async (args?: { where?: Fila }): Promise<Fila[]> => filas.filter((x) => cumple(x, args?.where)).map((x) => ({ ...x })));
  const trm = vi.fn(async (_args?: { where?: Fila; select?: Fila }): Promise<Fila[]> => {
    if (p.fallaTrm !== undefined) throw p.fallaTrm;
    return (p.trm ?? OFICIAL_FILAS).map((x) => ({ ...x }));
  });
  const modelos = {
    movimientoEsperado: { findMany: consulta(p.esperados.map(filaDe)) },
    dividendoDecretado: { findMany: consulta(p.decretos as unknown as readonly Fila[]) },
    valorSerieOficial: { findMany: trm },
  };
  const db = new Proxy(modelos as Record<string, unknown>, {
    get: (m, prop) => {
      if (typeof prop === "string" && prop in m) return m[prop];
      if (typeof prop === "symbol" || prop === "then") return undefined;
      return new Proxy({}, { get: (_o, metodo) => () => { throw new Error(`consulta inesperada: db.${prop}.${String(metodo)}`); } });
    },
  }) as never;
  return { db, modelos, trm };
}

const usd = decretoUsd();
const conTrm = (): EsperadoGuardado => esperadoConMontos(usd, trmDelPago(), RETENCION_8);

describe("sin TRM que cruzar no se lee la TRM", () => {
  it("esperados COP: ninguna lectura de valorSerieOficial", async () => {
    const d = decretoBase();
    const { db, trm } = baseFake({ esperados: [esperadoConMontos(d, null, RETENCION_8)], decretos: [d] });
    const r = await leerEsperadosUnidos(db, [d.instrumentoId], HOY);
    expect(r.unidos).toHaveLength(1);
    expect(trm).not.toHaveBeenCalled();
  });

  it("esperados USD sin TRM (provisional, pesos nulos): ninguna lectura", async () => {
    const { db, trm } = baseFake({ esperados: [esperadoConMontos(usd, null, SIN_RETENCION_ESTIMADA)], decretos: [usd] });
    expect((await leerEsperadosUnidos(db, [usd.instrumentoId], HOY)).unidos).toHaveLength(1);
    expect(trm).not.toHaveBeenCalled();
  });

  it("un USD con TRM pero en estado SIN_DERECHO o REVISAR (no se evalúa) tampoco la lee", async () => {
    const { db, trm } = baseFake({ esperados: [esperadoDe(usd, { ...conTrm(), estado: "SIN_DERECHO" }), esperadoDe(usd, { ...conTrm(), estado: "REVISAR", cuota: 2 })], decretos: [usd] });
    await leerEsperadosUnidos(db, [usd.instrumentoId], HOY);
    expect(trm).not.toHaveBeenCalled();
  });

  it("sin especies no se lee nada, ni esperados, ni decretos, ni TRM", async () => {
    const { db, modelos } = baseFake({ esperados: [conTrm()], decretos: [usd] });
    expect(await leerEsperadosUnidos(db, [], HOY)).toEqual({ unidos: [], descartados: [], porRevisar: 0 });
    for (const m of Object.values(modelos)) expect(m.findMany).not.toHaveBeenCalled();
  });
});

describe("con TRM que cruzar se lee UNA vez", () => {
  it("un USD con TRM del día se une con la vigencia oficial leída", async () => {
    const { db, trm } = baseFake({ esperados: [conTrm()], decretos: [usd] });
    const r = await leerEsperadosUnidos(db, [usd.instrumentoId], HOY);
    expect(r.descartados).toEqual([]);
    expect(r.unidos).toHaveLength(1);
    expect(trm).toHaveBeenCalledTimes(1);
  });

  it("la lectura es de la serie TRM, de las vigencias vigentes y con las tres columnas que hacen falta", async () => {
    const { db, trm } = baseFake({ esperados: [conTrm()], decretos: [usd] });
    await leerEsperadosUnidos(db, [usd.instrumentoId], HOY);
    const args = trm.mock.calls[0]![0] as { where?: Fila; select?: Fila };
    expect(args.where?.["serie"]).toBe("TRM");
    expect(args.where?.["reemplazadoEn"]).toBeNull();
    expect(Object.keys(args.where ?? {})).toContain("desde");
    expect(args.select, "select explícito, nunca la fila entera").toBeDefined();
    expect(Object.keys(args.select ?? {}).sort()).toEqual(["desde", "hasta", "valor"]);
  });

  it("80 especies × 3 cuotas en USD con TRM: una sola lectura de la TRM, no una por especie, por fila ni por fecha", async () => {
    const ds: DecretoDeEsperado[] = [];
    const es: EsperadoGuardado[] = [];
    for (let i = 0; i < 80; i += 1) {
      for (const cuota of [1, 2, 3]) {
        const d = decretoUsd({ id: `fict-decreto-${i}-${cuota}`, instrumentoId: `fict-especie-${i}`, cuota });
        ds.push(d);
        es.push(esperadoConMontos(d, trmDelPago(), RETENCION_8));
      }
    }
    const { db, trm } = baseFake({ esperados: es, decretos: ds });
    const r = await leerTodosLosEsperadosUnidos(db, HOY);
    expect(r.unidos).toHaveLength(240);
    expect(r.descartados).toEqual([]);
    expect(trm).toHaveBeenCalledTimes(1);
  });

  it("esperados con TRM de fechas distintas (del día y provisional): igual UNA lectura y los dos se unen", async () => {
    const dProvisional = decretoUsd({ id: "fict-decreto-2", cuota: 2 });
    const provisional = esperadoConMontos(dProvisional, { valor: D("3999.5"), desde: dia("2028-03-15"), esDelDia: false }, SIN_RETENCION_ESTIMADA);
    const trmFilas: readonly VigenciaFila[] = [...OFICIAL_FILAS, { desde: dia("2028-03-15"), hasta: dia("2028-03-16"), valor: D("3999.5") }];
    const { db, trm } = baseFake({ esperados: [conTrm(), provisional], decretos: [usd, dProvisional], trm: trmFilas });
    const r = await leerEsperadosUnidos(db, [FICT_A], HOY);
    expect(r.unidos).toHaveLength(2);
    expect(trm).toHaveBeenCalledTimes(1);
  });
});

describe("lo que la lectura de la TRM le hace a la unión", () => {
  it("una TRM oficial distinta de la guardada descarta el esperado con TRM_INCOHERENTE", async () => {
    const otra: readonly VigenciaFila[] = [{ desde: dia("2028-03-17"), hasta: dia("2028-03-20"), valor: D("4000.123458") }];
    const { db } = baseFake({ esperados: [conTrm()], decretos: [usd], trm: otra });
    const r = await leerEsperadosUnidos(db, [usd.instrumentoId], HOY);
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("sin la vigencia oficial de su día (la TRM se retiró o nunca estuvo) se descarta con TRM_INCOHERENTE", async () => {
    const { db } = baseFake({ esperados: [conTrm()], decretos: [usd], trm: [] });
    expect((await leerEsperadosUnidos(db, [usd.instrumentoId], HOY)).descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("una vigencia que ya no cubre el día de pago descarta al que dice no ser provisional", async () => {
    const e = esperadoConMontos(usd, { valor: D("3999.5"), desde: dia("2028-03-15"), esDelDia: true }, SIN_RETENCION_ESTIMADA);
    const corta: readonly VigenciaFila[] = [{ desde: dia("2028-03-15"), hasta: dia("2028-03-16"), valor: D("3999.5") }];
    const { db } = baseFake({ esperados: [e], decretos: [usd], trm: corta });
    expect((await leerEsperadosUnidos(db, [usd.instrumentoId], HOY)).descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("los pesos falsos se descartan con PESOS_INCOHERENTE aunque la TRM oficial sea la guardada", async () => {
    const e = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { brutoCop: D("900000000.00"), netoCop: D("900000000.00") });
    const { db } = baseFake({ esperados: [e], decretos: [usd] });
    const r = await leerEsperadosUnidos(db, [usd.instrumentoId], HOY);
    expect([r.unidos.length, r.descartados]).toEqual([0, ["PESOS_INCOHERENTE"]]);
  });

  it("el resultado es solo códigos: ni la TRM ni los montos del descartado salen", async () => {
    const e = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { brutoCop: D("900000000.00"), netoCop: D("900000000.00") });
    const { db } = baseFake({ esperados: [e], decretos: [usd] });
    const texto = JSON.stringify(await leerEsperadosUnidos(db, [usd.instrumentoId], HOY), (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    for (const secreto of ["900000000", TRM_DEL_PAGO, e.clave]) expect(texto).not.toContain(secreto);
  });

  it("dos especies con TRM del mismo día: cada una se une con su decreto y la TRM se lee una sola vez", async () => {
    const dB = decretoUsd({ id: "fict-decreto-b", instrumentoId: FICT_B });
    const { db, trm } = baseFake({ esperados: [conTrm(), esperadoConMontos(dB, trmDelPago(), RETENCION_8)], decretos: [usd, dB] });
    expect((await leerEsperadosUnidos(db, [FICT_A, FICT_B], HOY)).unidos).toHaveLength(2);
    expect(trm).toHaveBeenCalledTimes(1);
  });
});

describe("si la lectura de la TRM falla, se propaga", () => {
  it("leerEsperadosUnidos rechaza con el mismo error (quien llama decide qué mostrar)", async () => {
    const { db } = baseFake({ esperados: [conTrm()], decretos: [usd], fallaTrm: new Error("falló la lectura de la TRM") });
    await expect(leerEsperadosUnidos(db, [usd.instrumentoId], HOY)).rejects.toThrow("falló la lectura de la TRM");
  });

  it("leerTodosLosEsperadosUnidos también", async () => {
    const { db } = baseFake({ esperados: [conTrm()], decretos: [usd], fallaTrm: new Error("falló la lectura de la TRM") });
    await expect(leerTodosLosEsperadosUnidos(db, HOY)).rejects.toThrow("falló la lectura de la TRM");
  });
});
