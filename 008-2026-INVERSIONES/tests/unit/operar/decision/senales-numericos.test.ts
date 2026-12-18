// E2' · MEDIO 3 de la revisión delta de React (VB de Fábrica, 13:30) · el contenido numérico de cada campo que la vista pasa a puntos, porcentajeDe, pesos, dolares o conMiles.
// El control es «el texto lo parsea Prisma.Decimal y da un número finito» (el criterio tolerante de aCentavos/aDecimalONull), no una regex: la notación con exponente sigue valiendo.
// Si UN campo falla, se degrada todo (aVistaSenales da null y las cifras se degradan), como con la forma inválida. formas-valor.ts no cambia; fechas y enums van a E3'. Datos inventados (FICTICIA-*, FICTA).
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { aVistaDecision } from "@/app/operar/decision/vista";
import { aCentavos } from "@/app/operar/decision/formato";
import { aVistaSenales, CAMPOS_NO_NUMERICOS, CAMPOS_NUMERICOS } from "@/app/operar/decision/vista-senales";
import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { FORMAS_VALOR } from "@/operar/guardadas/formas-valor";
import { senalComision } from "@/operar/senales/comision";
import { senalSinDato } from "@/operar/senales/construir";
import { senalEscenarios, type CorridaEscenarios } from "@/operar/senales/escenarios";
import { senalDividendo } from "@/operar/senales/dividendo";
import { senalGananciaReal } from "@/operar/senales/ganancia-real";
import { senalHistoria } from "@/operar/senales/historia";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { senalPuntas } from "@/operar/senales/puntas";
import { senalTendencia, type CierreDelDia } from "@/operar/senales/tendencia";
import type { Senal } from "@/operar/senales/tipos";
import { leerPunta } from "@/operar/pantalla/punta";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { calcularTodo } from "@/operar/decision/calcular";
import { compra, D as DEC, DOS_LADOS, entradaCalcular, escenariosCalculados, escenariosFicticios, venta } from "./apoyo/calculos.ficticio";
import { conSenal, LISTA_COMPRA, LISTA_VENTA, senalesDueno } from "./apoyo/senales.ficticio";
import { LISTA_V3_CON_TABLA, senalesDuenoV3 } from "./apoyo/senales-v3.ficticio";
import { D, dosLados } from "../senales/apoyo/tarifas.ficticio";
import { filaDelLector } from "../senales/apoyo/lector-umbrales.ficticio";
import type { UmbralesSenales } from "@/operar/senales/umbrales";

type Linea = { clave: string; estado: string; valor: Record<string, unknown> | null; umbral: null; motivoSinDato: null };
const linea = (lista: readonly unknown[], clave: string): Linea => lista.find((l) => (l as Linea).clave === clave) as Linea;
/** La lista con UN campo de UNA señal cambiado. */
const conCampo = (lista: readonly unknown[], clave: string, campo: string, valor: unknown) => conSenal(lista as never, { ...linea(lista, clave), valor: { ...linea(lista, clave).valor, [campo]: valor } });
const ver = (s: unknown) => aVistaSenales(s as never);
const MALOS = ["abc", "", "   ", "NaN", "Infinity", "-Infinity", "1,5", "12abc", "1e999999999"];

/** Cada par (señal, campo numérico) con la lista que lo trae (la venta para ganancia-real con valor). */
const PARES = Object.entries(CAMPOS_NUMERICOS).flatMap(([clave, campos]) => campos.map((campo) => ({ clave, campo, lista: clave === "ganancia-real" ? LISTA_VENTA : clave === "escenarios" ? LISTA_V3_CON_TABLA : LISTA_COMPRA })));
/** El DTO de la lista: la 8 solo existe en la v3 (en la v1 la lista con la 8 degrada por el orden y la prueba no diría nada del campo). */
const dtoDe = (lista: readonly unknown[]) => (lista.some((l) => (l as Linea).clave === "escenarios") ? senalesDuenoV3(lista as never) : senalesDueno(lista as never));

