// Candado de e2e: un solo Playwright a la vez en el Mac. Siempre con un directorio temporal inyectado, nunca la ruta real.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { motivoDeOmision, rutaCandado, tomarCandado } from "../../../scripts/candado/candado.mjs";

const RAIZ = new URL("../../../", import.meta.url).pathname;
const MODULO = path.join(RAIZ, "scripts", "candado", "candado.mjs");
const temporales: string[] = [];
afterAll(() => temporales.forEach((d) => rmSync(d, { recursive: true, force: true })));
const nuevoDir = () => {
  const base = mkdtempSync(path.join(tmpdir(), "inv-008-candado-"));
  temporales.push(base);
  return path.join(base, "e2e.lock");
};
const DARWIN = { env: {} as Record<string, string | undefined>, platform: "darwin" };
const sinEspera = () => {
  throw new Error("no debía esperar");
};

describe("candado de e2e: ruta y omisiones", () => {
  it("la ruta por omisión es ~/.cache/inv-008/e2e.lock (la misma del script manual)", () => {
    expect(rutaCandado()).toBe(path.join(homedir(), ".cache", "inv-008", "e2e.lock"));
  });

  it.each([
    ["CI", { CI: "true" }, "darwin"],
    ["no darwin", {}, "linux"],
    ["VITEST", { VITEST: "true" }, "darwin"],
    ["worker de Playwright", { TEST_WORKER_INDEX: "0" }, "darwin"],
  ])("%s: no lo toma", (_n, env, platform) => {
    expect(motivoDeOmision({ env, platform })).not.toBeNull();
    const dir = nuevoDir();
    const r = tomarCandado({ dir, env, platform, log: () => {} });
    expect(r.tomado).toBe(false);
    expect(existsSync(dir)).toBe(false);
  });

  it("en darwin sin CI ni VITEST sí corresponde tomarlo", () => {
    expect(motivoDeOmision(DARWIN)).toBeNull();
  });
});

describe("candado de e2e: toma y suelta", () => {
  it("crea el directorio con su pid y lo borra al soltar", () => {
    const dir = nuevoDir();
    const r = tomarCandado({ dir, ...DARWIN, pid: process.pid, log: () => {} });
    expect(r.tomado).toBe(true);
    expect(readFileSync(path.join(dir, "pid"), "utf8").trim()).toBe(String(process.pid));
    r.soltar();
    expect(existsSync(dir)).toBe(false);
    r.soltar(); // idempotente
  });

  it("crea la carpeta padre si falta", () => {
    const dir = path.join(nuevoDir() + "-padre", "sub", "e2e.lock");
    temporales.push(path.dirname(path.dirname(dir)));
    const r = tomarCandado({ dir, ...DARWIN, log: () => {} });
    expect(r.tomado).toBe(true);
    r.soltar();
  });

  it("no suelta un candado que ya no es suyo", () => {
    const dir = nuevoDir();
    const r = tomarCandado({ dir, ...DARWIN, pid: 111, log: () => {} });
    writeFileSync(path.join(dir, "pid"), "222\n");
    r.soltar();
    expect(existsSync(dir)).toBe(true);
  });

  it("si existe espera (dormir) y reintenta hasta que quede libre", () => {
    const dir = nuevoDir();
    const primero = tomarCandado({ dir, ...DARWIN, pid: process.pid, log: () => {} });
    const esperas: number[] = [];
    const lineas: string[] = [];
    const segundo = tomarCandado({
      dir,
      ...DARWIN,
      pid: 4242,
      log: (l: string) => lineas.push(l),
      dormir: (ms: number) => {
        esperas.push(ms);
        if (esperas.length === 3) primero.soltar();
      },
    });
    expect(esperas).toEqual([30_000, 30_000, 30_000]);
    expect(segundo.tomado).toBe(true);
    expect(readFileSync(path.join(dir, "pid"), "utf8").trim()).toBe("4242");
    expect(lineas.join("\n")).toMatch(/espera/i);
    segundo.soltar();
  });

  it("un error distinto de «existe» se propaga", () => {
    const base = nuevoDir();
    writeFileSync(base, "x"); // el padre es un archivo: mkdir falla con ENOTDIR
    expect(() => tomarCandado({ dir: path.join(base, "e2e.lock"), ...DARWIN, log: () => {} })).toThrow();
  });
});

