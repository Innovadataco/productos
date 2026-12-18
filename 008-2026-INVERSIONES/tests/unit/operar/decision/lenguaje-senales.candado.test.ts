// E2' · B4 · el candado de lenguaje sobre el módulo de textos de las señales (D-039 fase 2): 008 no aconseja. Recorre el texto del módulo (comentarios incluidos) y todo lo que la vista
// de las señales escribe con las seis señales, y falla si aparece una expresión de consejo («compre», «venda», «conviene», «vale la pena»). Con control positivo: un «conviene»
// plantado en una copia del módulo TIENE que quedar atrapado. Rojo primero: el módulo no existe (src/app/operar/decision/textos-senales.ts).
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { prohibidasEn } from "../informe/lenguaje";
import { conSenal, dividendoUsd, gananciaVenta, LISTA_COMPRA, LISTA_VENTA, senalesDueno, sinDato } from "./apoyo/senales.ficticio";
import {
  historiaAvisoMaximo, historiaAvisoMinimo, historiaBajoMinimo, historiaInsuficiente, historiaSinUmbrales, historiaSobreMaximo, LISTA_V3_CON_TABLA, ochoCompra, ochoConValor, ochoSinDato, ochoVenta, plazoCorto, plazoOk, puntasLimitesDeBanda, puntasV3Aviso, puntasV3SinAviso, senalesDuenoV3,
  VALOR_OCHO_COMPRA, VALOR_OCHO_VENTA,
} from "./apoyo/senales-v3.ficticio";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "src", "app", "operar", "decision");
const MODULOS = ["textos-senales.ts", "vista-senales.ts"] as const;
const leer = (n: string): string => readFileSync(join(SRC, n), "utf8");
/** Las expresiones prohibidas en el texto, más «vale la pena» (que el detector común no trae y la orden del Líder sí prohíbe). */
const hallazgos = (t: string): string[] => [...prohibidasEn(t), ...(/vale\s+la\s+pena/i.test(t) ? ["vale la pena"] : [])];

describe("el detector muerde sobre el módulo de las señales (control positivo)", () => {
  it.each(["conviene", "le conviene", "compre ya", "venda", "vale la pena"])("un «%s» plantado en el módulo se atrapa", (frase) => {
    expect(hallazgos(`${leer("textos-senales.ts")}\n// ${frase}\n`).length).toBeGreaterThan(0);
  });
  it("el «conviene» plantado entre comillas, como un texto de la pantalla, también", () => {
    expect(hallazgos(`${leer("textos-senales.ts")}\nexport const X = "Hoy conviene vender";`)).toContain("conviene");
  });
});

describe("el módulo de textos de las señales no aconseja ni juzga", () => {
  it.each(MODULOS)("%s: ni una expresión prohibida, comentarios incluidos", (nombre) => {
    expect(hallazgos(leer(nombre))).toEqual([]);
  });
  it("todo lo que la vista escribe con las seis señales (compra y venta, en dólares, con SIN_DATO) tampoco", async () => {
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    const variantes = [
      senalesDueno(LISTA_COMPRA), senalesDueno(LISTA_VENTA), senalesDueno(conSenal(LISTA_VENTA, dividendoUsd())), senalesDueno(conSenal(LISTA_VENTA, gananciaVenta())),
      senalesDueno(conSenal(conSenal(LISTA_COMPRA, sinDato("puntas", "PUNTAS_NO_ESCRITAS")), sinDato("no-perder", "TARIFA"))),
      senalesDueno(conSenal(LISTA_COMPRA, sinDato("puntas", "COMPRA_MAYOR_QUE_VENTA"))),
    ];
    const salida = variantes.flatMap((s) => { const v = aVistaSenales(s)!; return [...v.lineas.flatMap((l) => [l.texto, l.noVerificados ?? ""]), v.sinDato ?? "", v.principal ?? ""]; }).join("\n");
    expect(salida.length).toBeGreaterThan(200); // control: se escribió texto de verdad
    expect(hallazgos(salida)).toEqual([]);
  });
});

