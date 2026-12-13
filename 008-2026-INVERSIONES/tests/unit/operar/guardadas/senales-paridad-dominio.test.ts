// E3' T5a · ronda 2a · PARIDAD dominio ↔ DTO: toda `Senal` válida que emiten los constructores REALES del dominio (src/operar/senales/**) da una línea válida del DTO,
// en la copia (`copiarSenalesDueno`) y en la vuelta por la lectura de la fila (`leerFilaGuardada`). Es el candado entre T2/T5 (el DTO) y T3 (el dominio) que faltaba (ALTO-1 del type-design).
// Decisión de Fábrica (11:27:35, opción (a)): las señales 1, 2 y 7 «muestran siempre su umbral»: AVISO, SIN_AVISO y SIN_DATO con fila traen su umbral; SIN_UMBRALES (sin fila) lo trae null.
// Invariante: `versiones.umbrales` no nulo <=> las tres líneas con umbral lo traen; nulo <=> las tres son SIN_UMBRALES.
// Los umbrales y las tarifas ficticias vienen de los apoyos de las pruebas de señales (solo lectura). Datos inventados.
import { describe, expect, it } from "vitest";
import { proximos, proximosEnUsd, type DecretoVigente } from "@/datos-oficiales/decretos/proximos";
import { copiarSenalesDueno, ORDEN_SENALES_DUENO } from "@/operar/guardadas/dto-dueno";
import { tieneUmbral } from "@/operar/guardadas/formas-valor";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { leerPunta } from "@/operar/pantalla/punta";
import { senalComision } from "@/operar/senales/comision";
import { senalDividendo, type EntradaDividendoSenal } from "@/operar/senales/dividendo";
import { senalGananciaReal } from "@/operar/senales/ganancia-real";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { senalPuntas } from "@/operar/senales/puntas";
import { senalTendencia } from "@/operar/senales/tendencia";
import { CLAVES_SENAL, MOTIVOS_SIN_DATO, type ClaveConUmbral, type Senal } from "@/operar/senales/tipos";
import type { CalendarioBvc } from "@/precios/negociacion";
import { D, dosLados } from "../senales/apoyo/tarifas.ficticio";
import { FILA_FICTICIA } from "../senales/apoyo/umbrales.ficticio";
import { filaV6, UMBRALES_FICTICIOS } from "./apoyo/fila-v6.ficticio";

const dia = (iso: string): Date => new Date(`${iso}T00:00:00Z`);
const HOY = dia("2026-12-07");
const CAL: CalendarioBvc = { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026, 2027]) };
const enDias = (n: number): string => new Date(HOY.getTime() + n * 86_400_000).toISOString().slice(0, 10);
const decreto = (c: Partial<DecretoVigente> = {}): DecretoVigente => ({
  id: "dec-1", instrumentoId: "ins-a", nemotecnico: "FICTA", tipo: "ORDINARIO", cuota: 1, moneda: "COP", valorPorAccion: D("2.613719"),
  fechaAnuncio: dia("2026-11-17"), fechaEx: dia("2026-12-15"), fechaPago: dia("2026-12-23"), referenciaOficial: "sfc:FICT-1", version: 1, vigente: true, anulada: false, ...c,
});
const enUsd = (c: Partial<DecretoVigente> = {}): DecretoVigente => decreto({ id: "usd-1", moneda: "USD", valorPorAccion: D("0.25"), ...c });
const exEn = (n: number) => decreto({ fechaEx: dia(enDias(n)), fechaPago: dia(enDias(n + 8)) });
const escision = decreto({ id: "esc", tipo: "FRACCION_ESCISION", valorPorAccion: D("0.37") });

const dividendo = (decretos: DecretoVigente[], c: Partial<EntradaDividendoSenal> = {}) =>
  senalDividendo({ proximos: proximos(decretos, new Map(), HOY), proximosUsd: proximosEnUsd(decretos, new Map(), HOY), especie: "FICTA", lado: "COMPRA", cantidad: 100n, hoy: HOY, tenenciaActual: 500n, calendario: CAL, umbrales: FILA_FICTICIA, ...c });
