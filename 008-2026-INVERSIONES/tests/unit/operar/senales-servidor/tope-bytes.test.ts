// D-039 E2' A3 · el tope de 4 KiB del bloque de señales, en el borde: llega o pasa de 4096 octetos de JSON y se rechaza (como el tope de la decisión, `>=`); 4095 pasa. Datos FICTICIOS.
// El relleno va en un texto de la señal 6 (la copia del DTO acepta cualquier texto del valor); el borde se mide con el mismo JSON que sale en el HTTP y en la fila.
import { describe, expect, it } from "vitest";
import { copiarSenalesDueno, type SenalesDueno } from "@/operar/guardadas/dto-dueno";
import { senalInformativa, senalSinDato } from "@/operar/senales/construir";
import { TOPE_BYTES_SENALES, exigirTopeDeBytes } from "@/operar/senales-servidor/ensamblar";

const bloque = (relleno: number): SenalesDueno =>
  copiarSenalesDueno({
    lista: [
      senalSinDato("dividendo", "SIN_UMBRALES", null),
      senalSinDato("comision", "SIN_UMBRALES", null),
      senalSinDato("no-perder", "TARIFA"),
      senalSinDato("ganancia-real", "TARIFA"),
      senalSinDato("historia", "SIN_UMBRALES", null),
      senalInformativa("tendencia", { tendencia: "SUBE", media50: "10", media200: "9", diferenciaPct: "x".repeat(relleno), volatilidadMensualPct: "2.5" }),
      senalSinDato("puntas", "SIN_UMBRALES", null),
      senalSinDato("escenarios", "OCUPADO"),
    ],
    historia: { usados: 250, noVerificados: 248 },
  });
const octetos = (s: SenalesDueno): number => Buffer.byteLength(JSON.stringify(s), "utf8");
/** El relleno que deja el bloque en EXACTAMENTE `meta` octetos. */
const conOctetos = (meta: number): SenalesDueno => {
  const base = octetos(bloque(0));
  const b = bloque(meta - base);
  expect(octetos(b)).toBe(meta);
  return b;
};

describe("el tope de bytes del bloque de señales", () => {
  it("el tope es de 4 KiB", () => {
    expect(TOPE_BYTES_SENALES).toBe(4096);
  });
  it("4095 octetos pasan", () => {
    expect(() => exigirTopeDeBytes(conOctetos(4095))).not.toThrow();
  });
  it("4096 octetos se rechazan (RangeError de mensaje fijo, sin cifras)", () => {
    expect(() => exigirTopeDeBytes(conOctetos(4096))).toThrow(RangeError);
    expect(() => exigirTopeDeBytes(conOctetos(4096))).toThrow("Señales: el bloque pasa del tope de bytes.");
  });
  it("4097 octetos y mucho más se rechazan", () => {
    expect(() => exigirTopeDeBytes(conOctetos(4097))).toThrow(RangeError);
    expect(() => exigirTopeDeBytes(conOctetos(20_000))).toThrow(RangeError);
  });
  it("CONTROL · un bloque normal de las 8 señales pesa mucho menos que el tope", () => {
    expect(octetos(bloque(10))).toBeLessThan(TOPE_BYTES_SENALES / 2);
    expect(() => exigirTopeDeBytes(bloque(10))).not.toThrow();
  });
  it("el tope se cuenta en octetos, no en caracteres: los acentos pesan 2", () => {
    const b = copiarSenalesDueno({
      lista: [
        senalSinDato("dividendo", "SIN_UMBRALES", null),
        senalSinDato("comision", "SIN_UMBRALES", null),
        senalSinDato("no-perder", "TARIFA"),
        senalSinDato("ganancia-real", "TARIFA"),
        senalSinDato("historia", "SIN_UMBRALES", null),
        senalInformativa("tendencia", { tendencia: "SUBE", media50: "10", media200: "9", diferenciaPct: "é".repeat(2000), volatilidadMensualPct: "2.5" }),
        senalSinDato("puntas", "SIN_UMBRALES", null),
        senalSinDato("escenarios", "OCUPADO"),
      ],
      historia: { usados: 250, noVerificados: 0 },
    });
    expect(JSON.stringify(b).length).toBeLessThan(TOPE_BYTES_SENALES);
    expect(octetos(b)).toBeGreaterThanOrEqual(TOPE_BYTES_SENALES);
    expect(() => exigirTopeDeBytes(b)).toThrow(RangeError);
  });
});
