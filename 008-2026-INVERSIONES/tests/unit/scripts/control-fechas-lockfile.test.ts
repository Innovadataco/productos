import { describe, expect, it } from "vitest";
import {
  correrControlFechas,
  evaluarFechas,
  type Lockfile,
} from "../../../scripts/control-fechas-lockfile";

const HOY = new Date("2026-11-28T12:00:00Z");
const DIA = 24 * 60 * 60 * 1000;
const haceDias = (n: number): string => new Date(HOY.getTime() - n * DIA).toISOString();

const lock = (paquetes: Record<string, string>): Lockfile => ({
  packages: {
    "": { name: "raiz.ficticio", version: "1.0.0" },
    ...Object.fromEntries(Object.entries(paquetes).map(([ruta, version]) => [ruta, { version }])),
  },
});

describe("evaluarFechas (parte pura)", () => {
  it("falla con una versión nueva de 13 días", () => {
    const r = evaluarFechas({
      base: lock({}),
      nuevo: lock({ "node_modules/a": "1.0.0" }),
      fechas: { "a@1.0.0": haceDias(13) },
      hoy: HOY,
    });
    expect(r.infractores).toEqual([
      { paquete: "a", version: "1.0.0", fecha: haceDias(13), dias: 13 },
    ]);
    expect(r.sinFecha).toEqual([]);
  });

  it("pasa con una versión nueva de exactamente 14 días", () => {
    const r = evaluarFechas({
      base: lock({}),
      nuevo: lock({ "node_modules/a": "1.0.0" }),
      fechas: { "a@1.0.0": haceDias(14) },
      hoy: HOY,
    });
    expect(r.infractores).toEqual([]);
    expect(r.sinFecha).toEqual([]);
    expect(r.revisadas).toBe(1);
  });

  it("no mira un paquete que ya estaba en la base en la misma ruta y versión", () => {
    const r = evaluarFechas({
      base: lock({ "node_modules/a": "1.0.0" }),
      nuevo: lock({ "node_modules/a": "1.0.0" }),
      fechas: {},
      hoy: HOY,
    });
    expect(r.revisadas).toBe(0);
    expect(r.infractores).toEqual([]);
    expect(r.sinFecha).toEqual([]);
  });

  it("mira el mismo paquete si cambió de versión", () => {
    const r = evaluarFechas({
      base: lock({ "node_modules/a": "1.0.0" }),
      nuevo: lock({ "node_modules/a": "1.0.1" }),
      fechas: { "a@1.0.1": haceDias(2) },
      hoy: HOY,
    });
    expect(r.infractores.map((i) => `${i.paquete}@${i.version}`)).toEqual(["a@1.0.1"]);
  });

  it("mira un transitivo anidado (node_modules/a/node_modules/b) por su nombre real", () => {
    const r = evaluarFechas({
      base: lock({ "node_modules/a": "1.0.0" }),
      nuevo: lock({
        "node_modules/a": "1.0.0",
        "node_modules/a/node_modules/b": "2.0.0",
        "node_modules/a/node_modules/@ambito.ficticio/c": "3.0.0",
      }),
      fechas: { "b@2.0.0": haceDias(1), "@ambito.ficticio/c@3.0.0": haceDias(30) },
      hoy: HOY,
    });
    expect(r.revisadas).toBe(2);
    expect(r.infractores.map((i) => i.paquete)).toEqual(["b"]);
  });

  it("falla con un paquete sin fecha", () => {
    const r = evaluarFechas({
      base: lock({}),
      nuevo: lock({ "node_modules/a": "1.0.0" }),
      fechas: {},
      hoy: HOY,
    });
    expect(r.sinFecha).toEqual([{ paquete: "a", version: "1.0.0" }]);
    expect(r.infractores).toEqual([]);
  });

  it("con la base vacía todo es nuevo", () => {
    const r = evaluarFechas({
      base: { packages: {} },
      nuevo: lock({ "node_modules/a": "1.0.0", "node_modules/b": "1.0.0" }),
      fechas: { "a@1.0.0": haceDias(40), "b@1.0.0": haceDias(3) },
      hoy: HOY,
    });
    expect(r.revisadas).toBe(2);
    expect(r.infractores.map((i) => i.paquete)).toEqual(["b"]);
  });

  it("ignora la raíz y los enlaces, y respeta un mínimo de días distinto", () => {
    const nuevo: Lockfile = {
      packages: {
        "": { version: "9.9.9" },
        "node_modules/enlace": { version: "1.0.0", link: true },
        "node_modules/a": { version: "1.0.0" },
      },
    };
    const r = evaluarFechas({
      base: { packages: {} },
      nuevo,
      fechas: { "a@1.0.0": haceDias(5) },
      hoy: HOY,
      minimoDias: 3,
    });
    expect(r.revisadas).toBe(1);
    expect(r.infractores).toEqual([]);
  });

  it("una fecha ilegible cuenta como sin fecha", () => {
    const r = evaluarFechas({
      base: { packages: {} },
      nuevo: lock({ "node_modules/a": "1.0.0" }),
      fechas: { "a@1.0.0": "no-es-fecha" },
      hoy: HOY,
    });
    expect(r.sinFecha).toHaveLength(1);
  });
});

