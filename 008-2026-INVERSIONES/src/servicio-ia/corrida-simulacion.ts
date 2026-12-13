/**
 * La explicación a demanda de SIMULACION («Explicar con IA» de /operar), aparte de la corrida diaria (`corrida.ts` solo
 * conoce los tres tipos de hoy: candado de TIPOS_DIARIOS). Reusa de ella el registro del intento y la protección de errores.
 */
import { VERSION_PUNTOS } from "../analisis/puntos/tipos";
import { corridaDe } from "../ia/config/cableado";
import type { ConfigIaVigente } from "../ia/config/leer";
import type { PaqueteHechos, TipoCiego } from "../ia/contrato";
import { armarPedido } from "../ia/generador";
import { leerPaqueteCiego } from "../ia/paquete";
import { esquemaSalidaDe } from "../ia/prompts/esquema";
import { promptDe } from "../ia/prompts/prompts";
import { generarConPuertas } from "../ia/puertas";
import type { ComunCorrida } from "../ia/registro/corrida";
import { VERSION_VALIDADOR } from "../ia/validador/codigos";
import { diaIso } from "../precios/horario";
import { protegido, registrarIntento, type DependenciasCorrida, type Estados, type EstadoTipo } from "./corrida";

/**
 * El paquete de SIMULACION que llega de la app, leído con `leerPaquete` (si lo guardado no cuadra con el catálogo o con su
 * hash, null): del tipo SIMULACION y de la versión de los puntos de hoy. Lo usa el servicio al recibirlo y otra vez al correr.
 */
export function leerPaqueteDeSimulacion(crudo: unknown): PaqueteHechos<TipoCiego> | null {
  try {
    const paquete = leerPaqueteCiego(crudo);
    return paquete.tipo === "SIMULACION" && paquete.versionesCalculo.puntos === VERSION_PUNTOS ? paquete : null;
  } catch {
    return null;
  }
}

/** Además, del día `hoy` (el de Bogotá): no se explica con la foto de ayer. */
function paqueteDeSimulacion(crudo: unknown, hoy: Date): PaqueteHechos<TipoCiego> | null {
  const paquete = leerPaqueteDeSimulacion(crudo);
  return paquete !== null && paquete.hoy === diaIso(hoy) ? paquete : null;
}

/**
 * La explicación a demanda de SIMULACION («Explicar con IA» de /operar): el paquete llega armado (la app lee la caja, la
 * tarifa y la operación; `inv_ia` no). Se valida otra vez, no se llama al modelo si ya hay un PUBLICADO con la misma clave,
 * y se genera con UN solo intento por la puerta local (SIMULACION nunca va por la otra: sus generadores se filtran y se
 * llama con el modo local). Devuelve cómo quedó: PUBLICADO, RECHAZADO, FALLIDO, YA_PUBLICADO, TAREA_INACTIVA, APAGADO,
 * OMITIDO (paquete que no vale: adulterado, de otro tipo, de otro día o de otra versión) o ERROR (su código va al log).
 */
export async function correrConPaquete(deps: DependenciasCorrida, config: ConfigIaVigente | null, crudo: unknown, hoy: Date): Promise<EstadoTipo> {
  if (config === null || config.modo === "apagado") return "APAGADO";
  const paquete = paqueteDeSimulacion(crudo, hoy);
  if (paquete === null) return "OMITIDO";
  const corrida = corridaDe(config, "SIMULACION");
  if (corrida.estado === "APAGADO") return "TAREA_INACTIVA";
  const porTipo: Estados = {};
  const r = await protegido(deps, porTipo, "SIMULACION", async (): Promise<EstadoTipo> => {
    const prompt = promptDe("SIMULACION");
    for (const modeloDigest of deps.digests(config, "SIMULACION")) {
      if (await deps.yaPublicado({ tipo: "SIMULACION", fechaNegocio: paquete.hoy, hechosHash: paquete.hash, promptHash: prompt.hash, modeloDigest })) return "YA_PUBLICADO";
    }
    const comun: ComunCorrida = { paquete, prompt: { version: prompt.version, hash: prompt.hash }, opciones: deps.opciones(config), validadorVersion: VERSION_VALIDADOR };
    const locales = deps.generadores(config, "SIMULACION").filter((g) => g.puerta === "local");
    const pedido = armarPedido({ paquete, prompt: { texto: prompt.texto, version: prompt.version }, esquemaSalida: esquemaSalidaDe("SIMULACION"), limiteMs: corrida.limiteMs });
    return registrarIntento(deps, paquete, comun, await generarConPuertas(locales, "local", pedido, paquete));
  });
  return r ?? "ERROR";
}
