// INV-SPEC-18 · F4 · ROJO · arreglo de seguridad ALTO-1: la unión cruza TAMBIÉN lo que la pantalla pinta (brutoCop, retencionCop, netoCop, trmValor, trmDesde, provisional y retencionOrigen).
// Antes `unirConDecreto` solo cruzaba clave, especie, tipo, cuota, anuncio, versión, moneda, valor, fechas y bruto = valor × cantidad: con la clave de inv_app se insertaba un ESPERADO
// con el decreto y el bruto correctos y `brutoCop = 900 000 000,00` y la pantalla lo pintaba. Contrato que fijan estas pruebas (el verde lo crea):
//   1. src/esperados/calculo.ts exporta `montosEsperadosDe(decreto, cantidad, trm, retencion)` (la lógica pura de los montos, SIN redondeo duplicado) y `calcularEsperado` la usa.
//   2. src/esperados/union.ts la importa de «./calculo» (no escribe ningún redondeo: el candado de texto de mutantes-union.test.ts le prohíbe aCentavos) y cruza, después de los 12 códigos
//      existentes y en este orden fijo, PESOS_INCOHERENTE, TRM_INCOHERENTE y RETENCION_INCOHERENTE (MOTIVOS_DESCARTE pasa a 15 códigos, los nuevos al final).
//   3. `unirConDecreto(esperados, decretos, hoy, trmOficial?)`: el cuarto parámetro es un mapa AAAA-MM-DD del `desde` → { valor, hasta } de las vigencias OFICIALES de la TRM. Sin él, o sin la
//      vigencia que el esperado dice, la TRM no se puede cruzar y el esperado se descarta (se cierra, no se asume).
// Reparto de las reglas (cada una con su código; evaluadas en ese orden y solo si pasaron las 12 anteriores):
//   PESOS      brutoCop = lo que da el cálculo (COP: bruto a centavos; USD con TRM: bruto × trmValor a centavos; USD sin TRM: nulo) · netoCop = brutoCop − (retencionCop ?? 0) y nulo si brutoCop es nulo.
//   TRM        COP: trmValor, trmDesde nulos y provisional=false · USD sin trmValor: trmDesde nulo y provisional=true · USD con trmValor: trmDesde presente, con vigencia oficial en ese día,
//              trmValor igual al oficial, y provisional=false solo si esa vigencia cubre el día de pago (desde ≤ pago ≤ hasta).
//   RETENCION  SIN_DATO ⇔ retencionTasa nula · retencionCop = lo que da el cálculo con la tasa guardada (nula si no hay tasa o no hay brutoCop). La tasa guardada NO se cruza (residuo aceptado).
// Solo datos ficticios.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as CALCULO from "@/esperados/calculo";
import type { DecretoDeEsperado, RetencionEstimada, TrmLeida } from "@/esperados/tipos";
import { D, F, TENENCIA_100, aprendida, dia, entrada, trmAnterior, trmDelDia } from "./apoyo";
import { SRC, sinComentarios } from "./apoyo-imports";
import { montosDeReferencia } from "./apoyo-montos-referencia";
import {
  BRUTO_COP_CON_TRM_DEL_PAGO, CASOS_DE_MOTIVO, CASOS_FELICES_DE_MONTOS, HOY, MOTIVOS_ESPERADOS, OFICIAL_DEL_PAGO, OFICIAL_VARIAS, RETENCION_8, SIN_RETENCION_ESTIMADA, TRM_DEL_PAGO,
  cargarUnion, decretoBase, decretoUsd, decretos, entradaDe, esperadoConMontos, esperadoDe, trmDelPago, trmOficialDe, unirEntrada, type EntradaUnion,
} from "./apoyo-union";

const unir = async (e: EntradaUnion) => unirEntrada(await cargarUnion(), e);
const NUEVOS = ["PESOS_INCOHERENTE", "TRM_INCOHERENTE", "RETENCION_INCOHERENTE"] as const;
const textoDe = (archivo: string): string => sinComentarios(readFileSync(join(SRC, "esperados", archivo), "utf8"));

