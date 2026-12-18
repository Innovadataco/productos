// E3b (b) · B4 · la señal 8 sale por los constructores de construir.ts (`senalInformativa` y `senalSinDato`): `validarSenal` y `invariantesOk` la aceptan como INFORMATIVA o SIN_DATO sin umbral
// y validan el motivo contra `MOTIVOS_SIN_DATO`. ROJO primero (en B3 la 8 salía con un congelado propio y `validarSenal` la rechazaba). Datos FICTICIOS.
// Mutaciones que muerden: la 8 que vuelve al congelado propio (no se emite: `validarSenal` lanza); `OCUPADO`/`NO_CALCULADA` fuera de `MOTIVOS_SIN_DATO.escenarios`; la 8 con umbral.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { invariantesOk, senalInformativa, senalSinDato, validarSenal } from "@/operar/senales/construir";
import { senalEscenarios, type CorridaEscenarios, type OrdenEscenarios } from "@/operar/senales/escenarios";
import { senalNoPerder } from "@/operar/senales/no-perder";
import { MINIMO_CIERRES_ESCENARIOS } from "@/operar/senales/minimo-cierres";
import { MOTIVOS_SIN_DATO, type Senal, type ValorEscenariosV3 } from "@/operar/senales/tipos";
import { MINIMO_DIAS } from "@/proyecciones/metodo";
import { dosLados } from "./apoyo/tarifas.ficticio";
import { D, escenariosFabricados, preciosDe, type PreciosPorPlazo } from "./apoyo/escenarios.ficticio";

const TARIFAS = dosLados();
const noPerder = senalNoPerder({ lado: "COMPRA", cantidad: 100n, precio: D(1000), tarifas: TARIFAS });
const COMPRA: OrdenEscenarios = { lado: "COMPRA", cantidad: 100n, precio: D(1000), tarifas: TARIFAS, noPerder };
const VENTA: OrdenEscenarios = { lado: "VENTA", cantidad: 100n, precio: D(1000), tarifas: TARIFAS };
const PRECIOS: PreciosPorPlazo = { 1: preciosDe(21, 900, 1100, 6), 3: preciosDe(21, 900, 1000, 11), 6: preciosDe(21, 900, 1200, 16), 12: preciosDe(21, 900, 1250, 1) };
const corrida = (cierres: number): CorridaEscenarios => ({ estado: "CORRIDA", escenarios: escenariosFabricados(PRECIOS), cierres });
const VALOR: ValorEscenariosV3 = {
  lado: "COMPRA", referencia: "1300.00",
  plazos: [1, 3, 6, 12].map((meses) => ({ meses: meses as 1 | 3 | 6 | 12, estado: "OK" as const, probabilidadPct: "50.00", p5: "-10.00" })),
};

describe("`validarSenal` y `invariantesOk` aceptan la 8 que sale del dominio (compra y venta, todos los estados)", () => {
  it("INFORMATIVA de compra y de venta: pasa `validarSenal` (emitida por un constructor) y las invariantes", () => {
    for (const orden of [COMPRA, VENTA]) {
      const s = senalEscenarios({ corrida: corrida(500), orden });
      expect(s.estado).toBe("INFORMATIVA");
      expect(() => validarSenal(s)).not.toThrow();
      expect(invariantesOk(s)).toBe(true);
    }
  });
  it.each(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"] as const)("SIN_DATO «%s» (construido por `senalSinDato`) pasa `validarSenal`, sin valor ni umbral ni color", (motivo) => {
    const s = senalSinDato("escenarios", motivo);
    expect(s).toEqual({ clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: motivo });
    expect(() => validarSenal(s)).not.toThrow();
    expect(invariantesOk(s)).toBe(true);
  });
  it("las cinco salidas de `senalEscenarios` por su ruta (OCUPADO, FALLO, 0 cierres, 249 cierres, sin tarifa) pasan `validarSenal`", () => {
    const salidas = [
      senalEscenarios({ corrida: { estado: "OCUPADO" }, orden: COMPRA }),
      senalEscenarios({ corrida: { estado: "FALLO" }, orden: COMPRA }),
      senalEscenarios({ corrida: corrida(0), orden: VENTA }),
      senalEscenarios({ corrida: corrida(249), orden: VENTA }),
      senalEscenarios({ corrida: corrida(500), orden: { lado: "VENTA", cantidad: 100n, precio: D(1000), tarifas: {} } }),
    ];
    expect(salidas.map((s) => s.motivoSinDato)).toEqual(["OCUPADO", "NO_CALCULADA", "SIN_CIERRES", "HISTORIA_INSUFICIENTE", "TARIFA"]);
    for (const s of salidas) expect(() => validarSenal(s)).not.toThrow();
  });
  it("`senalInformativa('escenarios', valor)` emite la 8 (congelada a fondo, INFORMATIVA, sin umbral)", () => {
    const s = senalInformativa("escenarios", VALOR);
    expect(s).toMatchObject({ clave: "escenarios", estado: "INFORMATIVA", color: "NEUTRO", umbral: null, motivoSinDato: null });
    expect(() => validarSenal(s)).not.toThrow();
    expect(Object.isFrozen(s)).toBe(true);
    expect(Object.isFrozen(s.valor)).toBe(true);
    expect(Object.isFrozen(s.valor.plazos)).toBe(true);
    expect(Object.isFrozen(s.valor.plazos[0])).toBe(true);
  });
});

