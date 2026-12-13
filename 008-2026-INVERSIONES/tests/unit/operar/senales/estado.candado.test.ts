// D-039 · candado: el color ROJO y el estado AVISO solo se arman en construir.ts (y se tipan en tipos.ts). E2' A4: el detector atrapa CUALQUIER «AVISO» o «ROJO» entre comillas (también un
// `const e = "AVISO" as const;` suelto, que la regex de antes no veía) y el barrido, recursivo, cubre ahora también los consumidores: senales-servidor, guardadas, pantalla, app/operar y app/api/operar.
// «SIN_AVISO» y «AVISO_X» no se marcan. Quedan FUERA a propósito servicio-alertas/bucle.ts y servicio-precios/corrida.ts (otro «AVISO», el de las corridas): un control lo fija.
// Con control positivo por forma. Rojo primero: la regex de antes (`estado: "AVISO"`) y el barrido de solo senales/ no atrapaban el literal suelto ni los consumidores.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(process.cwd(), "src");
/** Los directorios que se barren (relativos a src/). */
const ALCANCE = ["operar/senales", "operar/senales-servidor", "operar/guardadas", "operar/pantalla", "app/operar", "app/api/operar"] as const;
/** Los únicos archivos (relativos a src/) donde «ROJO» y «AVISO» pueden aparecer. */
const PERMITIDOS = new Set(["operar/senales/construir.ts", "operar/senales/tipos.ts"]);
/** Un «ROJO» o «AVISO» entre comillas (simples, dobles o backtick), y `estado: 'AVISO` con espacios antes de los dos puntos. `"SIN_AVISO"` y `"AVISO_X"` no coinciden. */
const LITERAL = /['"`](?:ROJO|AVISO)['"`]|estado\s*:\s*['"`]AVISO/;

const infractores = (archivos: ReadonlyArray<readonly [string, string]>): string[] => archivos.filter(([ruta, texto]) => !PERMITIDOS.has(ruta) && LITERAL.test(texto)).map(([ruta]) => ruta);

function archivosDe(dir: string, base: string = SRC): ReadonlyArray<readonly [string, string]> {
  const raiz = join(base, dir);
  if (!existsSync(raiz)) return [];
  return (readdirSync(raiz, { recursive: true }) as string[])
    .filter((f) => /\.tsx?$/.test(f))
    .map((f): readonly [string, string] => [`${dir}/${f}`, readFileSync(join(raiz, f), "utf8")]);
}

describe("candado · color y estado de aviso", () => {
  const reales = ALCANCE.flatMap((d) => archivosDe(d));
  it("el barrido ve las señales (con subcarpetas) y los consumidores", () => {
    const rutas = reales.map(([r]) => r);
    expect(rutas).toEqual(expect.arrayContaining(["operar/senales/construir.ts", "operar/senales/tipos.ts", "operar/senales/dividendo.ts", "operar/guardadas/fila.ts", "operar/pantalla/entrada.ts"]));
    expect(rutas.some((r) => r.startsWith("app/operar/") && r.endsWith(".tsx"))).toBe(true);
    expect(rutas.some((r) => r.startsWith("app/api/operar/"))).toBe(true);
  });
  it("todos los directorios del alcance existen (senales-servidor lo crea el lector de E2')", () => {
    for (const dir of ALCANCE) expect(existsSync(join(SRC, dir)), dir).toBe(true);
  });
  it('«ROJO» y «AVISO» entre comillas solo aparecen en construir.ts y tipos.ts', () => {
    expect(infractores(reales)).toEqual([]);
    expect(reales.filter(([, t]) => LITERAL.test(t)).map(([r]) => r).sort()).toEqual(["operar/senales/construir.ts", "operar/senales/tipos.ts"]);
  });
  it("CONTROL POSITIVO · un literal plantado en otro archivo, en una subcarpeta o en un .tsx, lo pone en rojo", () => {
    expect(infractores([["operar/senales/dividendo.ts", 'return { estado: "AVISO", color: "ROJO" };']])).toEqual(["operar/senales/dividendo.ts"]);
    expect(infractores([["operar/senales/sub/puntas.ts", 'const c = "ROJO";']])).toEqual(["operar/senales/sub/puntas.ts"]);
    expect(infractores([["app/operar/Decision.tsx", 'const c = "ROJO";']])).toEqual(["app/operar/Decision.tsx"]);
    expect(infractores([["operar/senales/construir.ts", 'const c = "ROJO";']])).toEqual([]);
    for (const forma of ["const c = 'ROJO';", "const c = `ROJO`;", 'x = { estado : "AVISO" }', "x = { estado: 'AVISO' }", "x = { estado\t:\n`AVISO` }"]) {
      expect(infractores([["operar/guardadas/otro.ts", forma]]), forma).toEqual(["operar/guardadas/otro.ts"]);
    }
  });
  it('CONTROL POSITIVO (hueco de antes) · un «AVISO» SUELTO, sin `estado:`, también lo atrapa', () => {
    for (const forma of ['const e = "AVISO" as const;', "if (s.estado === 'AVISO') return;", 'const E = ["AVISO", "SIN_AVISO"];', "const e = `AVISO`;"]) {
      expect(infractores([["operar/senales-servidor/ensamblar.ts", forma]]), forma).toEqual(["operar/senales-servidor/ensamblar.ts"]);
    }
  });
  it('CONTROL NEGATIVO · «SIN_AVISO», «AVISO_X» y la palabra en un comentario no se marcan', () => {
    for (const forma of ['const e = "SIN_AVISO";', 'const e = "AVISO_X";', "// con AVISO (rojo) si pasa", 'const avisoPunta = "x";']) {
      expect(infractores([["operar/guardadas/otro.ts", forma]]), forma).toEqual([]);
    }
  });
  it("el alcance deja FUERA a propósito servicio-alertas/bucle.ts y servicio-precios/corrida.ts: son otro «AVISO» (el de las corridas)", () => {
    for (const fuera of ["servicio-alertas/bucle.ts", "servicio-precios/corrida.ts"]) {
      expect(ALCANCE.some((d) => fuera.startsWith(`${d}/`))).toBe(false);
      expect(LITERAL.test(readFileSync(join(SRC, fuera), "utf8")), fuera).toBe(true);
    }
  });
  it("CONTROL POSITIVO DEL BARRIDO · un «AVISO» suelto plantado en una subcarpeta honda de un consumidor se encuentra", () => {
    const raiz = mkdtempSync(join(tmpdir(), "estado-candado-"));
    try {
      mkdirSync(join(raiz, "app/api/operar/sub/hondo"), { recursive: true });
      writeFileSync(join(raiz, "app/api/operar/sub/hondo/x.ts"), 'export const e = "AVISO" as const;\n');
      expect(infractores(archivosDe("app/api/operar", raiz))).toEqual(["app/api/operar/sub/hondo/x.ts"]);
    } finally {
      rmSync(raiz, { recursive: true, force: true });
    }
  });
});
