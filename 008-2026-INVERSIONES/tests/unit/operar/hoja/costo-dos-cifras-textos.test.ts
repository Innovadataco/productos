// B3: los dos rótulos del costo («sin comisiones», «con comisiones») viven en un módulo .ts sin CSS; el componente y la vista de la hoja
// importan de ahí y la vista (que es lógica pura) no depende de un .tsx que carga hojas de estilo.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CON_COMISIONES, SIN_COMISIONES } from "@/app/_comun/costo-dos-cifras-textos";

const RAIZ = join(__dirname, "..", "..", "..", "..", "src", "app");
const leer = (...ruta: string[]) => readFileSync(join(RAIZ, ...ruta), "utf8");

describe("los rótulos del costo en un módulo sin CSS", () => {
  it("son los dos textos de siempre", () => {
    expect([SIN_COMISIONES, CON_COMISIONES]).toEqual(["sin comisiones", "con comisiones"]);
  });
  it("el módulo no importa CSS ni nada de React", () => {
    expect(leer("_comun", "costo-dos-cifras-textos.ts")).not.toMatch(/import\s[^;]*(\.css|react)/);
  });
  it("la vista de la hoja importa de ahí y no del componente .tsx", () => {
    const vista = leer("operar", "hoja", "vista.ts");
    expect(vista).toMatch(/from "@\/app\/_comun\/costo-dos-cifras-textos"/);
    expect(vista).not.toMatch(/from "@\/app\/_comun\/CostoDosCifras"/);
  });
  it("el componente importa los rótulos del mismo módulo y no los define", () => {
    const comp = leer("_comun", "CostoDosCifras.tsx");
    expect(comp).toMatch(/from "\.\/costo-dos-cifras-textos"/);
    expect(comp).not.toMatch(/export const (SIN|CON)_COMISIONES/);
  });
});