describe("lo que `validarSenal` y `invariantesOk` NO aceptan de la 8", () => {
  const buena = senalSinDato("escenarios", "OCUPADO");
  it("una 8 escrita a mano (igual a la buena pero que no salió de un constructor) lanza TypeError", () => {
    expect(() => validarSenal({ ...buena })).toThrow(TypeError);
    expect(() => validarSenal({ clave: "escenarios", estado: "SIN_DATO", color: "NEUTRO", valor: null, umbral: null, motivoSinDato: "OCUPADO" })).toThrow(TypeError);
    expect(() => validarSenal(JSON.parse(JSON.stringify(senalInformativa("escenarios", VALOR))))).toThrow(TypeError);
  });
  it("`senalSinDato` rechaza un motivo que no es de la 8 (SIN_UMBRALES, LIMITES_DE_BANDA, EVENTO_EN_VENTANA, uno inventado) con TypeError", () => {
    for (const motivo of ["SIN_UMBRALES", "LIMITES_DE_BANDA", "EVENTO_EN_VENTANA", "COSTO", "inventado"]) {
      expect(() => senalSinDato("escenarios", motivo as never), motivo).toThrow(TypeError);
    }
  });
  it("`invariantesOk` mira el motivo contra `MOTIVOS_SIN_DATO.escenarios` (segunda capa), el umbral null y el valor", () => {
    expect(invariantesOk({ ...buena, motivoSinDato: "SIN_UMBRALES" } as unknown as Senal)).toBe(false);
    expect(invariantesOk({ ...buena, motivoSinDato: "NO_CALCULADA" } as unknown as Senal)).toBe(true);
    expect(invariantesOk({ ...buena, valor: VALOR } as unknown as Senal)).toBe(false);
    const informativa = senalInformativa("escenarios", VALOR);
    expect(invariantesOk(informativa)).toBe(true);
    expect(invariantesOk({ ...informativa, umbral: { valor: "1", unidad: "%" } } as unknown as Senal)).toBe(false);
    expect(invariantesOk({ ...informativa, motivoSinDato: "OCUPADO" } as unknown as Senal)).toBe(false);
    expect(invariantesOk({ ...informativa, estado: "AVISO", color: "ROJO" } as unknown as Senal)).toBe(false);
    expect(invariantesOk({ ...informativa, color: "ROJO" } as unknown as Senal)).toBe(false);
  });
  it("`validarSenal` de la señal 3 que va a la 8 sigue pasando por la frontera (la 8 de compra recibe una señal 3 emitida)", () => {
    expect(() => validarSenal(noPerder)).not.toThrow();
    expect(() => senalEscenarios({ corrida: corrida(500), orden: { ...COMPRA, noPerder: { ...noPerder } as typeof noPerder } })).toThrow(TypeError);
  });
});

describe("la lista de motivos de la 8 (tipos.ts) y su única definición", () => {
  it("`MOTIVOS_SIN_DATO.escenarios` son los cinco, en ese orden; sin p50 ni p95 en ninguna forma de motivo", () => {
    expect([...MOTIVOS_SIN_DATO.escenarios]).toEqual(["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"]);
  });
  it("`OCUPADO` y `NO_CALCULADA` no son motivos de ninguna otra señal en el dominio (solo de la 8)", () => {
    for (const [clave, motivos] of Object.entries(MOTIVOS_SIN_DATO)) {
      if (clave === "escenarios") continue;
      expect(motivos as readonly string[], clave).not.toContain("OCUPADO");
      expect(motivos as readonly string[], clave).not.toContain("NO_CALCULADA");
    }
  });
});

describe("`MINIMO_CIERRES_ESCENARIOS` vive en `senales/minimo-cierres.ts` (módulo hoja) y `escenarios.ts` lo toma de ahí", () => {
  it("la tabla: 250 en 1, 3 y 6 meses y 500 en 12; congelada; = el `MINIMO_DIAS` del motor", () => {
    expect({ ...MINIMO_CIERRES_ESCENARIOS }).toEqual({ 1: 250, 3: 250, 6: 250, 12: 500 });
    expect(Object.isFrozen(MINIMO_CIERRES_ESCENARIOS)).toBe(true);
    expect(MINIMO_CIERRES_ESCENARIOS[3]).toBe(MINIMO_DIAS);
  });
  it("`escenarios.ts` no la define: la importa de `minimo-cierres.ts` (una sola definición) ", () => {
    const fuente = readFileSync(new URL("../../../../src/operar/senales/escenarios.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(fuente).toMatch(/from "\.\/minimo-cierres"/);
    expect(fuente).not.toMatch(/export const MINIMO_CIERRES_ESCENARIOS/);
  });
  it("`minimo-cierres.ts` sigue siendo HOJA: no importa nada en ejecución (la pantalla la puede importar sin traer el dominio)", () => {
    const fuente = readFileSync(new URL("../../../../src/operar/senales/minimo-cierres.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    expect(fuente).not.toMatch(/^\s*import\s+(?!type\b)/m);
  });
});
