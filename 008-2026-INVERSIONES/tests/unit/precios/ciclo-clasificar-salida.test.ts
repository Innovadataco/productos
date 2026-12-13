import { describe, expect, it } from "vitest";
import { clasificarSalida } from "@/precios/intradia/ciclo";

// 2026-03-04 15:00 UTC = 10:00 en Bogotá; 16:00 UTC = 11:00 (pasadas las 10:30).
const TEMPRANO = new Date("2026-03-04T15:00:00Z");
const TARDE = new Date("2026-03-04T16:00:00Z");
const fallo = (codigo: string) => ({ instrumentoId: "id", codigo });
const base = { peticiones: 2, fallidas: [], bloqueado: false, datosDeHoy: 5 };

describe("clasificarSalida", () => {
  it("0 cuando todo salió bien", () => {
    expect(clasificarSalida(base, false, TARDE)).toEqual({ codigo: 0, sinBarrasDeHoy: false });
  });
  it("3 cuando solo algunas fallaron", () => {
    expect(clasificarSalida({ ...base, fallidas: [fallo("YAHOO_HTTP_404")] }, false, TARDE).codigo).toBe(3);
  });
  it("7 con un código de bloqueo, aunque no todas fallaran", () => {
    expect(clasificarSalida({ ...base, bloqueado: true }, false, TARDE).codigo).toBe(7);
  });
  it("7 si todas fallaron por transporte (red o 5xx)", () => {
    expect(clasificarSalida({ ...base, fallidas: [fallo("YAHOO_RED"), fallo("YAHOO_HTTP_503")] }, false, TARDE).codigo).toBe(7);
  });
  it("8 si todas fallaron y alguna no fue de transporte", () => {
    expect(clasificarSalida({ ...base, fallidas: [fallo("YAHOO_RED"), fallo("YAHOO_HTTP_404")] }, false, TARDE).codigo).toBe(8);
  });
  it("6 sin calendario, sin datos de hoy y pasadas las 10:30", () => {
    expect(clasificarSalida({ ...base, datosDeHoy: 0 }, true, TARDE)).toEqual({ codigo: 6, sinBarrasDeHoy: true });
  });
  it("no es 6 antes de las 10:30, con calendario o sin peticiones", () => {
    expect(clasificarSalida({ ...base, datosDeHoy: 0 }, true, TEMPRANO).codigo).toBe(0);
    expect(clasificarSalida({ ...base, datosDeHoy: 0 }, false, TARDE).codigo).toBe(0);
    expect(clasificarSalida({ ...base, peticiones: 0, datosDeHoy: 0 }, true, TARDE).codigo).toBe(0);
  });
});
