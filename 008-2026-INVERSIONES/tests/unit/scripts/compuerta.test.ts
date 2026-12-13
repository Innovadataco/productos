import { describe, expect, it, vi } from "vitest";
import {
  CPU_LIBRE_MIN,
  MEM_LIBRE_MIN,
  decidir,
  esSuiteCompleta,
  esperarCompuerta,
  exigirCompuerta,
  leerCpuLibre,
  leerMemoriaLibre,
  motivoDeOmision,
} from "../../../scripts/compuerta/compuerta.mjs";

const TOP = [
  "Processes: 512 total, 3 running, 509 sleeping, 2400 threads",
  "Load Avg: 4.10, 3.90, 3.50",
  "CPU usage: 55.00% user, 30.00% sys, 15.00% idle",
  "SharedLibs: 600M resident",
  "Processes: 512 total, 2 running, 510 sleeping, 2400 threads",
  "Load Avg: 4.00, 3.90, 3.50",
  "CPU usage: 10.52% user, 7.30% sys, 82.18% idle",
].join("\n");

const MEMORY_PRESSURE = [
  "The system has 17179869184 (1048576 pages with a page size of 16384).",
  "Pages free: 120000",
  "System-wide memory free percentage: 47%",
].join("\n");

describe("umbrales", () => {
  it("son los fijados por el Líder", () => {
    expect(CPU_LIBRE_MIN).toBe(40);
    expect(MEM_LIBRE_MIN).toBe(25);
  });
});

describe("leerCpuLibre", () => {
  it("toma la ÚLTIMA línea «CPU usage» (la segunda muestra)", () => {
    expect(leerCpuLibre(TOP)).toBe(82.18);
  });
  it("lee un entero y un decimal con coma", () => {
    expect(leerCpuLibre("CPU usage: 1.0% user, 2.0% sys, 97% idle")).toBe(97);
    expect(leerCpuLibre("CPU usage: 1,0% user, 2,0% sys, 40,5% idle")).toBe(40.5);
  });
  it.each([["", "vacía"], ["basura sin forma", "sin línea"], ["CPU usage: 1% user, 2% sys", "sin idle"], ["CPU usage: x% idle", "no numérico"]])(
    "devuelve null con una salida ilegible (%s · %s)",
    (salida) => {
      expect(leerCpuLibre(salida)).toBeNull();
    },
  );
  it.each([[null], [undefined], [42]])("devuelve null con una entrada que no es texto (%s)", (v) => {
    expect(leerCpuLibre(v as unknown as string)).toBeNull();
  });
  it("si la última línea es ilegible, no cae en la primera muestra", () => {
    expect(leerCpuLibre("CPU usage: 1% user, 2% sys, 90% idle\nCPU usage: ???")).toBeNull();
  });
});

describe("leerMemoriaLibre", () => {
  it("lee el porcentaje libre de todo el sistema", () => {
    expect(leerMemoriaLibre(MEMORY_PRESSURE)).toBe(47);
  });
  it.each([[""], ["The system has nothing"], ["System-wide memory free percentage: ?%"]])("devuelve null con una salida ilegible (%j)", (s) => {
    expect(leerMemoriaLibre(s)).toBeNull();
  });
  it("devuelve null con una entrada que no es texto", () => {
    expect(leerMemoriaLibre(undefined as unknown as string)).toBeNull();
  });
});

describe("decidir (bordes exactos)", () => {
  it("40 % de CPU y 25 % de memoria pasan", () => {
    expect(decidir({ cpuLibre: 40, memLibre: 25 }).pasa).toBe(true);
  });
  it("39,99 % de CPU no pasa", () => {
    expect(decidir({ cpuLibre: 39.99, memLibre: 90 }).pasa).toBe(false);
  });
  it("24,99 % de memoria no pasa", () => {
    expect(decidir({ cpuLibre: 90, memLibre: 24.99 }).pasa).toBe(false);
  });
  it.each([
    [{ cpuLibre: null, memLibre: 90 }],
    [{ cpuLibre: 90, memLibre: null }],
    [{ cpuLibre: null, memLibre: null }],
    [{ cpuLibre: Number.NaN, memLibre: 90 }],
  ])("un valor ilegible NO es pasar (%j)", (m) => {
    const d = decidir(m);
    expect(d.pasa).toBe(false);
    expect(d.motivo).toMatch(/ilegible/);
  });
  it("explica cuál umbral falló", () => {
    expect(decidir({ cpuLibre: 10, memLibre: 90 }).motivo).toMatch(/CPU/);
    expect(decidir({ cpuLibre: 90, memLibre: 10 }).motivo).toMatch(/memoria/);
  });
});

