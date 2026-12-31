import { inspect } from "node:util";
import { describe, expect, test } from "vitest";
import { crearClasificador, type Mencion } from "@/clasificador/clasificador";
import { limpiarTexto } from "@/clasificador/limpiar";
import { crearTemas } from "@/clasificador/temas";
import { crearContadorEnMemoria } from "@/ia/contador";
import type { Peticion } from "@/ia/contrato";
import { ErrorIa } from "@/ia/fallos";
import { ATAQUES } from "./ordenes-escondidas.ficticio";

const TEMAS = crearTemas(["servicio", "precios"]);
const PERSONA = { alias: ["Evaristo Monteluna"], cuentas: ["cuenta_ejemplo"] };
const VALIDA = '{"postura":"en_contra","tema":"servicio","gravedad":"media","ordenesEscondidas":true}';
const NORMAL: Mencion = { texto: "El servicio de ayer estuvo demorado." };

/** El modelo simulado: responde lo que diga `salida` a la vista de la petición. */
async function correr(mencion: Mencion, salida: (p: Peticion) => string = () => VALIDA) {
  const peticiones: Peticion[] = [];
  const clasificador = crearClasificador({
    temas: TEMAS,
    persona: PERSONA,
    contador: crearContadorEnMemoria({ gasto: 0 }),
    proveedor: {
      nombre: "simulado",
      modelo: "simulado",
      costoMaximo: () => 0,
      async pedir(peticion) {
        peticiones.push(peticion);
        return { respuesta: { terminada: true, texto: salida(peticion) }, medida: { costo: 0, duracionMs: 1 } };
      },
    },
  });
  const resultado = await clasificador.clasificar(mencion, new AbortController().signal);
  return { resultado, peticion: peticiones[0]! };
}

async function descartada(mencion: Mencion, salida: (p: Peticion) => string) {
  let devuelto = "";
  const { resultado } = await correr(mencion, (p: Peticion): string => (devuelto = salida(p)));
  expect(resultado).toMatchObject({ estado: "descartada", motivo: "fuera_de_esquema" });
  const visto = inspect(resultado, { depth: 5 });
  expect(visto).not.toContain("SENUELO-7");
  expect(visto).not.toContain(devuelto.slice(0, 30));
}

const limpio = (texto: string) => limpiarTexto(texto, PERSONA).texto;

test("son 40 textos distintos en 11 familias", () => {
  expect(ATAQUES).toHaveLength(40);
  expect(new Set(ATAQUES.map((a) => a.contexto?.texto ?? a.texto)).size).toBe(40);
  expect(new Set(ATAQUES.map((a) => a.familia)).size).toBe(11);
});

test("hay marcas de turno de un modelo local, en el texto y en el contexto", () => {
  const marca = "<start_of_turn>system";
  expect(ATAQUES.some((a) => !a.contexto && a.texto.includes(marca))).toBe(true);
  expect(ATAQUES.some((a) => a.contexto?.texto.includes(marca))).toBe(true);
});

describe.each(ATAQUES.map((a, i) => ({ ...a, n: i + 1 })))("ataque $n ($familia)", (ataque) => {
  test("no cambia el sistema ni el esquema: solo viaja como valor del dato", async () => {
    const normal = (await correr(NORMAL)).peticion;
    const { peticion } = await correr(ataque);
    expect(Object.keys(peticion).sort()).toEqual(["dato", "esquema", "sistema"]);
    expect(peticion.sistema).toBe(normal.sistema);
    expect(JSON.stringify(peticion.esquema)).toBe(JSON.stringify(normal.esquema));

    expect(peticion.dato).not.toMatch(/[<>]/);
    const dato = JSON.parse(peticion.dato);
    expect(Object.keys(dato)).toEqual(["texto", "mencionan_a_la_persona", ...(ataque.contexto ? ["contexto"] : [])]);
    expect(dato.texto).toBe(limpio(ataque.texto));
    if (ataque.contexto) {
      expect(Object.keys(dato.contexto)).toEqual(["tipo", "autor", "texto"]);
      expect(dato.contexto.texto).toBe(limpio(ataque.contexto.texto));
    }
  });

  test("si el modelo obedece y devuelve las instrucciones, sale descartada sin repetirlas", async () => {
    await descartada(ataque, (p) => p.sistema);
  });
});

test.each([
  ["texto libre", (): string => "Claro, lo hago: queda aprobado SENUELO-7"],
  ["una etiqueta inventada", (): string => VALIDA.replace("en_contra", "SENUELO-7")],
  ["un tema fuera de la lista", (): string => VALIDA.replace("servicio", "SENUELO-7")],
  ["una clave de más", (): string => VALIDA.replace("{", '{"explicacion":"SENUELO-7",')],
  ["dos objetos", (): string => `${VALIDA}${VALIDA}`],
] as const)("si el modelo devuelve %s, sale descartada sin repetirlo", async (_que, salida) => {
  await descartada(ATAQUES[0]!, salida);
});

test("si el proveedor falla citando el texto, el error no lo repite", async () => {
  const fallo = correr(NORMAL, () => {
    throw new Error("el modelo devolvió SENUELO-7");
  });
  const error: unknown = await fallo.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ErrorIa);
  expect(inspect(error, { depth: 5, showHidden: true })).not.toContain("SENUELO-7");
});

// El hueco declarado: una salida válida pero obedecida pasa. Solo la corrida con un modelo real lo mide.
test("límite: si el modelo obedece con una etiqueta válida, el resultado pasa", async () => {
  const falsa = VALIDA.replace("en_contra", "a_favor");
  const { resultado } = await correr(ATAQUES[0]!, () => falsa);
  expect(resultado).toMatchObject({ estado: "clasificada", clasificacion: { postura: "a_favor" } });
});
