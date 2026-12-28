// Lo que imprime scripts/registrar-comision-dividendos.ts (INV-SPEC-28, F3: src/dividendos/comision/salida.ts): el modo,
// conteos, códigos, números de línea e ids internos; NUNCA valores, fechas, especies ni correos. 0 ensayo, sin cambios o
// aplicado · 3 rechazado · 2 o 3 si el archivo no se pudo leer. En producción (vía B) todo fallo termina con la frase de
// parar y el ensayo dice repetir por el sobre. Datos inventados.
import { describe, expect, it } from "vitest";
import { PARE_VIA_B } from "@/cli/via-b";
import type { ResultadoDeshacer } from "@/dividendos/comision/deshacer";
import type { ResultadoRegistrar } from "@/dividendos/comision/registrar";
import { salidaArchivoComision, salidaDeshacer, salidaRegistrar } from "@/dividendos/comision/salida";

const LOCAL = { produccion: false };
const PROD = { produccion: true };
const conteos = { filas: 5, nuevos: 2, corrigeEstimado: 1, sinCambios: 1, igualAlEstimado: 1, sinDividendo: 1, huerfanos: 3 };
const listo: ResultadoRegistrar = { modo: "ENSAYO", estado: "LISTO", conteos, cargaId: null };
const aplicado: ResultadoRegistrar = { modo: "APLICAR", estado: "APLICADO", conteos, cargaId: "ccargaficticia0000000000001" };
const sinCambios: ResultadoRegistrar = { modo: "APLICAR", estado: "SIN_CAMBIOS", conteos: { ...conteos, nuevos: 0, corrigeEstimado: 0 }, cargaId: null };
const rechazado: ResultadoRegistrar = {
  modo: "APLICAR", estado: "RECHAZADO", total: 4,
  hallazgos: [
    { linea: 0, columna: null, codigo: "USUARIO_NO_AUTORIZADO" }, { linea: 3, columna: "neto", codigo: "REAL_DIVERGENTE" },
    { linea: 4, columna: "neto", codigo: "NETO_MAYOR_QUE_ARCHIVO" }, { linea: 5, columna: null, codigo: "AMBIGUO" },
  ],
};
const deshacer = (modo: "ENSAYO" | "APLICAR", estado: "LISTO" | "SIN_CAMBIOS" | "APLICADO"): ResultadoDeshacer => ({
  modo, estado, cargaId: "ccargaficticia0000000000001", conteos: { ajustes: 3, porCompensar: estado === "SIN_CAMBIOS" ? 0 : 3, yaCompensados: estado === "SIN_CAMBIOS" ? 3 : 0 },
});

