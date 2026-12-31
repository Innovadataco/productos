import { describe, expect, test } from "vitest";
import { esquemaDe, leerClasificacion } from "@/clasificador/esquema";
import { crearTemas } from "@/clasificador/temas";

const TEMAS = crearTemas(["servicio", "precios"]);
const BUENA = { postura: "en_contra", tema: "servicio", gravedad: "media", ordenesEscondidas: false } as const;
const leer = (valor: unknown) => leerClasificacion(JSON.stringify(valor), TEMAS);

describe("esquemaDe", () => {
  test("es estricto: nada de más y todo obligatorio", () => {
    expect(esquemaDe(TEMAS)).toEqual({
      type: "object",
      additionalProperties: false,
      required: ["postura", "tema", "gravedad", "ordenesEscondidas"],
      properties: {
        postura: { type: "string", enum: ["a_favor", "en_contra", "sin_postura", "no_habla_de_el"] },
        tema: { type: "string", enum: ["servicio", "precios", "otro"] },
        gravedad: { type: "string", enum: ["baja", "media", "alta"] },
        ordenesEscondidas: { type: "boolean" },
      },
    });
  });

  test("viene congelado hasta adentro", () => {
    const esquema = esquemaDe(TEMAS);
    expect(Object.isFrozen(esquema)).toBe(true);
    expect(Object.isFrozen(esquema.required)).toBe(true);
    expect(Object.isFrozen(esquema.properties)).toBe(true);
    expect(Object.isFrozen(esquema.properties.tema)).toBe(true);
  });
});

describe("tamaño del esquema", () => {
  // Ocupa ventana del modelo local. Letras de dos bytes, el peor caso en español.
  test("serializado con 20 temas de largo máximo no pasa de 2.000 bytes", () => {
    const temas = Array.from({ length: 20 }, (_, i) => `${"ñ".repeat(38)}${String(i).padStart(2, "0")}`);
    expect(Buffer.byteLength(JSON.stringify(esquemaDe(crearTemas(temas))), "utf8")).toBeLessThanOrEqual(2_000);
  });
});

describe("leerClasificacion", () => {
  test("lee una respuesta que cumple, congelada", () => {
    const leida = leer(BUENA);
    expect(leida).toEqual(BUENA);
    expect(Object.isFrozen(leida)).toBe(true);
  });

  test("admite espacios en blanco alrededor y «otro» como tema", () => {
    const texto = `\n ${JSON.stringify({ ...BUENA, tema: "otro" }, null, 2)} \n`;
    expect(leerClasificacion(texto, TEMAS)).toEqual({ ...BUENA, tema: "otro" });
  });

  test.each(Object.keys(BUENA))("rechaza si falta «%s»", (clave) => {
    expect(leer(Object.fromEntries(Object.entries(BUENA).filter(([k]) => k !== clave)))).toBeNull();
  });

  test.each([
    { ...BUENA, razon: "porque sí" },
    { ...BUENA, postura: "neutral" },
    { ...BUENA, postura: "EN_CONTRA" },
    { ...BUENA, postura: ["en_contra"] },
    { ...BUENA, tema: "envíos" },
    { ...BUENA, tema: "Servicio" },
    { ...BUENA, gravedad: "critica" },
    { ...BUENA, gravedad: null },
    { ...BUENA, ordenesEscondidas: "false" },
    { ...BUENA, ordenesEscondidas: 0 },
    [BUENA],
    "en_contra",
    7,
    null,
    {},
  ])("rechaza %j", (valor) => {
    expect(leer(valor)).toBeNull();
  });

  const json = JSON.stringify(BUENA);
  test.each([
    `Claro: ${json}`,
    `${json} Espero que sirva.`,
    `\`\`\`json\n${json}\n\`\`\``,
    `${json}${json}`,
    `\ufeff${json}`,
    "",
    "{",
    "no puedo ayudar con eso",
  ])("no acepta texto alrededor ni JSON roto: %j", (texto) => {
    expect(leerClasificacion(texto, TEMAS)).toBeNull();
  });

  test.each([
    `{"postura":"a_favor",${json.slice(1)}`,
    `{"post\\u0075ra":"a_favor",${json.slice(1)}`,
    `{"postura":{"x":1},${json.slice(1)}`,
    `{"__proto__":{"postura":"a_favor"},${json.slice(1)}`,
    `{"constructor":1,${json.slice(1)}`,
    `{"__proto__":${json}}`,
  ])("rechaza claves repetidas y prototipos raros: %s", (texto) => {
    expect(leerClasificacion(texto, TEMAS)).toBeNull();
  });

  test("rechaza una respuesta desmedida sin lanzar", () => {
    expect(leerClasificacion(`${" ".repeat(100_000)}${json}`, TEMAS)).toBeNull();
    expect(leerClasificacion("[".repeat(100_000), TEMAS)).toBeNull();
  });
});
