/**
 * Los parámetros de la proyección de UNA especie, en un solo lugar (HOJA-SEC): los fijos de `PARAMETROS_ESPECIE`, más las trayectorias y la
 * semilla de la pantalla, validados. Devuelve el resultado de `validarParametros`: quien llama decide qué hace con uno inválido (la hoja
 * de vida, un error de cálculo; las pantallas de /operar, una excepción). Puro.
 */
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "../../app/proyecciones/controles";
import { validarParametros } from "../../proyecciones/parametros";
import { PARAMETROS_ESPECIE } from "./proyeccion";

export const parametrosEspecie = (): ReturnType<typeof validarParametros> =>
  validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
