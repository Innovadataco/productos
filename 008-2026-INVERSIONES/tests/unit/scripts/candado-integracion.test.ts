// Candado de integración (pedido de Fábrica, 28-11): una sola suite de integración a la vez (inversiones_test es compartida
// y scripts/integracion.mjs hace un migrate reset). Mismo módulo que el de e2e, con otro nombre. Siempre con directorio temporal.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { engancharCandado, rutaCandado, tomarCandado, variableDueno } from "../../../scripts/candado/candado.mjs";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const MODULO = path.join(RAIZ, "scripts", "candado", "candado.mjs");
const temporales: string[] = [];
afterAll(() => temporales.forEach((d) => rmSync(d, { recursive: true, force: true })));
const nuevoBase = () => {
  const base = mkdtempSync(path.join(tmpdir(), "inv-008-candado-int-"));
  temporales.push(base);
  return base;
};
const nuevoDir = (nombre = "integracion") => path.join(nuevoBase(), `${nombre}.lock`);
const DARWIN = { env: {} as Record<string, string | undefined>, platform: "darwin" };
const sinEspera = () => {
  throw new Error("no debía esperar");
};

describe("candado de integración: ruta y variable", () => {
  it("la ruta es ~/.cache/inv-008/integracion.lock (la del script manual) y la de e2e no cambia", () => {
    expect(rutaCandado("integracion")).toBe(path.join(homedir(), ".cache", "inv-008", "integracion.lock"));
    expect(rutaCandado()).toBe(path.join(homedir(), ".cache", "inv-008", "e2e.lock"));
    expect(rutaCandado("e2e")).toBe(rutaCandado());
  });

  it("la variable del dueño es INV_INTEGRACION_CANDADO_PID (y la de e2e, INV_E2E_CANDADO_PID)", () => {
    expect(variableDueno("integracion")).toBe("INV_INTEGRACION_CANDADO_PID");
    expect(variableDueno("e2e")).toBe("INV_E2E_CANDADO_PID");
  });

  it("un nombre desconocido se rechaza (no se arma una ruta con texto libre)", () => {
    expect(() => rutaCandado("../x" as never)).toThrow();
    expect(() => tomarCandado({ nombre: "otro" as never, ...DARWIN })).toThrow();
  });
});

describe("candado de integración: toma y suelta", () => {
  it("toma con su pid, lo dice con su nombre y lo borra al soltar", () => {
    const dir = nuevoDir();
    const lineas: string[] = [];
    const r = tomarCandado({ nombre: "integracion", dir, ...DARWIN, pid: process.pid, log: (l: string) => lineas.push(l) });
    expect(r.tomado).toBe(true);
    expect(readFileSync(path.join(dir, "pid"), "utf8").trim()).toBe(String(process.pid));
    r.soltar();
    expect(existsSync(dir)).toBe(false);
    r.soltar();
    expect(lineas.join("\n")).toMatch(/integracion-candado: tomado/);
    expect(lineas.join("\n")).toMatch(/integracion-candado: soltado/);
    expect(lineas.join("\n")).not.toMatch(/e2e-candado/);
  });

  it.each([
    ["CI", { CI: "true" }, "darwin"],
    ["no darwin", {}, "linux"],
  ])("%s: no lo toma", (_n, env, platform) => {
    const dir = nuevoDir();
    const r = tomarCandado({ nombre: "integracion", dir, env, platform, log: () => {} });
    expect(r.tomado).toBe(false);
    expect(existsSync(dir)).toBe(false);
  });

  it("si existe, el segundo espera con 30 s hasta que el primero suelte", () => {
    const dir = nuevoDir();
    const primero = tomarCandado({ nombre: "integracion", dir, ...DARWIN, pid: process.pid, log: () => {} });
    const esperas: number[] = [];
    const lineas: string[] = [];
    const segundo = tomarCandado({
      nombre: "integracion",
      dir,
      ...DARWIN,
      pid: 4242,
      log: (l: string) => lineas.push(l),
      dormir: (ms: number) => {
        esperas.push(ms);
        if (esperas.length === 2) primero.soltar();
      },
    });
    expect(esperas).toEqual([30_000, 30_000]);
    expect(segundo.tomado).toBe(true);
    expect(lineas.join("\n")).toMatch(/integracion-candado: espera/);
    segundo.soltar();
  });
});

