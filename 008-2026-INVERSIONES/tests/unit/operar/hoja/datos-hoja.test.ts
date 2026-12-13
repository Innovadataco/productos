// HOJA-SEC A1 + M1 · el ÚNICO punto de entrada de la hoja (src/app/operar/hoja/datos.ts):
//  - exige al dueño ANTES de cualquier otra cosa (la familia recibe 404 y no se lee nada); si `exigirDueno` lanza (redirect o notFound), pasa;
//  - valida el formato de `?especie=` antes de la base (lo inválido es «no encontrada», sin leer);
//  - captura TODO error de lectura, lo registra con `registrarFalloDeBase` (solo el código) y devuelve
//    {tipo: "ERROR", codigo: "LECTURA_FALLIDA"}, sin `error.message` (puede traer la URL de la base). Datos inventados.
import { Prisma, type PrismaClient } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatosEspecie } from "@/operar/hoja/tipos";

const exigirDueno = vi.hoisted(() => vi.fn());
const leerEspecie = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDueno }));
vi.mock("@/operar/hoja/leer", () => ({ leerEspecie }));

import { datosDeHoja } from "@/app/operar/hoja/datos";

const BASE = { soy: "la base" } as unknown as PrismaClient;
const HOY = new Date("2027-06-15T00:00:00.000Z");
const CUID = "cm0000000000000000000id01";
const DUENO = { id: "u-fict-1", email: "dueno@ejemplo.invalid", rol: "DUENO" };
const DATOS = { soy: "los datos de la especie" } as unknown as DatosEspecie;
const SECRETO = "postgresql://usuario:clave-ficticia@servidor.invalid:5438/inv";

let registro: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  exigirDueno.mockResolvedValue(DUENO);
  leerEspecie.mockResolvedValue(DATOS);
  registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  exigirDueno.mockReset();
  leerEspecie.mockReset();
  vi.restoreAllMocks();
});

const registrado = (): string => registro.mock.calls.flat().map(String).join("\n");

describe("datosDeHoja · el dueño primero", () => {
  it("exige al dueño antes de leer y le pasa su usuario al lector", async () => {
    const orden: string[] = [];
    exigirDueno.mockImplementation(async () => (orden.push("exigirDueno"), DUENO));
    leerEspecie.mockImplementation(async () => (orden.push("leerEspecie"), DATOS));
    expect(await datosDeHoja(BASE, CUID, HOY)).toEqual({ tipo: "OK", valor: DATOS });
    expect(orden).toEqual(["exigirDueno", "leerEspecie"]);
    expect(leerEspecie).toHaveBeenCalledWith(BASE, DUENO, CUID, HOY);
  });

  it("si exigirDueno lanza (404 de la familia o redirección), se propaga tal cual y no se lee nada ni se registra", async () => {
    const parada = new Error("NEXT_NOT_FOUND");
    exigirDueno.mockRejectedValue(parada);
    await expect(datosDeHoja(BASE, CUID, HOY)).rejects.toBe(parada);
    expect(leerEspecie).not.toHaveBeenCalled();
    expect(registro).not.toHaveBeenCalled();
  });

  it("exige al dueño también cuando la especie es inválida (no se distingue nada a quien no lo es)", async () => {
    exigirDueno.mockRejectedValue(new Error("NEXT_NOT_FOUND"));
    await expect(datosDeHoja(BASE, "mal formato!", HOY)).rejects.toThrow("NEXT_NOT_FOUND");
  });
});

describe("datosDeHoja · el formato de ?especie= antes de la base", () => {
  it.each([
    ["sin parámetro", undefined],
    ["vacío", ""],
    ["una comilla", `${CUID}'`],
    ["demasiado largo", "a".repeat(33)],
    ["mayúsculas", CUID.toUpperCase()],
    ["el parámetro repetido (arreglo)", [CUID, CUID]],
    ["un objeto", { id: CUID }],
    ["null", null],
  ])("%s: «especie no encontrada» y no se lee", async (_nombre, especie) => {
    expect(await datosDeHoja(BASE, especie, HOY)).toEqual({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
    expect(leerEspecie).not.toHaveBeenCalled();
  });

  it("un id válido que no existe (el lector da null): «especie no encontrada»", async () => {
    leerEspecie.mockResolvedValue(null);
    expect(await datosDeHoja(BASE, CUID, HOY)).toEqual({ tipo: "ERROR", codigo: "ESPECIE_NO_ENCONTRADA" });
  });
});

describe("datosDeHoja · un fallo de lectura", () => {
  it("devuelve LECTURA_FALLIDA y nada más: ni el mensaje, ni la URL de la base, en ninguna parte del resultado", async () => {
    leerEspecie.mockRejectedValue(new Error(`no conecta a ${SECRETO}`));
    const r = await datosDeHoja(BASE, CUID, HOY);
    expect(r).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(JSON.stringify(r)).not.toMatch(/postgres|clave-ficticia|conecta/);
  });

  it("lo registra con registrarFalloDeBase: solo el origen y el código, nunca el mensaje", async () => {
    const error = new Prisma.PrismaClientKnownRequestError(`falló ${SECRETO}`, { code: "P1001", clientVersion: "test" });
    leerEspecie.mockRejectedValue(error);
    await datosDeHoja(BASE, CUID, HOY);
    expect(registro).toHaveBeenCalledTimes(1);
    expect(registrado()).toBe("[operar-hoja] no se pudo leer la base (código: P1001)");
    expect(registrado()).not.toMatch(/postgres|clave-ficticia/);
  });

  it("un error que no es de Prisma (un RangeError, un TypeError) también se captura y se registra por su nombre, como fallo de cálculo y no de la base", async () => {
    leerEspecie.mockRejectedValue(new RangeError(`hoy inválido ${SECRETO}`));
    expect(await datosDeHoja(BASE, CUID, HOY)).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(registrado()).toBe("[operar-hoja] no se pudo calcular (código: RangeError)");
  });

  it("algo que no es un Error (un texto, null) tampoco rompe el registro ni se filtra", async () => {
    leerEspecie.mockRejectedValue(SECRETO);
    expect(await datosDeHoja(BASE, CUID, HOY)).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
    expect(registrado()).not.toMatch(/postgres|clave-ficticia/);
    leerEspecie.mockRejectedValue(null);
    expect(await datosDeHoja(BASE, CUID, HOY)).toEqual({ tipo: "ERROR", codigo: "LECTURA_FALLIDA" });
  });
});
