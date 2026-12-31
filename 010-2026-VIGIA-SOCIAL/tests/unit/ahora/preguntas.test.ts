import { describe, expect, test } from "vitest";
import { preguntasDe } from "@/ahora/preguntas";
import type { TemaDeHoy } from "@/ahora/resumen";
import { claveDeTema, temasConClave } from "@/ahora/temas";
import { AGUA, PUENTE, conteos, hora, resumen, tramo } from "./apoyo";

const tema = (nombre: string, enContra = 0, cambios: Partial<TemaDeHoy> = {}): TemaDeHoy => ({
  nombre,
  enContra,
  enContraGravedadAlta: 0,
  autores: enContra,
  ...cambios,
});
const dosHoras = [tramo(hora("9:00"), 3), tramo(hora("10:00"), 2)] as const;
const faltan = { sinAnalizar: 6, masViejaEn: hora("9:40"), porRevisar: 0, vencidas: 0 };

describe("preguntas sugeridas", () => {
  test("sin nada de qué hablar, ninguna", () => {
    expect(preguntasDe(resumen())).toEqual([]);
  });

  test("las tres, en el orden del catálogo y con sus textos", () => {
    const r = resumen({ temas: [tema(AGUA, 23), tema(PUENTE, 2)], tramos: dosHoras, pendientes: faltan });
    expect(preguntasDe(r)).toEqual([
      { id: "tema:corte-de-agua", texto: "¿Qué tanto critican por el corte de agua?" },
      { id: "hora-pico", texto: "¿A qué hora hablaron más?" },
      { id: "pendientes", texto: "¿Qué le falta por leer?" },
    ]);
  });

  test("cambian con los datos", () => {
    const uno = preguntasDe(resumen({ temas: [tema(AGUA, 1), tema(PUENTE, 9)] }));
    expect(uno).toEqual([{ id: "tema:obra-del-puente", texto: "¿Qué tanto critican por la obra del puente?" }]);
  });

  test("con empate, el primero de la lista", () => {
    const [una] = preguntasDe(resumen({ temas: [tema(PUENTE, 4), tema(AGUA, 4)] }));
    expect(una?.id).toBe("tema:obra-del-puente");
  });

  test("menciones en una sola hora no dan hora pico", () => {
    const r = resumen({ hoy: conteos(5), tramos: [tramo(hora("9:00"), 0), tramo(hora("10:00"), 5)] });
    expect(preguntasDe(r)).toEqual([]);
  });

  test("lo que espera revisión basta para preguntar por lo pendiente; lo vencido no", () => {
    const con = (porRevisar: number, vencidas: number) =>
      preguntasDe(resumen({ pendientes: { sinAnalizar: 0, masViejaEn: null, porRevisar, vencidas } })).map((p) => p.id);
    expect(con(2, 0)).toEqual(["pendientes"]);
    expect(con(0, 4)).toEqual([]);
  });
});

describe("clave de tema", () => {
  test.each([
    [AGUA, "corte-de-agua"],
    ["Recolección de Basuras", "recoleccion-de-basuras"],
    ["las vías - norte", "vias-norte"],
    ["año 2027", "ano-2027"],
    ["Ω ω", "tema"],
  ])("«%s» → %s", (nombre, clave) => {
    expect(claveDeTema(nombre)).toBe(clave);
  });

  test("dos temas con la misma clave reciben cada uno la suya, sin depender del orden", () => {
    const claves = (nombres: string[]) =>
      new Map(temasConClave(nombres.map((n) => tema(n))).map((t) => [t.nombre, t.clave]));
    const uno = claves(["el agua", "agua", PUENTE]);
    expect(uno.get("el agua")).toMatch(/^agua~[0-9a-f]{8}$/);
    expect(uno.get("agua")).toMatch(/^agua~[0-9a-f]{8}$/);
    expect(uno.get("el agua")).not.toBe(uno.get("agua"));
    expect(uno.get(PUENTE)).toBe("obra-del-puente");
    expect(claves([PUENTE, "agua", "el agua"])).toEqual(uno);
  });
});
