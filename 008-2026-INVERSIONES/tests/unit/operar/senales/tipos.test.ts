// D-039 F2a-tipos · el tipo Senal cierra las combinaciones inválidas EN EL COMPILADOR. Rojo primero: con el diseño plano, cada
// `@ts-expect-error` sobra (tsc lo reporta) y el switch exhaustivo no compila. Los tipos se comprueban con `tsc`; en tiempo de
// ejecución esta prueba fija lo que no es de tipos (lista de claves, paridad de motivos de punta, constructores).
import { describe, expect, expectTypeOf, it } from "vitest";
import { leerPunta, type MotivoPunta } from "@/operar/pantalla/punta";
import { Prisma } from "@prisma/client";
import { avisaConUmbral, senalConUmbral, senalInformativa, senalSinDato, umbralDeFila } from "@/operar/senales/construir";
import {
  CLAVES_SENAL,
  MOTIVOS_PUNTA,
  MOTIVOS_SIN_DATO,
  type ClaveSenal,
  type MotivoPuntaSenal,
  type MotivoSinDatoDe,
  type Senal,
  type SenalDe,
  type UmbralDe,
  type UmbralSenal,
  type UmbralesSenales,
  type ValorDividendo,
} from "@/operar/senales/tipos";

import { filaDe, FILA_FICTICIA } from "./apoyo/umbrales.ficticio";

// E3' T3 (A6): las filas con un valor cambiado salen del lector (un spread pierde la marca).
const fila = FILA_FICTICIA;
const filaNaN = await filaDe({ dividendoDiasAviso: Number.NaN });
const filaNegativa = await filaDe({ puntasDiferenciaPctAviso: -1 });
const filaEnorme = await filaDe({ comisionPctAviso: 1e300 });
const filaCero = await filaDe({ comisionPctAviso: 0 });
const filaSobreElTope = await filaDe({ comisionPctAviso: 10_001 });

const COMISION_FILA = umbralDeFila(FILA_FICTICIA, "comision");
const PCT: UmbralDe<"comision"> = COMISION_FILA.marca;
const D = (v: string | number): Prisma.Decimal => new Prisma.Decimal(v);
const MEDIDA = { numerador: D(2), denominador: D(100) };
const valorComision = { total: "14875", pct: "1.0052", cantidadDesde: { tipo: "DESDE", cantidad: "99" } } as const;

describe("tipos · ALTO 1 · estados con su color y su valor, sin combinaciones inválidas", () => {
  it("compila lo válido y rechaza lo inválido", () => {
    const aviso: SenalDe<"comision"> = { clave: "comision", estado: "AVISO", color: "ROJO", valor: valorComision, umbral: PCT, motivoSinDato: null };
    // @ts-expect-error AVISO siempre es ROJO
    const avisoNeutro: SenalDe<"comision"> = { ...aviso, color: "NEUTRO" };
    // @ts-expect-error SIN_AVISO nunca es ROJO
    const sinAvisoRojo: SenalDe<"comision"> = { ...aviso, estado: "SIN_AVISO", color: "ROJO" };
    // @ts-expect-error AVISO sin umbral
    const avisoSinUmbral: SenalDe<"comision"> = { ...aviso, umbral: null };
    // @ts-expect-error SIN_DATO no trae valor
    const sinDatoConValor: SenalDe<"comision"> = { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: valorComision, umbral: null, motivoSinDato: "TARIFA" };
    // @ts-expect-error SIN_DATO sin motivo
    const sinDatoSinMotivo: SenalDe<"comision"> = { clave: "comision", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: null };
    // @ts-expect-error un valor presente no lleva motivo de «sin dato»
    const conDatoYMotivo: SenalDe<"comision"> = { ...aviso, motivoSinDato: "TARIFA" };
    expect([aviso, avisoNeutro, sinAvisoRojo, avisoSinUmbral, sinDatoConValor, sinDatoSinMotivo, conDatoYMotivo]).toHaveLength(7);
  });
  it("el color es el del estado: solo AVISO es ROJO (por tipo)", () => {
    expectTypeOf<Extract<Senal, { color: "ROJO" }>["estado"]>().toEqualTypeOf<"AVISO">();
    expectTypeOf<Extract<Senal, { estado: "AVISO" }>["color"]>().toEqualTypeOf<"ROJO">();
  });
});

