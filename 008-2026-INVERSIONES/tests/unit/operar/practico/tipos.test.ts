// R1 · el contrato de la vista práctica: solo texto, chica y sin lenguaje de consejo. Datos inventados.
import { describe, expect, it } from "vitest";
import { VISTA_PRACTICA_FICTICIA } from "./apoyo/vista-practica.ficticio";
import { hojas, textos } from "./apoyo/hojas";
import { prohibidasEn } from "../informe/lenguaje";

describe("VistaPractica (contrato)", () => {
  it("lleva solo texto: nada de números, ids ni fechas crudas", () => {
    expect(() => hojas(VISTA_PRACTICA_FICTICIA)).not.toThrow();
    expect(hojas(VISTA_PRACTICA_FICTICIA).length).toBeGreaterThan(30);
  });
  it("mide menos de 6 KiB", () => {
    expect(Buffer.byteLength(JSON.stringify(VISTA_PRACTICA_FICTICIA), "utf8")).toBeLessThan(6 * 1024);
  });
  it("ningún texto trae lenguaje de consejo (con control positivo)", () => {
    expect(prohibidasEn("compre ya")).not.toEqual([]);
    expect(textos(VISTA_PRACTICA_FICTICIA).flatMap(prohibidasEn)).toEqual([]);
  });
  it("trae los bloques de la pantalla en su orden", () => {
    expect(Object.keys(VISTA_PRACTICA_FICTICIA)).toEqual(["titular", "resumen", "datos", "suPlan", "dondeMirar", "riesgo", "limite", "sensibilidad", "historia", "proyeccion"]);
  });
});