describe("esperarCompuerta", () => {
  const ahora = () => new Date(2027, 0, 5, 9, 8, 7);

  it("pasa a la primera sin dormir y escribe la línea de la medición", async () => {
    const log: string[] = [];
    const dormir = vi.fn(async () => {});
    const r = await esperarCompuerta({ medir: async () => ({ cpuLibre: 80.5, memLibre: 47 }), dormir, log: (l: string) => log.push(l), ahora });
    expect(r).toEqual({ pasa: true, mediciones: 1 });
    expect(dormir).not.toHaveBeenCalled();
    expect(log).toEqual(["compuerta 09:08:07 · CPU libre 80.5 % · memoria libre 47 %", "compuerta: PASA"]);
  });

  it("pasa en la 2.ª medición tras esperar 10 min", async () => {
    const mediciones = [
      { cpuLibre: 10, memLibre: 90 },
      { cpuLibre: 70, memLibre: 60 },
    ];
    const dormir = vi.fn(async () => {});
    const medir = vi.fn(async () => mediciones.shift()!);
    const r = await esperarCompuerta({ medir, dormir, log: () => {}, ahora });
    expect(r).toEqual({ pasa: true, mediciones: 2 });
    expect(dormir).toHaveBeenCalledTimes(1);
    expect(dormir).toHaveBeenCalledWith(600_000);
  });

  it("reintenta 4 veces, duerme 3 veces y no pasa", async () => {
    const log: string[] = [];
    const dormir = vi.fn(async () => {});
    const medir = vi.fn(async () => ({ cpuLibre: 5, memLibre: 90 }));
    const r = await esperarCompuerta({ medir, dormir, log: (l: string) => log.push(l), ahora });
    expect(r).toEqual({ pasa: false, mediciones: 4 });
    expect(medir).toHaveBeenCalledTimes(4);
    expect(dormir).toHaveBeenCalledTimes(3);
    expect(log.at(-1)).toBe("compuerta: NO PASA tras 4 mediciones; no se lanza");
  });

  it("una salida ilegible o un error al medir cuentan como medición fallida", async () => {
    const log: string[] = [];
    const secuencia = [() => ({ cpuLibre: null, memLibre: 50 }), () => Promise.reject(new Error("top no existe"))];
    let i = 0;
    const medir = vi.fn(async () => secuencia[i++ % 2]());
    const r = await esperarCompuerta({ medir, dormir: async () => {}, intentos: 3, log: (l: string) => log.push(l), ahora });
    expect(r).toEqual({ pasa: false, mediciones: 3 });
    expect(log.some((l) => l.includes("CPU libre ilegible"))).toBe(true);
    expect(log.some((l) => l.includes("top no existe"))).toBe(true);
  });

  it("respeta intentos y esperaMs inyectados", async () => {
    const dormir = vi.fn(async () => {});
    const r = await esperarCompuerta({ medir: async () => ({ cpuLibre: 1, memLibre: 1 }), dormir, intentos: 2, esperaMs: 5, log: () => {}, ahora });
    expect(r.mediciones).toBe(2);
    expect(dormir).toHaveBeenCalledExactlyOnceWith(5);
  });
});

describe("CI y sistemas que no son macOS", () => {
  it("motivoDeOmision: CI definido (aun vacío) u otra plataforma", () => {
    expect(motivoDeOmision({ env: { CI: "true" }, platform: "darwin" })).toMatch(/CI/);
    expect(motivoDeOmision({ env: { CI: "" }, platform: "darwin" })).toMatch(/CI/);
    expect(motivoDeOmision({ env: {}, platform: "linux" })).toMatch(/linux/);
    expect(motivoDeOmision({ env: {}, platform: "darwin" })).toBeNull();
  });

  it.each([
    [{ CI: "true" }, "darwin"],
    [{}, "linux"],
  ])("pasa sin medir ni dormir (%j · %s) con un mensaje de una línea", async (env, platform) => {
    const medir = vi.fn();
    const salir = vi.fn();
    const log: string[] = [];
    await exigirCompuerta({ env, platform, medir, dormir: vi.fn(), log: (l: string) => log.push(l), salir });
    expect(medir).not.toHaveBeenCalled();
    expect(salir).not.toHaveBeenCalled();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatch(/^compuerta: omitida/);
  });

  it("en macOS fuera de CI mide, y si no pasa sale con código distinto de 0 sin lanzar", async () => {
    const salir = vi.fn();
    await exigirCompuerta({
      env: {},
      platform: "darwin",
      medir: async () => ({ cpuLibre: 1, memLibre: 1 }),
      dormir: async () => {},
      log: () => {},
      salir,
    });
    expect(salir).toHaveBeenCalledExactlyOnceWith(1);
  });

  it("en macOS fuera de CI, si pasa no sale", async () => {
    const salir = vi.fn();
    await exigirCompuerta({ env: {}, platform: "darwin", medir: async () => ({ cpuLibre: 50, memLibre: 50 }), dormir: async () => {}, log: () => {}, salir });
    expect(salir).not.toHaveBeenCalled();
  });
});

describe("esSuiteCompleta (suite completa vs. focalizada)", () => {
  const v = (...a: string[]) => ["/node", "/x/node_modules/.bin/vitest", ...a];
  it.each([
    [v("run")],
    [v()],
    [v("run", "tests/unit")],
    [v("run", "./tests/unit/")],
    [v("run", "--reporter", "default")],
    [v("run", "--reporter=dot", "--coverage")],
    [v("run", "-c", "vitest.config.ts")],
  ])("es completa: %j", (argv) => {
    expect(esSuiteCompleta(argv)).toBe(true);
  });
  it.each([
    [v("run", "tests/unit/scripts/compuerta.test.ts")],
    [v("run", "tests/unit/scripts")],
    [v("run", "compuerta")],
    [v("run", "-t", "pasa")],
    [v("run", "--testNamePattern=pasa")],
    [v("run", "--testNamePattern", "pasa")],
    [v("run", "--changed")],
    [v("related", "src/a.ts")],
    [v("run", "--reporter", "dot", "tests/unit/plan")],
  ])("es focalizada: %j", (argv) => {
    expect(esSuiteCompleta(argv)).toBe(false);
  });
});
