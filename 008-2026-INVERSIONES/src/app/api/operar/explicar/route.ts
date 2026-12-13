import { exigirDuenoApi } from "@/auth/sesion";
import { respuestaJson } from "@/auth/respuestas";
import { clienteAnalisisDelEntorno, type MotivoAnalisis } from "@/ia/config/analisis-servicio";
import { corridaDe } from "@/ia/config/cableado";
import { permitidoAnalisis } from "@/ia/config/frecuencia";
import { leerConfigIa } from "@/ia/config/leer";
import { PATRON_HASH } from "@/ia/hash";
import { db } from "@/lib/db";
import { huellaCambios } from "@/operar/analisis/huella";
import { armarSimulacion } from "@/operar/pantalla/armador";
import { CLAVES_SIMULACION, leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { leerResultadoExplicacion } from "@/operar/pantalla/explicar";
import { simularEnServidor } from "@/operar/pantalla/simular-servidor";
import { diaIso, fechaEnBogota } from "@/precios/horario";
import { leerCuerpoJson, origenRechazado } from "@/plan/edicion/http";

export const dynamic = "force-dynamic";

/** Los siete campos de la simulación y la huella, todos texto corto: caben de sobra en 1 KB (como /simular). */
const CUERPO_MAX_BYTES = 1024;
const CLAVE_HUELLA = "huellaCambios";
const PEDIDO_INVALIDO = "Solicitud inválida.";
const MENSAJE = "No se pudo pedir la explicación.";
const VUELVA_A_SIMULAR = "La simulación cambió. Vuelva a simular.";

/** Cada motivo del servicio con su estado HTTP y su código para la pantalla (que lo dice con un texto fijo). */
const POR_MOTIVO: Readonly<Record<MotivoAnalisis, readonly [number, string]>> = Object.freeze({
  ANALISIS_APAGADO: [403, "ANALISIS_APAGADO"],
  TAREA_INACTIVA: [409, "TAREA_INACTIVA"],
  OCUPADO: [429, "OCUPADO"],
  ESPERA_MINIMA: [429, "ESPERA_MINIMA"],
  SERVICIO_TOKEN: [503, "SERVICIO_NO_DISPONIBLE"],
  SERVICIO_NO_DISPONIBLE: [503, "SERVICIO_NO_DISPONIBLE"],
  RESPUESTA_INVALIDA: [502, "RESPUESTA_INVALIDA"],
  // El paquete lo armó el servidor: que el servicio lo rechace es un defecto nuestro, no del dueño.
  PAQUETE_INVALIDO: [500, "ERROR_INTERNO"],
});

const sinServicio = (): Response => respuestaJson({ error: MENSAJE, codigo: "SERVICIO_NO_DISPONIBLE" }, 503);
const registrar = (que: string, error: unknown): void => console.error(`[operar:explicar] ${que} (${error instanceof Error ? error.name : "desconocido"})`);

/** El cuerpo: EXACTAMENTE los siete campos de la simulación y la huella; null si no es un objeto con esas claves y una huella sha256. */
function partirCuerpo(valor: unknown): { readonly simulacion: unknown; readonly huella: string } | null {
  if (typeof valor !== "object" || valor === null || Array.isArray(valor)) return null;
  const { [CLAVE_HUELLA]: huella, ...simulacion } = valor as Record<string, unknown>;
  if (typeof huella !== "string" || !PATRON_HASH.test(huella)) return null;
  return Object.keys(simulacion).length === CLAVES_SIMULACION.length ? { simulacion, huella } : null;
}

/**
 * POST /api/operar/explicar · «Explicar con IA»: le pide al servicio inv-008-ia que describa en español cómo queda el
 * portafolio DESPUÉS de la operación simulada (la lista de «Para revisar» muestra qué cambia), solo del dueño.
 * Origin (CSRF) → guardián del dueño (la familia, 403) → un pedido cada pocos segundos → cuerpo de 1 KB con los siete
 * campos de la simulación y la `huellaCambios` de la que se ve → los dos interruptores (`analisisDemanda` y la tarea
 * SIMULACION, releídos en cada pedido: 403 o 409 sin recalcular nada) → la simulación se RECALCULA en el servidor y su
 * huella tiene que ser la mostrada (si no, 409 «vuelva a simular»: nunca se confía en el cliente) → solo los puntos del
 * después (sin ellos, SIN_PUNTOS) → el paquete lo arma el servidor y va al servicio, que responde enseguida: 202 con el
 * lugar y el hash, o el motivo del descarte. Sin caché; errores genéricos y sin cifras.
 */
export async function POST(pedido: Request): Promise<Response> {
  const rechazo = origenRechazado(pedido);
  if (rechazo) return rechazo;
  try {
    const sesion = await exigirDuenoApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    const frecuencia = permitidoAnalisis(sesion.usuario.id, Date.now());
    if (!frecuencia.permitido) return respuestaJson({ error: "Demasiadas solicitudes" }, 429, { "Retry-After": String(frecuencia.reintentarEnS) });
    const cuerpo = await leerCuerpoJson(pedido, CUERPO_MAX_BYTES);
    const partido = cuerpo.ok ? partirCuerpo(cuerpo.valor) : null;
    const leido = partido === null ? null : leerPedidoSimulacion(partido.simulacion);
    if (partido === null || leido === null) return respuestaJson({ error: PEDIDO_INVALIDO }, 400);
    if (!leido.ok) return respuestaJson({ error: PEDIDO_INVALIDO, campos: leido.campos }, 400);

    const config = await leerConfigIa(db);
    const corrida = corridaDe(config, "SIMULACION");
    if (corrida.estado === "APAGADO") {
      const tareaInactiva = corrida.motivo === "TAREA_INACTIVA" && config !== null && config.analisisDemanda;
      return tareaInactiva ? respuestaJson({ error: MENSAJE, codigo: "TAREA_INACTIVA" }, 409) : respuestaJson({ error: MENSAJE, codigo: "ANALISIS_APAGADO" }, 403);
    }
    if (config === null || !config.analisisDemanda) return respuestaJson({ error: MENSAJE, codigo: "ANALISIS_APAGADO" }, 403);

    const hecha = await simularEnServidor(db, sesion.usuario.id, leido.valor);
    const cambios = hecha.resultado.ok && hecha.analisis !== null ? hecha.analisis.cambios : null;
    if (cambios === null || huellaCambios(cambios) !== partido.huella) return respuestaJson({ error: VUELVA_A_SIMULAR, codigo: "VUELVA_A_SIMULAR" }, 409);

    // El armador decide si hay algo que explicar (el mismo predicado que `puedeExplicar`): null es SIN_PUNTOS.
    const paquete = armarSimulacion({ cambios, nombres: hecha.analisis?.nombres ?? new Map(), vigencias: hecha.vigencias, hoy: diaIso(fechaEnBogota(new Date())) });
    if (paquete === null) return respuestaJson({ estado: "SIN_PUNTOS" }, 200);
    const cliente = clienteAnalisisDelEntorno(process.env);
    if (cliente === null) return sinServicio();
    let r: Awaited<ReturnType<typeof cliente.pedirSimulacion>>;
    try {
      r = await cliente.pedirSimulacion(paquete);
    } catch (error) {
      registrar("el servicio no respondió bien", error);
      return respuestaJson({ error: MENSAJE, codigo: "RESPUESTA_INVALIDA" }, 502);
    }
    if (r.ok) return respuestaJson({ estado: "ACEPTADO", lugar: r.lugar, hash: r.hash }, 202);
    const [estado, codigo] = POR_MOTIVO[r.motivo];
    const cabeceras: Record<string, string> = r.reintentarEnS === undefined ? {} : { "Retry-After": String(r.reintentarEnS) };
    return respuestaJson(r.reintentarEnS === undefined ? { error: MENSAJE, codigo } : { error: MENSAJE, codigo, reintentarEnS: r.reintentarEnS }, estado, cabeceras);
  } catch (error) {
    registrar("no se pudo pedir la explicación", error);
    return respuestaJson({ error: MENSAJE, codigo: "ERROR_INTERNO" }, 500);
  }
}

/**
 * GET /api/operar/explicar?h=<sha256 del paquete> · el estado de la explicación pedida, solo del dueño: lo que el servicio
 * dice que corre (EN_CURSO) o espera (EN_ESPERA) con ese hash, y si no, lo último que quedó registrado (PUBLICADO,
 * validado de nuevo, RECHAZADO o FALLIDO con su motivo en palabras) o SIN_RESULTADO. Solo lee filas SIMULACION. Sin caché.
 */
export async function GET(pedido: Request): Promise<Response> {
  try {
    const sesion = await exigirDuenoApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    const h = new URL(pedido.url).searchParams.get("h");
    if (h === null || !PATRON_HASH.test(h)) return respuestaJson({ error: PEDIDO_INVALIDO }, 400);

    // Lo que corre ahora manda sobre lo viejo (un reintento del mismo paquete): si el servicio no responde, se lee la base.
    const cliente = clienteAnalisisDelEntorno(process.env);
    let termino: string | null = null;
    if (cliente !== null) {
      const lectura = await cliente.estado().catch(() => null);
      if (lectura !== null && lectura.ok) {
        const e = lectura.estado;
        if (e.hashEnCurso === h) return respuestaJson({ estado: "EN_CURSO" }, 200);
        if (e.hashEnEspera === h) return respuestaJson({ estado: "EN_ESPERA" }, 200);
        termino = e.ultimo?.hash === h ? e.ultimo.estado : null;
      }
    }
    const resultado = await leerResultadoExplicacion(db, h);
    if (resultado !== null) return respuestaJson(resultado, 200);
    return respuestaJson(termino === "DESCARTADO" || termino === "ERROR" ? { estado: "SIN_RESULTADO", termino } : { estado: "SIN_RESULTADO" }, 200);
  } catch (error) {
    registrar("no se pudo leer la explicación", error);
    return respuestaJson({ error: MENSAJE, codigo: "ERROR_INTERNO" }, 500);
  }
}
