/**
 * `crearVersionConfigIa` con una base falsa (sin PostgreSQL): un error de la base que no es un choque ni un autor
 * inexistente se propaga tal cual, y la versión nueva no escribe el tope (columna inerte desde D-032). Lo demás lo
 * prueba la integración. Datos inventados.
 */
import { describe, expect, it } from "vitest";
import { crearVersionConfigIa } from "@/ia/config/crear";

const entrada = {
  modo: "apagado", ollamaHost: null, ollamaPuerto: null, temperaturaCentesimas: 0,
  tareas: { DIARIO: { activo: false, modeloLocal: null }, REGLAS: { activo: false, modeloLocal: null }, ESCENARIOS: { activo: false, modeloLocal: null }, SIMULACION: { activo: false, modeloLocal: null }, RECOMENDACION: { activo: false, modeloLocal: null } },
  modeloNube: "claude-opus-5-5", esfuerzoNube: "low", horaResumen: "19:00", limiteSegundos: 60, analisisDemanda: false, motivo: "Ficticio",
} as const;

describe("crearVersionConfigIa · un error de la base que no es suyo se propaga", () => {
  it("lanza el error original (la ruta lo vuelve un 500 genérico)", async () => {
    const error = new Error("fallo ficticio de la base");
    const db = { configIa: { findFirst: () => Promise.resolve(null), create: () => Promise.reject(error) } } as never;
    await expect(crearVersionConfigIa(db, entrada, { autorId: "u-1237", ultimaEsperada: 0 })).rejects.toBe(error);
  });
});

describe("crearVersionConfigIa · sin tope (D-032)", () => {
  it("la fila que se escribe no trae topeMensualUsd (la columna queda inerte)", async () => {
    let escrito: Record<string, unknown> = {};
    const db = { configIa: { findFirst: () => Promise.resolve(null), create: (a: { data: Record<string, unknown> }) => { escrito = a.data; return Promise.resolve({ version: 1 }); } } } as never;
    await expect(crearVersionConfigIa(db, entrada, { autorId: "u-1237", ultimaEsperada: 0 })).resolves.toEqual({ version: 1 });
    expect(Object.keys(escrito)).not.toContain("topeMensualUsd");
  });
});