// E3b (a) · A5 · los textos nuevos de la 5 «historia» y de la banda de la 7 (autorizados por Fábrica Inv, 17-12) pasan por el mismo candado, con su control positivo: ni consejo ni juicio.
describe("E3b · los textos de la 5 y de la banda de las puntas no aconsejan ni juzgan", () => {
  const variantesV3 = () => [
    senalesDuenoV3(), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaAvisoMaximo())), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaAvisoMinimo())),
    senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaSobreMaximo())), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaBajoMinimo())),
    senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaInsuficiente())), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, historiaSinUmbrales())),
    senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, puntasV3Aviso("SIN_PRECIO_TRII"))), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, puntasV3SinAviso("SIN_PRECIO_TRII"))),
    senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, puntasLimitesDeBanda())), senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, sinDato("tendencia", "HISTORIA_INSUFICIENTE"))),
  ];
  const textosDeLaVista = async (): Promise<string> => {
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    return variantesV3().flatMap((s) => { const v = aVistaSenales(s)!; return [...v.lineas.map((l) => l.texto), ...v.avisos.map((a) => a.texto), v.sinDato ?? "", v.principal ?? ""]; }).join("\n");
  };
  it("lo que la vista escribe con las ocho señales (los avisos, el detalle, las medias, los motivos y la banda) no tiene expresiones prohibidas", async () => {
    const salida = await textosDeLaVista();
    expect(salida.length).toBeGreaterThan(800); // control: se escribió texto de verdad
    for (const frase of ["Precio: a 2,5 % del máximo del año", "Precio: a 3 % del mínimo del año", "Precio: sobre el máximo del año", "Precio: bajo el mínimo del año", "media de 50 $ 15.200", "menos de 200 cierres en 365 días", "límites de la banda, no son órdenes", "sin precio de trii: no se revisó la banda"]) {
      expect(salida, frase).toContain(frase);
    }
    expect(hallazgos(salida)).toEqual([]);
  });
  it("control positivo: un consejo plantado en CUALQUIER línea que escribe la vista se atrapa", async () => {
    const salida = await textosDeLaVista();
    for (const consejo of ["Conviene vender", "compre ya", "es buen momento", "Venda hoy", "vale la pena"]) expect(hallazgos(`${salida}\n${consejo}`).length, consejo).toBeGreaterThan(0);
  });
  it("control positivo sobre los textos nuevos mismos: el aviso, el detalle, el motivo y el sufijo con un «conviene» pegado se atrapan; sin él, no", async () => {
    const { TEXTOS_SENALES: S } = await import("@/app/operar/decision/textos-senales");
    const textos = [
      "Precio: a 2,5 % del máximo del año", "Precio: sobre el máximo del año", S.LIMITES_DE_BANDA, S.SIN_PRECIO_TRII, S.PALABRA_AVISO.historia, S.PALABRA_DETALLE_HISTORIA,
      S.historiaInsuficienteAnual(200, 365), S.SIN_UMBRALES, S.AVISA_A_MENOS_DE("10 %"),
    ];
    for (const t of textos) {
      expect(t.length, t).toBeGreaterThan(0);
      expect(hallazgos(t), t).toEqual([]);
      expect(hallazgos(`${t} conviene`).length, t).toBeGreaterThan(0);
    }
  });
});