describe("candado de integración: candado viejo con dueño muerto", () => {
  const viejo = (minutos: number, pid: number) => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), `${pid}\n`);
    const t = new Date(Date.now() - minutos * 60_000);
    utimesSync(dir, t, t);
    return dir;
  };

  it("avisa UNA vez y no lo borra", () => {
    const dir = viejo(45, 2 ** 22 + 99);
    const lineas: string[] = [];
    let vueltas = 0;
    tomarCandado({
      nombre: "integracion",
      dir,
      ...DARWIN,
      log: (l: string) => lineas.push(l),
      dormir: () => {
        vueltas++;
        expect(existsSync(dir)).toBe(true);
        if (vueltas === 3) rmSync(dir, { recursive: true, force: true }); // lo resolvió una persona
      },
    }).soltar();
    const avisos = lineas.filter((l) => l.includes("no vive"));
    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toMatch(/^integracion-candado: AVISO, el candado tiene 4[5-6] min y su dueño \(pid 4194403\) no vive/);
  });

  it("no avisa si es reciente", () => {
    const dir = viejo(5, 2 ** 22 + 1);
    const lineas: string[] = [];
    let vueltas = 0;
    tomarCandado({
      nombre: "integracion",
      dir,
      ...DARWIN,
      log: (l: string) => lineas.push(l),
      dormir: () => {
        if (++vueltas === 2) rmSync(dir, { recursive: true, force: true });
      },
    }).soltar();
    expect(lineas.join("\n")).not.toContain("no vive");
  });
});

describe("candado de integración: ya lo tiene el script manual", () => {
  it("con INV_INTEGRACION_CANDADO_PID igual al pid de adentro no espera ni lo toma", () => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), "9999\n");
    const r = tomarCandado({
      nombre: "integracion",
      dir,
      env: { INV_INTEGRACION_CANDADO_PID: "9999" },
      platform: "darwin",
      dormir: sinEspera,
      log: () => {},
    });
    expect(r.tomado).toBe(false);
    r.soltar();
    expect(existsSync(dir)).toBe(true);
  });

  it("la variable de e2e NO vale para el de integración", () => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), "9999\n");
    expect(() =>
      tomarCandado({ nombre: "integracion", dir, env: { INV_E2E_CANDADO_PID: "9999" }, platform: "darwin", dormir: sinEspera, log: () => {} }),
    ).toThrow("no debía esperar");
  });
});

describe("los dos candados son independientes", () => {
  it("tomar el de e2e no bloquea el de integración, y al revés", () => {
    const base = nuevoBase();
    const e2e = tomarCandado({ dir: path.join(base, "e2e.lock"), ...DARWIN, pid: 111, log: () => {} });
    const integ = tomarCandado({ nombre: "integracion", dir: path.join(base, "integracion.lock"), ...DARWIN, pid: 222, dormir: sinEspera, log: () => {} });
    expect(e2e.tomado).toBe(true);
    expect(integ.tomado).toBe(true);
    integ.soltar();
    expect(existsSync(path.join(base, "e2e.lock"))).toBe(true);
    e2e.soltar();
    expect(existsSync(path.join(base, "integracion.lock"))).toBe(false);
  });

  it("por omisión cada nombre usa su ruta distinta", () => {
    expect(rutaCandado("integracion")).not.toBe(rutaCandado("e2e"));
  });
});