describe("correrControlFechas (CLI con la red simulada)", () => {
  const armar = (tiempos: Record<string, Record<string, string>>, argv: string[] = []) => {
    const salida: string[] = [];
    const errores: string[] = [];
    const pedidos: string[] = [];
    const base = JSON.stringify(lock({ "node_modules/vieja": "1.0.0" }));
    const nuevo = JSON.stringify(
      lock({
        "node_modules/vieja": "1.0.0",
        "node_modules/buena": "1.0.0",
        "node_modules/reciente": "2.0.0",
        "node_modules/rara": "1.0.0",
      }),
    );
    const correr = () =>
      correrControlFechas({
        argv,
        leerBase: async (ref) => {
          pedidos.push(`base:${ref}`);
          return base;
        },
        leerNuevo: async () => nuevo,
        obtenerTiempos: async (paquete) => {
          pedidos.push(paquete);
          const t = tiempos[paquete];
          if (!t) throw new Error("sin respuesta");
          return t;
        },
        hoy: HOY,
        salida: (l) => salida.push(l),
        error: (l) => errores.push(l),
      });
    return { correr, salida, errores, pedidos };
  };

  it("sale con 1 y lista paquete@versión, fecha y días cuando hay infractores o sin fecha", async () => {
    const t = armar({
      buena: { "1.0.0": haceDias(20) },
      reciente: { "2.0.0": haceDias(2) },
    });
    const codigo = await t.correr();
    const texto = t.salida.join("\n") + t.errores.join("\n");
    expect(codigo).toBe(1);
    expect(texto).toContain("reciente@2.0.0");
    expect(texto).toContain("2 días");
    expect(texto).toContain(haceDias(2));
    expect(texto).toContain("rara@1.0.0");
    expect(texto).toMatch(/sin fecha/i);
    expect(t.pedidos).not.toContain("vieja");
    expect(t.pedidos).toContain("base:origin/main");
  });

  it("sale con 0 cuando todo cumple y usa la referencia indicada", async () => {
    const t = armar(
      {
        buena: { "1.0.0": haceDias(20) },
        reciente: { "2.0.0": haceDias(15) },
        rara: { "1.0.0": haceDias(400) },
      },
      ["abc1234"],
    );
    const codigo = await t.correr();
    expect(codigo).toBe(0);
    expect(t.pedidos).toContain("base:abc1234");
    expect(t.salida.join("\n")).toMatch(/3 versiones nuevas/);
  });

  it("sale con 2 si la base no se puede leer", async () => {
    const errores: string[] = [];
    const codigo = await correrControlFechas({
      argv: [],
      leerBase: async () => {
        throw new Error("no hay ref");
      },
      leerNuevo: async () => "{}",
      obtenerTiempos: async () => ({}),
      hoy: HOY,
      salida: () => {},
      error: (l) => errores.push(l),
    });
    expect(codigo).toBe(2);
    expect(errores.join("\n")).toContain("base");
  });

  it("una versión que el registro no devuelve queda sin fecha y falla", async () => {
    const t = armar({
      buena: { "9.9.9": haceDias(50) },
      reciente: { "2.0.0": haceDias(50) },
      rara: { "1.0.0": haceDias(50) },
    });
    expect(await t.correr()).toBe(1);
  });
});