describe("tipos · ALTO 2 · señal con umbral frente a informativa", () => {
  it("las que no tienen umbral (3, 4, 6, 8) no pueden traerlo", () => {
    // @ts-expect-error la tendencia es informativa: no tiene umbral
    const tendenciaConUmbral: SenalDe<"tendencia"> = { clave: "tendencia", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: PCT, motivoSinDato: "HISTORIA_INSUFICIENTE" };
    // @ts-expect-error la 3 no puede ser AVISO
    const noPerderAviso: SenalDe<"no-perder"> = { clave: "no-perder", estado: "AVISO", color: "ROJO", valor: { precio: "1", distanciaPct: "1" }, umbral: PCT, motivoSinDato: null };
    expect([tendenciaConUmbral, noPerderAviso]).toHaveLength(2);
  });
  it("la informativa de la 2 y de la 7 no trae nada derivado del umbral", () => {
    // @ts-expect-error informativa con umbral
    const informativaConUmbral: SenalDe<"comision"> = { clave: "comision", estado: "INFORMATIVA", color: "NEUTRO", valor: { total: "1", pct: "1" }, umbral: PCT, motivoSinDato: null };
    // @ts-expect-error la 2 informativa no lleva cantidadDesde (depende del umbral)
    const informativaConDesde: SenalDe<"comision"> = { clave: "comision", estado: "INFORMATIVA", color: "NEUTRO", valor: { total: "1", pct: "1", cantidadDesde: { tipo: "NUNCA_BAJA" } }, umbral: null, motivoSinDato: null };
    // @ts-expect-error la 7 informativa lleva las dos puntas, su diferencia y el %, pero no el punto medio (`medio`)
    const puntasConPct: SenalDe<"puntas"> = { clave: "puntas", estado: "INFORMATIVA", color: "NEUTRO", valor: { compra: "1", venta: "2", diferencia: "1", diferenciaPct: "66", medio: "1.5" }, umbral: null, motivoSinDato: null };
    expect([informativaConUmbral, informativaConDesde, puntasConPct]).toHaveLength(3);
  });
  it("los constructores no arman lo inválido", () => {
    // @ts-expect-error la 2 informativa no admite cantidadDesde
    senalInformativa("comision", { total: "1", pct: "1", cantidadDesde: { tipo: "NUNCA_BAJA" } });
    // @ts-expect-error la tendencia no es de las que tienen umbral
    expect(() => senalConUmbral("tendencia", { tendencia: "SUBE" }, COMISION_FILA, MEDIDA)).toThrow();
    // @ts-expect-error el umbral de una señal con umbral no puede ser null
    expect(() => senalConUmbral("comision", valorComision, null, MEDIDA)).toThrow();
    // @ts-expect-error una señal con umbral dice si lo trae o no (sin fila de umbrales: null explícito); en ejecución, sin umbral y sin SIN_UMBRALES lanza
    expect(() => senalSinDato("comision", "TARIFA")).toThrow(TypeError);
    // @ts-expect-error una señal sin umbral no recibe umbral (y si se fuerza, lanza)
    expect(() => senalSinDato("tendencia", "HISTORIA_INSUFICIENTE", PCT)).toThrow(TypeError);
    expect(senalSinDato("comision", "SIN_UMBRALES", null).umbral).toBeNull();
    expect(senalSinDato("tendencia", "HISTORIA_INSUFICIENTE").umbral).toBeNull();
    expect(senalConUmbral("comision", valorComision, COMISION_FILA, MEDIDA)).toMatchObject({ estado: "AVISO", color: "ROJO", umbral: PCT });
  });
});

