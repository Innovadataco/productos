// E3b (b) · B3 · decisión (iii) de Fábrica Inv: la cuenta de cierres de la señal 8 sale del MOTOR. `escenariosEspecie` en OK trae `dias` = `posicion.diasTotales` (los días HÁBILES con cierre propio), no la cuenta cruda
// de filas: el lector no filtra fines de semana ni festivos. Rojo primero: la variante OK no traía `dias`. Datos FICTICIOS.
import { describe, expect, it } from "vitest";
import { escenariosEspecie } from "@/operar/decision/escenarios-especie";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import type { AccionEntrada, Cierre } from "@/proyecciones/tipos";
import { accion, dia, diasHabiles, entradas, serieAleatoria } from "../../proyecciones/ficticio";

const parametros = () => {
  const v = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: 100, semilla: 5 });
  if (!v.ok) throw new Error("parámetros inválidos");
  return v.valor;
};
const correr = (a: AccionEntrada) => escenariosEspecie({ historia: entradas([a]), accion: a, referencia: 1000, parametros: parametros() });
/** Tres filas de fin de semana (sábado, sábado, domingo) en fechas que ninguna serie de lunes a viernes usa. */
const FINES_DE_SEMANA: Cierre[] = [dia("2019-02-02"), dia("2019-02-09"), dia("2019-02-10")].map((d, j) => ({ dia: d, precio: 1000 + j }));

describe("`escenariosEspecie` · `dias` = los días hábiles del motor", () => {
  it("OK: `dias` es el número de cierres de días hábiles (300)", () => {
    const r = correr(accion("id-fict", 0, serieAleatoria(diasHabiles("2019-01-02", 300), 1000, 3)));
    expect(r).toMatchObject({ estado: "OK", dias: 300 });
  });
  it("OK con 3 filas de fin de semana además de 499 hábiles: `dias` es 499, NO 502 (el lector no filtra los fines de semana: el motor sí)", () => {
    const habiles = serieAleatoria(diasHabiles("2019-01-02", 499), 1000, 3);
    const cierres = [...habiles, ...FINES_DE_SEMANA].sort((a, b) => a.dia.getTime() - b.dia.getTime());
    expect(cierres).toHaveLength(502);
    const r = correr(accion("id-fict", 0, cierres));
    expect(r).toMatchObject({ estado: "OK", dias: 499 });
  });
  it("un festivo del calendario también se descarta: 300 hábiles y uno de los festivos dados dan 300", () => {
    const festivo = dia("2019-06-12"); // de FESTIVOS_FICTICIOS (entradas() lo pasa como no hábil)
    const habiles = serieAleatoria(diasHabiles("2019-01-02", 300), 1000, 3);
    const cierres = [...habiles, { dia: festivo, precio: 1010 }].sort((a, b) => a.dia.getTime() - b.dia.getTime());
    expect(correr(accion("id-fict", 0, cierres))).toMatchObject({ estado: "OK", dias: 300 });
  });
  it("HISTORIA_CORTA ya traía `dias` (30) y sigue igual", () => {
    expect(correr(accion("id-fict", 0, serieAleatoria(diasHabiles("2019-01-02", 30), 1000, 3)))).toEqual({ estado: "HISTORIA_CORTA", dias: 30 });
  });
});
