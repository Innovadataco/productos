/** La huella del código que guarda la web: atada a la llave del cliente, a la persona y a la solicitud. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { huellaDeCodigo } from "@/avisos/codigo";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const DATOS = { clienteId: id(1), usuarioId: id(2), solicitudId: id(3), codigo: "012345" };
const LLAVE = randomBytes(32);

describe("huellaDeCodigo", () => {
  test("son 32 bytes, iguales para lo mismo, sin importar las mayúsculas del id", () => {
    const huella = huellaDeCodigo(DATOS, LLAVE);
    expect(huella).toHaveLength(32);
    expect(huellaDeCodigo({ ...DATOS, clienteId: DATOS.clienteId.toUpperCase() }, LLAVE)).toEqual(huella);
  });

  test.each([
    ["clienteId", id(4)],
    ["usuarioId", id(4)],
    ["solicitudId", id(4)],
    ["codigo", "012346"],
  ])("cambia con %s", (campo, valor) => {
    expect(huellaDeCodigo({ ...DATOS, [campo]: valor }, LLAVE)).not.toEqual(huellaDeCodigo(DATOS, LLAVE));
  });

  test("cambia con la llave del cliente", () => {
    expect(huellaDeCodigo(DATOS, randomBytes(32))).not.toEqual(huellaDeCodigo(DATOS, LLAVE));
  });

  test.each(["", "12345", "1234567", "12345a", "12 456"])("no calcula la de «%s»", (codigo) => {
    expect(() => huellaDeCodigo({ ...DATOS, codigo }, LLAVE)).toThrow("El código son 6 números.");
  });

  test("exige una llave de 32 bytes", () => {
    expect(() => huellaDeCodigo(DATOS, randomBytes(16))).toThrow("No se puede comprobar el código.");
  });
});
