/** Lo que se le exige a la persona vigilada antes de cifrarla y al abrirla. Nombres inventados. */
import { describe, expect, test, vi } from "vitest";
import { abrirPersona, guardarPersona, type LlaveAbierta } from "@/analisis/persona";
import { cifrarDato } from "@/cifrado/llave-cliente";
import type { Transaccion } from "@/db/con-cliente";

const CLIENTE = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const FILA = "11111111-1111-4111-8111-111111111111";
const LLAVE: LlaveAbierta = { clienteId: CLIENTE, version: 1, llave: Buffer.alloc(32, 7) };
const CONECTADA = { xId: "700", usuario: "ejemplo_uno" };

const guardada = (contenido: string, campo = "sobre") => ({
  id: FILA,
  cuentaXId: "700",
  llaveVersion: 1,
  sobre: cifrarDato(contenido, { clienteId: CLIENTE, version: 1, tabla: "persona_vigilada", campo, filaId: FILA }, LLAVE.llave),
});

const MALAS: Array<[string, unknown]> = [
  ["sin nombres", { alias: [], cuentas: [] }],
  ["un nombre vacío", { alias: ["Persona Ficticia", "  "], cuentas: [] }],
  ["una cuenta vacía", { alias: ["Persona Ficticia"], cuentas: [""] }],
  ["un nombre que no es texto", { alias: [7], cuentas: [] }],
  ["sin cuentas", { alias: ["Persona Ficticia"] }],
  ["nula", null],
];

describe("la persona vigilada", () => {
  test.each(MALAS)("guardar rechaza %s sin tocar la base", async (_nombre, persona) => {
    const tx = { $queryRaw: vi.fn(), $executeRaw: vi.fn() };
    const carga = { llave: LLAVE, cuentaXId: "700", autorId: FILA, persona: persona as never };
    await expect(guardarPersona(tx as unknown as Transaccion, carga)).rejects.toThrow(/al menos un nombre/);
    expect(tx.$queryRaw).not.toHaveBeenCalled();
    expect(tx.$executeRaw).not.toHaveBeenCalled();
  });

  test.each(MALAS)("abrir rechaza %s: sin nombres, el texto llegaría al modelo con el nombre en claro", (_nombre, persona) => {
    expect(() => abrirPersona(guardada(JSON.stringify(persona)), LLAVE, CONECTADA)).toThrow(/al menos un nombre/);
  });

  test("no abre un sobre hecho para otro campo ni para otro cliente", () => {
    const buena = JSON.stringify({ alias: ["Persona Ficticia"], cuentas: [] });
    expect(() => abrirPersona(guardada(buena, "alias"), LLAVE, CONECTADA)).toThrow();
    const otro = { ...LLAVE, clienteId: "dddddddd-dddd-dddd-dddd-dddddddddddd" };
    expect(() => abrirPersona(guardada(buena), otro, CONECTADA)).toThrow();
    expect(abrirPersona(guardada(buena), LLAVE, CONECTADA)).toEqual({ alias: ["Persona Ficticia"], cuentas: ["ejemplo_uno"] });
  });
});
