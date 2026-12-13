// Frente R (R3): el contrato de RECOMENDACION. El tipo nuevo, la versión `hechos-v3`, la unidad ACCIONES, su catálogo y la
// frontera con los tipos ciegos de hoy (DIARIO, REGLAS, ESCENARIOS y SIMULACION), que NO cambian de conducta. Los nombres
// nuevos se leen por espacio de nombres (`* as`) para que la prueba compile antes y después de agregarlos.
import { describe, expect, it } from "vitest";
import * as catalogo from "@/ia/catalogo";
import * as contrato from "@/ia/contrato";
import { construirPaquete, ErrorPaquete, leerPaquete } from "@/ia/paquete";
import { presentar } from "@/ia/presentar";
import { ErrorVistaCiega, fugasDeVistaCiega, vistaCiega } from "@/ia/vista-ciega";
import { CLAVES_RECOMENDACION as CLAVES, entradaRecomendacion, hechoRecomendacion } from "./apoyo.ficticio";

const c = contrato as unknown as Record<string, unknown>;
const lista = (nombre: string): readonly string[] => (c[nombre] as readonly string[] | undefined) ?? [];
const TIPOS_DE_HOY = ["DIARIO", "REGLAS", "ESCENARIOS", "SIMULACION"];

describe("los tipos del contrato", () => {
  it("RECOMENDACION es el quinto tipo, al final (como el ADD VALUE del enum de la base)", () => {
    expect([...contrato.TIPOS_RESUMEN]).toEqual([...TIPOS_DE_HOY, "RECOMENDACION"]);
  });

  it("TIPOS_CIEGOS son los cuatro de hoy, congelados, y TIPOS_DIARIOS están dentro; RECOMENDACION no es ciego", () => {
    expect(lista("TIPOS_CIEGOS")).toEqual(TIPOS_DE_HOY);
    expect(Object.isFrozen(c.TIPOS_CIEGOS)).toBe(true);
    for (const t of contrato.TIPOS_DIARIOS) expect(lista("TIPOS_CIEGOS")).toContain(t);
    expect(lista("TIPOS_CIEGOS")).not.toContain("RECOMENDACION");
  });

  it("única fuente de los candados del «no recomienda»: lo exento es TIPOS_RESUMEN menos TIPOS_CIEGOS, y es solo RECOMENDACION (con control positivo)", () => {
    const exentos = (ciegos: readonly string[]): string[] => contrato.TIPOS_RESUMEN.filter((t) => !ciegos.includes(t));
    expect(exentos(lista("TIPOS_CIEGOS"))).toEqual(["RECOMENDACION"]);
    // Control positivo: agregar un tipo más a lo exento (sacarlo de los ciegos) rompe la igualdad.
    expect(exentos(lista("TIPOS_CIEGOS").filter((t) => t !== "SIMULACION"))).not.toEqual(["RECOMENDACION"]);
  });

  it("hechos-v3 solo para RECOMENDACION; los cuatro de hoy conservan su versión", () => {
    expect(c.VERSION_HECHOS_V3).toBe("hechos-v3");
    const por = { DIARIO: "hechos-v1", REGLAS: "hechos-v1", ESCENARIOS: "hechos-v1", SIMULACION: "hechos-v2", RECOMENDACION: "hechos-v3" } as const;
    for (const t of contrato.TIPOS_RESUMEN) expect(contrato.versionDeHechosDe(t), t).toBe(por[t]);
  });

  it("la unidad ACCIONES se agrega al final de UNIDADES", () => {
    expect([...contrato.UNIDADES].slice(-1)).toEqual(["ACCIONES"]);
    expect([...contrato.UNIDADES].slice(0, 10)).toEqual(["PESOS", "PESOS_POR_DOLAR", "PORCENTAJE", "DIAS", "MESES", "ESPECIES", "FECHA", "NOMBRE", "VECES", "PUNTOS"]);
  });
});

describe("ACCIONES: un entero no negativo, con su palabra", () => {
  it.each([["1237", "1.237 acciones"], ["1", "1 acción"], ["0", "0 acciones"], ["20", "20 acciones"]])("presenta %s como «%s»", (valor, esperado) => {
    expect(presentar(valor, "ACCIONES" as never)).toBe(esperado);
  });

  it.each(["-1", "1.5", "abc", ""])("rechaza «%s»", (valor) => {
    expect(() => presentar(valor, "ACCIONES" as never)).toThrow(TypeError);
  });
});