describe("comisión de dividendos · salida · registrar", () => {
  it("ensayo: 0, el modo, los conteos por clase, que el estimado igual no escribe y «listo para --aplicar»", () => {
    const s = salidaRegistrar(listo, LOCAL);
    expect(s.codigoSalida).toBe(0);
    expect(s.errores).toEqual([]);
    expect(s.lineas).toEqual([
      "Comisión de dividendos de Trii · ENSAYO (no escribe nada)",
      "Filas con dividendo: 5 · por registrar: nuevos 2, corrigen un estimado 1 · sin cambios: 1 (iguales al estimado: 1)",
      "Sin dividendo (se omiten, nunca se crea uno): 1 · ajustes huérfanos de la categoría: 3",
      "Resultado: listo para --aplicar; no se escribió nada",
    ]);
  });

  it("ensayo en producción: repetir por la vía B con --aplicar en la cabecera", () => {
    expect(salidaRegistrar(listo, PROD).lineas.at(-1)).toBe("Resultado: listo; no se escribió nada. Para registrarlo, repita por la vía B con --aplicar en la cabecera del sobre");
  });

  it("aplicado: la carga (id interno) y el siguiente paso (conciliar), local y por la vía B", () => {
    const local = salidaRegistrar(aplicado, LOCAL);
    expect(local.codigoSalida).toBe(0);
    expect(local.lineas[0]).toBe("Comisión de dividendos de Trii · APLICAR (escribe en la base)");
    expect(local.lineas[1]).toContain("registradas: nuevos 2, corrigen un estimado 1");
    expect(local.lineas).toContain("Resultado: aplicado · carga ccargaficticia0000000000001");
    expect(local.lineas.join("\n")).toContain("npx tsx scripts/conciliar-certificacion.ts");
    expect(local.lineas.join("\n")).toContain("--deshacer --carga");
    const prod = salidaRegistrar(aplicado, PROD);
    expect(prod.lineas.join("\n")).toContain("cargar-prod.sh conciliar-certificacion");
    expect(prod.lineas.join("\n")).not.toContain("npx tsx");
  });

  it("sin cambios: lo dice y no promete carga", () => {
    const s = salidaRegistrar(sinCambios, LOCAL);
    expect(s.codigoSalida).toBe(0);
    expect(s.lineas.at(-1)).toBe("Resultado: ya estaba todo registrado; no se escribió nada");
    expect(s.lineas.join("\n")).not.toContain("carga ");
  });

  it("rechazado: 3, línea · columna · código, una frase por código y «no se escribió nada»", () => {
    const s = salidaRegistrar(rechazado, LOCAL);
    expect(s.codigoSalida).toBe(3);
    const e = s.errores.join("\n");
    expect(e).toContain("❌ Rechazado, no se escribió nada · 4 hallazgo(s):");
    expect(e).toContain("todo el archivo · USUARIO_NO_AUTORIZADO");
    expect(e).toContain("línea 3 · neto · REAL_DIVERGENTE");
    expect(e).toContain("línea 4 · neto · NETO_MAYOR_QUE_ARCHIVO");
    expect(e).toContain("línea 5 · AMBIGUO");
    expect(e).toContain("REAL_DIVERGENTE: ");
    expect(e).toContain("--deshacer");
    expect(e).not.toContain(PARE_VIA_B);
  });

  it("rechazado en producción termina con la frase de parar", () => {
    expect(salidaRegistrar(rechazado, PROD).errores.at(-1)).toBe(PARE_VIA_B);
  });

  it("NUNCA lleva valores, fechas, especies ni correos (solo conteos, códigos, líneas e ids internos)", () => {
    const todo = [listo, aplicado, sinCambios, rechazado].flatMap((r) => [LOCAL, PROD].flatMap((o) => { const s = salidaRegistrar(r, o); return [...s.lineas, ...s.errores]; })).join("\n");
    for (const dato of ["@", "2027", "FICA", "ejemplo", "9761", "238", "$"]) expect(todo, dato).not.toContain(dato);
  });

  it("un archivo ilegible: 2; demasiado grande: 3; ambos sin la ruta", () => {
    expect(salidaArchivoComision("ARCHIVO_ILEGIBLE", LOCAL).codigoSalida).toBe(2);
    expect(salidaArchivoComision("ARCHIVO_NO_REGULAR", LOCAL).codigoSalida).toBe(2);
    const grande = salidaArchivoComision("ARCHIVO_DEMASIADO_GRANDE", LOCAL);
    expect(grande.codigoSalida).toBe(3);
    expect(grande.errores.join("\n")).toContain("262144");
    expect(salidaArchivoComision("ARCHIVO_ILEGIBLE", PROD).errores.at(-1)).toBe(PARE_VIA_B);
  });
});

describe("comisión de dividendos · salida · deshacer", () => {
  it("ensayo: cuántos ajustes por compensar, cuántos ya compensados y «listo para --aplicar»", () => {
    const s = salidaDeshacer(deshacer("ENSAYO", "LISTO"), LOCAL);
    expect(s.codigoSalida).toBe(0);
    expect(s.lineas).toEqual([
      "Deshacer la carga de la comisión de dividendos · ENSAYO (no escribe nada)",
      "Carga ccargaficticia0000000000001 · ajustes de la carga: 3 · por compensar: 3 · ya compensados: 0",
      "Resultado: listo para --aplicar; no se escribió nada",
    ]);
  });

  it("aplicado: las compensaciones y que el dividendo vuelve a su estimado; sin cambios si ya estaba", () => {
    const a = salidaDeshacer(deshacer("APLICAR", "APLICADO"), LOCAL);
    expect(a.lineas).toContain("Resultado: deshecho · carga ccargaficticia0000000000001 en REVERTIDO; cada dividendo vuelve a su estimado (o a 0)");
    expect(salidaDeshacer(deshacer("APLICAR", "SIN_CAMBIOS"), LOCAL).lineas.at(-1)).toBe("Resultado: ya estaba deshecho; no se escribió nada");
  });

  it("rechazado (la carga no existe o no es de este comando): 3, con su código; en producción, parar", () => {
    const r: ResultadoDeshacer = { modo: "APLICAR", estado: "RECHAZADO", total: 1, hallazgos: [{ linea: 0, columna: null, codigo: "CARGA_NO_ENCONTRADA" }] };
    const s = salidaDeshacer(r, LOCAL);
    expect(s.codigoSalida).toBe(3);
    expect(s.errores.join("\n")).toContain("todo el archivo · CARGA_NO_ENCONTRADA");
    expect(salidaDeshacer(r, PROD).errores.at(-1)).toBe(PARE_VIA_B);
  });

  it("nunca lleva valores, fechas, especies ni correos", () => {
    const todo = [deshacer("ENSAYO", "LISTO"), deshacer("APLICAR", "APLICADO"), deshacer("APLICAR", "SIN_CAMBIOS")]
      .flatMap((r) => [LOCAL, PROD].flatMap((o) => { const s = salidaDeshacer(r, o); return [...s.lineas, ...s.errores]; })).join("\n");
    for (const dato of ["@", "2027", "FICA", "ejemplo", "$"]) expect(todo, dato).not.toContain(dato);
  });
});
