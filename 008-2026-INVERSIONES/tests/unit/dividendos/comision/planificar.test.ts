// Qué hacer con cada fila del CSV del neto real frente a lo ya registrado de cada dividendo (INV-SPEC-28, F3:
// src/dividendos/comision/planificar.ts). Puro. Las clases: SIN_CAMBIOS (IGUAL_AL_ESTIMADO), NUEVO, CORRIGE_ESTIMADO,
// REAL_DIVERGENTE (rechaza), HUERFANOS (se cuentan) y SIN_DIVIDENDO (se omite). Se SUMA lo ya ajustado: el ajuste que se
// inserta es la DIFERENCIA entre el objetivo (neto − montoNeto) y lo que ya hay. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import type { FilaComision } from "@/dividendos/comision/csv";
import {
  agruparAjustes, contarComision, hayCambios, planificarComision, type ContextoPlan, type DividendoCandidato, type SumasAjuste,
} from "@/dividendos/comision/planificar";

const D = (v: string | number) => new Prisma.Decimal(v);
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);

function fila(linea: number, fecha: string, nemotecnico: string, neto: string): FilaComision {
  return { linea, fecha: dia(fecha), nemotecnico, neto, crudo: { fecha, nemotecnico, neto, fuente: "APP_TRII" } };
}
const suma = (inferido: string | number = 0, otros: string | number = 0): SumasAjuste => ({ inferido: D(inferido), otros: D(otros) });

/** FICA y FICB son especies; FICA tiene dividendos el 17 de marzo (d1) y el 17 de abril (d2); FICB el 17 de marzo (d3). */
function contexto(partes: { dividendos?: Record<string, DividendoCandidato[]>; ajustes?: Record<string, SumasAjuste>; especies?: Record<string, string> } = {}): ContextoPlan {
  return {
    especies: new Map(Object.entries(partes.especies ?? { FICA: "ifica", FICB: "ificb", ALIAS: "ifica" })),
    dividendos: new Map(
      Object.entries(
        partes.dividendos ?? {
          "2027-03-17|ifica": [{ id: "d1", montoNeto: D("10000") }],
          "2027-04-17|ifica": [{ id: "d2", montoNeto: D("20000") }],
          "2027-03-17|ificb": [{ id: "d3", montoNeto: D("500") }],
        },
      ),
    ),
    ajustes: new Map(Object.entries(partes.ajustes ?? {})),
  };
}

function plan(filas: FilaComision[], ctx: ContextoPlan = contexto()) {
  const r = planificarComision(filas, ctx);
  return r;
}
const una = (f: FilaComision, ctx?: ContextoPlan) => plan([f], ctx).planes[0]!;

