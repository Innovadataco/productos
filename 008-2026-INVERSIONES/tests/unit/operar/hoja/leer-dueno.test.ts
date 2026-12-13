// HOJA-SEC A1 · `leerEspecie` exige al DUEÑO antes de abrir la transacción: la familia entra a /operar en solo lectura (exigirSesion),
// pero la hoja de vida es del dueño. Quien no es dueño recibe null y la base ni se toca. Falla cerrada: solo el valor exacto DUENO.
// La base es un doble que cuenta las veces que se abre una transacción. Datos inventados.
import type { PrismaClient } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { leerEspecie } from "@/operar/hoja/leer";

const HOY = new Date("2027-06-15T00:00:00.000Z");
const ID = "cm0000000000000000000id01";

function baseDoble() {
  const transaccion = vi.fn().mockResolvedValue(null);
  const base = new Proxy({ $transaction: transaccion }, {
    get(objetivo, clave) {
      if (clave === "$transaction") return transaccion;
      throw new Error(`la base no se toca fuera de la transacción: ${String(clave)}`);
    },
  });
  return { base: base as unknown as PrismaClient, transaccion };
}

describe("leerEspecie · solo el dueño", () => {
  it.each([
    ["la familia", { rol: "FAMILIA" }],
    ["un rol que no existe", { rol: "ADMIN" }],
    ["el rol en minúscula", { rol: "dueno" }],
    ["el rol vacío", { rol: "" }],
  ])("%s: da null y no abre la transacción", async (_nombre, usuario) => {
    const { base, transaccion } = baseDoble();
    expect(await leerEspecie(base, usuario, ID, HOY)).toBeNull();
    expect(transaccion).not.toHaveBeenCalled();
  });

  it.each([["null", null], ["undefined", undefined], ["un texto", "DUENO"], ["un objeto sin rol", {}]])("sin usuario válido (%s): null y sin transacción", async (_nombre, usuario) => {
    const { base, transaccion } = baseDoble();
    expect(await leerEspecie(base, usuario as never, ID, HOY)).toBeNull();
    expect(transaccion).not.toHaveBeenCalled();
  });

  it("el dueño sí: abre UNA transacción y devuelve lo que lee", async () => {
    const { base, transaccion } = baseDoble();
    expect(await leerEspecie(base, { rol: "DUENO" }, ID, HOY)).toBeNull();
    expect(transaccion).toHaveBeenCalledTimes(1);
  });

  it("la familia con un hoy inválido recibe null (no se entera de nada); el dueño, el RangeError", async () => {
    const { base } = baseDoble();
    const malHoy = new Date("2027-06-15T10:00:00Z");
    expect(await leerEspecie(base, { rol: "FAMILIA" }, ID, malHoy)).toBeNull();
    await expect(leerEspecie(base, { rol: "DUENO" }, ID, malHoy)).rejects.toBeInstanceOf(RangeError);
  });
});
