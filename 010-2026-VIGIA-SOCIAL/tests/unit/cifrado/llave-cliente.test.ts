/** La llave de datos de cada cliente, envuelta con la maestra y atada a su cliente y versión. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import {
  abrirLlaveCliente,
  cifrarDato,
  descifrarDato,
  generarLlaveCliente,
  type LugarDelDato,
} from "@/cifrado/llave-cliente";
import { descifrar } from "@/cifrado/sobre";

const uuidDe = (digito: string): string => [8, 4, 4, 4, 12].map((largo) => digito.repeat(largo)).join("-");
const CLIENTE_A = uuidDe("c");
const CLIENTE_B = uuidDe("d");

const lugar = (clienteId: string, resto: Partial<LugarDelDato> = {}): LugarDelDato => ({
  clienteId,
  version: 1,
  tabla: "tabla_inventada",
  campo: "texto",
  filaId: uuidDe("2"),
  ...resto,
});

const llavero = { activa: "v2", claves: new Map([["v1", randomBytes(32)], ["v2", randomBytes(32)]]) };

function llaveDe(cliente: string, version = 1) {
  const { sobre, kidMaestra } = generarLlaveCliente(cliente, version, llavero);
  return { sobre, kidMaestra, llave: abrirLlaveCliente(cliente, version, sobre, llavero) };
}

describe("llave de cliente", () => {
  test("es de 32 bytes, distinta cada vez y envuelta con la maestra activa", () => {
    const a = llaveDe(CLIENTE_A);
    expect(a.llave).toHaveLength(32);
    expect(a.llave).not.toEqual(llaveDe(CLIENTE_A).llave);
    expect([a.kidMaestra, a.sobre.kid]).toEqual(["v2", "v2"]);
  });

  test("el AAD es exactamente vs010|llave_cliente|<cliente>|<versión>", () => {
    const { sobre, llave } = llaveDe(CLIENTE_A, 3);
    expect(descifrar(sobre, `vs010|llave_cliente|${CLIENTE_A}|3`, llavero.claves.get("v2")!)).toEqual(llave);
  });

  test("el dato va y vuelve, con el AAD vs010|dato|<cliente>|<versión>|<tabla>|<campo>|<fila>", () => {
    const { llave } = llaveDe(CLIENTE_A);
    const sobre = cifrarDato("dato inventado ñ 🙂", lugar(CLIENTE_A), llave);
    expect(descifrarDato(sobre, lugar(CLIENTE_A), llave)).toBe("dato inventado ñ 🙂");
    expect(sobre.kid).toBe("v1");
    const aad = `vs010|dato|${CLIENTE_A}|1|tabla_inventada|texto|${uuidDe("2")}`;
    expect(descifrar(sobre, aad, llave).toString("utf8")).toBe("dato inventado ñ 🙂");
  });

  test.each([
    ["campo", { campo: "titulo" }],
    ["tabla", { tabla: "otra_tabla" }],
    ["fila", { filaId: uuidDe("3") }],
  ])("un sobre movido a otro lugar (%s) no abre", (_que, cambio) => {
    const { llave } = llaveDe(CLIENTE_A);
    const sobre = cifrarDato("dato inventado", lugar(CLIENTE_A), llave);
    expect(() => descifrarDato(sobre, lugar(CLIENTE_A, cambio), llave)).toThrow(/autenticar/);
  });

  test("dos campos de la misma fila intercambiados no abren", () => {
    const { llave } = llaveDe(CLIENTE_A);
    const uno = cifrarDato("uno", lugar(CLIENTE_A, { campo: "titulo" }), llave);
    const otro = cifrarDato("otro", lugar(CLIENTE_A, { campo: "texto" }), llave);
    expect(() => descifrarDato(uno, lugar(CLIENTE_A, { campo: "texto" }), llave)).toThrow(/autenticar/);
    expect(() => descifrarDato(otro, lugar(CLIENTE_A, { campo: "titulo" }), llave)).toThrow(/autenticar/);
  });

  test.each([
    ["una tabla con el separador", { tabla: "a|b" }],
    ["un campo vacío", { campo: "" }],
    ["un campo en mayúsculas", { campo: "Texto" }],
    ["una fila que no es uuid", { filaId: "fila" }],
  ])("rechaza %s", (_que, cambio) => {
    const { llave } = llaveDe(CLIENTE_A);
    expect(() => cifrarDato("x", lugar(CLIENTE_A, cambio), llave)).toThrow(/tabla|campo|uuid/);
  });

  test("el id en mayúsculas es el mismo cliente", () => {
    const { sobre } = llaveDe(CLIENTE_A);
    expect(() => abrirLlaveCliente(CLIENTE_A.toUpperCase(), 1, sobre, llavero)).not.toThrow();
  });

  // Prueba 5 de aceptación.
  test("prueba 5: lo de un cliente no abre con la llave ni con el nombre del otro", () => {
    const a = llaveDe(CLIENTE_A);
    const b = llaveDe(CLIENTE_B);
    const dato = cifrarDato("de A", lugar(CLIENTE_A), a.llave);
    expect(a.llave).not.toEqual(b.llave);
    expect(() => descifrarDato(dato, lugar(CLIENTE_A), b.llave)).toThrow(/autenticar/);
    expect(() => descifrarDato(dato, lugar(CLIENTE_B), a.llave)).toThrow(/autenticar/);
    expect(() => abrirLlaveCliente(CLIENTE_B, 1, a.sobre, llavero)).toThrow(/autenticar/);
    expect(() => abrirLlaveCliente(CLIENTE_A, 2, a.sobre, llavero)).toThrow(/autenticar/);
  });

  test("una llave destruida no se abre", () => {
    expect(() => abrirLlaveCliente(CLIENTE_A, 1, null, llavero)).toThrow(/destruida/);
  });

  test("sin la maestra con la que se envolvió no se abre", () => {
    const { sobre } = llaveDe(CLIENTE_A);
    const sinElla = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
    expect(() => abrirLlaveCliente(CLIENTE_A, 1, sobre, sinElla)).toThrow(/v2/);
    expect(() => generarLlaveCliente(CLIENTE_A, 1, { activa: "v9", claves: new Map() })).toThrow(/v9/);
  });

  test.each([
    ["cliente que no es uuid", "nadie", 1],
    ["versión cero", CLIENTE_A, 0],
    ["versión con decimales", CLIENTE_A, 1.5],
  ])("rechaza un %s", (_caso, cliente, version) => {
    expect(() => generarLlaveCliente(cliente, version, llavero)).toThrow(/uuid|versión/);
  });
});