describe("comisión de dividendos · planificar · las clases", () => {
  it("NUEVO: sin ningún ajuste, inserta (neto − montoNeto), negativo", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9761.7"));
    expect([p.dividendoId, p.accion, p.delta.toString(), p.igualAlEstimado]).toEqual(["d1", "NUEVO", "-238.3", false]);
  });

  it("CORRIGE_ESTIMADO: con un estimado INFERIDO distinto, inserta la DIFERENCIA (no el objetivo): el total queda en neto − montoNeto", () => {
    // estimado −238, real −300: se inserta −62 (no −300), y −238 + −62 = −300.
    const p = una(fila(2, "2027-03-17", "FICA", "9700"), contexto({ ajustes: { d1: suma("-238") } }));
    expect([p.accion, p.delta.toString()]).toEqual(["CORRIGE_ESTIMADO", "-62"]);
    expect(D("-238").add(p.delta).toString()).toBe("-300");
  });

  it("CORRIGE_ESTIMADO con un real menor que el estimado: la diferencia es POSITIVA", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9780"), contexto({ ajustes: { d1: suma("-238") } }));
    expect([p.accion, p.delta.toString()]).toEqual(["CORRIGE_ESTIMADO", "18"]);
  });

  it("SIN_CAMBIOS · IGUAL_AL_ESTIMADO: el real igual al estimado no escribe, y se dice", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9762"), contexto({ ajustes: { d1: suma("-238") } }));
    expect([p.accion, p.delta.toString(), p.igualAlEstimado]).toEqual(["SIN_CAMBIOS", "0", true]);
  });

  it("SIN_CAMBIOS (no igual al estimado): un real ya cargado con el mismo valor no vuelve a escribir", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9762"), contexto({ ajustes: { d1: suma(0, "-238") } }));
    expect([p.accion, p.delta.toString(), p.igualAlEstimado]).toEqual(["SIN_CAMBIOS", "0", false]);
  });

  it("SIN_CAMBIOS: estimado y real ya cargados que suman el objetivo (el estimado no se descuenta dos veces)", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9700"), contexto({ ajustes: { d1: suma("-238", "-62") } }));
    expect([p.accion, p.delta.toString(), p.igualAlEstimado]).toEqual(["SIN_CAMBIOS", "0", false]);
  });

  it("SIN_CAMBIOS: neto igual al montoNeto y sin ajustes (objetivo 0) no inserta nada, ni ajuste en cero", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "10000"));
    expect([p.accion, p.delta.toString(), p.igualAlEstimado]).toEqual(["SIN_CAMBIOS", "0", false]);
  });

  it("REAL_DIVERGENTE: un ajuste que no es INFERIDO (EXTRACTO, compensación o MANUAL) y delta ≠ 0 RECHAZA el archivo; nunca NUEVO ni CORRIGE", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700")], contexto({ ajustes: { d1: suma(0, "-100") } }));
    expect(r.hallazgos).toEqual([{ linea: 2, columna: "neto", codigo: "REAL_DIVERGENTE" }]);
    expect(r.planes).toEqual([]);
  });

  it("REAL_DIVERGENTE también con un estimado además del otro: sigue rechazando (S_otros ≠ 0)", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700")], contexto({ ajustes: { d1: suma("-238", "-100") } }));
    expect(r.hallazgos.map((h) => h.codigo)).toEqual(["REAL_DIVERGENTE"]);
  });

  it("REAL_DIVERGENTE con un MANUAL positivo plantado (delta ≠ 0)", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700")], contexto({ ajustes: { d1: suma(0, "50") } }));
    expect(r.hallazgos.map((h) => h.codigo)).toEqual(["REAL_DIVERGENTE"]);
  });

  it("un deshacer previo (el real y su compensación suman 0) vuelve a ser NUEVO o CORRIGE, no REAL_DIVERGENTE", () => {
    expect(una(fila(2, "2027-03-17", "FICA", "9700"), contexto({ ajustes: { d1: suma(0, 0) } })).accion).toBe("NUEVO");
    expect(una(fila(2, "2027-03-17", "FICA", "9700"), contexto({ ajustes: { d1: suma("-238", 0) } })).accion).toBe("CORRIGE_ESTIMADO");
  });

  it("los decimales exactos: ni redondeo ni punto flotante", () => {
    const p = una(fila(2, "2027-03-17", "FICA", "9999.9999"), contexto({ dividendos: { "2027-03-17|ifica": [{ id: "d1", montoNeto: D("10000.1234") }] } }));
    expect(p.delta.toString()).toBe("-0.1235");
  });
});