const comision = (c: { umbrales?: null; tarifas?: object; cantidad?: bigint } = {}) =>
  senalComision({ lado: "COMPRA", cantidad: c.cantidad ?? 98n, precio: D("15100"), tarifas: (c.tarifas ?? dosLados()) as never, umbrales: c.umbrales === null ? null : FILA_FICTICIA } as never);
const puntas = (punta: ReturnType<typeof leerPunta> | undefined, umbrales: typeof FILA_FICTICIA | null = FILA_FICTICIA) => senalPuntas({ punta, cantidad: 100n, umbrales } as never);
const orden = { lado: "COMPRA", cantidad: 100n, precio: D("15100"), tarifas: dosLados() } as const;
const SENALES_BASE: Record<string, Senal> = {
  dividendo: dividendo([exEn(8)]),
  comision: comision(),
  "no-perder": senalNoPerder(orden as never),
  "ganancia-real": senalGananciaReal(orden as never),
  tendencia: senalTendencia({ cierres: [] }),
  puntas: puntas(leerPunta("15120", "15520", "10:35")),
};
/** Las tres señales con umbral cuando NO hay fila de umbrales (todas SIN_UMBRALES). */
const SENALES_BASE_SIN_FILA: Record<string, Senal> = {
  ...SENALES_BASE,
  dividendo: dividendo([decreto()], { umbrales: null }),
  comision: comision({ umbrales: null }),
  puntas: puntas(null, null),
};
const ORDEN = ["dividendo", "comision", "no-perder", "ganancia-real", "tendencia", "puntas"] as const;

/** Un solo `versiones.umbrales` para toda la fila: la señal sin fila (SIN_UMBRALES) va con las otras dos sin fila; las demás, con fila. */
const sinFila = (s: Senal): boolean => s.motivoSinDato === "SIN_UMBRALES";
/** Las seis señales: las de base (con o sin fila, como la que se prueba) y, en el lugar de su clave, la que se prueba. */
const listaCon = (s: Senal): Senal[] => ORDEN.map((c) => (c === s.clave ? s : (sinFila(s) ? SENALES_BASE_SIN_FILA : SENALES_BASE)[c]!));
const origen = (lista: readonly Senal[]) => ({ lista, historia: { usados: 3, noVerificados: 1 } }) as never;

const CASOS: ReadonlyArray<readonly [string, Senal]> = [
  ["dividendo AVISO (ex en 8 días)", dividendo([exEn(8)])],
  ["dividendo SIN_AVISO (ex en 40 días)", dividendo([exEn(40)])],
  ["dividendo en USD con aviso", dividendo([enUsd({ fechaEx: dia(enDias(5)), fechaPago: dia(enDias(12)) })])],
  ["dividendo SIN_DATO SIN_DECRETO, CON fila", dividendo([])],
  ["dividendo SIN_DATO PROXIMA_EX_SIN_EFECTIVO, CON fila", dividendo([escision])],
  ["dividendo SIN_DATO SIN_UMBRALES (sin fila)", dividendo([decreto()], { umbrales: null })],
  ["comisión AVISO (98 acciones)", comision({ cantidad: 98n })],
  ["comisión SIN_AVISO (99 acciones)", comision({ cantidad: 99n })],
  ["comisión SIN_DATO TARIFA, CON fila", comision({ tarifas: {} })],
  ["comisión SIN_DATO SIN_UMBRALES (sin fila)", comision({ umbrales: null })],
  ["puntas AVISO (2,6 %)", puntas(leerPunta("15120", "15520", "10:35"))],
  ["puntas SIN_AVISO (0 %)", puntas(leerPunta("1000", "1000", "10:35"))],
  ["puntas sin hora", puntas(leerPunta("15120", "15520", ""))],
  ["puntas SIN_DATO PUNTAS_NO_ESCRITAS, CON fila", puntas(null)],
  ["puntas SIN_DATO FALTA_UNA, CON fila", puntas(leerPunta("1000", "", ""))],
  ["puntas SIN_DATO SIN_UMBRALES (sin fila)", puntas(null, null)],
  ["no-perder INFORMATIVA", senalNoPerder(orden as never)],
  ["ganancia-real INFORMATIVA (compra: no aplica)", senalGananciaReal(orden as never)],
  ["tendencia SIN_DATO HISTORIA_INSUFICIENTE", senalTendencia({ cierres: [] })],
];