describe("candado de integración: dos procesos", () => {
  it("el segundo espera y suelta al salir aunque falle", async () => {
    const dir = nuevoDir();
    const primero = tomarCandado({ nombre: "integracion", dir, ...DARWIN, pid: process.pid, log: () => {} });
    const guion = `
      import { engancharCandado } from ${JSON.stringify(MODULO)};
      const r = engancharCandado({ nombre: "integracion", dir: process.env.DIR, env: {}, platform: "darwin", esperaMs: 50, log: (l) => console.error(l) });
      console.log("tomado " + r.tomado);
      process.exit(3);`;
    const hijo = spawn(process.execPath, ["--input-type=module", "-e", guion], {
      env: { PATH: process.env.PATH ?? "", DIR: dir } as unknown as NodeJS.ProcessEnv,
    });
    let stdout = "";
    let stderr = "";
    hijo.stdout.on("data", (c: Buffer) => (stdout += c));
    hijo.stderr.on("data", (c: Buffer) => (stderr += c));
    const fin = new Promise<number | null>((ok) => hijo.on("close", (s) => ok(s)));
    const t0 = Date.now();
    while (!/espera/i.test(stderr)) {
      if (Date.now() - t0 > 15_000) throw new Error("tiempo agotado");
      await new Promise((r) => setTimeout(r, 25));
    }
    expect(stdout).toBe("");
    primero.soltar();
    expect(await fin).toBe(3);
    expect(stdout).toContain("tomado true");
    expect(existsSync(dir)).toBe(false);
  }, 30_000);

  it("engancharCandado acepta el nombre (export vigente)", () => {
    expect(typeof engancharCandado).toBe("function");
  });
});

describe("enganche del candado en scripts/integracion.mjs", () => {
  const src = readFileSync(path.join(RAIZ, "scripts", "integracion.mjs"), "utf8");

  it("(texto) lo engancha DESPUÉS de la compuerta y ANTES del migrate reset", () => {
    const iCompuerta = src.indexOf("await exigirCompuerta()");
    const iCandado = src.indexOf('engancharCandado({ nombre: "integracion" })');
    expect(iCandado).toBeGreaterThan(-1);
    expect(iCandado).toBeGreaterThan(iCompuerta);
    expect(iCandado).toBeLessThan(src.indexOf("const pasos = ["));
    expect(iCandado).toBeLessThan(src.indexOf('"migrate", "reset"'));
  });

  it.skipIf(process.platform !== "darwin")("(corrida) toma antes de prisma, y lo suelta aunque el paso falle", async () => {
    const dir = nuevoBase();
    mkdirSync(path.join(dir, "scripts", "compuerta"), { recursive: true });
    mkdirSync(path.join(dir, "scripts", "candado"), { recursive: true });
    copyFileSync(path.join(RAIZ, "scripts", "integracion.mjs"), path.join(dir, "scripts", "integracion.mjs"));
    copyFileSync(MODULO, path.join(dir, "scripts", "candado", "candado.mjs"));
    writeFileSync(path.join(dir, "scripts", "compuerta", "compuerta.mjs"), "export async function exigirCompuerta() {}\n");
    // Sin node_modules/.bin: prisma no existe, el primer paso falla (status null -> exit 1).
    const r = await new Promise<{ status: number | null; stderr: string }>((ok) => {
      const hijo = spawn(process.execPath, ["scripts/integracion.mjs"], {
        cwd: dir,
        env: { PATH: process.env.PATH ?? "", HOME: dir, DATABASE_URL_TEST: "postgresql://u:p@localhost:5438/x_test" } as unknown as NodeJS.ProcessEnv,
      });
      let stderr = "";
      hijo.stderr.on("data", (c: Buffer) => (stderr += c));
      hijo.on("close", (status) => ok({ status, stderr }));
    });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/integracion-candado: tomado/);
    expect(r.stderr).toMatch(/integracion-candado: soltado/);
    expect(existsSync(path.join(dir, ".cache", "inv-008", "integracion.lock"))).toBe(false);
  }, 30_000);
});