describe("tipos · N1 · el umbral solo sale de la fila", () => {
  it("un umbral escrito a mano no compila como AVISO; el de la fila sí", () => {
    // @ts-expect-error un literal {valor, unidad} no tiene la marca: el umbral solo lo produce umbralDeFila
    expect(() => senalConUmbral("comision", valorComision, { valor: "3", unidad: "%" }, MEDIDA)).toThrow(TypeError);
    // @ts-expect-error tampoco como SIN_DATO con umbral
    expect(() => senalSinDato("comision", "TARIFA", { valor: "3", unidad: "%" })).toThrow(TypeError);
    // @ts-expect-error ni dentro de una señal armada a mano
    const manual: SenalDe<"comision"> = { clave: "comision", estado: "AVISO", color: "ROJO", valor: valorComision, umbral: { valor: "3", unidad: "%" }, motivoSinDato: null };
    expect(manual.estado).toBe("AVISO");
    expect(umbralDeFila(FILA_FICTICIA, "comision").marca).toMatchObject({ valor: "1", unidad: "%" });
  });
  it("en ejecución: un umbral fabricado con `as` o con spread lo rechazan senalConUmbral y senalSinDato (TypeError)", () => {
    const aMano = { clave: "comision", valor: "3", unidad: "%" } as UmbralDe<"comision">;
    const copia = { ...COMISION_FILA.marca } as UmbralDe<"comision">;
    for (const falso of [aMano, copia]) {
      expect(() => senalSinDato("comision", "TARIFA", falso)).toThrow(TypeError);
      expect(() => senalConUmbral("comision", valorComision, { valor: D(3), marca: falso }, MEDIDA)).toThrow(TypeError);
    }
    expect(senalSinDato("comision", "TARIFA", COMISION_FILA.marca).umbral).toBe(COMISION_FILA.marca);
  });
  it("el aviso se calcula dentro: lo decide el umbral de la fila y la medida, con el comparador de la clave", () => {
    // comisión: estricto (2 % contra 1 % avisa; 1 % contra 1 % no)
    expect(senalConUmbral("comision", valorComision, COMISION_FILA, { numerador: D(2), denominador: D(100) }).estado).toBe("AVISO");
    expect(senalConUmbral("comision", valorComision, COMISION_FILA, { numerador: D(1), denominador: D(100) }).estado).toBe("SIN_AVISO");
    // dividendo: ≤ en días (15 contra 15 avisa)
    const dias = umbralDeFila(FILA_FICTICIA, "dividendo");
    const valorDiv = { moneda: "COP", fechaEx: "2026-12-22", dias: 15, fechaPago: "2026-12-30", valorPorAccion: "1", total: "1", acciones: "1", cobra: "CUMPLE", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" } as const;
    expect(senalConUmbral("dividendo", valorDiv, dias, { numerador: D(15), denominador: D(1) }).estado).toBe("AVISO");
    expect(senalConUmbral("dividendo", valorDiv, dias, { numerador: D(16), denominador: D(1) }).estado).toBe("SIN_AVISO");
  });
  it("la unidad va atada a la clave: dividendo en dias, el resto en %", () => {
    expectTypeOf(umbralDeFila(FILA_FICTICIA, "dividendo").marca).toEqualTypeOf<UmbralDe<"dividendo">>();
    expectTypeOf(umbralDeFila(FILA_FICTICIA, "comision").marca).toEqualTypeOf<UmbralDe<"comision">>();
    // @ts-expect-error un umbral en días no entra en la comisión
    expect(() => senalConUmbral("comision", valorComision, umbralDeFila(FILA_FICTICIA, "dividendo"), MEDIDA)).toThrow(TypeError);
    // @ts-expect-error ni uno en % en el dividendo
    expect(() => senalSinDato("dividendo", "SIN_DECRETO", PCT)).toThrow(TypeError);
  });
  it("la clave va atada al umbral: uno de puntas (también en %) no entra en la comisión, ni en tipos ni en ejecución", () => {
    const deLasPuntas = umbralDeFila(FILA_FICTICIA, "puntas");
    expect(deLasPuntas.marca.clave).toBe("puntas");
    // @ts-expect-error el umbral de las puntas no es el de la comisión, aunque los dos sean en %
    expect(() => senalConUmbral("comision", valorComision, deLasPuntas, MEDIDA)).toThrow(TypeError);
    // @ts-expect-error tampoco como SIN_DATO con umbral
    expect(() => senalSinDato("comision", "TARIFA", deLasPuntas.marca)).toThrow(TypeError);
    expect(() => senalConUmbral("comision", valorComision, deLasPuntas as never, MEDIDA)).toThrow(new TypeError("Señal: el umbral no sale de umbralDeFila para esta señal."));
    expect(senalConUmbral("puntas", { compra: "1", venta: "2", diferencia: "1", medio: "1.5", diferenciaPct: "66", hora: null, banda: "SIN_PRECIO_TRII" }, deLasPuntas, { numerador: D(3), denominador: D(100) }).estado).toBe("AVISO");
  });
  it("el objeto de la fila no se acepta donde va la marca, ni la marca donde va el objeto", () => {
    expect(() => senalSinDato("comision", "TARIFA", COMISION_FILA as never)).toThrow(TypeError);
    expect(() => senalConUmbral("comision", valorComision, COMISION_FILA.marca as never, MEDIDA)).toThrow(TypeError);
    expect(senalSinDato("comision", "TARIFA", COMISION_FILA.marca).umbral).toBe(COMISION_FILA.marca);
  });
  it("senalSinDato valida en ejecución que el motivo sea de la clave", () => {
    expect(() => senalSinDato("comision", "PUNTAS_NO_ESCRITAS" as never, null)).toThrow(new TypeError("Señal: el motivo no es de esta señal."));
    expect(() => senalSinDato("tendencia", "TARIFA" as never)).toThrow(TypeError);
    expect(() => senalSinDato("comision", "COSTO" as never, COMISION_FILA.marca)).toThrow(TypeError);
    expect(senalSinDato("comision", "SIN_UMBRALES", null).motivoSinDato).toBe("SIN_UMBRALES");
  });
  it("avisaConUmbral valida la clave y la medida (RangeError con texto fijo)", () => {
    expect(() => avisaConUmbral("toString" as never, MEDIDA, D(1))).toThrow(TypeError);
    const mensaje = new RangeError("Señal: la medida debe tener numerador finito y denominador finito mayor que cero.");
    for (const mala of [
      { numerador: D(NaN), denominador: D(1) },
      { numerador: D(Infinity), denominador: D(1) },
      { numerador: D(1), denominador: D(0) },
      { numerador: D(1), denominador: D(-5) },
      { numerador: D(1), denominador: D(NaN) },
      { numerador: D(1), denominador: D(Infinity) },
    ]) {
      expect(() => avisaConUmbral("comision", mala, D(1))).toThrow(mensaje);
      expect(() => avisaConUmbral("comision", mala, D(1))).toThrow(RangeError);
    }
    expect(avisaConUmbral("comision", { numerador: D(0), denominador: D(1) }, D(1))).toBe(false);
  });
  it("umbralDeFila toma el campo de cada clave con su unidad", () => {
    expect(umbralDeFila(FILA_FICTICIA, "dividendo").marca).toMatchObject({ valor: "15", unidad: "dias" });
    expect(umbralDeFila(FILA_FICTICIA, "comision").marca).toMatchObject({ valor: "1", unidad: "%" });
    expect(umbralDeFila(FILA_FICTICIA, "historia").marca).toMatchObject({ valor: "10", unidad: "%" });
    expect(umbralDeFila(FILA_FICTICIA, "puntas").marca).toMatchObject({ valor: "2", unidad: "%" });
    expect(umbralDeFila(FILA_FICTICIA, "dividendo").valor.toString()).toBe("15");
  });
  it("umbralDeFila dice QUÉ umbral falló y fija un tope superior", () => {
    expect(() => umbralDeFila(fila, "dividendo")).not.toThrow();
    expect(() => umbralDeFila(filaNaN, "dividendo")).toThrow(/dividendoDiasAviso/);
    expect(() => umbralDeFila(filaNegativa, "puntas")).toThrow(/puntasDiferenciaPctAviso/);
    expect(() => umbralDeFila(filaEnorme, "comision")).toThrow(/comisionPctAviso/);
    expect(() => umbralDeFila(filaEnorme, "comision")).toThrow(RangeError);
    expect(umbralDeFila(filaCero, "comision").marca.valor).toBe("0");
  });
  it("borde del tope: 10.000 entra y 10.001 no", async () => {
    expect(umbralDeFila(await filaDe({ comisionPctAviso: 10_000 }), "comision").marca.valor).toBe("10000");
    expect(() => umbralDeFila(filaSobreElTope, "comision")).toThrow(RangeError);
  });
  it("una clave sin umbral con umbral lanza TypeError, y la guardia no se engaña con «toString» (Object.hasOwn)", () => {
    expect(() => senalSinDato("toString" as never, "TARIFA" as never, PCT as never)).toThrow(TypeError);
  });
  it("M-A · la comparación es exacta aunque el producto pase de 20 cifras (precisión 40)", () => {
    // 2,3456789012345678 × 123456789012 = 289589985199,6160232056… (28 cifras). Con precisión 20 se redondea a ...61602321 y la medida
    // 2895899851,9961602321 × 100 (= 289589985199,61602321) parece igual; en exacto es MAYOR: avisa.
    const umbral = { valor: D("2.3456789012345678"), marca: COMISION_FILA.marca };
    expect(avisaConUmbral("comision", { numerador: D("2895899851.9961602321"), denominador: D("123456789012") }, umbral.valor)).toBe(true);
    expect(avisaConUmbral("comision", { numerador: D("2895899851.9961602320"), denominador: D("123456789012") }, umbral.valor)).toBe(false);
  });
});

describe("tipos · ValorDividendo es una unión por moneda", () => {
  it("COP lleva cobra; USD no lo lleva", () => {
    const base = { fechaEx: "2026-12-15", dias: 8, fechaPago: "2026-12-23", valorPorAccion: "1", total: "1", acciones: "1", antesDeLaEx: "LO_PIERDE_SI_VENDE_ANTES" } as const;
    const cop: ValorDividendo = { ...base, moneda: "COP", cobra: "CUMPLE" };
    const usd: ValorDividendo = { ...base, moneda: "USD" };
    // @ts-expect-error COP sin cobra
    const copSinCobra: ValorDividendo = { ...base, moneda: "COP" };
    // @ts-expect-error USD con cobra
    const usdConCobra: ValorDividendo = { ...base, moneda: "USD", cobra: "CUMPLE" };
    // @ts-expect-error el código de antes de la ex es de dos valores
    const otroCodigo: ValorDividendo = { ...base, moneda: "USD", antesDeLaEx: "NO_LO_RECIBE" };
    expect([cop, usd, copSinCobra, usdConCobra, otroCodigo]).toHaveLength(5);
  });
});

describe("tipos · ALTO 4 · motivo de SIN_DATO por clave", () => {
  it("cada clave admite solo sus motivos", () => {
    // @ts-expect-error la comisión no tiene motivo de puntas
    expect(() => senalSinDato("comision", "PUNTAS_NO_ESCRITAS", null)).toThrow(TypeError);
    // @ts-expect-error la tendencia no tiene motivo de tarifa
    expect(() => senalSinDato("tendencia", "TARIFA")).toThrow(TypeError);
    // @ts-expect-error «UMBRALES» ya no existe: sin fila no hay SIN_DATO, hay informativa
    expect(() => senalSinDato("comision", "UMBRALES", null)).toThrow(TypeError);
    // @ts-expect-error la 3 no tiene motivo de historia
    expect(() => senalSinDato("no-perder", "HISTORIA_INSUFICIENTE")).toThrow(TypeError);
    expectTypeOf<MotivoSinDatoDe<"comision">>().toEqualTypeOf<"TARIFA" | "SIN_UMBRALES">();
    expectTypeOf<MotivoSinDatoDe<"tendencia">>().toEqualTypeOf<"HISTORIA_INSUFICIENTE">();
    expectTypeOf<MotivoSinDatoDe<"no-perder">>().toEqualTypeOf<"TARIFA" | "TARIFA_INVIABLE" | "AJUSTE_NO_CIERRA" | "COSTO" | "CANTIDAD_SOBRE_LO_TENIDO">();
    expectTypeOf<MotivoSinDatoDe<"ganancia-real">>().toEqualTypeOf<"TARIFA" | "COSTO" | "CANTIDAD_SOBRE_LO_TENIDO">();
    expectTypeOf<MotivoSinDatoDe<"dividendo">>().toEqualTypeOf<"SIN_DECRETO" | "PROXIMA_EX_SIN_EFECTIVO" | "SIN_UMBRALES">();
    expectTypeOf<MotivoSinDatoDe<"puntas">>().toEqualTypeOf<"PUNTAS_NO_ESCRITAS" | MotivoPunta | "SIN_UMBRALES" | "LIMITES_DE_BANDA">();
    expect(MOTIVOS_SIN_DATO.puntas).toContain("PUNTAS_NO_ESCRITAS");
  });
  it("el mapa tiene una entrada por clave y nunca vacía salvo las que no pueden quedar sin dato", () => {
    expect(Object.keys(MOTIVOS_SIN_DATO).sort()).toEqual([...CLAVES_SENAL].sort());
  });
});

describe("tipos · ALTO 5 · la suma de las 8 señales", () => {
  it("son 8 claves, en el orden del tablero", () => {
    expect(CLAVES_SENAL).toEqual(["dividendo", "comision", "no-perder", "ganancia-real", "historia", "tendencia", "puntas", "escenarios"]);
    expectTypeOf<Senal["clave"]>().toEqualTypeOf<ClaveSenal>();
  });
  it("un switch por clave es exhaustivo: si falta una, no compila", () => {
    const nombre = (s: Senal): string => {
      switch (s.clave) {
        case "dividendo":
          return "1";
        case "comision":
          return "2";
        case "no-perder":
          return "3";
        case "ganancia-real":
          return "4";
        case "historia":
          return "5";
        case "tendencia":
          return "6";
        case "puntas":
          return "7";
        case "escenarios":
          return "8";
        default: {
          const sinCubrir: never = s;
          return sinCubrir;
        }
      }
    };
    const incompleto = (s: Senal): string => {
      switch (s.clave) {
        case "dividendo":
        case "comision":
        case "no-perder":
        case "ganancia-real":
        case "historia":
        case "tendencia":
        case "puntas":
          return "x";
        default: {
          // @ts-expect-error falta «escenarios»: aquí la señal ya no es never
          const sinCubrir: never = s;
          return sinCubrir;
        }
      }
    };
    expect(nombre(senalSinDato("tendencia", "HISTORIA_INSUFICIENTE"))).toBe("6");
    expect(incompleto).toBeTypeOf("function");
  });
  it("el estrechamiento por clave da el valor de esa señal", () => {
    const f = (s: Senal): string | null => (s.clave === "tendencia" && s.estado === "INFORMATIVA" ? s.valor.media50 : null);
    expect(f(senalSinDato("tendencia", "HISTORIA_INSUFICIENTE"))).toBeNull();
  });
});

describe("tipos · MEDIO 10 · los motivos de punta son de las señales, con paridad contra pantalla/punta.ts", () => {
  it("MotivoPuntaSenal y MotivoPunta son el mismo tipo", () => {
    expectTypeOf<MotivoPuntaSenal>().toEqualTypeOf<MotivoPunta>();
  });
  it("la lista cerrada es exactamente la que produce leerPunta", () => {
    const producidos = new Set<string>();
    for (const [c, v, h] of [["1000", "", ""], ["abc", "1000", ""], ["1100", "1000", ""], ["1000", "1010", "25:99"]] as const) {
      const lectura = leerPunta(c, v, h);
      if (lectura?.estado === "IGNORADA") producidos.add(lectura.motivo);
    }
    expect([...producidos].sort()).toEqual([...MOTIVOS_PUNTA].sort());
  });
});

describe("tipos · umbrales de entrada", () => {
  it("la forma estructural: seis campos number, su id y su version", () => {
    expectTypeOf<UmbralesSenales>().toEqualTypeOf<{
      readonly id: string;
      readonly version: number;
      readonly dividendoDiasAviso: number;
      readonly comisionPctAviso: number;
      readonly historiaDistanciaPctAviso: number;
      readonly puntasDiferenciaPctAviso: number;
      readonly puntasBandaPct: number;
      readonly puntasBandaToleranciaPct: number;
    }>();
  });
});