describe("los códigos nuevos van AL FINAL de MOTIVOS_DESCARTE, uno por familia", () => {
  it("los 12 existentes conservan su orden y detrás van PESOS_INCOHERENTE, TRM_INCOHERENTE y RETENCION_INCOHERENTE", async () => {
    const m = await cargarUnion();
    expect(m.MOTIVOS_DESCARTE.slice(0, 12)).toEqual(MOTIVOS_ESPERADOS.slice(0, 12));
    expect(m.MOTIVOS_DESCARTE.slice(12)).toEqual([...NUEVOS]);
    expect(m.MOTIVOS_DESCARTE).toHaveLength(15);
  });
});

describe("montosEsperadosDe: la MISMA lógica pura del cálculo, no una copia", () => {
  type MontosEsperadosDe = (d: DecretoDeEsperado, cantidad: bigint, trm: TrmLeida | null, retencion: RetencionEstimada) => Record<string, unknown>;
  const montosEsperadosDe = (): MontosEsperadosDe => {
    const f = (CALCULO as unknown as Record<string, unknown>)["montosEsperadosDe"];
    if (typeof f !== "function") throw new Error("F4 rojo: src/esperados/calculo.ts aún no exporta montosEsperadosDe (lo crea el verde).");
    return f as MontosEsperadosDe;
  };
  const CAMPOS = ["bruto", "brutoCop", "retencionCop", "netoCop", "retencionOrigen", "retencionTasa", "trmValor", "trmDesde", "provisional"] as const;

  const ESCENARIOS: readonly (readonly [string, DecretoDeEsperado, TrmLeida | null, RetencionEstimada])[] = [
    ["COP con retención aprendida", decretoBase(), null, RETENCION_8],
    ["COP SIN_DATO", decretoBase(), null, SIN_RETENCION_ESTIMADA],
    ["COP con retención en la mitad exacta (1000 × 0,100005)", decretoBase({ valorPorAccion: D("10") }), null, aprendida("0.100005")],
    ["COP con una TRM que se ignora", decretoBase(), trmDelPago(), RETENCION_8],
    ["USD con la TRM del día", decretoUsd(), trmDelPago(), SIN_RETENCION_ESTIMADA],
    ["USD con la TRM del día y retención aprendida", decretoUsd(), trmDelPago(), RETENCION_8],
    ["USD provisional (TRM de otro día)", decretoUsd(), trmAnterior("3999.5", dia("2028-03-15")), RETENCION_8],
    ["USD sin TRM, SIN_DATO", decretoUsd(), null, SIN_RETENCION_ESTIMADA],
    ["USD sin TRM con retención aprendida", decretoUsd(), null, RETENCION_8],
  ];

  it.each(ESCENARIOS.map((e) => [e[0], e] as const))("da lo mismo que calcularEsperado y que la lógica de referencia: %s", (_n, [, d, trm, ret]) => {
    const e = CALCULO.calcularEsperado(entrada({ decretos: [d], movimientos: TENENCIA_100, retencionEstimada: ret, trm }));
    const montos = montosEsperadosDe()(d, 100n, trm, ret);
    for (const campo of CAMPOS) expect(montos[campo], campo).toEqual((e as unknown as Record<string, unknown>)[campo]);
    expect(montos["etiquetas"]).toEqual(e.etiquetas);
    const ref = montosDeReferencia(e.bruto!, d.moneda, trm, ret);
    for (const campo of ["brutoCop", "retencionCop", "netoCop", "trmValor", "trmDesde", "provisional"] as const) expect(montos[campo], `referencia: ${campo}`).toEqual(ref[campo]);
  });

  it("la referencia de las pruebas da la cifra que el comentario del caso dice (control de las propias pruebas)", () => {
    const d = decretoUsd();
    expect(montosDeReferencia(esperadoDe(d).bruto!, "USD", trmDelPago(), SIN_RETENCION_ESTIMADA).brutoCop?.toFixed(2)).toBe(BRUTO_COP_CON_TRM_DEL_PAGO);
    expect(montosDeReferencia(D("1000"), "COP", null, aprendida("0.100005")).retencionCop?.toFixed(2)).toBe("100.01");
    expect(montosDeReferencia(D("12.345"), "COP", null, SIN_RETENCION_ESTIMADA).brutoCop?.toFixed(2)).toBe("12.35");
  });

  it("calculo.ts la define y la usa dentro de calcularEsperado (no hay dos cuentas): al menos dos apariciones", () => {
    const t = textoDe("calculo.ts");
    expect(t).toMatch(/export\s+function\s+montosEsperadosDe\s*\(/);
    expect(t.match(/\bmontosEsperadosDe\s*\(/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
  });

  it("union.ts la importa de ./calculo y la llama; no lee la base ni escribe un redondeo propio", () => {
    const t = textoDe("union.ts");
    expect(t).toMatch(/import\s*\{[^}]*\bmontosEsperadosDe\b[^}]*\}\s*from\s*["']\.\/calculo["']/);
    expect(t).toMatch(/\bmontosEsperadosDe\s*\(/);
    expect(t).not.toMatch(/\bfindMany\b|\bfindFirst\b|\$queryRaw|\baCentavos\b|\btoDecimalPlaces\b|\bROUND_/);
  });
});

describe("el escenario del hallazgo: decreto real, cantidad y bruto coherentes, y 900 000 000,00 en pesos", () => {
  const d = decretoBase();
  const FALSO = { brutoCop: D("900000000.00"), retencionCop: D("0"), netoCop: D("900000000.00"), retencionOrigen: "SIN_DATO" as const };

  it("se DESCARTA con PESOS_INCOHERENTE y no se une", async () => {
    const e = esperadoDe(d, FALSO);
    expect(e.bruto?.toFixed()).toBe("1750"); // el bruto sí es valor × cantidad: pasa MONTO_INCOHERENTE
    const r = await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY });
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["PESOS_INCOHERENTE"]);
  });

  it("con la misma fila pero con sus pesos reales, se une (el control: el decreto, la clave, la versión y el bruto eran buenos)", async () => {
    const r = await unir({ esperados: [esperadoDe(d)], decretos: decretos([d]), hoy: HOY });
    expect(r.unidos).toHaveLength(1);
    expect(r.descartados).toEqual([]);
  });

  it("el descarte es un código: ni 900000000 ni 0.00 ni la clave salen en el resultado", async () => {
    const e = esperadoDe(d, FALSO);
    const texto = JSON.stringify(await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY }), (_k, v: unknown) => (typeof v === "bigint" ? v.toString() : v));
    for (const secreto of ["900000000", "900,000,000", e.clave, e.decretoId]) expect(texto).not.toContain(secreto);
  });

  it("se descarta también con retención inventada y con el neto de la mentira: 900 000 000 de neto con retención 0 aprendida", async () => {
    const e = esperadoDe(d, { ...FALSO, retencionOrigen: "APRENDIDA", retencionTasa: D("0"), retencionCop: D("0.00") });
    expect((await unir({ esperados: [e], decretos: decretos([d]), hoy: HOY })).descartados).toEqual(["PESOS_INCOHERENTE"]);
  });

  it("solo se evalúan las filas ESPERADO: una SIN_DERECHO con montos absurdos ni se une ni se descarta", async () => {
    const r = await unir({ esperados: [esperadoDe(d, { ...FALSO, estado: "SIN_DERECHO" })], decretos: decretos([d]), hoy: HOY });
    expect(r).toEqual({ unidos: [], descartados: [], porRevisar: 0 });
  });
});

