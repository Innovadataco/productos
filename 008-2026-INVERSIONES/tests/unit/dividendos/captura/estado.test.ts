// El estado del día de la captura de dividendos (archivo `dividendos-dia` de la huella): cuántas peticiones se hicieron hoy y si la corrida del día
// ya se hizo. Mismo patrón que el contador del intradía (`intradia-dia`). Carpetas temporales; fechas de 2027.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ARCHIVO_ESTADO_DIA, TOPE_ESPECIES_CORRIDA, TOPE_PETICIONES_DIA, estadoEnArchivo } from "@/dividendos/captura/estado";

const dirs: string[] = [];
const carpeta = (): string => {
  const d = mkdtempSync(path.join(tmpdir(), "dividendos-estado-"));
  dirs.push(d);
  return d;
};
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("los topes fijos", () => {
  it("20 especies por corrida y 60 peticiones por día; el archivo se llama dividendos-dia", () => {
    expect(TOPE_ESPECIES_CORRIDA).toBe(20);
    expect(TOPE_PETICIONES_DIA).toBe(60);
    expect(ARCHIVO_ESTADO_DIA).toBe("dividendos-dia");
  });
});

describe("estadoEnArchivo", () => {
  it("sin carpeta de estado no hay estado (sin servicio, sin contador)", async () => {
    expect(await estadoEnArchivo(path.join(tmpdir(), "no-existe-dividendos-ficticio"))).toBeNull();
  });

  it("sin archivo: cero peticiones y no hecho", async () => {
    const e = (await estadoEnArchivo(carpeta()))!;
    expect(await e.leer("2027-02-09")).toEqual({ peticiones: 0, hecho: false });
  });

  it("guarda y lee el estado del día; otro día empieza de cero; el archivo es clave=valor", async () => {
    const dir = carpeta();
    const e = (await estadoEnArchivo(dir))!;
    await e.guardar("2027-02-09", { peticiones: 12, hecho: true });
    expect(await e.leer("2027-02-09")).toEqual({ peticiones: 12, hecho: true });
    expect(await e.leer("2027-02-10")).toEqual({ peticiones: 0, hecho: false });
    expect(readFileSync(path.join(dir, ARCHIVO_ESTADO_DIA), "utf8")).toBe("formato=1\ndia=2027-02-09\npeticiones=12\nhecho=1\n");
    await e.guardar("2027-02-09", { peticiones: 13, hecho: false });
    expect(await e.leer("2027-02-09")).toEqual({ peticiones: 13, hecho: false });
  });

  it("un archivo que existe y no se puede interpretar cuenta como tope ALCANZADO y no hecho (falla cerrada)", async () => {
    const dir = carpeta();
    const e = (await estadoEnArchivo(dir))!;
    for (const roto of ["dia=2027-02-09\npeticiones=abc\nhecho=0\n", "", "basura sin igual", "peticiones=3\nhecho=0\n", "dia=ayer\npeticiones=3\nhecho=0\n", "dia=2027-02-09\npeticiones=-4\nhecho=0\n", "dia=2027-02-09\npeticiones=1.5\nhecho=0\n", "dia=2027-02-09\npeticiones=3\nhecho=quizas\n", "dia=2027-02-09\npeticiones=3\n"]) {
      writeFileSync(path.join(dir, ARCHIVO_ESTADO_DIA), roto);
      expect(await e.leer("2027-02-09"), JSON.stringify(roto)).toEqual({ peticiones: Number.POSITIVE_INFINITY, hecho: false });
    }
    writeFileSync(path.join(dir, ARCHIVO_ESTADO_DIA), "dia=2027-02-08\npeticiones=50\nhecho=1\n");
    expect(await e.leer("2027-02-09")).toEqual({ peticiones: 0, hecho: false });
  });

  it("un error de lectura que no es «no existe» se propaga", async () => {
    const dir = carpeta();
    const e = (await estadoEnArchivo(dir))!;
    mkdirSync(path.join(dir, ARCHIVO_ESTADO_DIA));
    await expect(e.leer("2027-02-09")).rejects.toThrow();
  });
});
