// D-039 fase 2 · Control 0: la respuesta de la FAMILIA queda fija. Se arma con las mismas funciones que usa la ruta (`aRespuestaSimulacion` y `aVistaPractica(e, false)`)
// y su JSON se compara con el guardado en __snapshots__. Debe estar en verde ANTES y DESPUÉS de E1 (el cambio es del dueño) y también tras el commit de ESCRITA.
// Datos inventados (FICTICIA-*, 2027).
import { describe, expect, it } from "vitest";
import { aRespuestaSimulacion } from "@/app/operar/serializar-simulacion";
import { aVistaPractica } from "@/app/operar/practico/vista";
import { simularOperacion } from "@/operar/simulador/simular";
import { A, CONTEXTO, D, ESTADO, operacion } from "../simulador/apoyo/estado.ficticio";
import { tarifa } from "../tarifa/apoyo/tarifa.ficticio";
import { entradaCompleta } from "../practico/apoyo/entrada-vista";

const CORTE = new Date(Date.UTC(2027, 2, 12));
const contexto = { ...CONTEXTO, tarifas: { COMPRA: tarifa() } };
const compra = () => operacion(A, "COMPRAR", 3n, "4613.27");
const respuesta = (cajaAl: Date | null, conPrecio: boolean, conPractico: boolean) => {
  const op = compra();
  return aRespuestaSimulacion(
    simularOperacion(ESTADO, op, contexto), op.instrumentoId, ESTADO.posiciones, cajaAl, null,
    conPrecio ? { precio: D("4700.5"), cierreFecha: new Date(Date.UTC(2027, 2, 11)) } : null,
    conPractico ? aVistaPractica(entradaCompleta(), false) : null,
  );
};

describe("la respuesta de la familia no cambia (Control 0)", () => {
  it("con la caja de A&V, sin precio escrito y con el práctico: el JSON es el fijado", () => {
    expect(JSON.stringify(respuesta(CORTE, false, true), null, 1)).toMatchSnapshot();
  });
  it("sin certificación, con precio escrito y sin práctico: el JSON es el fijado", () => {
    expect(JSON.stringify(respuesta(null, true, false), null, 1)).toMatchSnapshot();
  });
  it("la vista práctica de la familia (`aVistaPractica(e, false)`) es la fijada", () => {
    expect(JSON.stringify(aVistaPractica(entradaCompleta(), false), null, 1)).toMatchSnapshot();
  });
  it("la familia trae la caja, el peso de cada especie, el análisis y las reglas, y no trae `decision` ni `condiciones`", () => {
    const r = respuesta(CORTE, false, true);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.vista.especies.length).toBeGreaterThan(1);
    expect(r.vista).toHaveProperty("cajaAntes");
    expect(r.vista).toHaveProperty("cajaFuente");
    expect(r.vista).toHaveProperty("valorAccionesAntes");
    expect(r.vista).toHaveProperty("reglas");
    expect("decision" in r.vista).toBe(false);
    expect("condiciones" in r.vista).toBe(false);
  });
});