describe("comisión de dividendos · planificar · el casado y los rechazos", () => {
  it("casa por (fecha de pago, especie): el dividendo de otra fecha de la misma especie no entra", () => {
    const r = plan([fila(2, "2027-04-17", "FICA", "19700")]);
    expect(r.planes[0]!.dividendoId).toBe("d2");
    expect(r.planes[0]!.delta.toString()).toBe("-300");
  });

  it("sin dividendo en esa fecha: SIN_DIVIDENDO se cuenta y se omite (nunca se crea nada) y no rechaza", () => {
    const r = plan([fila(2, "2027-03-18", "FICA", "9700"), fila(3, "2027-03-17", "FICA", "9700")]);
    expect(r.hallazgos).toEqual([]);
    expect(r.sinDividendo).toBe(1);
    expect(r.planes.map((p) => p.fila.linea)).toEqual([3]);
  });

  it("una especie desconocida rechaza (ESPECIE_DESCONOCIDA en la columna nemotecnico)", () => {
    expect(plan([fila(2, "2027-03-17", "NOEXISTE", "9700")]).hallazgos).toEqual([{ linea: 2, columna: "nemotecnico", codigo: "ESPECIE_DESCONOCIDA" }]);
  });

  it("dos dividendos candidatos con la misma fecha y especie: AMBIGUO rechaza todo el archivo", () => {
    const ctx = contexto({ dividendos: { "2027-03-17|ifica": [{ id: "d1", montoNeto: D("10000") }, { id: "d9", montoNeto: D("30") }] } });
    const r = plan([fila(2, "2027-03-17", "FICA", "9700")], ctx);
    expect(r.hallazgos).toEqual([{ linea: 2, columna: null, codigo: "AMBIGUO" }]);
    expect(r.planes).toEqual([]);
  });

  it("el neto mayor que el montoNeto rechaza (NETO_MAYOR_QUE_ARCHIVO); igual, no", () => {
    expect(plan([fila(2, "2027-03-17", "FICA", "10000.0001")]).hallazgos).toEqual([{ linea: 2, columna: "neto", codigo: "NETO_MAYOR_QUE_ARCHIVO" }]);
    expect(plan([fila(2, "2027-03-17", "FICA", "10000")]).hallazgos).toEqual([]);
    expect(plan([fila(2, "2027-03-17", "FICA", "9999.9999")]).hallazgos).toEqual([]);
  });

  it("un neto no positivo rechaza aunque el CSV no lo haya detenido (VALOR_NO_POSITIVO)", () => {
    expect(plan([fila(2, "2027-03-17", "FICA", "0")]).hallazgos).toEqual([{ linea: 2, columna: "neto", codigo: "VALOR_NO_POSITIVO" }]);
    expect(plan([fila(2, "2027-03-17", "FICA", "-5")]).hallazgos).toEqual([{ linea: 2, columna: "neto", codigo: "VALOR_NO_POSITIVO" }]);
  });

  it("la especie escrita de dos maneras (nemotécnico y símbolo de Trii) sobre el mismo dividendo: FILA_REPETIDA en la segunda", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700"), fila(3, "2027-03-17", "ALIAS", "9700")]);
    expect(r.hallazgos).toEqual([{ linea: 3, columna: null, codigo: "FILA_REPETIDA" }]);
  });

  it("todo o nada: un hallazgo en una fila y otras filas buenas: se informan todos los hallazgos y no queda plan que aplicar", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700"), fila(3, "2027-03-17", "FICB", "9999")]);
    expect(r.hallazgos.map((h) => [h.linea, h.codigo])).toEqual([[3, "NETO_MAYOR_QUE_ARCHIVO"]]);
  });

  it("varias filas: cada una con su dividendo y su delta", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "9700"), fila(3, "2027-04-17", "FICA", "19800"), fila(4, "2027-03-17", "FICB", "400")]);
    expect(r.planes.map((p) => [p.fila.linea, p.dividendoId, p.accion, p.delta.toString()])).toEqual([
      [2, "d1", "NUEVO", "-300"],
      [3, "d2", "NUEVO", "-200"],
      [4, "d3", "NUEVO", "-100"],
    ]);
  });
});

describe("comisión de dividendos · planificar · los conteos y los huérfanos", () => {
  it("cuenta por clase, los iguales al estimado, los sin dividendo y los huérfanos", () => {
    const ctx = contexto({ ajustes: { d2: suma("-238"), d3: suma("-100", 0) } });
    const r = plan(
      [fila(2, "2027-03-17", "FICA", "9700"), fila(3, "2027-04-17", "FICA", "19762"), fila(4, "2027-03-17", "FICB", "380"), fila(5, "2027-05-01", "FICA", "100")],
      ctx,
    );
    expect(contarComision(r.planes, r.sinDividendo, 3)).toEqual({ filas: 3, nuevos: 1, corrigeEstimado: 1, sinCambios: 1, igualAlEstimado: 1, sinDividendo: 1, huerfanos: 3 });
    expect(hayCambios(contarComision(r.planes, r.sinDividendo, 0))).toBe(true);
  });

  it("hayCambios es falso si todo es SIN_CAMBIOS o SIN_DIVIDENDO", () => {
    const r = plan([fila(2, "2027-03-17", "FICA", "10000"), fila(3, "2027-05-01", "FICA", "100")]);
    expect(hayCambios(contarComision(r.planes, r.sinDividendo, 0))).toBe(false);
  });

  it("agruparAjustes: separa INFERIDO de lo demás por dividendo y cuenta como huérfanos las referencias sin dividendo", () => {
    const g = agruparAjustes(
      [
        { referenciaEvidencia: "dividendo:d1", fuente: "INFERIDO", suma: D("-238") },
        { referenciaEvidencia: "dividendo:d1", fuente: "EXTRACTO", suma: D("-62") },
        { referenciaEvidencia: "dividendo:d1", fuente: "MANUAL", suma: D("5") },
        { referenciaEvidencia: "dividendo:d2", fuente: "INFERIDO", suma: D("-100") },
        { referenciaEvidencia: "dividendo:fantasma", fuente: "INFERIDO", suma: D("-9") },
        { referenciaEvidencia: "dividendo:fantasma", fuente: "EXTRACTO", suma: D("-9") },
        { referenciaEvidencia: null, fuente: "MANUAL", suma: D("-1") },
      ],
      new Set(["d1", "d2", "d3"]),
    );
    expect([...g.porDividendo].map(([id, s]) => [id, s.inferido.toString(), s.otros.toString()])).toEqual([["d1", "-238", "-57"], ["d2", "-100", "0"]]);
    expect(g.huerfanos).toBe(2);
  });
});
