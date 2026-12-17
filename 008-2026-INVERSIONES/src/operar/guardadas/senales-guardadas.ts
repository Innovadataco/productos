/**
 * D-039 fase 2 (E2', contrato §5) · la lectura de lo guardado: las filas v5, v6 y v7 traen las señales; las v2, v3 y v4 se leen como «sin señales». Puro: sin base ni reloj.
 * - `leerFilaGuardada(fila)`: valida la forma según `versiones.veredicto` (las mismas reglas de `armarFila` más el DTO cerrado del dueño en la v5), RECALCULA la huella
 *   desde formato, entradas, precio y versiones, y devuelve las señales leídas. Lanza `ErrorFilaSimulacion` (FORMA) sin citar lo recibido.
 * - `leerSenalesGuardadas(resultado, versiones)`: en la v5 el estado se RECALCULA desde `valor` (con valor, INFORMATIVA; sin valor, SIN_DATO); en la v6 (E3' T5a) y la v7 se lee el estado y el umbral guardados, ya validados.
 *   El color sale SOLO de `colorDe` (senales/construir.ts); nada del color se confía a lo guardado. Una fila v2, v3 o v4 da SIN_SENALES; si trae `senales`, se rechaza.
 */
import { ErrorCanonico } from "@/ia/hash";
import { colorDe } from "@/operar/senales/construir";
import type { Senal } from "@/operar/senales/tipos";
import type { LineaSenalDueno } from "./dto-dueno";
import { ErrorFilaSimulacion, validarPartesLeidas, validarResultadoLeido } from "./fila";
import { huellaSimulacion } from "./huella";
import { traeSenales, traeUmbrales } from "./versiones-con-senales";
import type { EntradasGuardadas, PrecioUsado, VersionesGuardadas } from "./tipos";

/** Una señal leída: la guardada con su estado recalculado y el color derivado (`colorDe`). */
export type LineaSenalLeida = LineaSenalDueno & { readonly color: Senal["color"] };

export type SenalesLeidas =
  | { readonly tipo: "SIN_SENALES" }
  | { readonly tipo: "CON_SENALES"; readonly lista: readonly LineaSenalLeida[]; readonly historia: { readonly usados: number; readonly noVerificados: number } };

export interface FilaGuardadaLeida {
  readonly veredicto: string;
  /** La huella RECALCULADA desde las partes (formato, entradas, precio y versiones); igual a la guardada o la lectura lanza. */
  readonly huella: string;
  readonly senales: SenalesLeidas;
}

const falla = (campo: string): never => {
  throw new ErrorFilaSimulacion("FORMA", campo);
};
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Las señales de lo guardado (resultado y versiones de la MISMA fila). */
export function leerSenalesGuardadas(resultado: unknown, versiones: unknown): SenalesLeidas {
  if (!esObjeto(resultado) || !esObjeto(versiones)) return falla("resultado");
  // Una fila vieja (v2, v3 o v4) no trae `senales` en ningún lado: se lee como «sin señales». Si las trae, se rechaza (la forma exacta lo hace en `validarResultadoLeido`).
  validarResultadoLeido(resultado, versiones);
  if (!traeSenales(versiones.veredicto)) return { tipo: "SIN_SENALES" };
  const senales = resultado.senales;
  if (senales === null) return { tipo: "SIN_SENALES" };
  const s = senales as { lista: readonly LineaSenalDueno[]; historia: { usados: number; noVerificados: number } };
  const conUmbrales = traeUmbrales(versiones.veredicto);
  const lista = s.lista.map((l): LineaSenalLeida => {
    // v6 (E3' T5a): el estado y el umbral guardados (AVISO y SIN_AVISO no se pueden recalcular sin la fila de umbrales); ya se comprobaron coherentes con `valor`, `umbral` y `motivoSinDato`.
    // v5: el estado se RECALCULA desde `valor`, y el umbral es siempre null.
    const estado = conUmbrales ? l.estado : l.valor !== null ? "INFORMATIVA" : "SIN_DATO";
    const umbral = l.umbral === null ? null : structuredClone(l.umbral);
    return { clave: l.clave, estado, valor: structuredClone(l.valor), umbral, motivoSinDato: l.motivoSinDato, color: colorDe(estado) } as LineaSenalLeida;
  });
  return { tipo: "CON_SENALES", lista, historia: { usados: s.historia.usados, noVerificados: s.historia.noVerificados } };
}

/** La huella desde las partes; un valor que el JSON canónico no admite (decimal, fecha) es una fila mal formada, no un fallo. Cualquier otro error (de programación) se relanza. */
function huellaDe(formato: unknown, entradas: unknown, precio: unknown, versiones: unknown): string {
  if (typeof formato !== "string") return falla("formato");
  try {
    return huellaSimulacion({ formato, entradas: entradas as EntradasGuardadas, precio: precio as PrecioUsado, versiones: versiones as VersionesGuardadas });
  } catch (e) {
    if (!(e instanceof ErrorCanonico)) throw e;
    return falla("huella");
  }
}

export function leerFilaGuardada(fila: unknown): FilaGuardadaLeida {
  if (!esObjeto(fila)) return falla("fila");
  const { entradas, precio, versiones, resultado } = fila;
  validarPartesLeidas({ entradas, precio, versiones, resultado });
  const huella = huellaDe(fila.formato, entradas, precio, versiones);
  if (fila.huella !== huella) return falla("huella");
  return { veredicto: (versiones as { veredicto: string }).veredicto, huella, senales: leerSenalesGuardadas(resultado, versiones) };
}