describe("candado de e2e: candado viejo con dueño muerto", () => {
  const viejo = (minutos: number, pid: number) => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), `${pid}\n`);
    const t = new Date(Date.now() - minutos * 60_000);
    utimesSync(dir, t, t);
    return dir;
  };
  const correr = (dir: string, pidDelCandado: number) => {
    const lineas: string[] = [];
    let vueltas = 0;
    tomarCandado({
      dir,
      ...DARWIN,
      log: (l: string) => lineas.push(l),
      dormir: () => {
        if (++vueltas === 3) rmSync(dir, { recursive: true, force: true }); // otro humano lo resolvió
      },
    });
    return { lineas, vueltas, pidDelCandado };
  };

  it("avisa UNA vez por stderr y no lo borra", () => {
    const pidMuerto = 2 ** 22 + 12345; // por encima de pid_max de macOS: no existe
    const dir = viejo(45, pidMuerto);
    const stderr: string[] = [];
    const original = process.stderr.write.bind(process.stderr);
    process.stderr.write = ((c: string) => (stderr.push(String(c)), true)) as typeof process.stderr.write;
    try {
      let vueltas = 0;
      const r = tomarCandado({
        dir,
        env: DARWIN.env,
        platform: "darwin",
        dormir: () => {
          vueltas++;
          expect(existsSync(dir)).toBe(true); // NO lo borra
          if (vueltas === 3) rmSync(dir, { recursive: true, force: true });
        },
      });
      r.soltar();
    } finally {
      process.stderr.write = original;
    }
    const avisos = stderr.join("").match(/el candado tiene \d+ min y su dueño \(pid \d+\) no vive; revíselo antes de borrarlo/g);
    expect(avisos).toHaveLength(1);
    expect(stderr.join("")).toContain(`pid ${2 ** 22 + 12345}`);
  });

  it("el aviso dice los minutos y el pid", () => {
    const { lineas } = correr(viejo(45, 2 ** 22 + 777), 0);
    expect(lineas.filter((l) => l.includes("no vive"))).toHaveLength(1);
    expect(lineas.join("\n")).toMatch(/tiene 4[5-6] min y su dueño \(pid 4195081\) no vive/);
  });

  it("no avisa si el candado es reciente aunque el dueño no viva", () => {
    const { lineas } = correr(viejo(5, 2 ** 22 + 1), 0);
    expect(lineas.join("\n")).not.toContain("no vive");
  });

  it("no avisa si el candado es viejo pero su dueño vive", () => {
    const { lineas } = correr(viejo(45, process.pid), 0);
    expect(lineas.join("\n")).not.toContain("no vive");
  });
});

describe("candado de e2e: ya lo tiene el script manual", () => {
  it("con INV_E2E_CANDADO_PID igual al pid de adentro no espera ni lo toma", () => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), "9999\n");
    const r = tomarCandado({ dir, env: { INV_E2E_CANDADO_PID: "9999" }, platform: "darwin", dormir: sinEspera, log: () => {} });
    expect(r.tomado).toBe(false);
    r.soltar();
    expect(existsSync(dir)).toBe(true); // no es suyo: no lo suelta
  });

  it("con un pid distinto sí espera", () => {
    const dir = nuevoDir();
    mkdirSync(dir);
    writeFileSync(path.join(dir, "pid"), "9999\n");
    expect(() =>
      tomarCandado({ dir, env: { INV_E2E_CANDADO_PID: "1" }, platform: "darwin", dormir: sinEspera, log: () => {} }),
    ).toThrow("no debía esperar");
  });
});

