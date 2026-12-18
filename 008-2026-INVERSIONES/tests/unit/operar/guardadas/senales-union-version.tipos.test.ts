// E3b (a) A0 · ALTO-2 del type-design: las señales del dueño son una UNIÓN por versión (`SenalesDueno` discriminada por `version`), no una lista ancha. Prueba de TIPOS: corre en tsc.
// ROJO con tsc mientras `SenalesDueno` sea la lista ancha: cada `@ts-expect-error` sobra (TS2578) y los controles positivos de la v3 no compilan. Datos inventados.
//   v1 (filas v5): INFORMATIVA o SIN_DATO, umbral null. v2 (filas v6): las 6 claves, con umbral en 1, 2 y 7, y la 7 sin banda. v3 (filas v7): las 8 claves (la 8, `escenarios`, al final), con `historia` y la 7 con su estado de banda.
import { describe, expect, it } from "vitest";
import type { Exacto, LineaSenalDuenoV5, SenalesDueno, VersionesDueno } from "@/operar/guardadas/dto-dueno";
import type { VersionForma } from "@/operar/guardadas/formas-valor";
import { SENALES_DE_VEREDICTO, type VersionSenalesDeVeredicto } from "@/operar/guardadas/versiones-con-senales";
import { ORDEN_SENALES_POR_VERSION, ORDEN_SENALES_V1, ORDEN_SENALES_V3, type ClaveOrdenSenalV1, type ClaveOrdenSenalV3, type VersionOrdenSenales } from "@/operar/senales/orden-senales";
import { CLAVES_SENAL, type ClaveSenal, type MotivoSinDatoDe, type PlazoEscenarioMeses } from "@/operar/senales/tipos";
import { MINIMO_CIERRES_ESCENARIOS } from "@/operar/senales/minimo-cierres";

/** Quita la marca de tipo (la que solo ponen los `copiar*`) para poder escribir un literal y que el compilador revise lo demás. */
type SinMarca<T> = T extends unknown ? { -readonly [K in keyof T as K extends symbol ? never : K]: T[K] } : never;
type Comprobar<T extends true> = T;
type DeVersion<V extends string> = Extract<SenalesDueno, { readonly version: V }>;
type LineaDe<V extends string> = DeVersion<V>["lista"][number];