describe("cada familia con su caso FELIZ: lo coherente se une, sin descartes", () => {
  it.each(CASOS_FELICES_DE_MONTOS.map((c) => [c.nombre, c] as const))("%s", async (_n, c) => {
    const e = c.armar();
    const r = await unir(e);
    expect(r.descartados).toEqual([]);
    expect(r.unidos).toHaveLength(1);
    expect(r.unidos[0]!.esperado).toEqual(e.esperados[0]);
  });

  it("hay un feliz por cada familia pedida: COP con retención aprendida, COP SIN_DATO, USD con la TRM del día, USD provisional y USD sin TRM", () => {
    const nombres = CASOS_FELICES_DE_MONTOS.map((c) => c.nombre);
    for (const parte of ["COP con retención aprendida", "COP SIN_DATO", "USD con la TRM del día de pago", "USD provisional", "USD sin TRM"]) expect(nombres.some((n) => n.startsWith(parte)), parte).toBe(true);
  });

  it("provisional=true con la TRM de otro día coherente es LEGÍTIMO: se une (la TRM del día aún no se publicaba)", async () => {
    const d = decretoUsd();
    const e = esperadoConMontos(d, trmAnterior("3999.5", dia("2028-03-15")), SIN_RETENCION_ESTIMADA);
    expect(e.provisional).toBe(true);
    expect(e.trmDesde?.toISOString().slice(0, 10)).toBe("2028-03-15");
    expect((await unir(entradaDe(d, e, trmOficialDe(["2028-03-15", "2028-03-16", "3999.5"])))).unidos).toHaveLength(1);
  });

  it("el pago de un domingo con la TRM del sábado (vigencia sábado a lunes) no es provisional y se une aunque trmDesde ≠ día de pago", async () => {
    const d = decretoUsd({ fechaPago: dia("2028-03-19") });
    const e = esperadoConMontos(d, trmDelDia("4001.5", dia("2028-03-18")), SIN_RETENCION_ESTIMADA);
    expect([e.provisional, e.trmDesde?.toISOString().slice(0, 10)]).toEqual([false, "2028-03-18"]);
    expect((await unir(entradaDe(d, e, trmOficialDe(["2028-03-18", "2028-03-20", "4001.5"])))).unidos).toHaveLength(1);
  });
});

