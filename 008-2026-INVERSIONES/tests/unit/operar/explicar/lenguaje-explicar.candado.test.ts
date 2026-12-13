// Candado de la línea que no se cruza (frente C, C6): los textos nuevos de «Explicar con IA» no recomiendan, no aconsejan, no
// juzgan el momento ni dicen «008». `prohibidasEn` sobre TODO texto fijo que la pantalla puede mostrar: los de TEXTOS_EXPLICAR,
// los motivos en palabras del servidor y el aviso fijo del validador. Con control positivo. Además, el fuente del botón y de
// la explicación: sin HTML crudo, sin la base ni el dominio, y UNA sola región viva (la del estado del pedido).
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { TEXTOS_EXPLICAR } from "@/app/operar/textos-simulador";
import { TEXTOS_RESUMEN_IA } from "@/app/_comun/resumen-ia/textos";
import { MOTIVOS_FALLO_EXPLICAR, FALLO_GENERAL } from "@/operar/pantalla/explicar";
import { AVISOS } from "@/ia/validador/resumen";
import { prohibidasEn } from "../informe/lenguaje";

const SRC = path.join(__dirname, "..", "..", "..", "..", "src");
const leer = (ruta: string): string => readFileSync(path.join(SRC, ruta), "utf8");
const sinComentarios = (c: string): string => c.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\w])\/\/.*$/gm, "$1");

const TEXTOS: readonly string[] = [
  ...Object.values(TEXTOS_EXPLICAR),
  ...Object.values(MOTIVOS_FALLO_EXPLICAR), FALLO_GENERAL,
  ...Object.values(TEXTOS_RESUMEN_IA.motivosRechazo), TEXTOS_RESUMEN_IA.rechazoGeneral, TEXTOS_RESUMEN_IA.descartado.sinResumen,
];

describe("lenguaje de los textos de «Explicar con IA»", () => {
  it("el barrido recorre todos los textos y no encuentra consejo ni juicio", () => {
    expect(TEXTOS.length).toBeGreaterThan(30);
    for (const t of TEXTOS) expect(prohibidasEn(t), t).toEqual([]);
  });

  it("el aviso fijo de SIMULACION es la única frase que nombra la recomendación, y es para negarla (como el de las tarjetas)", () => {
    expect(AVISOS.SIMULACION).toContain("no es una recomendación de compra ni de venta");
    expect(prohibidasEn(AVISOS.SIMULACION.replace("no es una recomendación de compra ni de venta", ""))).toEqual([]);
  });

  it("ningún texto dice «008»", () => {
    for (const t of TEXTOS) expect(/(?<![\w-])008(?![\w-])/.test(t), t).toBe(false);
  });

  it("control positivo: el detector muerde en esos textos si se les planta un consejo", () => {
    expect(prohibidasEn(`${TEXTOS_EXPLICAR.ETIQUETA}: le recomendamos comprar ahora`)).toEqual(expect.arrayContaining(["le recomendamos"]));
    expect(prohibidasEn("la IA dice: compre FICTICIA-A, es el momento")).toEqual(expect.arrayContaining(["compre", "es el momento"]));
    expect(prohibidasEn("Es buen momento para aprovechar")).toEqual(expect.arrayContaining(["buen momento"]));
  });
});

describe("el fuente del botón y de la explicación", () => {
  const FUENTES = ["app/operar/BotonExplicar.tsx", "app/operar/ExplicacionIa.tsx"];
  const motivosDeAlerta = (codigo: string): string[] => [
    ...(/dangerouslySetInnerHTML|innerHTML/.test(codigo) ? ["HTML_CRUDO"] : []),
    ...(/from "@\/lib\/db"|from "@prisma\/client"|@\/operar\/simulador|@\/analisis|@\/ia\/(?!formas)/.test(codigo) ? ["DOMINIO_O_BASE"] : []),
  ];

  it.each(FUENTES)("%s: sin HTML crudo ni base ni dominio (solo React, tipos y los textos)", (ruta) => {
    expect(motivosDeAlerta(sinComentarios(leer(ruta)))).toEqual([]);
  });

  it("control positivo del detector", () => {
    expect(motivosDeAlerta('<div dangerouslySetInnerHTML={{ __html: x }} />')).toContain("HTML_CRUDO");
    expect(motivosDeAlerta('import { db } from "@/lib/db";')).toContain("DOMINIO_O_BASE");
    expect(motivosDeAlerta('import { simular } from "@/operar/simulador/simular";')).toContain("DOMINIO_O_BASE");
  });

  it("la región viva es una sola: en BotonExplicar; la explicación y el Simulador no tienen ninguna", () => {
    const vivas = (ruta: string): number => (sinComentarios(leer(ruta)).match(/aria-live|role="status"|role="alert"/g) ?? []).length;
    expect(vivas("app/operar/ExplicacionIa.tsx")).toBe(0);
    expect(vivas("app/operar/BotonExplicar.tsx")).toBe(2); // role="status" y aria-live del mismo párrafo
    // El Simulador de hoy tiene su alerta de errores (de antes) y ningún aria-live: la lista del paso 1 no tiene región viva.
    expect((sinComentarios(leer("app/operar/Simulador.tsx")).match(/aria-live/g) ?? []).length).toBe(0);
  });
});
