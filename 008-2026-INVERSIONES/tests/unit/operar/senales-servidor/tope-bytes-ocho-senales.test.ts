// E3b (a) · A4 y E3b (b) · B4 · el tope de 4 KiB (TOPE_BYTES_SENALES) con las OCHO señales de la v3 (la 8, «escenarios», al final), medido con el valor real de la 5 (el texto de `historia` más largo), la banda de las puntas
// y la 8 con sus cuatro plazos con dato, no con relleno. NO se sube el tope (D3): si el peor caso REAL pasara de 4 KiB, esta prueba falla y se reporta.
// (1) El ensamblado REAL con el peor caso de cifras de la 5 (cierres y precio de 20 cifras, 14 enteras y 6 decimales; banda revisada) y la 8 INFORMATIVA con precios de 14 enteras en los cuatro plazos.
// (2) El tope del DTO: cada cifra de cada señal a 48 caracteres, incluidas las diez de `historia` (más de lo que produce el constructor), todas las señales con umbral de 49 caracteres, la banda REVISADA y la 8 con sus cuatro plazos
//     con las cifras más largas que admite la fila (30 enteras y 2 decimales). Datos FICTICIOS.
// (3) El peso de la 8 sola: normal (la corrida real de una serie inventada) y en el peor caso medido.
import { beforeEach, describe, expect, it, vi } from "vitest";

const proximosPorMonedaDeEspecieEnFoto = vi.hoisted(() => vi.fn());
const leerCierresDeSenales = vi.hoisted(() => vi.fn());
const leerCierresDeLaVentana = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/leer", () => ({ proximosPorMonedaDeEspecieEnFoto }));
vi.mock("@/operar/senales-servidor/leer-historia", () => ({ leerCierresDeSenales }));
vi.mock("@/operar/senales-servidor/leer-ventana-historia", () => ({ leerCierresDeLaVentana }));

import { copiarSenalesDueno } from "@/operar/guardadas/dto-dueno";
import { exigirTopeDeBytes, senalesDelDueno, TOPE_BYTES_SENALES, type EntradaSenalesDueno } from "@/operar/senales-servidor/ensamblar";
import { senalInformativa } from "@/operar/senales/construir";
import { D, dosLados } from "../senales/apoyo/tarifas.ficticio";
import { escenariosFabricados, type PreciosPorPlazo } from "../senales/apoyo/escenarios.ficticio";

const DIA_MS = 86_400_000;
const HOY = new Date("2026-12-15T00:00:00Z");
const octetos = (s: unknown): number => Buffer.byteLength(JSON.stringify(s), "utf8");
const dec = (n: number) => ({ toNumber: () => n });
/** Una fila de umbrales con el aviso de la 5 muy ancho (99,999 %): la 5 avisa y trae su valor entero. */
const FILA_BD = { id: "umbrales-ficticio-9", version: 9, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(99.999), puntasDiferenciaPctAviso: dec(99), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const tx = { umbralSenalVersion: { findFirst: async () => FILA_BD } } as never;

const N = (relleno = "9"): string => relleno.repeat(48);
const NU = `${"9".repeat(24)}.${"9".repeat(24)}`;
/** La cifra en pesos más larga que admite la fila para la 8: 30 enteras y 2 decimales fijos. */
const P = (): string => `${"9".repeat(30)}.99`;

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
});

/** Cuatro plazos con 500 trayectorias de precios de 14 enteras: las cifras de la 8 salen largas (el peor caso del ensamblado real). */
const PRECIOS_GRANDES: PreciosPorPlazo = (() => {
  const serie = (base: number) => Array.from({ length: 500 }, (_, i) => base + ((i * 7919) % 5000) * 1_000_000 + i / 7);
  return { 1: serie(10_000_000_000_000), 3: serie(20_000_000_000_000), 6: serie(30_000_000_000_000), 12: serie(40_000_000_000_000) };
})();
const CORRIDA_GRANDE = { estado: "CORRIDA", escenarios: escenariosFabricados(PRECIOS_GRANDES, 99_999_999_999_999, 520), cierres: 520 } as const;
const ocho = (s: { lista: readonly { clave: string }[] }) => s.lista.find((l) => l.clave === "escenarios")!;