describe("los valores se comparan por valor, no por escala ni por la hora del día", () => {
  it("brutoCop 7000216.050 (3 decimales), trmValor 4000.12345700 y un neto 6440198.770 se unen", async () => {
    const d = decretoUsd();
    const base = esperadoConMontos(d, trmDelPago(), RETENCION_8);
    const e = esperadoDe(d, { ...base, brutoCop: D("7000216.050"), trmValor: D("4000.12345700"), retencionCop: D("560017.2800"), netoCop: D("6440198.770") });
    expect((await unir(entradaDe(d, e, OFICIAL_DEL_PAGO))).unidos).toHaveLength(1);
  });

  it("el trmValor oficial con más escala (4000.12345700) también cruza", async () => {
    const d = decretoUsd();
    const oficial = trmOficialDe(["2028-03-17", "2028-03-20", "4000.12345700"]);
    expect((await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), oficial))).unidos).toHaveLength(1);
  });

  it("la vigencia que termina el día del pago con otra hora sigue cubriéndolo; la del día anterior con 23:59 no", async () => {
    const d = decretoUsd();
    const e = esperadoConMontos(d, trmDelDia("3999.5", dia("2028-03-15")), SIN_RETENCION_ESTIMADA);
    const con = (hasta: string): EntradaUnion => {
      const base = entradaDe(d, e, new Map([["2028-03-15", { valor: D("3999.5"), hasta: new Date(hasta) }]]));
      return base;
    };
    expect((await unir(con("2028-03-17T23:00:00Z"))).unidos).toHaveLength(1);
    expect((await unir(con("2028-03-16T23:59:59Z"))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });
});

describe("la TRM oficial es un cuarto parámetro y se cierra si falta", () => {
  it("sin cuarto parámetro, un USD con TRM se descarta; sin TRM (USD sin pesos) se une igual", async () => {
    const d = decretoUsd();
    const m = await cargarUnion();
    expect(m.unirConDecreto([esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA)], decretos([d]), HOY).descartados).toEqual(["TRM_INCOHERENTE"]);
    expect(m.unirConDecreto([esperadoConMontos(d, null, SIN_RETENCION_ESTIMADA)], decretos([d]), HOY).unidos).toHaveLength(1);
  });

  it("un COP no necesita la TRM: se une con o sin ella", async () => {
    const d = decretoBase();
    const m = await cargarUnion();
    const e = esperadoConMontos(d, null, RETENCION_8);
    expect(m.unirConDecreto([e], decretos([d]), HOY).unidos).toHaveLength(1);
    expect(m.unirConDecreto([e], decretos([d]), HOY, OFICIAL_DEL_PAGO).unidos).toHaveLength(1);
  });

  it("la vigencia que cruza es la que lleva el desde del esperado, no otra del mapa (aunque tenga el mismo valor)", async () => {
    const d = decretoUsd();
    const otroDia = trmOficialDe(["2028-03-14", "2028-03-20", TRM_DEL_PAGO]);
    expect((await unir(entradaDe(d, esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA), otroDia))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });
});

