// Candados del enganche de la compuerta (carga del Mac): cada lanzador debe pasar por ella ANTES de hacer nada.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const leer = (ruta: string) => readFileSync(path.join(RAIZ, ruta), "utf8");

describe("enganche de la compuerta", () => {
  it("playwright.config.ts la corre al cargarse, antes de definir el webServer (que siembra la base)", () => {
    const src = leer("playwright.config.ts");
    expect(src).toContain("scripts/compuerta/cli.mjs");
    expect(src.indexOf("scripts/compuerta/cli.mjs")).toBeLessThan(src.indexOf("defineConfig({"));
    // Los workers también cargan el archivo: solo el proceso principal espera.
    expect(src).toContain("TEST_WORKER_INDEX");
  });

  it("vitest.config.ts la declara como globalSetup", () => {
    const src = leer("vitest.config.ts");
    expect(src).toMatch(/globalSetup:\s*\[\s*"\.\/scripts\/compuerta\/global-setup-vitest\.ts"\s*\]/);
  });

  it("el globalSetup de vitest solo espera con la suite completa", () => {
    const src = leer("scripts/compuerta/global-setup-vitest.ts");
    expect(src).toContain("esSuiteCompleta");
    expect(src).toContain("exigirCompuerta");
  });

  it("scripts/integracion.mjs la corre antes del migrate reset", () => {
    const src = leer("scripts/integracion.mjs");
    const iCompuerta = src.indexOf("await exigirCompuerta()");
    expect(iCompuerta).toBeGreaterThan(-1);
    expect(iCompuerta).toBeLessThan(src.indexOf('const pasos = ['));
    expect(iCompuerta).toBeLessThan(src.indexOf('"migrate", "reset"'));
  });

  it("el módulo no usa vm.loadavg ni os.loadavg (la inflan las esperas de disco)", () => {
    const src = leer("scripts/compuerta/compuerta.mjs");
    expect(src).not.toMatch(/loadavg/i);
    expect(src).not.toMatch(/Load Avg/i);
  });

  it("no hay variable de entorno propia para saltarla", () => {
    const src = leer("scripts/compuerta/compuerta.mjs");
    expect(src).not.toMatch(/process\.env\.\w*(SALTAR|OMITIR|SKIP|BYPASS)\w*/i);
    expect(src).not.toMatch(/\.(SALTAR|OMITIR|SKIP|BYPASS)\w*/i);
  });

  it("la compuerta nunca mata procesos", () => {
    const src = leer("scripts/compuerta/compuerta.mjs");
    expect(src).not.toMatch(/\.kill\(|process\.kill|pkill|killall/);
  });
});

const temporales: string[] = [];
afterAll(() => temporales.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe("scripts/integracion.mjs: si la compuerta no pasa, no toca la base", () => {
  it("sale con el código de la compuerta antes de llamar a prisma o vitest", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "inv-008-compuerta-"));
    temporales.push(dir);
    mkdirSync(path.join(dir, "scripts", "compuerta"), { recursive: true });
    mkdirSync(path.join(dir, "scripts", "candado"), { recursive: true });
    copyFileSync(path.join(RAIZ, "scripts", "integracion.mjs"), path.join(dir, "scripts", "integracion.mjs"));
    copyFileSync(path.join(RAIZ, "scripts", "candado", "candado.mjs"), path.join(dir, "scripts", "candado", "candado.mjs"));
    // Compuerta falsa que no pasa: sale con 7. Sin node_modules/.bin: si se llegara a prisma, el código sería otro.
    writeFileSync(
      path.join(dir, "scripts", "compuerta", "compuerta.mjs"),
      'export async function exigirCompuerta() { console.error("compuerta falsa: no pasa"); process.exit(7); }\n',
    );
    const r = await new Promise<{ status: number | null; stderr: string }>((ok) => {
      const hijo = spawn(process.execPath, ["scripts/integracion.mjs"], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "", DATABASE_URL_TEST: "postgresql://u:p@localhost:5438/x_test" } as unknown as NodeJS.ProcessEnv,
      });
      let stderr = "";
      hijo.stderr.on("data", (c: Buffer) => (stderr += c));
      hijo.on("close", (status) => ok({ status, stderr }));
    });
    expect(r.status).toBe(7);
    expect(r.stderr).toContain("compuerta falsa");
  });
});

describe("playwright.config.ts cargado dentro de vitest no mide la compuerta", () => {
  // Carga la configuración real en un proceso hijo cuyo cwd tiene una compuerta falsa que deja una marca.
  async function cargarConfig(env: Record<string, string>): Promise<{ status: number | null; marca: boolean; stderr: string }> {
    const dir = mkdtempSync(path.join(tmpdir(), "inv-008-enganche-"));
    temporales.push(dir);
    mkdirSync(path.join(dir, "scripts", "compuerta"), { recursive: true });
    const marca = path.join(dir, "marca.txt");
    writeFileSync(
      path.join(dir, "scripts", "compuerta", "cli.mjs"),
      `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marca)}, "invocada");\n`,
    );
    const cargador = path.join(dir, "cargar.mts");
    writeFileSync(cargador, `await import(${JSON.stringify(path.join(RAIZ, "playwright.config.ts"))});\n`);
    const r = await new Promise<{ status: number | null; stderr: string }>((ok) => {
      const hijo = spawn(path.join(RAIZ, "node_modules", ".bin", "tsx"), [cargador], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "", HOME: dir, ...env } as unknown as NodeJS.ProcessEnv,
      });
      let stderr = "";
      hijo.stderr.on("data", (c: Buffer) => (stderr += c));
      hijo.on("close", (status) => ok({ status, stderr }));
    });
    return { ...r, marca: existsSync(marca) };
  }

  it("con VITEST definido no invoca scripts/compuerta/cli.mjs", async () => {
    const r = await cargarConfig({ VITEST: "true" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
    expect(r.marca).toBe(false);
  }, 30_000);

  it("control: sin VITEST (y sin CI) la corrida real sí la invoca", async () => {
    const r = await cargarConfig({});
    // HOME es el directorio temporal: el candado de e2e (que se toma después de la compuerta) no toca el real.
    expect(r.stderr).not.toMatch(/error/i);
    expect(r.status).toBe(0);
    expect(r.marca).toBe(true);
  }, 30_000);

  it("la condición es process.env.VITEST y no hay otra variable propia", () => {
    const src = leer("playwright.config.ts");
    expect(src).toContain("process.env.VITEST");
  });
});
