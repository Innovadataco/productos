/** La llave de la huella de números: solo del agente y sin omisión. */
import { randomBytes } from "node:crypto";
import { expect, test } from "vitest";
import { huellaDeNumero, leerLlaveDeNumero } from "@/agente/aviso-destino/numero";
import { numeroDePrueba } from "../../apoyo/numeros";

test("lee 32 bytes en base64", () => {
  const llave = randomBytes(32);
  expect(leerLlaveDeNumero({ VIGIA_LLAVE_AVISO_NUMERO: llave.toString("base64") })).toEqual(llave);
});

test.each([undefined, "", "corta", randomBytes(16).toString("base64")])("sin una llave válida (%s) no arranca", (valor) => {
  expect(() => leerLlaveDeNumero({ VIGIA_LLAVE_AVISO_NUMERO: valor })).toThrow("Falta VIGIA_LLAVE_AVISO_NUMERO");
});

test("la huella depende de la llave y del número", () => {
  const llave = randomBytes(32);
  const huella = huellaDeNumero(numeroDePrueba(1), llave);
  expect(huella).toHaveLength(32);
  expect(huellaDeNumero(numeroDePrueba(2), llave)).not.toEqual(huella);
  expect(huellaDeNumero(numeroDePrueba(1), randomBytes(32))).not.toEqual(huella);
});