describe("el orden fijo: con varias fallas gana la primera", () => {
  const cop = decretoBase();
  const usd = decretoUsd();
  const mal = { brutoCop: D("1.00"), netoCop: D("1.00") };

  it("monto gana a pesos; fechas ganan a pesos", async () => {
    expect((await unir(entradaDe(cop, esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, { ...mal, bruto: D("1751") })))).descartados).toEqual(["MONTO_INCOHERENTE"]);
    const e = entradaDe(cop, esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, mal));
    expect((await unir({ ...e, decretos: decretos([decretoBase({ fechaPago: dia("2028-03-18") })]) })).descartados).toEqual(["FECHAS_DISTINTAS"]);
  });

  it("pesos gana a TRM y a retención; TRM gana a retención", async () => {
    const pesosYTrm = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { trmValor: D("4321.5"), retencionTasa: D("0.08") });
    expect((await unir(entradaDe(usd, pesosYTrm, OFICIAL_DEL_PAGO))).descartados).toEqual(["PESOS_INCOHERENTE"]);
    const trmYRetencion = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { retencionTasa: D("0.08") });
    expect((await unir(entradaDe(usd, trmYRetencion, new Map()))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });

  it("pesos y retención malas: gana PESOS (el neto no descuenta una retención que tampoco es la del cálculo)", async () => {
    const e = esperadoConMontos(cop, null, RETENCION_8, { retencionCop: D("1.00") });
    expect((await unir(entradaDe(cop, e))).descartados).toEqual(["PESOS_INCOHERENTE"]);
  });
});

describe("bordes de centavo: ±0,01 en cada cifra en pesos", () => {
  const cop = decretoBase();
  const usd = decretoUsd();
  const sumar = (x: string, cent: number): ReturnType<typeof D> => D(x).add(D(cent).div(100));

  it.each([-0.01, 0.01])("brutoCop COP %s: PESOS_INCOHERENTE; el valor exacto se une", async (delta) => {
    const bueno = esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA);
    expect((await unir(entradaDe(cop, bueno))).unidos).toHaveLength(1);
    const malo = { brutoCop: bueno.brutoCop!.add(delta), netoCop: bueno.netoCop!.add(delta) };
    expect((await unir(entradaDe(cop, esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, malo)))).descartados).toEqual(["PESOS_INCOHERENTE"]);
  });

  it.each([-0.01, 0.01])("brutoCop USD con TRM %s: PESOS_INCOHERENTE", async (delta) => {
    const bueno = esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA);
    expect(bueno.brutoCop?.toFixed(2)).toBe(BRUTO_COP_CON_TRM_DEL_PAGO);
    const malo = { brutoCop: sumar(BRUTO_COP_CON_TRM_DEL_PAGO, delta * 100), netoCop: sumar(BRUTO_COP_CON_TRM_DEL_PAGO, delta * 100) };
    expect((await unir(entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, malo), OFICIAL_DEL_PAGO))).descartados).toEqual(["PESOS_INCOHERENTE"]);
  });

  it.each([-0.01, 0.01])("netoCop %s respecto de brutoCop − retencionCop: PESOS_INCOHERENTE", async (delta) => {
    const bueno = esperadoConMontos(cop, null, RETENCION_8);
    expect((await unir(entradaDe(cop, bueno))).unidos).toHaveLength(1);
    expect((await unir(entradaDe(cop, esperadoConMontos(cop, null, RETENCION_8, { netoCop: bueno.netoCop!.add(delta) })))).descartados).toEqual(["PESOS_INCOHERENTE"]);
  });

  it.each([-0.01, 0.01])("retencionCop %s respecto de brutoCop × tasa (con el neto coherente con la guardada): RETENCION_INCOHERENTE", async (delta) => {
    const bueno = esperadoConMontos(cop, null, RETENCION_8);
    const retencionCop = bueno.retencionCop!.add(delta);
    const e = esperadoConMontos(cop, null, RETENCION_8, { retencionCop, netoCop: bueno.brutoCop!.sub(retencionCop) });
    expect((await unir(entradaDe(cop, e))).descartados).toEqual(["RETENCION_INCOHERENTE"]);
  });

  it("trmValor ±0,000001 (el último decimal de la TRM): TRM_INCOHERENTE en los dos sentidos", async () => {
    for (const valor of ["4000.123456", "4000.123458"]) {
      const e = esperadoConMontos(usd, trmDelDia(valor, dia("2028-03-17")), SIN_RETENCION_ESTIMADA);
      expect((await unir(entradaDe(usd, e, OFICIAL_DEL_PAGO))).descartados, valor).toEqual(["TRM_INCOHERENTE"]);
    }
  });

  it("el día de la vigencia es el borde de provisional=false: hasta = pago cubre; hasta = pago − 1 no", async () => {
    const e = esperadoConMontos(usd, trmDelDia("3999.5", dia("2028-03-15")), SIN_RETENCION_ESTIMADA);
    expect((await unir(entradaDe(usd, e, trmOficialDe(["2028-03-15", "2028-03-17", "3999.5"])))).unidos).toHaveLength(1);
    expect((await unir(entradaDe(usd, e, trmOficialDe(["2028-03-15", "2028-03-16", "3999.5"])))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });
});