describe("paridad · toda señal válida del dominio da una línea válida del DTO", () => {
  it.each(CASOS)("%s: se copia, conserva estado, motivo y valor, y la fila v6 con esa línea se lee", (_nombre, senal) => {
    const copia = copiarSenalesDueno(origen(listaCon(senal)));
    const linea = copia.lista[ORDEN.indexOf(senal.clave as (typeof ORDEN)[number])]!;
    expect(linea).toMatchObject({ clave: senal.clave, estado: senal.estado, motivoSinDato: senal.motivoSinDato });
    expect(linea.valor).toEqual(senal.valor);
    // El umbral viaja siempre que el dominio lo trae (AVISO, SIN_AVISO y SIN_DATO con fila); sin fila (SIN_UMBRALES) y en las señales sin umbral, null.
    expect(linea.umbral).toEqual(senal.umbral === null ? null : { valor: senal.umbral.valor, unidad: senal.umbral.unidad });
    const leida = leerFilaGuardada(filaV6({ lista: copia.lista, umbrales: sinFila(senal) ? null : { ...UMBRALES_FICTICIOS } }));
    expect(leida.senales.tipo).toBe("CON_SENALES");
    if (leida.senales.tipo === "CON_SENALES") expect(leida.senales.lista[ORDEN.indexOf(senal.clave as (typeof ORDEN)[number])]).toMatchObject({ estado: senal.estado, motivoSinDato: senal.motivoSinDato });
  });

  it("sin fila de umbrales en las tres: todas SIN_UMBRALES, la fila va con `umbrales` null y se lee", () => {
    const sin = [dividendo([decreto()], { umbrales: null }), comision({ umbrales: null }), SENALES_BASE["no-perder"]!, SENALES_BASE["ganancia-real"]!, SENALES_BASE.tendencia!, puntas(null, null)];
    const copia = copiarSenalesDueno(origen(sin));
    expect(copia.lista.map((l) => l.umbral)).toEqual([null, null, null, null, null, null]);
    expect(leerFilaGuardada(filaV6({ lista: copia.lista, umbrales: null })).senales.tipo).toBe("CON_SENALES");
  });

  it("el SIN_DATO con fila lleva el umbral de la fila en la línea (la spec: «siempre su umbral, lo pasen o no»)", () => {
    const s = dividendo([]);
    expect(s.umbral).not.toBeNull();
    const copia = copiarSenalesDueno(origen(listaCon(s)));
    expect(copia.lista[0]).toMatchObject({ estado: "SIN_DATO", umbral: { valor: "15", unidad: "dias" }, motivoSinDato: "SIN_DECRETO" });
  });

  it("el invariante «umbral null <=> SIN_UMBRALES» en la copia: SIN_UMBRALES con umbral y SIN_DATO con fila SIN umbral se rechazan, en las tres claves", () => {
    for (const [clave, conFila] of [["dividendo", dividendo([])], ["comision", comision({ tarifas: {} })], ["puntas", puntas(null)]] as const) {
      expect(() => copiarSenalesDueno(origen(listaCon(conFila))), clave).not.toThrow();
      expect(() => copiarSenalesDueno(origen(listaCon({ ...conFila, motivoSinDato: "SIN_UMBRALES" } as Senal))), `${clave}: SIN_UMBRALES con umbral`).toThrow(RangeError);
      expect(() => copiarSenalesDueno(origen(listaCon({ ...conFila, umbral: null } as unknown as Senal))), `${clave}: SIN_DATO con fila sin umbral`).toThrow(RangeError);
    }
  });

  it("el mismo invariante al LEER la fila, y `versiones.umbrales` sale de él: no nulo <=> las tres traen umbral; nulo <=> las tres son SIN_UMBRALES", () => {
    const conFila = copiarSenalesDueno(origen(listaCon(dividendo([])))).lista;
    const sinLaFila = copiarSenalesDueno(origen(listaCon(dividendo([decreto()], { umbrales: null })))).lista;
    const lectura = (lista: readonly unknown[], umbrales: unknown) => {
      try {
        leerFilaGuardada(filaV6({ lista, umbrales }));
        return "NO_LANZA";
      } catch (e) {
        return (e as { campo?: string }).campo ?? String(e);
      }
    };
    expect(lectura(conFila, { ...UMBRALES_FICTICIOS })).toBe("NO_LANZA");
    expect(lectura(sinLaFila, null)).toBe("NO_LANZA");
    // referencia nula con una línea que trae umbral; referencia citada con las tres SIN_UMBRALES (la fila no se usó: no se puede citar)
    expect(lectura(conFila, null)).toBe("versiones.umbrales");
    expect(lectura(sinLaFila, { ...UMBRALES_FICTICIOS })).toBe("versiones.umbrales");
    // una mezcla (dividendo con fila y comisión sin ella) no la emite el dominio y se rechaza en cualquiera de las dos referencias
    const mezcla = [conFila[0], sinLaFila[1], ...conFila.slice(2)];
    expect(lectura(mezcla, { ...UMBRALES_FICTICIOS })).toBe("versiones.umbrales");
    expect(lectura(mezcla, null)).toBe("versiones.umbrales");
  });

  it("la lectura rechaza el SIN_DATO v6 con motivo normal y umbral null, y el SIN_UMBRALES con umbral", () => {
    const base = copiarSenalesDueno(origen(listaCon(dividendo([])))).lista;
    const cambia = (i: number, cambios: object) => base.map((l, j) => (j === i ? { ...l, ...cambios } : l));
    for (const mala of [cambia(0, { umbral: null }), cambia(0, { motivoSinDato: "SIN_UMBRALES" })]) {
      expect(() => leerFilaGuardada(filaV6({ lista: mala, umbrales: { ...UMBRALES_FICTICIOS } }))).toThrow();
    }
  });

  it("un SIN_DATO con motivo de OTRA señal o con valor sigue rechazado, y una INFORMATIVA con umbral también", () => {
    expect(() => copiarSenalesDueno(origen(listaCon({ ...dividendo([]), motivoSinDato: "TARIFA_INVIABLE" } as unknown as Senal)))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origen(listaCon({ ...dividendo([]), valor: { x: 1 } } as unknown as Senal)))).toThrow(RangeError);
    expect(() => copiarSenalesDueno(origen(listaCon({ ...SENALES_BASE["no-perder"]!, umbral: { clave: "dividendo", valor: "1", unidad: "%" } } as unknown as Senal)))).toThrow(RangeError);
  });
});

