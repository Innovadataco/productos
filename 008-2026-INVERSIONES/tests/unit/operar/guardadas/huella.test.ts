// D-038 R2 · la huella de la simulación guardada: sha256 del JSON canónico de {formato, entradas, precio, versiones}.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { jsonCanonico, sha256Hex } from "@/ia/hash";
import { FORMATO_SIMULACION, huellaSimulacion, jsonGuardado } from "@/operar/guardadas/huella";
import { entradasFicticias, precioFicticio, versionesFicticias } from "./apoyo/fila.ficticio";

const base = () => ({ formato: FORMATO_SIMULACION, entradas: entradasFicticias(), precio: precioFicticio(), versiones: versionesFicticias() });

describe("huellaSimulacion", () => {
  it("es el sha256 del JSON canónico de las cuatro partes", () => {
    const { formato, entradas, precio, versiones } = base();
    expect(huellaSimulacion(base())).toBe(sha256Hex(jsonCanonico({ formato, entradas, precio, versiones })));
    expect(huellaSimulacion(base())).toMatch(/^[0-9a-f]{64}$/);
  });
  it("es determinista", () => expect(huellaSimulacion(base())).toBe(huellaSimulacion(base())));
  it("no depende del orden de las claves, a ningún nivel", () => {
    const b = base();
    const revuelto = {
      versiones: Object.fromEntries(Object.entries(b.versiones).reverse()),
      precio: Object.fromEntries(Object.entries(b.precio).reverse()),
      entradas: { ...Object.fromEntries(Object.entries(b.entradas).reverse()), recibidas: Object.fromEntries(Object.entries(b.entradas.recibidas).reverse()) },
      formato: b.formato,
    };
    expect(huellaSimulacion(revuelto as unknown as ReturnType<typeof base>)).toBe(huellaSimulacion(b));
  });
  it("cambia con cada campo de cada parte", () => {
    const h0 = huellaSimulacion(base());
    const cambios: Array<[string, (b: ReturnType<typeof base>) => unknown]> = [
      ["formato", (b) => ({ ...b, formato: "simulacion-guardada-v2" })],
      ...Object.keys(entradasFicticias()).map((k): [string, (b: ReturnType<typeof base>) => unknown] => [`entradas.${k}`, (b) => ({ ...b, entradas: { ...b.entradas, [k]: k === "recibidas" ? { x: "1" } : k === "punta" ? null : `${String((b.entradas as unknown as Record<string, unknown>)[k])}x` } })]),
      ...Object.keys(precioFicticio()).map((k): [string, (b: ReturnType<typeof base>) => unknown] => [`precio.${k}`, (b) => ({ ...b, precio: { ...b.precio, [k]: "otro" } })]),
      ...Object.keys(versionesFicticias()).map((k): [string, (b: ReturnType<typeof base>) => unknown] => [`versiones.${k}`, (b) => ({ ...b, versiones: { ...b.versiones, [k]: "otro" } })]),
    ];
    const huellas = cambios.map(([, f]) => huellaSimulacion(f(base()) as ReturnType<typeof base>));
    huellas.forEach((h, i) => expect(h, cambios[i]![0]).not.toBe(h0));
    expect(new Set(huellas).size).toBe(huellas.length);
  });
  it("el saldo cambia la huella (va en las entradas)", () => {
    expect(huellaSimulacion({ ...base(), entradas: entradasFicticias("7777770.000000") })).not.toBe(huellaSimulacion(base()));
  });
  it("lanza con un Decimal, un Date, un bigint o un número no entero crudos", () => {
    const b = base();
    expect(() => huellaSimulacion({ ...b, precio: { ...b.precio, precio: new Prisma.Decimal("1") as unknown as string } })).toThrow(TypeError);
    expect(() => huellaSimulacion({ ...b, versiones: { ...b.versiones, hoy: new Date("2027-03-02T00:00:00Z") as unknown as string } })).toThrow(TypeError);
    expect(() => huellaSimulacion({ ...b, entradas: { ...b.entradas, cantidad: 5n as unknown as string } })).toThrow(TypeError);
    expect(() => huellaSimulacion({ ...b, versiones: { ...b.versiones, reproduccion: { semilla: 1.5, trayectorias: 2000 } } })).toThrow(TypeError);
  });
});

describe("jsonGuardado", () => {
  it("devuelve exactamente lo que se hashea: JSON.parse del canónico", () => {
    const b = base();
    const copia = jsonGuardado(b.entradas);
    expect(copia).toEqual(JSON.parse(jsonCanonico(b.entradas)));
    expect(copia).not.toBe(b.entradas);
    expect(sha256Hex(jsonCanonico(copia))).toBe(sha256Hex(jsonCanonico(b.entradas)));
  });
  it("omite las propiedades undefined, como el canónico", () => {
    expect(jsonGuardado({ a: 1, b: undefined })).toEqual({ a: 1 });
  });
  it("lanza con Decimal y con Date", () => {
    expect(() => jsonGuardado({ x: new Prisma.Decimal("1") })).toThrow(TypeError);
    expect(() => jsonGuardado({ x: new Date() })).toThrow(TypeError);
  });
});