describe("entradas nulas y ruido: nunca lanza, descarta con uno de los códigos de montos", () => {
  const cop = decretoBase();
  const usd = decretoUsd();
  const ruido: readonly (readonly [string, Parameters<typeof esperadoDe>[1]])[] = [
    ["brutoCop NaN", { brutoCop: D("NaN") }],
    ["brutoCop Infinity", { brutoCop: D("Infinity"), netoCop: D("Infinity") }],
    ["netoCop -Infinity", { netoCop: D("-Infinity") }],
    ["brutoCop negativo", { brutoCop: D("-1750.00"), netoCop: D("-1750.00") }],
    ["retencionTasa Infinity", { retencionOrigen: "APRENDIDA", retencionTasa: D("Infinity"), retencionCop: D("140.00"), netoCop: D("1610.00") }],
    ["retencionTasa NaN", { retencionOrigen: "APRENDIDA", retencionTasa: D("NaN"), retencionCop: D("140.00"), netoCop: D("1610.00") }],
    ["trmValor 0", { trmValor: D("0") }],
    ["trmValor NaN", { trmValor: D("NaN") }],
    ["retencionOrigen desconocido con tasa", { retencionOrigen: "RARA" as never, retencionTasa: D("0.08") }],
    ["todo nulo en un ESPERADO", { brutoCop: null, netoCop: null, retencionCop: null, retencionTasa: null, trmValor: null, trmDesde: null }],
  ];

  it.each(ruido.map((r) => [r[0], r[1]] as const))("COP con %s", async (_n, c) => {
    const r = await unir(entradaDe(cop, esperadoDe(cop, c), OFICIAL_DEL_PAGO));
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toHaveLength(1);
    expect(NUEVOS).toContain(r.descartados[0]);
  });

  it.each(ruido.map((r) => [r[0], r[1]] as const))("USD con TRM y %s", async (_n, c) => {
    const r = await unir(entradaDe(usd, esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, c), OFICIAL_DEL_PAGO));
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toHaveLength(1);
    expect(NUEVOS).toContain(r.descartados[0]);
  });

  it("un mapa de TRM vacío o con llaves basura no lanza y cierra", async () => {
    const d = usd;
    const e = esperadoConMontos(d, trmDelPago(), SIN_RETENCION_ESTIMADA);
    const raro = new Map([["no es un día", { valor: D("NaN"), hasta: dia("2028-03-20") }], ["", { valor: D("-1"), hasta: dia("2028-03-20") }]]);
    expect((await unir(entradaDe(d, e, raro))).descartados).toEqual(["TRM_INCOHERENTE"]);
    expect((await unir(entradaDe(d, e, new Map()))).descartados).toEqual(["TRM_INCOHERENTE"]);
  });
});