// E3b (b) · B5 · los textos de la 8 «escenarios» (aprobados por Fábrica Inv, 18-12): ni consejo (`prohibidasEn`) ni juicio. «peor» y «mejor» no pueden aparecer: el 5 % más bajo se dice con su signo en palabras.
describe("B5 · los textos de la 8 no aconsejan ni juzgan", () => {
  const JUICIO = /(?<![\p{L}\p{N}])(va a|suba|baje|subir[aá]|bajar[aá]|peor|mejor)(?![\p{L}\p{N}])/iu;
  const variantes = () => [
    ochoCompra(), ochoVenta(), ...["HISTORIA_INSUFICIENTE", "SIN_CIERRES", "OCUPADO", "TARIFA", "NO_CALCULADA"].map(ochoSinDato),
    ochoConValor({ ...VALOR_OCHO_COMPRA, plazos: [plazoOk(1, "0.49", "0.00"), plazoOk(3, "99.50", "1.50"), plazoOk(6, "28.50", "-1.50"), plazoCorto(12, 1234, 5000)] }),
    ochoConValor({ ...VALOR_OCHO_VENTA, plazos: [plazoOk(1, "50.00", "0.00"), plazoOk(3, "50.00", "9.00"), plazoOk(6, "50.00", "-9.00"), plazoCorto(12, 1, 500)] }),
  ].map((o) => senalesDuenoV3(conSenal(LISTA_V3_CON_TABLA, o)));
  const salida = async (): Promise<string> => {
    const { aVistaSenales } = await import("@/app/operar/decision/vista-senales");
    return variantes().flatMap((s) => { const v = aVistaSenales(s)!; return [...v.lineas.map((l) => l.texto), v.sinDato ?? "", v.principal ?? ""]; }).join("\n");
  };
  it("lo que la vista escribe con la 8 (compra, venta, el p5 en cero, los cinco motivos) no tiene consejo ni juicio, y trae sus frases", async () => {
    const t = await salida();
    for (const frase of ["Escenarios: probabilidad de estar sobre $ 15.460", "Escenarios: probabilidad de recibir más que hoy ($ 2.421.100)", "en el 5 % de los casos más bajos, pérdida de $ 21.300", "sin ganancia ni pérdida", "igual que hoy", "menos que hoy", "historia insuficiente (1.234 de 5.000 cierres)", "Sin dato: escenarios, el cálculo estaba ocupado en ese momento"]) {
      expect(t, frase).toContain(frase);
    }
    expect(hallazgos(t)).toEqual([]);
    expect(t.split("\n").filter((l) => JUICIO.test(l))).toEqual([]);
  });
  it("control positivo: un consejo o un juicio plantado en la salida de la 8 se atrapa", async () => {
    const t = await salida();
    for (const consejo of ["Conviene esperar", "compre ya", "es buen momento"]) expect(hallazgos(`${t}\n${consejo}`).length, consejo).toBeGreaterThan(0);
    for (const juicio of ["el peor caso", "el mejor caso", "el precio va a bajar"]) expect(JUICIO.test(`${t}\n${juicio}`), juicio).toBe(true);
  });
  it("las plantillas de la 8 mismas, con un «conviene» pegado, se atrapan; sin él, no", async () => {
    const { TEXTOS_SENALES: S } = await import("@/app/operar/decision/textos-senales");
    const textos = [
      S.escenariosCompra("$ 1"), S.escenariosVenta("$ 1"), S.plazoEscenario("3 meses", "52 %", S.perdidaEn5("$ 1")), S.plazoInsuficiente("12 meses", "410", "500"), S.gananciaEn5("$ 1"), S.SIN_GANANCIA_NI_PERDIDA_EN_5,
      S.menosQueHoyEn5("$ 1"), S.masQueHoyEn5("$ 1"), S.IGUAL_QUE_HOY_EN_5, S.historiaInsuficienteEscenarios("3 meses", 250), S.SIN_CIERRES, S.OCUPADO, S.SIN_REFERENCIA_ESCENARIOS, S.NO_CALCULADA,
    ];
    for (const t of textos) {
      expect(hallazgos(t), t).toEqual([]);
      expect(JUICIO.test(t), t).toBe(false);
      expect(hallazgos(`${t} conviene`).length, t).toBeGreaterThan(0);
    }
  });
});
