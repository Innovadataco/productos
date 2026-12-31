/**
 * Candado de `.env.example` y de los scripts `cuenta:*`: las variables de acceso van comentadas, solo con `localhost` o
 * un nombre `.example` inventado, y los valores de ejemplo sirven. Este repo es público.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { leerConfiguracionDeAcceso } from "@/config/acceso";

const leer = (ruta: string) => readFileSync(new URL(`../../../${ruta}`, import.meta.url), "utf8");
const ejemplo = leer(".env.example");
const valoresDe = (variable: string) =>
  [...ejemplo.matchAll(new RegExp(`^(#?)\\s*${variable}=(\\S*)$`, "gm"))].map(([, comentada, valor]) => ({
    comentada: comentada === "#",
    valor: valor!,
  }));

describe(".env.example", () => {
  test("trae las dos variables comentadas: el caso local y el https con vigia.example", () => {
    const rp = valoresDe("VIGIA_RP_ID");
    const origenes = valoresDe("VIGIA_ORIGEN");
    expect(rp).toEqual(["localhost", "vigia.example"].map((valor) => ({ comentada: true, valor })));
    expect(origenes).toEqual(
      ["http://localhost:5011", "https://vigia.example"].map((valor) => ({ comentada: true, valor })),
    );
    for (const [i, { valor }] of rp.entries()) {
      expect(leerConfiguracionDeAcceso({ VIGIA_RP_ID: valor, VIGIA_ORIGEN: origenes[i]!.valor }).estado).toBe("lista");
    }
  });
});

describe("package.json", () => {
  const { scripts } = JSON.parse(leer("package.json")) as { scripts: Record<string, string> };

  test("solo trae los comandos de cuenta que existen", () => {
    expect(Object.entries(scripts).filter(([nombre]) => nombre.startsWith("cuenta:"))).toEqual([
      ["cuenta:alta-admin", "tsx src/comandos/principal.ts alta-admin"],
      ["cuenta:acceso", "tsx src/comandos/principal.ts acceso"],
      ["cuenta:llaves", "tsx src/comandos/principal.ts llaves"],
      ["cuenta:revocar-llaves", "tsx src/comandos/principal.ts revocar-llaves"],
      ["cuenta:baja", "tsx src/comandos/principal.ts baja-cuenta"],
      ["cuenta:purgar", "tsx src/comandos/principal.ts purgar"],
    ]);
  });
});