describe("cada campo numérico que no es un número finito degrada TODAS las señales", () => {
  it("control: la lista de pares no está vacía y cubre las siete señales con campos numéricos (la 8, con su referencia)", () => {
    expect(PARES.length).toBeGreaterThanOrEqual(16);
    expect(new Set(PARES.map((p) => p.clave))).toEqual(new Set(["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas", "escenarios"]));
  });
  it.each(PARES.flatMap((p) => MALOS.map((malo) => [p.clave, p.campo, malo, p.lista] as const)))("%s.%s = %j: no lanza y degrada (null)", (clave, campo, malo, lista) => {
    const s = dtoDe(conCampo(lista, clave, campo, malo));
    expect(() => ver(s)).not.toThrow();
    expect(ver(s)).toBeNull();
  });
  it("el dividendo en dólares también: valorPorAccion y total con un texto que no es número degradan", () => {
    const usd = { clave: "dividendo", estado: "INFORMATIVA", valor: { fechaEx: "2027-06-17", dias: 8, fechaPago: "2027-06-24", valorPorAccion: "0.2", total: "7.4", acciones: "37", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES", moneda: "USD" }, umbral: null, motivoSinDato: null };
    expect(ver(senalesDueno(conSenal(LISTA_COMPRA, usd as never)))).not.toBeNull();
    for (const campo of ["valorPorAccion", "total", "acciones"]) expect(ver(senalesDueno(conSenal(LISTA_COMPRA, { ...usd, valor: { ...usd.valor, [campo]: "abc" } } as never))), campo).toBeNull();
  });
  it("las cifras de la zona degradan igual (aunque la comisión esté bien y lo roto sea otro campo)", () => {
    const d = aVistaDecision(compra(), senalesDueno(conCampo(LISTA_COMPRA, "tendencia", "diferenciaPct", "abc") as never));
    expect(d.cifras).toEqual(aVistaDecision(compra(), null).cifras);
    const v = aVistaDecision(venta(), senalesDueno(conCampo(LISTA_VENTA, "ganancia-real", "ganancia", "abc") as never));
    expect(v.cifras).toEqual(aVistaDecision(venta(), null).cifras);
  });
});

describe("lo tolerante sigue valiendo: nada de lo que el servidor puede emitir se rechaza", () => {
  it.each(["150", "-150", "0", "0.0000", "1.5e2", "1E2", "2e-1", "-3.25e1", "1234567.123456", "0.76923076923076923077"])("comision.total = %s pasa y no degrada", (total) => {
    const v = ver(senalesDueno(conCampo(LISTA_COMPRA, "comision", "total", total) as never));
    expect(v).not.toBeNull();
    expect(v!.lineas.find((l) => l.clave === "comision")!.texto).not.toMatch(/—/);
  });
  it("la notación con exponente en un porcentaje sale bien dicha: 2e-1 de pct es «0,20 %»", () => {
    expect(ver(senalesDueno(conCampo(LISTA_COMPRA, "comision", "pct", "2e-1") as never))!.lineas.find((l) => l.clave === "comision")!.texto).toContain("0,20 %");
  });
});

describe("una prueba cruza la lista con FORMAS_VALOR: una clave nueva no se cuela sin decisión", () => {
  const clavesDe = (senal: string): string[] => [...new Set((FORMAS_VALOR[senal] ?? []).flatMap(([forma]) => Object.keys(forma)))];
  it("cada clave de cada forma está en la lista de numéricas o en la de no numéricas, y en una sola", () => {
    expect(Object.keys(FORMAS_VALOR).sort()).toEqual(Object.keys(CAMPOS_NUMERICOS).sort());
    for (const senal of Object.keys(FORMAS_VALOR)) {
      for (const k of clavesDe(senal)) {
        const n = (CAMPOS_NUMERICOS[senal] ?? []).includes(k);
        const no = (CAMPOS_NO_NUMERICOS[senal] ?? []).includes(k);
        expect(n !== no, `${senal}.${k} tiene que estar en exactamente una lista (numérica o no numérica)`).toBe(true);
      }
    }
  });
  it("las listas no traen claves que la forma ya no tiene", () => {
    for (const [senal, campos] of [...Object.entries(CAMPOS_NUMERICOS), ...Object.entries(CAMPOS_NO_NUMERICOS)]) for (const k of campos) expect(clavesDe(senal), `${senal}.${k} sobra`).toContain(k);
  });
  it("las no numéricas son solo fechas, enums, booleanos y enteros ya tipados (`dias`)", () => {
    expect(Object.values(CAMPOS_NO_NUMERICOS).flat().sort()).toEqual(["antesDeLaEx", "aplica", "cobra", "dias", "fechaEx", "fechaPago", "lado", "moneda", "nota", "plazos", "tendencia"]);
  });
});

// ---- la salida REAL de los constructores (las 7 señales de la v3), copiada como la copia el servidor
const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026, 2027]) };
const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false, ...c,
});
const cierres = (n: number): readonly CierreDelDia[] => Array.from({ length: n }, (_, i) => ({ dia: new Date(Date.UTC(2026, 0, 1) + i * 86_400_000).toISOString().slice(0, 10), precio: D(1000 + ((i * 37) % 91) + i / 7) }));
/** Una corrida REAL del motor sobre la serie ficticia (300 cierres hábiles), con los cierres que cuenta el motor. */
function corridaReal(): CorridaEscenarios {
  const escenarios = escenariosCalculados(escenariosFicticios());
  return { estado: "CORRIDA", escenarios, cierres: escenarios.estado === "SIN_CIERRES" ? 0 : escenarios.dias };
}
function reales(lado: "COMPRA" | "VENTA", decretos: DecretoVigente[], umbrales: UmbralesSenales | null) {
  const orden = lado === "COMPRA" ? ({ lado, cantidad: 37n, precio: D("8430.55"), tarifas: dosLados() } as const) : ({ lado, cantidad: 37n, precio: D("8430.55"), tarifas: dosLados(), costo: { costoConComision: D("301234.5678"), cantidad: 50n } } as const);
  const lista: Senal[] = [
    senalDividendo({ proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTA", lado, cantidad: 37n, hoy: HOY, tenenciaActual: 50n, calendario: CAL, umbrales } as never),
    senalComision({ lado, cantidad: 37n, precio: D("8430.55"), tarifas: dosLados(), umbrales } as never),
    senalNoPerder(orden),
    senalGananciaReal(orden),
    senalHistoria({ cierres: cierres(260), hoy: "2026-12-07", precio: D("8430.55"), umbrales } as never),
    senalTendencia({ cierres: cierres(260) }),
    senalPuntas({ punta: leerPunta("15120", "15520", "10:35"), cantidad: 37n, umbrales } as never),
    // B5 · la 8 sale de su constructor real y con una corrida real del motor (la serie ficticia de 300 cierres: 1, 3 y 6 meses con dato y 12 meses sin historia suficiente).
    senalEscenarios({ corrida: corridaReal(), orden: lado === "COMPRA" ? { ...orden, noPerder: senalNoPerder(orden) } : orden } as never),
  ];
  return copiarSenalesDueno({ lista, historia: { usados: 260, noVerificados: 3 } });
}
// la 5: el precio de la orden (8.430,55) queda sobre el máximo de los cierres ficticios (~1.100): avisa («sobre el máximo del año»).
const ESTADOS_CON_FILA = ["dividendo:AVISO:null", "comision:AVISO:null", "no-perder:INFORMATIVA:null", "ganancia-real:INFORMATIVA:null", "historia:AVISO:null", "tendencia:INFORMATIVA:null", "puntas:AVISO:null", "escenarios:INFORMATIVA:null"];
const ESTADOS_DE_VISTA = ["AVISO", "AVISO", "INFORMATIVA", "INFORMATIVA", "AVISO", "INFORMATIVA", "AVISO", "INFORMATIVA"];
describe("la salida real de los constructores pasa el control sin degradar", () => {
  // E3' · los constructores se llaman con la fila de umbrales que entrega el lector (marca A6, `filaDelLector`), así dividendo, comisión y puntas dan su valor y esta prueba vuelve a controlar su contenido numérico.
  const CASOS = [
    ["COMPRA en pesos", "COMPRA", [decreto()]],
    ["VENTA en pesos", "VENTA", [decreto()]],
    ["COMPRA con el dividendo en dólares", "COMPRA", [{ ...decreto(), id: "usd-1", moneda: "USD", valorPorAccion: D("0.25") }]],
    ["VENTA con el dividendo en dólares", "VENTA", [{ ...decreto(), id: "usd-1", moneda: "USD", valorPorAccion: D("0.25") }]],
  ] as const;
  it.each(CASOS)("%s: las ocho salen, ninguna degrada y nada dice «—»", async (_n, lado, decretos) => {
    const s = reales(lado, [...decretos] as DecretoVigente[], await filaDelLector());
    expect(s.lista.map((l) => `${l.clave}:${l.estado}:${l.motivoSinDato}`)).toEqual(ESTADOS_CON_FILA);
    const v = aVistaSenales(s);
    expect(v).not.toBeNull();
    expect(v!.lineas).toHaveLength(8);
    expect(v!.lineas.map((l) => l.estado)).toEqual(ESTADOS_DE_VISTA);
    expect(v!.lineas.every((l) => l.estado !== "SIN_DATO" && !l.texto.includes("—"))).toBe(true);
    expect(new Prisma.Decimal(s.historia.usados).isFinite()).toBe(true);
    // el contenido numérico de las tres señales con umbral: su valor viaja (no null) y cada campo numérico pasa el control
    for (const clave of ["dividendo", "comision", "historia", "puntas"]) expect(linea(s.lista, clave).valor, clave).not.toBeNull();
    // la 5 con su valor real: 260 cierres en la ventana, y el texto sale con las cifras de verdad (nada de «—»)
    expect(linea(s.lista, "historia").valor).toMatchObject({ cierresEnVentana: 260, extremoCercano: "MAXIMO", fueraDelRango: true });
    expect(v!.avisos.map((a) => a.texto)).toContain("Precio: sobre el máximo del año");
    // la 8 con su valor real: 4 plazos en orden, los de 1, 3 y 6 meses con cifra y el de 12 meses sin historia (300 de 500 cierres); nada de «—» ni de notación científica
    expect(linea(s.lista, "escenarios").valor).toMatchObject({ lado, plazos: [{ meses: 1, estado: "OK" }, { meses: 3, estado: "OK" }, { meses: 6, estado: "OK" }, { meses: 12, estado: "INSUFICIENTE", cierres: 300, minimo: 500 }] });
    expect(v!.lineas[7]!.texto).toMatch(lado === "COMPRA"
      ? /^Escenarios: probabilidad de estar sobre \$ [\d.]+(,\d+)? · 1 mes: (\d+|más de 99|menos de 1) %; en el 5 % de los casos más bajos, (pérdida de|ganancia de) \$ [\d.,]+ · 3 meses: .* · 6 meses: .* · 12 meses: historia insuficiente \(300 de 500 cierres\)$/
      : /^Escenarios: probabilidad de recibir más que hoy \(\$ [\d.]+(,\d+)?\) · 1 mes: (\d+|más de 99|menos de 1) %; en el 5 % de los casos más bajos, \$ [\d.,]+ (más|menos) que hoy · 3 meses: .* · 6 meses: .* · 12 meses: historia insuficiente \(300 de 500 cierres\)$/);
    expect(v!.lineas[7]!.texto).not.toMatch(/\d[eE][+-]?\d/);
    expect(v!.lineas[4]!.texto).toMatch(/^Historia: máximo de 52 semanas \$ [\d.]+(,\d+)?, mínimo \$ [\d.]+(,\d+)?; el precio de la orden está sobre el máximo y a [\d.,]+ % del mínimo · 260 cierres · media de 50 \$ /);
  });
  it("COMPRA en pesos · el contenido numérico de dividendo, comisión y puntas viaja y se dice bien (cuentas a mano: 2,613719 × 37 = 96,707603; 14875 / (37 × 8430,55) = 4,77 %; 400 / 15320 = 2,61 %)", async () => {
    const s = reales("COMPRA", [decreto()], await filaDelLector());
    expect(linea(s.lista, "dividendo").valor).toMatchObject({ dias: 8, valorPorAccion: "2.613719", total: "96.707603", acciones: "37" });
    expect(linea(s.lista, "comision").valor).toMatchObject({ total: "14875", pct: expect.stringMatching(/^4\.7686927/) });
    expect(linea(s.lista, "puntas").valor).toMatchObject({ compra: "15120", venta: "15520", diferencia: "400", diferenciaPct: expect.stringMatching(/^2\.61096/) });
    const textos = aVistaSenales(s)!.lineas.map((l) => l.texto);
    expect(textos[0]).toContain("en 8 días");
    expect(textos[0]).toContain("$ 96,71 por sus 37");
    expect(textos[1]).toContain("4,77 % de la orden");
    expect(textos[6]).toContain("diferencia $ 400 (2,61 %)");
  });
  it("COMPRA con el dividendo en dólares · el total es el valor por acción por las acciones (0,25 × 37 = 9,25)", async () => {
    const s = reales("COMPRA", [{ ...decreto(), id: "usd-1", moneda: "USD", valorPorAccion: D("0.25") }], await filaDelLector());
    expect(linea(s.lista, "dividendo").valor).toMatchObject({ moneda: "USD", valorPorAccion: "0.25", total: "9.25", acciones: "37" });
  });
  it.each(CASOS)("%s · sin fila (umbrales null): dividendo, comisión, historia y puntas dan SIN_UMBRALES y las otras tres siguen INFORMATIVA", (_n, lado, decretos) => {
    const s = reales(lado, [...decretos] as DecretoVigente[], null);
    expect(s.lista.map((l) => `${l.clave}:${l.estado}:${l.motivoSinDato}`)).toEqual([
      "dividendo:SIN_DATO:SIN_UMBRALES", "comision:SIN_DATO:SIN_UMBRALES", "no-perder:INFORMATIVA:null", "ganancia-real:INFORMATIVA:null", "historia:SIN_DATO:SIN_UMBRALES", "tendencia:INFORMATIVA:null", "puntas:SIN_DATO:SIN_UMBRALES", "escenarios:INFORMATIVA:null",
    ]);
    for (const clave of ["dividendo", "comision", "historia", "puntas"]) expect(linea(s.lista, clave).valor, clave).toBeNull();
    const v = aVistaSenales(s);
    expect(v).not.toBeNull();
    expect(v!.lineas.map((l) => l.estado)).toEqual(["SIN_DATO", "SIN_DATO", "INFORMATIVA", "INFORMATIVA", "SIN_DATO", "INFORMATIVA", "SIN_DATO", "INFORMATIVA"]);
  });
});

// ---- B5 · la VENTA con los constructores REALES: la referencia de la 8 («lo que recibe hoy») y «Recibe» de la zona (valor de la orden menos la comisión de la señal 2 a centavos) tienen que ser la MISMA cifra,
// también con comisiones de centavos (la tarifa de 0,2731 % da totales con 3 y 4 decimales). Si difirieran por redondeo, la línea diría «sin dato» siempre: eso no puede ser lo normal.
describe("VENTA con constructores reales: la referencia de la 8 y «Recibe» son iguales (nunca «sin dato» por un redondeo)", () => {
  const CANTIDAD_PRECIO = [
    ["37", "8430.55"], ["100", "24212.5"], ["13", "1237.37"], ["1", "0.37"], ["7", "199.99"], ["99", "4113.17"], ["5", "12345.678"], ["61", "999.995"], ["3", "1.005"], ["88", "3333.33"], ["17", "2.5"], ["29", "17.015"],
  ] as const;
  async function ventaReal(cantidad: string, precio: string) {
    const q = BigInt(cantidad);
    const p = DEC(precio);
    const r = calcularTodo(entradaCalcular({ costoDeLotes: DEC("1") }, { lado: "VENDER", cantidad: q, precioLimite: p }, []));
    const orden = { lado: "VENTA", cantidad: q, precio: p, tarifas: DOS_LADOS } as const;
    const com = senalComision({ lado: "VENTA", cantidad: q, precio: p, tarifas: DOS_LADOS, umbrales: await filaDelLector() } as never);
    const ocho = senalEscenarios({ corrida: corridaReal(), orden });
    // las ocho de la v3 (las que no importan, sin dato por la vía de sus constructores): la comisión y la 8 son las REALES
    const lista = [
      senalSinDato("dividendo", "SIN_UMBRALES", null), com, senalSinDato("no-perder", "TARIFA"), senalSinDato("ganancia-real", "COSTO"), senalSinDato("historia", "SIN_UMBRALES", null),
      senalSinDato("tendencia", "HISTORIA_INSUFICIENTE"), senalSinDato("puntas", "SIN_UMBRALES", null), ocho,
    ] as Senal[];
    const dto = copiarSenalesDueno({ lista, historia: { usados: 0, noVerificados: 0 } });
    return { r, com, ocho, dto };
  }
  it.each(CANTIDAD_PRECIO)("%s a $ %s: «Recibe» y el escenario dicen el mismo $, y la línea no cae a «sin dato»", async (cantidad, precio) => {
    const { r, com, ocho, dto } = await ventaReal(cantidad, precio);
    expect(ocho.estado).toBe("INFORMATIVA"); // control: la 8 sí trae valor
    expect(com.estado).not.toBe("SIN_DATO");
    const v = aVistaDecision(r, dto);
    const recibe = v.cifras.find((c) => c.clave === "recibe")!.texto;
    const escenario = v.cifras.find((c) => c.clave === "escenario")!.texto;
    expect(escenario, `${recibe} · ${escenario}`).toMatch(/^Si espera 3 meses: (\d+|más de 99|menos de 1) % de recibir más que hoy \(.+\)$/);
    expect(`Recibe ${/\((.+)\)$/.exec(escenario)![1]}`).toBe(recibe);
    // la cuenta a mano: valor de la orden menos la comisión de la señal 2 a centavos
    const valor = DEC(cantidad).mul(DEC(precio));
    const comCentavos = aCentavos((com as { valor: { total: string } }).valor.total)!;
    expect(aCentavos((ocho as { valor: { referencia: string } }).valor.referencia)!.toFixed(2)).toBe(aCentavos(valor.sub(comCentavos).toFixed())!.toFixed(2));
  });
  it("control de la prueba: al menos un caso tiene comisión con más de dos decimales (si no, la paridad no pruebe el redondeo)", async () => {
    const totales = await Promise.all(CANTIDAD_PRECIO.map(async ([c, p]) => ((await ventaReal(c, p)).com as unknown as { valor: { total: string } }).valor.total));
    expect(totales.filter((t) => /\.\d{3,}/.test(t)).length).toBeGreaterThanOrEqual(6);
  });
});
