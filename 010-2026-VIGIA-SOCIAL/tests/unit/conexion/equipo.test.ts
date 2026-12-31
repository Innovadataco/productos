/** F4: el servidor decide «celular» o «computador» con el `User-Agent`. */
import { describe, expect, test } from "vitest";
import { equipoDe } from "@/conexion/entrada/equipo";

describe("qué equipo es", () => {
  test.each([
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) Safari/604.1", "celular"],
    ["Mozilla/5.0 (Linux; Android 15) Chrome/130.0 Mobile Safari/537.36", "celular"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15", "computador"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0", "computador"],
    ["", "computador"],
    [null, "computador"],
  ])("%j es %s", (agente, equipo) => {
    expect(equipoDe(agente)).toBe(equipo);
  });
});