describe("mezcla, pureza y volumen", () => {
  it("el orden de la salida se conserva con filas buenas y malas de cada familia mezcladas", async () => {
    const cop = decretoBase();
    const usd = decretoUsd({ id: "fict-decreto-usd", cuota: 2 });
    const e = [
      esperadoConMontos(cop, null, RETENCION_8),
      esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, { brutoCop: D("1.00"), netoCop: D("1.00") }),
      esperadoConMontos(usd, trmDelPago(), RETENCION_8),
      esperadoConMontos(usd, trmDelPago(), SIN_RETENCION_ESTIMADA, { trmValor: D("4321.5") }),
      esperadoConMontos(cop, null, SIN_RETENCION_ESTIMADA, { retencionTasa: D("0.08") }),
    ];
    // La 2.ª y la 5.ª son del mismo decreto COP; la 3.ª y la 4.ª, del USD.
    const r = await unir({ esperados: e, decretos: decretos([cop, usd]), hoy: HOY, trmOficial: OFICIAL_VARIAS });
    expect(r.unidos).toHaveLength(2);
    expect(r.descartados).toEqual(["PESOS_INCOHERENTE", "PESOS_INCOHERENTE", "RETENCION_INCOHERENTE"]);
  });

  it("no muta nada: con la entrada y el mapa de TRM congelados no lanza y el resultado es el mismo en dos corridas", async () => {
    const d = decretoUsd();
    const e = Object.freeze(esperadoConMontos(d, trmDelPago(), RETENCION_8));
    const malo = Object.freeze(esperadoConMontos(d, trmDelPago(), RETENCION_8, { netoCop: D("1.00") }));
    const oficial = Object.freeze(new Map(OFICIAL_DEL_PAGO));
    const dec = Object.freeze({ vigentes: Object.freeze([Object.freeze(d)]), anulados: Object.freeze([]) });
    const m = await cargarUnion();
    const a = m.unirConDecreto(Object.freeze([e, malo]), dec, HOY, oficial);
    const b = m.unirConDecreto(Object.freeze([e, malo]), dec, HOY, oficial);
    expect(a.unidos).toHaveLength(1);
    expect(a.descartados).toEqual(["PESOS_INCOHERENTE"]);
    expect(b).toEqual(a);
    expect([...oficial.keys()]).toEqual(["2028-03-17"]);
  });

  it("10 000 esperados en USD con una sola TRM oficial se resuelven en menos de 5 s, con el conteo exacto", async () => {
    const m = await cargarUnion();
    const base = decretoUsd();
    const ds = Array.from({ length: 10_000 }, (_v, i): DecretoDeEsperado => ({ ...base, id: `fict-decreto-${i}`, cuota: i + 1 }));
    const bueno = esperadoConMontos(base, trmDelPago(), RETENCION_8);
    const es = ds.map((d, i) => esperadoDe(d, { ...bueno, ...(i % 10 === 0 ? { brutoCop: D("1.00") } : {}) }));
    const t0 = performance.now();
    const r = m.unirConDecreto(es, decretos(ds), HOY, OFICIAL_DEL_PAGO);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(r.unidos).toHaveLength(9000);
    expect(r.descartados).toHaveLength(1000);
    expect(r.descartados.every((x) => x === "PESOS_INCOHERENTE")).toBe(true);
  });
});

describe("la tabla de casos de motivo cubre las tres familias nuevas, y todo caso descarta con SOLO su código", () => {
  it("cada código nuevo tiene casos y cada caso del motivo da exactamente su código", async () => {
    for (const motivo of NUEVOS) {
      const casos = CASOS_DE_MOTIVO.filter((c) => c.motivo === motivo);
      expect(casos.length, motivo).toBeGreaterThanOrEqual(10);
      for (const c of casos) {
        const r = await unir(c.armar());
        expect([r.unidos.length, r.descartados], `${motivo} · ${c.nombre}`).toEqual([0, [motivo]]);
      }
    }
  });

  it("incluye el escenario del hallazgo, los bordes de ±0,01 por familia, la mitad de centavo y la retención en la mitad exacta", () => {
    const nombres = CASOS_DE_MOTIVO.map((c) => c.nombre);
    for (const parte of ["el escenario del hallazgo", "brutoCop 0,01 de más", "brutoCop 0,01 de menos", "netoCop 0,01 de más", "retencionCop 0,01 de más", "12,345", "1000 × 0,100005", "0,000001 por encima", "0,000001 por debajo"]) {
      expect(nombres.some((n) => n.includes(parte)), parte).toBe(true);
    }
  });
});

describe("la fecha de pago futura y la TRM: nada de esto depende de hoy", () => {
  it("con hoy antes del pago, el mismo esperado provisional se une igual (vencido = false)", async () => {
    const d = decretoUsd({ fechaPago: dia("2028-03-24") });
    const e = esperadoConMontos(d, trmAnterior("3999.5", F.exMenos1), SIN_RETENCION_ESTIMADA);
    const r = await unir(entradaDe(d, e, trmOficialDe(["2028-03-09", "2028-03-10", "3999.5"])));
    expect(r.unidos.map((u) => u.vencido)).toEqual([false]);
  });
});