describe("el tope de 4 KiB con las ocho señales", () => {
  it("(1) ensamblado REAL en el peor caso de cifras de la 5 (365 cierres de 20 cifras, precio de 20 cifras, banda revisada) y la 8 con sus cuatro plazos: cabe en el tope y se mide el margen", async () => {
    leerCierresDeLaVentana.mockResolvedValue(
      Array.from({ length: 365 }, (_, i) => ({ dia: new Date(HOY.getTime() - (364 - i) * DIA_MS).toISOString().slice(0, 10), precio: D(`${10000000000000 + ((i * 7919) % 9999)}.${String(123457 + i * 13).slice(0, 6)}`) })),
    );
    const precio = D("10000000000000.333333");
    const entrada: EntradaSenalesDueno = {
      instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 1n, precio, tenencia: 0n, hoy: HOY, tarifas: dosLados(),
      calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null,
      punta: { estado: "OK", punta: { compra: D("9999999999999.999999"), venta: D("10000000000000.999999"), hora: "23:59" } },
      precioTrii: { precio, escritoPorJelk: true }, corrida: CORRIDA_GRANDE,
    };
    const s = await senalesDelDueno(tx, entrada);
    expect(s.lista).toHaveLength(8);
    const historia = s.lista.find((l) => l.clave === "historia")!;
    const laOcho = ocho(s) as unknown as { estado: string; valor: { plazos: { estado: string }[] } };
    expect(laOcho.estado, "la 8 trae sus cuatro plazos con dato (el peor caso de la 8)").toBe("INFORMATIVA");
    expect(laOcho.valor.plazos.map((p) => p.estado)).toEqual(["OK", "OK", "OK", "OK"]);
    expect(historia.estado, "la 5 trae su valor entero").toBe("AVISO");
    expect(historia.valor).toMatchObject({ cierresEnVentana: 365 });
    expect(octetos(s), `mide ${octetos(s)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });

  it("(2) el tope del DTO: todas las cifras a 48 caracteres, las diez de `historia` incluidas, y los umbrales de 49: menos de 4096 octetos", () => {
    const s = copiarSenalesDueno({
      lista: [
        { clave: "dividendo", estado: "AVISO", color: "ROJO", valor: { moneda: "COP", fechaEx: "2027-06-17", dias: 9999999, fechaPago: "2027-06-24", valorPorAccion: N(), total: N(), acciones: "9".repeat(20), cobra: "POR_VERIFICAR", antesDeLaEx: "LO_RECIBE_SI_COMPRA_ANTES" }, umbral: { valor: "999999999", unidad: "dias" }, motivoSinDato: null },
        { clave: "comision", estado: "AVISO", color: "ROJO", valor: { total: N(), pct: N(), cantidadDesde: { tipo: "DESDE", cantidad: "9".repeat(15) } }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
        senalInformativa("no-perder", { precio: N(), distanciaPct: N() }),
        senalInformativa("ganancia-real", { aplica: true, recibeNeto: N(), costoPromedio: N(), costoDeLoVendido: N(), ganancia: N() }),
        {
          clave: "historia", estado: "AVISO", color: "ROJO", umbral: { valor: NU, unidad: "%" }, motivoSinDato: null,
          valor: { cierresEnVentana: 365, maximo52: { precio: N(), dia: "2026-12-15" }, minimo52: { precio: N(), dia: "2026-12-15" }, media50: N(), media200: N(), distanciaMaximoPct: N(), distanciaMinimoPct: N(), distanciaMedia50Pct: N(), distanciaMedia200Pct: N(), distanciaCercanaPct: N(), extremoCercano: "MINIMO", fueraDelRango: true },
        },
        senalInformativa("tendencia", { tendencia: "IGUAL", media50: N(), media200: N(), diferenciaPct: N(), volatilidadMensualPct: N() }),
        { clave: "puntas", estado: "AVISO", color: "ROJO", valor: { compra: N(), venta: N(), diferencia: N(), medio: N(), diferenciaPct: N(), hora: "23:59", banda: "REVISADA" }, umbral: { valor: NU, unidad: "%" }, motivoSinDato: null },
        senalInformativa("escenarios", {
          lado: "VENTA", referencia: P(),
          plazos: [1, 3, 6, 12].map((meses) => ({ meses: meses as 1 | 3 | 6 | 12, estado: "OK" as const, probabilidadPct: "100.00", p5: `-${P()}` })),
        }),
      ],
      historia: { usados: 999999, noVerificados: 999999 },
    } as never);
    expect(octetos(s), `mide ${octetos(s)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });

  it("(3) el peso de la 8 sola: normal (corrida real de una serie inventada) y en el peor caso; ambos MUY por debajo del tope, y el bloque de 8 con el peor caso de la 8 cabe", async () => {
    leerCierresDeLaVentana.mockResolvedValue([]);
    const baseEntrada = (corrida: EntradaSenalesDueno["corrida"], precio = D("1500")): EntradaSenalesDueno => ({
      instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 10n, precio, tenencia: 0n, hoy: HOY, tarifas: dosLados(),
      calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null, punta: null, corrida,
    });
    const normal = await senalesDelDueno(tx, baseEntrada({ estado: "CORRIDA", escenarios: escenariosFabricados({ 1: PRECIOS_GRANDES[1].map((x) => x / 1e10), 3: PRECIOS_GRANDES[3].map((x) => x / 1e10), 6: PRECIOS_GRANDES[6].map((x) => x / 1e10), 12: PRECIOS_GRANDES[12].map((x) => x / 1e10) }, 1500, 520), cierres: 520 }));
    const peor = await senalesDelDueno(tx, baseEntrada(CORRIDA_GRANDE, D("99999999999999")));
    const bytesNormal = octetos(ocho(normal));
    const bytesPeor = octetos(ocho(peor));
    expect(bytesNormal).toBeLessThan(bytesPeor);
    expect(bytesPeor, `la 8 en el peor caso mide ${bytesPeor} octetos`).toBeLessThan(TOPE_BYTES_SENALES / 4);
    expect(octetos(peor), `el bloque con el peor caso de la 8 mide ${octetos(peor)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
  });
});
