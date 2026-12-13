// D-039 fase 2 (Fábrica, 17:28) · los errores del formulario del DUEÑO: ESPECIE_DESCONOCIDA y ORDEN_FUERA_DE_RANGO tienen texto propio, sin «portafolio» ni «posición»;
// la FAMILIA conserva sus textos de hoy (y el detector los marca: control positivo). No cambia CUÁNDO salta cada error. Datos inventados.
import { describe, expect, it } from "vitest";
import { aRespuestaSimulacion } from "@/app/operar/serializar-simulacion";
import { clavesDelDueno, clavesDelPortafolioEn } from "@/operar/guardadas/claves-del-portafolio";
import { ESQUEMA_RESPUESTA_DUENO } from "@/operar/guardadas/dto-dueno";
import { respuestaDuenoConErrores } from "@/operar/pantalla/respuesta-simulacion";
import type { SimulacionServidor } from "@/operar/pantalla/simular-servidor";
import type { ErrorSimulacion } from "@/operar/simulador/tipos";
import { textoError } from "@/operar/simulador/textos";

const TODOS: readonly ErrorSimulacion[] = [
  { codigo: "LADO_INVALIDO" }, { codigo: "CANTIDAD_NO_POSITIVA" }, { codigo: "CANTIDAD_FUERA_DE_RANGO" }, { codigo: "PRECIO_NO_POSITIVO" }, { codigo: "PRECIO_FUERA_DE_ESCALA" },
  { codigo: "ESPECIE_DESCONOCIDA" }, { codigo: "VENTA_SUPERA_TENENCIA", tiene: 5n, pide: 9n }, { codigo: "ORDEN_FUERA_DE_RANGO" },
];
const NUEVO_ESPECIE = "Esta especie no se puede simular en Inversiones.";
const NUEVO_ORDEN = "Los valores de esta simulación son demasiado grandes para calcularlos con exactitud.";
const delDueno = (e: ErrorSimulacion) => respuestaDuenoConErrores({ resultado: { ok: false, errores: [e] } } as unknown as SimulacionServidor);
const deLaFamilia = (e: ErrorSimulacion) => aRespuestaSimulacion({ ok: false, errores: [e] }, "id", [], null, null);

describe("los errores del formulario · el dueño", () => {
  it("ESPECIE_DESCONOCIDA y ORDEN_FUERA_DE_RANGO dicen el texto nuevo", () => {
    expect(delDueno({ codigo: "ESPECIE_DESCONOCIDA" })).toStrictEqual({ ok: false, errores: [NUEVO_ESPECIE] });
    expect(delDueno({ codigo: "ORDEN_FUERA_DE_RANGO" })).toStrictEqual({ ok: false, errores: [NUEVO_ORDEN] });
  });
  it("los otros seis errores conservan su texto de siempre", () => {
    for (const e of TODOS.filter((x) => x.codigo !== "ESPECIE_DESCONOCIDA" && x.codigo !== "ORDEN_FUERA_DE_RANGO")) expect(delDueno(e)).toStrictEqual({ ok: false, errores: [textoError(e)] });
  });
  it("los ocho errores pasan el detector del dueño sin excepciones (esquema y barrido de palabras)", () => {
    for (const e of TODOS) expect(clavesDelDueno(delDueno(e), { esquema: ESQUEMA_RESPUESTA_DUENO }), e.codigo).toEqual([]);
  });
});

describe("los errores del formulario · la familia no cambia", () => {
  it("ESPECIE_DESCONOCIDA y ORDEN_FUERA_DE_RANGO conservan el texto de hoy", () => {
    expect(deLaFamilia({ codigo: "ESPECIE_DESCONOCIDA" })).toStrictEqual({ ok: false, errores: ["La especie no está en su portafolio en Inversiones: no hay cantidad ni cierre para simular."] });
    expect(deLaFamilia({ codigo: "ORDEN_FUERA_DE_RANGO" })).toStrictEqual({ ok: false, errores: ["El valor de la orden, o el de la posición que deja, es demasiado grande para calcularlo con exactitud."] });
  });
  it("control positivo: el detector marca «portafolio» y «posición» en los textos de la familia", () => {
    expect(clavesDelPortafolioEn(deLaFamilia({ codigo: "ESPECIE_DESCONOCIDA" }))).toContainEqual(expect.stringContaining("portafolio"));
    expect(clavesDelPortafolioEn(deLaFamilia({ codigo: "ORDEN_FUERA_DE_RANGO" }))).toContainEqual(expect.stringContaining("posición"));
  });
});