describe("paridad · las claves con umbral del DTO son las de ClaveConUmbral que están en la lista", () => {
  // La spec trae 4 señales con umbral (dividendo, comisión, historia y puntas); la lista del DTO de E3' trae 6 y la historia no está en ella (llega en E3b).
  const CON_UMBRAL: readonly ClaveConUmbral[] = ["dividendo", "comision", "historia", "puntas"];
  it("toda clave de la lista es una señal del dominio y `tieneUmbral` coincide con ClaveConUmbral; ninguna queda fuera de las dos clases", () => {
    for (const clave of ORDEN_SENALES_DUENO) {
      expect(CLAVES_SENAL as readonly string[], clave).toContain(clave);
      expect(tieneUmbral(clave), clave).toBe((CON_UMBRAL as readonly string[]).includes(clave));
    }
    expect(ORDEN_SENALES_DUENO.filter(tieneUmbral)).toEqual(["dividendo", "comision", "puntas"]);
  });
});

describe("paridad · TODOS los motivos de SIN_DATO de cada clave con umbral (N3 del type-design)", () => {
  /** Cada motivo de cada clave con umbral, construido con el constructor REAL del dominio. Un motivo nuevo en `MOTIVOS_SIN_DATO` sin constructor aquí hace caer la prueba. */
  const construir = (clave: "dividendo" | "comision" | "puntas", motivo: string): Senal => {
    if (clave === "dividendo") {
      if (motivo === "SIN_DECRETO") return dividendo([]);
      if (motivo === "PROXIMA_EX_SIN_EFECTIVO") return dividendo([escision]);
      if (motivo === "SIN_UMBRALES") return dividendo([decreto()], { umbrales: null });
    }
    if (clave === "comision") {
      if (motivo === "TARIFA") return comision({ tarifas: {} });
      if (motivo === "SIN_UMBRALES") return comision({ umbrales: null });
    }
    if (clave === "puntas") {
      if (motivo === "PUNTAS_NO_ESCRITAS") return puntas(null);
      if (motivo === "FALTA_UNA") return puntas(leerPunta("1000", "", ""));
      if (motivo === "NO_VALIDA") return puntas(leerPunta("abc", "1010", ""));
      if (motivo === "COMPRA_MAYOR_QUE_VENTA") return puntas(leerPunta("1010", "1000", ""));
      if (motivo === "HORA_NO_VALIDA") return puntas(leerPunta("1000", "1010", "25:99"));
      if (motivo === "SIN_UMBRALES") return puntas(null, null);
    }
    throw new Error(`Falta un constructor real para el motivo ${clave}/${motivo}: se agregó a MOTIVOS_SIN_DATO y la paridad no lo cubre.`);
  };
  const CLAVES = ORDEN_SENALES_DUENO.filter(tieneUmbral) as readonly ("dividendo" | "comision" | "puntas")[];

  it.each(CLAVES.flatMap((clave) => (MOTIVOS_SIN_DATO[clave] as readonly string[]).map((motivo) => [clave, motivo] as const)))("%s · %s: el dominio lo emite, se copia y se lee de la fila", (clave, motivo) => {
    const senal = construir(clave, motivo);
    expect(senal).toMatchObject({ clave, estado: "SIN_DATO", motivoSinDato: motivo });
    // SIN_UMBRALES (sin fila): umbral null; cualquier otro motivo (con fila): el umbral de la fila, que viaja en la línea.
    expect(senal.umbral === null, `${clave}/${motivo}`).toBe(motivo === "SIN_UMBRALES");
    const copia = copiarSenalesDueno(origen(listaCon(senal)));
    const linea = copia.lista[ORDEN.indexOf(clave)]!;
    expect(linea).toMatchObject({ estado: "SIN_DATO", motivoSinDato: motivo });
    expect(linea.umbral).toEqual(senal.umbral === null ? null : { valor: senal.umbral.valor, unidad: senal.umbral.unidad });
    const leida = leerFilaGuardada(filaV6({ lista: copia.lista, umbrales: motivo === "SIN_UMBRALES" ? null : { ...UMBRALES_FICTICIOS } }));
    expect(leida.senales.tipo).toBe("CON_SENALES");
  });

  it("la tabla recorrida es la de MOTIVOS_SIN_DATO y trae los tres motivos de la punta ignorada que faltaban", () => {
    expect(MOTIVOS_SIN_DATO.puntas).toEqual(expect.arrayContaining(["NO_VALIDA", "COMPRA_MAYOR_QUE_VENTA", "HORA_NO_VALIDA", "FALTA_UNA", "PUNTAS_NO_ESCRITAS", "SIN_UMBRALES"]));
  });
});
