/** Qué ciclos corren según lo configurado: el de borrar, siempre; los otros quedan apagados y se dice por qué. */
import { describe, expect, test } from "vitest";
import { crearCiclos, type PiezasDeConexion } from "@/agente/ciclos";
import { crearRegistro } from "@/registro/log";
import { crearRelojSimulado } from "./apoyo/reloj-simulado";

const CLAVE = Buffer.alloc(32, 7).toString("base64");
const COMPLETO = {
  VIGIA_CLAVE_MAESTRA_ACTIVA: "v1",
  VIGIA_CLAVE_MAESTRA_V1: CLAVE,
  VIGIA_IA_URL: "http://localhost:11435",
  VIGIA_CICLO_X_DIA: "1",
};
const CONEXION = {} as PiezasDeConexion;

function montar(entorno: Record<string, string>, conexion: PiezasDeConexion | null = CONEXION) {
  const lineas: Array<Record<string, unknown>> = [];
  const ciclos = crearCiclos({
    clientes: async () => [],
    enCliente: () => () => Promise.reject(new Error("aquí no se usa la base")),
    reloj: crearRelojSimulado().reloj,
    registro: crearRegistro({ nivel: "info", escribir: (l) => lineas.push(JSON.parse(l)) }),
    entorno,
    conexion,
  });
  const apagados = lineas.filter((l) => l.msg === "ciclo apagado").map((l) => [l.ciclo, l.motivo]);
  return { nombres: ciclos.map((c) => c.nombre), apagados, lineas };
}

const sin = (...claves: (keyof typeof COMPLETO)[]) =>
  Object.fromEntries(Object.entries(COMPLETO).filter(([k]) => !(claves as string[]).includes(k)));

describe("crearCiclos", () => {
  test("con todo, los tres y sin avisos", () => {
    expect(montar(COMPLETO)).toMatchObject({ nombres: ["borrar", "leer", "clasificar"], apagados: [] });
  });

  test("sin nada configurado se borra igual, y dice qué falta en cada uno", () => {
    const { nombres, apagados } = montar({}, null);
    expect(nombres).toEqual(["borrar"]);
    expect(apagados).toEqual([
      ["leer", expect.stringContaining("conexión con X")],
      ["clasificar", expect.stringContaining("conexión con X")],
    ]);
  });

  test.each<[string, Record<string, string>, string[], string]>([
    ["sin la dirección del modelo no clasifica, aunque haya una por omisión", sin("VIGIA_IA_URL"), ["borrar", "leer"], "VIGIA_IA_URL"],
    ["sin el día del ciclo de cobro no lee", sin("VIGIA_CICLO_X_DIA"), ["borrar", "clasificar"], "VIGIA_CICLO_X_DIA"],
    ["con un modelo no admitido no clasifica", { ...COMPLETO, VIGIA_IA_MODELO: "otro" }, ["borrar", "leer"], "VIGIA_IA_MODELO"],
    ["con la dirección de fuera no clasifica", { ...COMPLETO, VIGIA_IA_URL: "https://modelo.example" }, ["borrar", "leer"], "VIGIA_IA_URL"],
  ])("%s", (_nombre, entorno, nombres, falta) => {
    const m = montar(entorno);
    expect(m.nombres).toEqual(nombres);
    expect(m.apagados).toEqual([[expect.any(String), expect.stringContaining(falta)]]);
  });

  test.each([
    ["falta", sin("VIGIA_CLAVE_MAESTRA_V1")],
    ["no sirve", { ...COMPLETO, VIGIA_CLAVE_MAESTRA_V1: "clave-que-no-sirve" }],
  ])("si la clave maestra %s solo se borra, y el registro no la muestra", (_nombre, entorno) => {
    const m = montar(entorno);
    expect(m.nombres).toEqual(["borrar"]);
    expect(m.apagados).toHaveLength(2);
    expect(JSON.stringify(m.lineas)).not.toContain("clave-que-no-sirve");
  });
});
