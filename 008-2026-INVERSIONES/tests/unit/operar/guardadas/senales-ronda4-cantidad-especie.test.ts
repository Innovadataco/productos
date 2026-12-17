// E2' · ronda 4 · seguridad #4 · `exigirUnaEspecie` exige el formato de cantidad en `cantidadAntes` y `cantidadDespues` (el entero con punto de miles de `cantidadEs`, sin signo ni ceros a la izquierda; «0» vale: sin posición antes
// o vendida del todo). En escritura (`armarFilaDueno`) y en lectura (`leerFilaGuardada`). Rojo primero: hoy cualquier texto pasa. Datos inventados.
import { describe, expect, it } from "vitest";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, copiarVistaDueno } from "@/operar/guardadas/dto-dueno";
import { existsSync, readFileSync } from "node:fs";
import { armarFilaDueno, ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { leerFilaGuardada } from "@/operar/guardadas/senales-guardadas";
import { versionesDeDueno } from "@/operar/guardadas/versiones";
import { entradasFicticias, precioFicticio, senalesDuenoFicticias } from "./apoyo/fila.ficticio";
import { filaConSenales } from "./apoyo/fila-v5.ficticio";

const campoDe = (f: () => unknown): string => {
  try {
    f();
    return "NO_LANZO";
  } catch (e) {
    return e instanceof ErrorFilaSimulacion ? `${e.code}:${e.campo}` : `OTRO:${String(e)}`;
  }
};
// El formato REAL de la vista es el de `cantidadEs` (src/plan/edicion/formato.ts): entero con punto de miles («1.237»), sin signo, sin ceros a la izquierda. Un entero sin puntos de más de 3 cifras NO es de ese formato.
const MALAS = ["1.5", "1.23", "1.0000", "1..000", "01.000", "abc", "-1", "01", "", " 1", "1e3", "1,000", "9999999", "٣", "9".repeat(30), "123.456.789.012.345.678.901", "1.234.567.890.123.456.789.012", "SECRETO-FICTICIO-4"];
const BUENAS = ["0", "1", "100", "1.237", "1.000.000", "9.999.999.999.999", "1.000.000.000.000.000", "12.345.678.901.234.567.890"]; // 16 y 20 cifras: `exigirMagnitudDeCantidad` admite hasta 20 (construir.ts:201); la MALA de 21 y la de 22 cifras se rechazan

const versiones = () => versionesDeDueno({ instanteCalculo: new Date("2027-03-02T15:26:40.000Z"), hoy: new Date("2027-03-02T00:00:00Z"), cierre: null, tarifas: {}, semilla: 1, trayectorias: 2 }, null);
const partes = (antes: string, despues: string) => ({
  entradas: copiarEntradasDueno(entradasFicticias(null), null),
  precio: copiarPrecioDueno(precioFicticio()),
  versiones: versiones(),
  resultado: copiarResultadoDueno({
    tecnica: copiarVistaDueno({ tipo: "DUENO", especies: [{ nemotecnico: "FICTICIA-A", cantidadAntes: antes, cantidadDespues: despues }], valorOrden: "$ 1", comision: { fuente: "TARIFA", valor: "$ 1", texto: "t" }, notas: [], decision: { sinCifras: "NO_CALCULADA" }, condiciones: "c" } as never),
    decisionEnviada: true, decisionNoEnviada: null, degradadas: [], senales: senalesDuenoFicticias(),
  }),
});
const filaLeida = (antes: string, despues: string) => {
  const f = filaConSenales();
  f.resultado.tecnica.especies = [{ nemotecnico: f.entradas.nemotecnico, cantidadAntes: antes, cantidadDespues: despues }];
  return f;
};

describe("seguridad #4 · escritura (armarFilaDueno)", () => {
  it.each(BUENAS)("CONTROL: la cantidad «%s» se acepta", (c) => {
    expect(campoDe(() => armarFilaDueno(partes(c, c)))).toBe("NO_LANZO");
  });
  it.each(MALAS)("una cantidad «%s» en `cantidadAntes` da FORMA en resultado.tecnica.especies", (c) => {
    expect(campoDe(() => armarFilaDueno(partes(c, "2")))).toBe("FORMA:resultado.tecnica.especies");
  });
  it.each(MALAS)("una cantidad «%s» en `cantidadDespues` da FORMA en resultado.tecnica.especies", (c) => {
    expect(campoDe(() => armarFilaDueno(partes("1", c)))).toBe("FORMA:resultado.tecnica.especies");
  });
});

describe("seguridad #4 · lectura (leerFilaGuardada)", () => {
  it.each(BUENAS)("CONTROL: la cantidad «%s» se lee", (c) => {
    expect(campoDe(() => leerFilaGuardada(filaLeida(c, c)))).toBe("NO_LANZO");
  });
  it.each(MALAS)("una cantidad «%s» en `cantidadAntes` da FORMA", (c) => {
    expect(campoDe(() => leerFilaGuardada(filaLeida(c, "2")))).toBe("FORMA:resultado.tecnica.especies");
  });
  it.each(MALAS)("una cantidad «%s» en `cantidadDespues` da FORMA", (c) => {
    expect(campoDe(() => leerFilaGuardada(filaLeida("1", c)))).toBe("FORMA:resultado.tecnica.especies");
  });
  it("el error no cita la cantidad recibida", () => {
    let error: unknown = null;
    try {
      leerFilaGuardada(filaLeida("SECRETO-FICTICIO-4", "2"));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ErrorFilaSimulacion);
    expect(String((error as Error).message)).not.toContain("SECRETO-FICTICIO-4");
  });
});

describe("seguridad #4 · B1 · UNA sola constante de cifras, en un módulo hoja", () => {
  const leer = (ruta: string): string => readFileSync(new URL(`../../../../${ruta}`, import.meta.url), "utf8");
  const HOJA = "src/operar/senales/cifras-orden.ts";
  it("el módulo hoja existe, declara CIFRAS_ORDEN = 20 y no importa nada", () => {
    expect(existsSync(new URL(`../../../../${HOJA}`, import.meta.url)), "falta el módulo hoja").toBe(true);
    const fuente = leer(HOJA);
    expect(fuente).toMatch(/export const CIFRAS_ORDEN = 20;/);
    expect(fuente.match(/^\s*import\s/gm) ?? []).toHaveLength(0);
  });
  it("fila.ts y construir.ts la importan de la hoja; ninguno la declara; fila.ts no importa construir.ts (arrastraría Prisma)", () => {
    const fila = leer("src/operar/guardadas/fila.ts");
    const construir = leer("src/operar/senales/construir.ts");
    expect(fila).toMatch(/import \{ CIFRAS_ORDEN \} from "@\/operar\/senales\/cifras-orden";/);
    expect(construir).toMatch(/import \{ CIFRAS_ORDEN \} from "\.\/cifras-orden";/);
    expect(fila).not.toMatch(/const (MAX_)?CIFRAS\w* = \d+/);
    expect(construir).not.toMatch(/const CIFRAS_ORDEN = /);
    expect(fila).not.toMatch(/from "@\/operar\/senales\/construir"/);
  });
});
