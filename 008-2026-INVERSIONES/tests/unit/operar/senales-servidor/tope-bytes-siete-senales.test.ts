// E3b (a) · A4 · el tope de 4 KiB (TOPE_BYTES_SENALES) con las SIETE señales de la v3, medido con el valor real de la 5 (el texto de `historia` más largo) y la banda de las puntas, no con relleno.
// (1) El ensamblado REAL con el peor caso de cifras de la 5: cierres y precio de 20 cifras (14 enteras y 6 decimales), medias y distancias con sus 20 cifras significativas, y la banda revisada.
// (2) El tope del DTO: cada cifra de cada señal a 48 caracteres, incluidas las diez de `historia` (más de lo que produce el constructor), todas las señales con umbral de 49 caracteres y la banda REVISADA. Datos FICTICIOS.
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
import { D } from "../senales/apoyo/tarifas.ficticio";

const DIA_MS = 86_400_000;
const HOY = new Date("2026-12-15T00:00:00Z");
const octetos = (s: unknown): number => Buffer.byteLength(JSON.stringify(s), "utf8");
const dec = (n: number) => ({ toNumber: () => n });
/** Una fila de umbrales con el aviso de la 5 muy ancho (99,999 %): la 5 avisa y trae su valor entero. */
const FILA_BD = { id: "umbrales-ficticio-9", version: 9, dividendoDiasAviso: 15, comisionPctAviso: dec(1), historiaDistanciaPctAviso: dec(99.999), puntasDiferenciaPctAviso: dec(99), puntasBandaPct: dec(1), puntasBandaToleranciaPct: dec(0.5) };
const tx = { umbralSenalVersion: { findFirst: async () => FILA_BD } } as never;

const N = (relleno = "9"): string => relleno.repeat(48);
const NU = `${"9".repeat(24)}.${"9".repeat(24)}`;

beforeEach(() => {
  proximosPorMonedaDeEspecieEnFoto.mockReset().mockResolvedValue({ pesos: [], usd: [] });
  leerCierresDeSenales.mockReset().mockResolvedValue({ cierres: [], noVerificados: 0 });
});

describe("el tope de 4 KiB con las siete señales", () => {
  it("(1) ensamblado REAL en el peor caso de cifras de la 5 (365 cierres de 20 cifras, precio de 20 cifras, banda revisada): cabe en el tope y se mide el margen", async () => {
    leerCierresDeLaVentana.mockResolvedValue(
      Array.from({ length: 365 }, (_, i) => ({ dia: new Date(HOY.getTime() - (364 - i) * DIA_MS).toISOString().slice(0, 10), precio: D(`${10000000000000 + ((i * 7919) % 9999)}.${String(123457 + i * 13).slice(0, 6)}`) })),
    );
    const precio = D("10000000000000.333333");
    const entrada: EntradaSenalesDueno = {
      instrumentoId: "ins-a", nemotecnico: "FICTA", lado: "COMPRA", cantidad: 1n, precio, tenencia: 0n, hoy: HOY, tarifas: {},
      calendario: { noHabiles: new Set<string>(), aniosCubiertos: new Set([2026]) }, costo: null,
      punta: { estado: "OK", punta: { compra: D("9999999999999.999999"), venta: D("10000000000000.999999"), hora: "23:59" } },
      precioTrii: { precio, escritoPorJelk: true }, corrida: { estado: "OCUPADO" },
    };
    const s = await senalesDelDueno(tx, entrada);
    const historia = s.lista.find((l) => l.clave === "historia")!;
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
      ],
      historia: { usados: 999999, noVerificados: 999999 },
    } as never);
    expect(octetos(s), `mide ${octetos(s)} de ${TOPE_BYTES_SENALES}`).toBeLessThan(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(s)).not.toThrow();
  });
});
