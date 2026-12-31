/** `origenPermitido`: igualdad exacta con VIGIA_ORIGEN. Las cabeceras Host y X-Forwarded-* no cambian nada. */
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { origenPermitido } from "@/acceso/origen";
import { leerPedido } from "@/acceso/pedido";

const ORIGEN = "https://vigia.example";

function configurar(rpId: string | undefined, origen: string | undefined) {
  vi.stubEnv("VIGIA_RP_ID", rpId);
  vi.stubEnv("VIGIA_ORIGEN", origen);
}

beforeEach(() => configurar("vigia.example", ORIGEN));
afterEach(() => void vi.unstubAllEnvs());

test("acepta el origen exacto", () => {
  expect(origenPermitido(ORIGEN)).toBe(true);
});

test.each([
  null,
  "null",
  "",
  `${ORIGEN}/`,
  `${ORIGEN}.otro.example`,
  `${ORIGEN}:8443`,
  "http://vigia.example",
  "https://app.vigia.example",
  "https://VIGIA.example",
  "https://otro.example",
  `${ORIGEN}, https://otro.example`,
])("rechaza %j", (origen) => {
  expect(origenPermitido(origen)).toBe(false);
});

describe("sin configuración", () => {
  test.each([
    ["falta todo", undefined, undefined],
    ["falta el RP ID", undefined, ORIGEN],
    ["falta el origen", "vigia.example", undefined],
    ["no sirve", "otro.example", ORIGEN],
  ])("%s: false", (_caso, rpId, origen) => {
    configurar(rpId, origen);
    expect(origenPermitido(ORIGEN)).toBe(false);
    expect(origenPermitido(null)).toBe(false);
  });
});

test.each([
  ["https://otro.example", "vigia.example", false],
  [ORIGEN, "otro.example", true],
])("con Origin %s y Host %s falsos decide solo Origin", async (origin, host, esperado) => {
  const pedido = new Request("https://otro.example/api/x", {
    method: "POST",
    headers: { Origin: origin, Host: host, "X-Forwarded-Host": host, "X-Forwarded-Proto": "https" },
  });

  expect(origenPermitido((await leerPedido(pedido)).origen)).toBe(esperado);
});
