import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";

const TITULO = "Comando ocupado";
const AGENTS = fileURLToPath(new URL("../../../AGENTS.md", import.meta.url));

describe("mensaje de comando ocupado", () => {
  test("CUENTAS_OCUPADAS nombra la sección «Comando ocupado»", () => {
    expect(CUENTAS_OCUPADAS).toContain(`«${TITULO}» en AGENTS.md`);
  });

  test("AGENTS.md tiene una sección con ese título", () => {
    const secciones = readFileSync(AGENTS, "utf8").split("\n");
    expect(secciones).toContain(`## ${TITULO}`);
  });
});