describe("el catálogo de RECOMENDACION", () => {
  const delTipo = (): Record<string, { etiqueta: string; unidad: string; politicaSujeto: string; rangos: readonly string[] }> =>
    (catalogo.CATALOGO as unknown as Record<string, never>).RECOMENDACION ?? {};

  it("tiene exactamente las claves del contrato, en orden, con su unidad y su política de sujeto", () => {
    expect(Object.keys(delTipo())).toEqual(Object.keys(CLAVES));
    for (const [clave, [unidad, sujeto]] of Object.entries(CLAVES)) {
      expect([delTipo()[clave]?.unidad, delTipo()[clave]?.politicaSujeto], clave).toEqual([unidad, sujeto]);
    }
  });

  it("ninguna clave lleva rango (RECOMENDACION no usa los tramos de SIMULACION) y el catálogo está congelado", () => {
    for (const [clave, e] of Object.entries(delTipo())) expect(e.rangos, clave).toEqual([]);
    expect(Object.isFrozen(delTipo())).toBe(true);
  });

  it("las claves de los cuatro tipos de hoy no cambian (ESPECIE_NOMBRE es común)", () => {
    expect(Object.keys(catalogo.CATALOGO.SIMULACION)).toEqual(["ESPECIE_NOMBRE", "PESO_ESPECIE", "PUNTO_CONCENTRACION", "PUNTO_CONTRIBUCION_RIESGO", "PUNTO_EFECTO_CAIDA", "PROBABILIDAD_BAJO_APORTADO", "PUNTO_NIVEL_REGLA", "REGLA_DEL_PLAN"]);
    expect(Object.keys(catalogo.CATALOGO.DIARIO)).toHaveLength(29);
  });
});

describe("construirPaquete y leerPaquete con RECOMENDACION", () => {
  it("arma un paquete hechos-v3, congelado, que sobrevive a guardarlo y leerlo", () => {
    const p = construirPaquete(entradaRecomendacion());
    expect(p).toMatchObject({ version: "hechos-v3", tipo: "RECOMENDACION" });
    expect(p.hechos.find((h) => (h.clave as string) === "ORDEN_CANTIDAD_COMPRA")).toMatchObject({ unidad: "ACCIONES", presentacion: "1.237 acciones" });
    expect(Object.isFrozen(p)).toBe(true);
    expect(leerPaquete(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it("una clave de otro tipo no entra (cierra en fallo)", () => {
    const e = entradaRecomendacion();
    const mala = { ...e, hechos: [...e.hechos, { ...e.hechos[1]!, id: "H18", clave: "PUNTO_CONCENTRACION" }] };
    expect(() => construirPaquete(mala as never)).toThrow(ErrorPaquete);
  });

  it("ACCIONES no admite decimales ni negativos", () => {
    for (const valor of ["1.5", "-4"]) {
      const e = entradaRecomendacion();
      const mala = { ...e, hechos: e.hechos.map((h) => ((h.clave as string) === "ORDEN_CANTIDAD_COMPRA" ? { ...h, valor, presentacion: "1 acción" } : h)) };
      expect(() => construirPaquete(mala as never), valor).toThrow(ErrorPaquete);
    }
  });

  it("el hecho del plan cita su ancla; un hecho de otro tipo de clave no puede citarla", () => {
    expect(() => construirPaquete(entradaRecomendacion())).not.toThrow();
    const e = entradaRecomendacion();
    const mala = { ...e, hechos: e.hechos.map((h) => ((h.clave as string) === "ORDEN_VALOR" ? { ...h, sujeto: "H12" } : h)) };
    expect(() => construirPaquete(mala as never)).toThrow(ErrorPaquete);
  });

  it("el paquete lleva el máximo de 99 hechos (no se cambió el contrato de ids)", () => {
    expect(contrato.MAX_HECHOS).toBe(99);
    expect(hechoRecomendacion("H01", "FECHA_HOY", "2027-03-17").clave).toBe("FECHA_HOY");
  });
});

describe("la vista ciega no es de RECOMENDACION (la suya, con datos, es de otra pieza)", () => {
  it("vistaCiega de un paquete RECOMENDACION lanza ErrorVistaCiega · NO_CORRESPONDE, y la guarda lo marca", () => {
    const p = construirPaquete(entradaRecomendacion());
    expect(() => vistaCiega(p as never)).toThrow(ErrorVistaCiega);
    expect(fugasDeVistaCiega({ tipo: "RECOMENDACION", hechos: [] }, p)).toContain("NO_CORRESPONDE");
  });
});