// --- Dos procesos de verdad ---
const correrHijo = (guion: string, env: Record<string, string>) => {
  const hijo = spawn(process.execPath, ["--input-type=module", "-e", guion], {
    env: { PATH: process.env.PATH ?? "", ...env } as unknown as NodeJS.ProcessEnv,
  });
  let stdout = "";
  let stderr = "";
  hijo.stdout.on("data", (c: Buffer) => (stdout += c));
  hijo.stderr.on("data", (c: Buffer) => (stderr += c));
  const fin = new Promise<number | null>((ok) => hijo.on("close", (s) => ok(s)));
  return { hijo, fin, salida: () => ({ stdout, stderr }) };
};
const esperarHasta = async (cond: () => boolean, ms = 15_000) => {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error("tiempo agotado esperando al hijo");
    await new Promise((r) => setTimeout(r, 25));
  }
};
const GUION_ENGANCHAR = `
import { engancharCandado } from ${JSON.stringify(MODULO)};
const r = engancharCandado({ dir: process.env.DIR, env: { }, platform: "darwin", esperaMs: 50, log: (l) => console.error(l) });
console.log("tomado " + r.tomado);
if (process.env.MODO === "colgar") setInterval(() => {}, 1000);
if (process.env.MODO === "fallar") process.exit(3);
`;

describe("candado de e2e: dos procesos", () => {
  it("el segundo espera hasta que el primero suelte", async () => {
    const dir = nuevoDir();
    const primero = tomarCandado({ dir, ...DARWIN, pid: process.pid, log: () => {} });
    const h = correrHijo(GUION_ENGANCHAR, { DIR: dir });
    await esperarHasta(() => /espera/i.test(h.salida().stderr));
    expect(h.salida().stdout).toBe(""); // sigue esperando
    primero.soltar();
    expect(await h.fin).toBe(0);
    expect(h.salida().stdout).toContain("tomado true");
    expect(existsSync(dir)).toBe(false); // y lo soltó al salir
  }, 30_000);

  it("el proceso lo suelta al salir aunque falle (process.exit con código distinto de 0)", async () => {
    const dir = nuevoDir();
    const h = correrHijo(GUION_ENGANCHAR, { DIR: dir, MODO: "fallar" });
    expect(await h.fin).toBe(3);
    expect(existsSync(dir)).toBe(false);
  });

  it.each(["SIGTERM", "SIGINT"] as const)("lo suelta al recibir %s", async (senal) => {
    const dir = nuevoDir();
    const h = correrHijo(GUION_ENGANCHAR, { DIR: dir, MODO: "colgar" });
    await esperarHasta(() => h.salida().stdout.includes("tomado true"));
    expect(existsSync(path.join(dir, "pid"))).toBe(true);
    h.hijo.kill(senal);
    await h.fin;
    expect(existsSync(dir)).toBe(false);
  });
});

describe("enganche del candado en playwright.config.ts (texto)", () => {
  const src = readFileSync(path.join(RAIZ, "playwright.config.ts"), "utf8");
  it("lo toma DESPUÉS de la compuerta y ANTES del webServer", () => {
    const iCompuerta = src.indexOf("scripts/compuerta/cli.mjs");
    const iCandado = src.indexOf("engancharCandado(");
    expect(iCandado).toBeGreaterThan(-1);
    expect(iCandado).toBeGreaterThan(iCompuerta);
    expect(iCandado).toBeLessThan(src.indexOf("defineConfig({"));
    expect(iCandado).toBeLessThan(src.indexOf("webServer:"));
  });
  it("solo en el proceso principal y fuera de vitest", () => {
    const bloque = src.slice(src.indexOf("Compuerta de carga del Mac"), src.indexOf("defineConfig({"));
    expect(bloque).toContain("TEST_WORKER_INDEX");
    expect(bloque).toContain("VITEST");
  });
});
