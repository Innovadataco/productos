// El CSV del neto real de los dividendos de Trii (INV-SPEC-28, F3: src/dividendos/comision/csv.ts): encabezado exacto
// `fecha,nemotecnico,neto,fuente`, todo o nada, hallazgos con línea, columna y código (nunca el valor). Datos inventados.
import { describe, expect, it } from "vitest";
import {
  ENCABEZADO_COMISION, FUENTE_APP_TRII, MAX_BYTES_COMISION, MAX_FILAS_COMISION, claveFila, leerCsvComision, type LecturaComision,
} from "@/dividendos/comision/csv";

const HOY = new Date("2027-11-19T00:00:00Z");
const bytes = (texto: string) => new TextEncoder().encode(texto);
const csv = (...filas: string[]) => bytes(["fecha,nemotecnico,neto,fuente", ...filas].join("\n"));
const leer = (b: Uint8Array): LecturaComision => leerCsvComision(b, HOY);

function hallazgos(r: LecturaComision) {
  if (r.ok) throw new Error("se esperaba un rechazo");
  return r.hallazgos;
}

describe("comisión de dividendos · CSV del dueño", () => {
  it("el contrato: cuatro columnas en este orden, la única fuente y los topes", () => {
    expect(ENCABEZADO_COMISION).toEqual(["fecha", "nemotecnico", "neto", "fuente"]);
    expect(FUENTE_APP_TRII).toBe("APP_TRII");
    expect([MAX_BYTES_COMISION, MAX_FILAS_COMISION]).toEqual([262144, 2000]);
  });

  it("lee las filas con el neto canónico, la especie en mayúsculas y la fila cruda tal cual", () => {
    const s = leer(csv("2027-03-17,FICA,9761.70,APP_TRII", "2027-04-19,ficb,0048211.9,APP_TRII"));
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(s.filas.map((f) => [f.linea, f.fecha.toISOString().slice(0, 10), f.nemotecnico, f.neto])).toEqual([
      [2, "2027-03-17", "FICA", "9761.7"],
      [3, "2027-04-19", "FICB", "48211.9"],
    ]);
    expect(s.filas[0]!.crudo).toEqual({ fecha: "2027-03-17", nemotecnico: "FICA", neto: "9761.70", fuente: "APP_TRII" });
  });

  it("la fila cruda guarda lo que escribió el dueño (la especie tal cual vino)", () => {
    const s = leer(csv("2027-03-17,fica,9761.7,APP_TRII"));
    if (!s.ok) throw new Error("se esperaba ok");
    expect(s.filas[0]!.crudo.nemotecnico).toBe("fica");
    expect(s.filas[0]!.nemotecnico).toBe("FICA");
  });

  it("acepta el BOM inicial y los finales de línea CRLF", () => {
    expect(leer(bytes("﻿fecha,nemotecnico,neto,fuente\r\n2027-03-17,FICA,9761.7,APP_TRII\r\n")).ok).toBe(true);
  });

  it("hoy mismo vale; un día después de hoy (Bogotá) no: FECHA_FUTURA", () => {
    expect(leer(csv("2027-11-19,FICA,9761.7,APP_TRII")).ok).toBe(true);
    expect(hallazgos(leer(csv("2027-11-20,FICA,9761.7,APP_TRII")))).toEqual([{ linea: 2, columna: "fecha", codigo: "FECHA_FUTURA" }]);
  });

  it("fecha mal formada o inexistente, y especie mal formada, dan su código por línea y columna", () => {
    const r = leer(csv("17/03/2027,FICA,9761.7,APP_TRII", "2027-02-30,FICA,9761.7,APP_TRII", "2027-03-17,F,9761.7,APP_TRII", "2027-03-18,FIC-A,9761.7,APP_TRII"));
    expect(hallazgos(r)).toEqual([
      { linea: 2, columna: "fecha", codigo: "FECHA_FORMATO" },
      { linea: 3, columna: "fecha", codigo: "FECHA_INVALIDA" },
      { linea: 4, columna: "nemotecnico", codigo: "NEMOTECNICO_FORMATO" },
      { linea: 5, columna: "nemotecnico", codigo: "NEMOTECNICO_FORMATO" },
    ]);
  });

  it("el neto: formato, precisión, signo y cero (debe ser > 0, con punto, sin signo ni miles)", () => {
    const casos: Array<[string, string]> = [
      ["\"9.761,70\"", "NUMERO_FORMATO"],
      ["\"9,761.70\"", "NUMERO_FORMATO"],
      ["$9761.7", "NUMERO_FORMATO"],
      ["1e3", "NUMERO_FORMATO"],
      ["", "NUMERO_FORMATO"],
      ["9761.12345", "NUMERO_PRECISION"],
      ["-9761.7", "VALOR_NO_POSITIVO"],
      ["0", "VALOR_NO_POSITIVO"],
      ["0.0000", "VALOR_NO_POSITIVO"],
    ];
    for (const [neto, codigo] of casos) expect(hallazgos(leer(csv(`2027-03-17,FICA,${neto},APP_TRII`))), neto).toEqual([{ linea: 2, columna: "neto", codigo }]);
    expect(leer(csv("2027-03-17,FICA,0.0001,APP_TRII")).ok).toBe(true);
    expect(leer(csv("2027-03-17,FICA,9761.1234,APP_TRII")).ok).toBe(true);
  });

  it("la fuente solo admite APP_TRII, exacta; otro valor da FUENTE_DESCONOCIDA sin imprimirlo", () => {
    for (const fuente of ["app_trii", "APP TRII", "MANUAL", "EXTRACTO", ""]) {
      expect(hallazgos(leer(csv(`2027-03-17,FICA,9761.7,${fuente}`))), fuente).toEqual([{ linea: 2, columna: "fuente", codigo: "FUENTE_DESCONOCIDA" }]);
    }
    expect(JSON.stringify(hallazgos(leer(csv("2027-03-17,FICA,9761.7,SECRETO"))))).not.toContain("SECRETO");
  });

  it("la misma fecha y especie dos veces: FILA_REPETIDA en la segunda; otra fecha u otra especie, no", () => {
    expect(hallazgos(leer(csv("2027-03-17,FICA,9761.7,APP_TRII", "2027-03-17,FICA,100,APP_TRII")))).toEqual([{ linea: 3, columna: null, codigo: "FILA_REPETIDA" }]);
    expect(hallazgos(leer(csv("2027-03-17,FICA,9761.7,APP_TRII", "2027-03-17,fica,100,APP_TRII")))).toEqual([{ linea: 3, columna: null, codigo: "FILA_REPETIDA" }]);
    expect(leer(csv("2027-03-17,FICA,9761.7,APP_TRII", "2027-03-18,FICA,100,APP_TRII", "2027-03-17,FICB,100,APP_TRII")).ok).toBe(true);
  });

  it("claveFila: fecha y especie", () => {
    expect(claveFila({ fecha: new Date("2027-03-17T00:00:00Z"), nemotecnico: "FICA" })).toBe("2027-03-17|FICA");
  });

  it("todo o nada: una fila mala y una buena rechazan el archivo entero", () => {
    const r = leer(csv("2027-03-17,FICA,9761.7,APP_TRII", "2027-03-18,FICA,-1,APP_TRII"));
    expect(r.ok).toBe(false);
    expect(hallazgos(r)).toHaveLength(1);
  });

  it("encabezado distinto, con columnas de más, de menos o en otro orden: ENCABEZADO_DISTINTO", () => {
    for (const enc of ["fecha,nemotecnico,neto", "fecha,nemotecnico,neto,fuente,extra", "fecha,neto,nemotecnico,fuente", "Fecha,nemotecnico,neto,fuente", "fecha, nemotecnico,neto,fuente"]) {
      expect(hallazgos(leer(bytes(`${enc}\n2027-03-17,FICA,9761.7,APP_TRII`)))).toEqual([{ linea: 1, columna: null, codigo: "ENCABEZADO_DISTINTO" }]);
    }
  });

  it("sin filas, demasiadas filas, demasiado grande, no UTF-8 y comilla sin cerrar", () => {
    expect(hallazgos(leer(bytes("fecha,nemotecnico,neto,fuente\n")))).toEqual([{ linea: 0, columna: null, codigo: "ARCHIVO_SIN_FILAS" }]);
    const muchas = Array.from({ length: MAX_FILAS_COMISION + 1 }, () => "2027-03-17,FICA,9761.7,APP_TRII");
    expect(hallazgos(leer(csv(...muchas)))).toEqual([{ linea: 0, columna: null, codigo: "DEMASIADAS_FILAS" }]);
    expect(hallazgos(leer(new Uint8Array(MAX_BYTES_COMISION + 1)))).toEqual([{ linea: 0, columna: null, codigo: "ARCHIVO_DEMASIADO_GRANDE" }]);
    expect(hallazgos(leer(new Uint8Array([0xff, 0xfe, 0x00])))).toEqual([{ linea: 0, columna: null, codigo: "CODIFICACION_NO_UTF8" }]);
    expect(hallazgos(leer(bytes('fecha,nemotecnico,neto,fuente\n"2027-03-17,FICA,9761.7,APP_TRII')))).toEqual([{ linea: 0, columna: null, codigo: "COMILLA_SIN_CERRAR" }]);
  });

  it("una fila con otra cantidad de celdas: COLUMNAS_DISTINTAS; un carácter invisible: CARACTER_NO_PERMITIDO", () => {
    expect(hallazgos(leer(csv("2027-03-17,FICA,9761.7")))).toEqual([{ linea: 2, columna: null, codigo: "COLUMNAS_DISTINTAS" }]);
    expect(hallazgos(leer(csv("2027-03-17,FICA,9761.7,APP_TRII​")))).toEqual([{ linea: 2, columna: "fuente", codigo: "CARACTER_NO_PERMITIDO" }]);
  });

  it("los hallazgos nunca llevan el valor de la celda", () => {
    const texto = JSON.stringify(hallazgos(leer(csv("2027-03-17,FICA,-48211.9371,SECRETO", "17/03/2027,FICB,9761.7,APP_TRII"))));
    for (const dato of ["48211", "SECRETO", "FICA", "FICB", "2027-03-17", "17/03/2027"]) expect(texto, dato).not.toContain(dato);
  });
});