const HISTORIA = { usados: 3, noVerificados: 1 };
const DIVIDENDO = { fechaEx: "2027-06-17", dias: 5, fechaPago: "2027-06-24", valorPorAccion: "50", total: "500", acciones: "10", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES", moneda: "COP", cobra: "POR_VERIFICAR" } as const;
const UMBRAL_DIAS = { valor: "7", unidad: "dias" } as const;
const UMBRAL_PCT = { valor: "10", unidad: "%" } as const;
const VALOR_HISTORIA = {
  cierresEnVentana: 231, maximo52: { precio: "2507", dia: "2026-10-01" }, minimo52: { precio: "1800", dia: "2026-03-02" }, media50: "2300", media200: "2200",
  distanciaMaximoPct: "2.5", distanciaMinimoPct: "30", distanciaMedia50Pct: "4", distanciaMedia200Pct: "8.6",
  extremoCercano: "MAXIMO", distanciaCercanaPct: "2.5", fueraDelRango: false,
} as const;
const VALOR_PUNTAS_V2 = { compra: "2200", venta: "2210", diferencia: "10", medio: "2205", diferenciaPct: "0.4535", hora: "10:15" } as const;

describe("SenalesDueno es una unión por `version`", () => {
  it("v1: una línea AVISO no compila (una v5 guardada nunca trae umbral ni aviso)", () => {
    // @ts-expect-error · la v1 solo admite INFORMATIVA o SIN_DATO
    const v1: SinMarca<SenalesDueno> = { version: "senales-v1", historia: HISTORIA, lista: [{ clave: "dividendo", estado: "AVISO", valor: DIVIDENDO, umbral: UMBRAL_DIAS, motivoSinDato: null }] };
    expect(v1.version).toBe("senales-v1");
  });

  it("v2: una línea de `historia` no compila (la señal 5 solo existe desde la v3)", () => {
    // @ts-expect-error · `historia` no es una clave de la v2
    const v2: SinMarca<SenalesDueno> = { version: "senales-v2", historia: HISTORIA, lista: [{ clave: "historia", estado: "AVISO", valor: VALOR_HISTORIA, umbral: UMBRAL_PCT, motivoSinDato: null }] };
    expect(v2.version).toBe("senales-v2");
  });

  it("v2: el motivo LIMITES_DE_BANDA de las puntas no compila (solo existe en la lista v3)", () => {
    // @ts-expect-error · LIMITES_DE_BANDA es solo de la v3
    const v2: SinMarca<SenalesDueno> = { version: "senales-v2", historia: HISTORIA, lista: [{ clave: "puntas", estado: "SIN_DATO", valor: null, umbral: UMBRAL_PCT, motivoSinDato: "LIMITES_DE_BANDA" }] };
    expect(v2.version).toBe("senales-v2");
  });

  it("v2: las puntas con el estado de la banda (forma de la v3) no compilan", () => {
    // @ts-expect-error · la v2 guarda las puntas sin `banda`
    const v2: SinMarca<SenalesDueno> = { version: "senales-v2", historia: HISTORIA, lista: [{ clave: "puntas", estado: "AVISO", valor: { ...VALOR_PUNTAS_V2, banda: "REVISADA" }, umbral: UMBRAL_PCT, motivoSinDato: null }] };
    expect(v2.version).toBe("senales-v2");
  });

  it("v3: las puntas sin el estado de la banda (forma de la v2) no compilan", () => {
    // @ts-expect-error · la v3 exige `banda` en el valor de las puntas
    const v3: SinMarca<SenalesDueno> = { version: "senales-v3", historia: HISTORIA, lista: [{ clave: "puntas", estado: "AVISO", valor: VALOR_PUNTAS_V2, umbral: UMBRAL_PCT, motivoSinDato: null }] };
    expect(v3.version).toBe("senales-v3");
  });

  it("v3: una versión que no existe no compila", () => {
    // @ts-expect-error · «senales-v4» no es una versión
    const v4: SinMarca<SenalesDueno> = { version: "senales-v4", historia: HISTORIA, lista: [] };
    expect(v4.version).toBe("senales-v4");
  });

  it("CONTROLES POSITIVOS: lo válido de cada versión SÍ compila (los de arriba fallan por lo que dicen, no por otra cosa)", () => {
    const v1: SinMarca<SenalesDueno> = { version: "senales-v1", historia: HISTORIA, lista: [{ clave: "dividendo", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_DECRETO" }] };
    const v2: SinMarca<SenalesDueno> = {
      version: "senales-v2", historia: HISTORIA,
      lista: [
        { clave: "dividendo", estado: "AVISO", valor: DIVIDENDO, umbral: UMBRAL_DIAS, motivoSinDato: null },
        { clave: "puntas", estado: "AVISO", valor: VALOR_PUNTAS_V2, umbral: UMBRAL_PCT, motivoSinDato: null },
        { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: UMBRAL_PCT, motivoSinDato: "COMPRA_MAYOR_QUE_VENTA" },
      ],
    };
    const v3: SinMarca<SenalesDueno> = {
      version: "senales-v3", historia: HISTORIA,
      lista: [
        { clave: "historia", estado: "AVISO", valor: VALOR_HISTORIA, umbral: UMBRAL_PCT, motivoSinDato: null },
        { clave: "puntas", estado: "SIN_AVISO", valor: { ...VALOR_PUNTAS_V2, banda: "SIN_PRECIO_TRII" }, umbral: UMBRAL_PCT, motivoSinDato: null },
        { clave: "puntas", estado: "SIN_DATO", valor: null, umbral: UMBRAL_PCT, motivoSinDato: "LIMITES_DE_BANDA" },
        { clave: "historia", estado: "SIN_DATO", valor: null, umbral: null, motivoSinDato: "SIN_UMBRALES" },
      ],
    };
    expect([v1.version, v2.version, v3.version]).toEqual(["senales-v1", "senales-v2", "senales-v3"]);
  });
});

describe("la forma de cada rama de la unión (a nivel de tipos)", () => {
  it("las líneas de la v1 son las de la v5; las de la v2 y la v3 no son las mismas", () => {
    type _V1 = Comprobar<Exacto<LineaDe<"senales-v1">, LineaSenalDuenoV5>>;
    type _Estados = Comprobar<Exacto<LineaDe<"senales-v1">["estado"], "INFORMATIVA" | "SIN_DATO">>;
    type _V1ConV2 = Comprobar<Exacto<Exacto<LineaDe<"senales-v1">, LineaDe<"senales-v2">>, false>>;
    type _V2ConV3 = Comprobar<Exacto<Exacto<LineaDe<"senales-v2">, LineaDe<"senales-v3">>, false>>;
    expect(true).toBe(true);
  });

  it("`historia` es clave de la v3 y no de la v1 ni de la v2", () => {
    type _SoloV3 = Comprobar<Exacto<Extract<LineaDe<"senales-v3">["clave"], "historia">, "historia">>;
    type _NoV2 = Comprobar<Exacto<Extract<LineaDe<"senales-v2">["clave"], "historia">, never>>;
    type _NoV1 = Comprobar<Exacto<Extract<LineaDe<"senales-v1">["clave"], "historia">, never>>;
    expect(true).toBe(true);
  });

  it("LIMITES_DE_BANDA es motivo de la v3 y no de la v1 ni de la v2", () => {
    type Motivo<V extends string> = Extract<LineaDe<V>, { readonly clave: "puntas" }>["motivoSinDato"];
    type _V3 = Comprobar<Exacto<Extract<Motivo<"senales-v3">, "LIMITES_DE_BANDA">, "LIMITES_DE_BANDA">>;
    type _V2 = Comprobar<Exacto<Extract<Motivo<"senales-v2">, "LIMITES_DE_BANDA">, never>>;
    type _V1 = Comprobar<Exacto<Extract<Motivo<"senales-v1">, "LIMITES_DE_BANDA">, never>>;
    expect(true).toBe(true);
  });

  it("`VersionesDueno.senales` es la unión de las tres versiones, no solo la vigente; y el mapa de versiones es `as const`", () => {
    type _Versiones = Comprobar<Exacto<VersionesDueno["senales"], "senales-v1" | "senales-v2" | "senales-v3">>;
    type _V7 = Comprobar<Exacto<(typeof SENALES_DE_VEREDICTO)["veredicto-v7"], "senales-v3">>;
    type _V6 = Comprobar<Exacto<(typeof SENALES_DE_VEREDICTO)["veredicto-v6"], "senales-v2">>;
    type _V5 = Comprobar<Exacto<(typeof SENALES_DE_VEREDICTO)["veredicto-v5"], "senales-v1">>;
    expect(Object.keys(SENALES_DE_VEREDICTO)).toEqual(["veredicto-v5", "veredicto-v6", "veredicto-v7"]);
  });
});

// M2 del type-design (barato): las CINCO uniones de versión de las señales están escritas por separado; si una versión nueva («senales-v4») se añade a una sola tabla, el compilador debe fallar aquí.
// Se atan con igualdad EXACTA (`Exacto`, dto-dueno.ts) a una referencia única, la de las versiones del veredicto. Corre en tsc: el `tsconfig` incluye `tests/`.
describe("las uniones de versión de las señales dicen lo mismo (una versión nueva en una sola tabla rompe tsc)", () => {
  type Referencia = VersionSenalesDeVeredicto;

  it("`VersionForma`, `VersionOrdenSenales`, `SenalesDueno[\"version\"]` y `VersionesDueno[\"senales\"]` son EXACTAMENTE las versiones de `SENALES_DE_VEREDICTO`", () => {
    type _Referencia = Comprobar<Exacto<Referencia, "senales-v1" | "senales-v2" | "senales-v3">>;
    type _Forma = Comprobar<Exacto<VersionForma, Referencia>>;
    type _Orden = Comprobar<Exacto<VersionOrdenSenales, Referencia>>;
    type _Senales = Comprobar<Exacto<SenalesDueno["version"], Referencia>>;
    type _Versiones = Comprobar<Exacto<VersionesDueno["senales"], Referencia>>;
    expect(true).toBe(true);
  });

  it("CONTROLES NEGATIVOS: una «senales-v4» añadida a UNA sola unión deja de ser exacta (cada `@ts-expect-error` sobra si la comparación se vuelve ciega)", () => {
    type ConV4<T> = T | "senales-v4";
    // @ts-expect-error · `VersionForma` con una v4 de más ya no es la referencia
    type _Forma = Comprobar<Exacto<ConV4<VersionForma>, Referencia>>;
    // @ts-expect-error · `VersionOrdenSenales` con una v4 de más ya no es la referencia
    type _Orden = Comprobar<Exacto<ConV4<VersionOrdenSenales>, Referencia>>;
    // @ts-expect-error · `SenalesDueno["version"]` con una v4 de más ya no es la referencia
    type _Senales = Comprobar<Exacto<ConV4<SenalesDueno["version"]>, Referencia>>;
    // @ts-expect-error · `VersionesDueno["senales"]` con una v4 de más ya no es la referencia
    type _Versiones = Comprobar<Exacto<ConV4<VersionesDueno["senales"]>, Referencia>>;
    // @ts-expect-error · la referencia (el mapa del veredicto) con una v4 de más ya no es `VersionForma`
    type _Mapa = Comprobar<Exacto<ConV4<Referencia>, VersionForma>>;
    // y una versión de MENOS tampoco es exacta
    // @ts-expect-error · sin la v1 ya no es la referencia
    type _SinV1 = Comprobar<Exacto<Exclude<VersionForma, "senales-v1">, Referencia>>;
    expect(true).toBe(true);
  });

  it("en ejecución las tablas con clave por versión tienen las mismas versiones que el mapa del veredicto", () => {
    expect(Object.keys(ORDEN_SENALES_POR_VERSION).sort()).toEqual(Object.values(SENALES_DE_VEREDICTO).sort());
  });
});

// B4 · la señal 8 «escenarios» queda atada: sus claves, sus motivos y sus plazos son EXACTAMENTE los de las demás tablas. Quitarla o añadirla en una sola unión rompe tsc.
describe("la señal 8 (escenarios) está atada en todas las uniones (a nivel de tipos)", () => {
  it("`ClaveSenal`, la clave de la lista v3 y la del orden v3 son EXACTAMENTE las mismas 8; v1 y v2 no traen ni `historia` ni `escenarios`", () => {
    type _Orden = Comprobar<Exacto<ClaveOrdenSenalV3, ClaveSenal>>;
    type _Linea = Comprobar<Exacto<LineaDe<"senales-v3">["clave"], ClaveSenal>>;
    type _OchoEnV3 = Comprobar<Exacto<Extract<LineaDe<"senales-v3">["clave"], "escenarios">, "escenarios">>;
    type _V2 = Comprobar<Exacto<LineaDe<"senales-v2">["clave"], Exclude<ClaveSenal, "historia" | "escenarios">>>;
    type _V1 = Comprobar<Exacto<LineaDe<"senales-v1">["clave"], ClaveOrdenSenalV1>>;
    type _V1sin8 = Comprobar<Exacto<Extract<LineaDe<"senales-v1">["clave"] | LineaDe<"senales-v2">["clave"], "escenarios">, never>>;
    expect([...ORDEN_SENALES_V3]).toEqual([...CLAVES_SENAL]);
    expect(ORDEN_SENALES_V3.at(-1)).toBe("escenarios");
    expect([...ORDEN_SENALES_V1]).not.toContain("escenarios");
  });

  it("los motivos de la 8: OCUPADO y NO_CALCULADA son de la v3 y no de la v1 ni de la v2 (la 8 no existe en ellas); la 8 trae solo los suyos", () => {
    type MotivoDe<V extends string> = Extract<LineaDe<V>, { readonly clave: "escenarios" }>["motivoSinDato"];
    type _V3 = Comprobar<Exacto<MotivoDe<"senales-v3">, MotivoSinDatoDe<"escenarios"> | null>>;
    type _Cinco = Comprobar<Exacto<MotivoSinDatoDe<"escenarios">, "HISTORIA_INSUFICIENTE" | "SIN_CIERRES" | "OCUPADO" | "TARIFA" | "NO_CALCULADA">>;
    type _V2 = Comprobar<Exacto<MotivoDe<"senales-v2">, never>>;
    type _V1 = Comprobar<Exacto<MotivoDe<"senales-v1">, never>>;
    expect(true).toBe(true);
  });

  it("la forma D3 del valor: 4 plazos con `probabilidadPct` y `p5` (texto); no hay `p50` ni `p95`", () => {
    type Valor = Extract<LineaDe<"senales-v3">, { readonly clave: "escenarios"; readonly estado: "INFORMATIVA" }>["valor"];
    type Plazo = Valor["plazos"][number];
    type Ok = Extract<Plazo, { readonly estado: "OK" }>;
    type _CamposOk = Comprobar<Exacto<keyof Ok, "meses" | "estado" | "probabilidadPct" | "p5">>;
    type _TextoOk = Comprobar<Exacto<Ok["probabilidadPct"] | Ok["p5"], string>>;
    type _SinP50 = Comprobar<Exacto<Extract<keyof Plazo, "p50" | "p95">, never>>;
    type _Meses = Comprobar<Exacto<Plazo["meses"], PlazoEscenarioMeses>>;
    type _Lado = Comprobar<Exacto<Valor["lado"], "COMPRA" | "VENTA">>;
    // @ts-expect-error · un plazo con `p50` de más ya no es la forma D3
    const conP50: Ok = { meses: 3, estado: "OK", probabilidadPct: "60.00", p5: "-100.00", p50: "1.00" };
    expect(conP50.meses).toBe(3);
  });

  it("los plazos de la hoja de mínimos son EXACTAMENTE los meses del plazo (quitar o añadir un plazo en una sola tabla rompe tsc)", () => {
    type _Claves = Comprobar<Exacto<keyof typeof MINIMO_CIERRES_ESCENARIOS, PlazoEscenarioMeses>>;
    // @ts-expect-error · un plazo de 24 meses de más ya no es PlazoEscenarioMeses
    type _De24 = Comprobar<Exacto<keyof typeof MINIMO_CIERRES_ESCENARIOS | 24, PlazoEscenarioMeses>>;
    // @ts-expect-error · sin el plazo de 12 meses ya no es PlazoEscenarioMeses
    type _Sin12 = Comprobar<Exacto<Exclude<keyof typeof MINIMO_CIERRES_ESCENARIOS, 12>, PlazoEscenarioMeses>>;
    expect(Object.keys(MINIMO_CIERRES_ESCENARIOS).map(Number)).toEqual([1, 3, 6, 12]);
  });

  it("CONTROLES NEGATIVOS: añadir o quitar una clave en UNA sola unión deja de ser exacto", () => {
    // @ts-expect-error · el orden v3 con una clave inventada de más ya no es `ClaveSenal`
    type _Mas = Comprobar<Exacto<ClaveOrdenSenalV3 | "otra", ClaveSenal>>;
    // @ts-expect-error · el orden v3 sin `escenarios` ya no es `ClaveSenal`
    type _Menos = Comprobar<Exacto<Exclude<ClaveOrdenSenalV3, "escenarios">, ClaveSenal>>;
    // @ts-expect-error · la lista v2 con `escenarios` de más ya no es la de la v2
    type _V2Mas = Comprobar<Exacto<LineaDe<"senales-v2">["clave"] | "escenarios", Exclude<ClaveSenal, "historia" | "escenarios">>>;
    expect(true).toBe(true);
  });
});
