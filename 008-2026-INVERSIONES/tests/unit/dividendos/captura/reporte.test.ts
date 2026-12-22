// Lo que imprime el CLI de la captura de dividendos y su código de salida: solo conteos, códigos y el id interno de la especie fallida; nunca
// nemotécnicos, valores ni fechas.
import { describe, expect, it } from "vitest";
import type { ResultadoCaptura } from "@/dividendos/captura/ciclo";
import { reporteCaptura } from "@/dividendos/captura/reporte";

const base: ResultadoCaptura = { codigo: 0, yaHecho: false, especies: 3, peticiones: 3, nuevos: 5, corregidos: 1, yaNoPublicados: 2, descartados: 4, sinDividendos: 1, vigentesDistintos: 0, omitidosPorTope: 0, omitidosPorEspecie: [], fallidas: [], avisos: [] };

describe("reporteCaptura", () => {
  it("la línea de conteos y el código 0", () => {
    expect(reporteCaptura(base)).toEqual({
      lineas: ["Dividendos: 3 especies, 3 peticiones, 5 dividendos nuevos (1 correcciones de Yahoo), 2 ya no publicados, 4 eventos descartados, 1 especies sin dividendos."],
      codigoSalida: 0,
    });
  });

  it("las especies cuyo valor vigente difiere de Yahoo se cuentan, sin valores ni nemotécnicos", () => {
    const r = reporteCaptura({ ...base, vigentesDistintos: 2 });
    expect(r.lineas.at(-1)).toBe("2 vigentes distintos de Yahoo: por verificar.");
    expect(reporteCaptura(base).lineas).toHaveLength(1);
    expect(r.codigoSalida).toBe(0);
  });

  it("ya hecho: lo dice y no inventa conteos; sale con 0", () => {
    expect(reporteCaptura({ ...base, yaHecho: true, especies: 0, peticiones: 0 })).toEqual({
      lineas: ["Dividendos: ya se hizo hoy: no se pide nada a Yahoo."],
      codigoSalida: 0,
    });
  });

  it("avisos, especies fallidas (solo el id interno y el código) y el código 3", () => {
    const r = reporteCaptura({ ...base, codigo: 3, avisos: ["tope de especies por corrida (20): esta corrida pide 20 de 25 especies"], fallidas: [{ instrumentoId: "esp-01", codigo: "YAHOO_HTTP_404" }] });
    expect(r.codigoSalida).toBe(3);
    expect(r.lineas.slice(1)).toEqual(["Aviso: tope de especies por corrida (20): esta corrida pide 20 de 25 especies.", "Falló la especie esp-01: YAHOO_HTTP_404."]);
  });

  it("bloqueo (7) y tope diario (5) dicen qué pasó y salen con su código", () => {
    const bloqueo = reporteCaptura({ ...base, codigo: 7 });
    expect(bloqueo.codigoSalida).toBe(7);
    expect(bloqueo.lineas.at(-1)).toBe("Bloqueo (429/403/401): la corrida se detuvo, sin reintentos; la siguiente es la del próximo día hábil.");
    const tope = reporteCaptura({ ...base, codigo: 5, avisos: ["tope de peticiones por día (60) alcanzado: hoy no se piden más dividendos"] });
    expect(tope.codigoSalida).toBe(5);
    expect(tope.lineas.at(-1)).toBe("Tope diario de peticiones alcanzado: no se pide más hoy.");
  });

  it("sin omitidos por tope no agrega líneas (ni total ni por especie)", () => {
    expect(reporteCaptura({ ...base, omitidosPorTope: 0, omitidosPorEspecie: [] }).lineas).toHaveLength(1);
  });

  it("con omitidos por tope: el total UNA vez («N valores omitidos por tope.») y UNA línea por especie con su id interno y su conteo; la salida sigue en 0 (no es una falla)", () => {
    const r = reporteCaptura({ ...base, omitidosPorTope: 3, omitidosPorEspecie: [{ instrumentoId: "esp-01", omitidos: 2 }, { instrumentoId: "esp-02", omitidos: 1 }] });
    expect(r.codigoSalida).toBe(0);
    expect(r.lineas.filter((l) => /valores omitidos por tope/.test(l))).toEqual(["3 valores omitidos por tope."]);
    expect(r.lineas.filter((l) => l.startsWith("Especie "))).toEqual(["Especie esp-01: 2 omitidos (TOPE_VALORES_EVENTO).", "Especie esp-02: 1 omitido (TOPE_VALORES_EVENTO)."]);
    expect(r.lineas.some((l) => /^(Aviso|Falló)/.test(l))).toBe(false);
  });

  it("con UN solo valor omitido, el total y la especie van en singular («1 valor omitido por tope.», «1 omitido»); con 2 siguen en plural", () => {
    const uno = reporteCaptura({ ...base, omitidosPorTope: 1, omitidosPorEspecie: [{ instrumentoId: "esp-01", omitidos: 1 }] });
    expect(uno.lineas.slice(1)).toEqual(["1 valor omitido por tope.", "Especie esp-01: 1 omitido (TOPE_VALORES_EVENTO)."]);
    const dos = reporteCaptura({ ...base, omitidosPorTope: 2, omitidosPorEspecie: [{ instrumentoId: "esp-01", omitidos: 2 }] });
    expect(dos.lineas.slice(1)).toEqual(["2 valores omitidos por tope.", "Especie esp-01: 2 omitidos (TOPE_VALORES_EVENTO)."]);
  });

  it("la especie que pasó el tope de filas se imprime con su código propio, junto al código 3", () => {
    const r = reporteCaptura({ ...base, codigo: 3, fallidas: [{ instrumentoId: "esp-01", codigo: "TOPE_FILAS_ESPECIE" }] });
    expect(r.codigoSalida).toBe(3);
    expect(r.lineas).toContain("Falló la especie esp-01: TOPE_FILAS_ESPECIE.");
  });
});
