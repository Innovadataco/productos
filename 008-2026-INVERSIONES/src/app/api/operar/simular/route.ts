import { origenRechazado, leerCuerpoJson } from "@/plan/edicion/http";
import { respuestaJson } from "@/auth/respuestas";
import { exigirSesionApi } from "@/auth/sesion";
import { esDueno } from "@/auth/roles";
import { db } from "@/lib/db";
import { leerPedidoSimulacion } from "@/operar/pantalla/entrada";
import { permitidoSimular } from "@/operar/pantalla/frecuencia";
import { simularEnServidor } from "@/operar/pantalla/simular-servidor";
import { armarPractica, respuestaDe } from "@/operar/pantalla/respuesta-simulacion";
import { ErrorFilaSimulacion } from "@/operar/guardadas/fila";
import { COMISIONISTA_DUENO } from "@/operar/guardadas/comisionista-dueno";
import { GuardadoIncierto, simularYGuardar } from "@/operar/guardadas/simular-y-guardar";
import { TEXTOS_SIMULADOR } from "@/app/operar/textos-simulador";

export const dynamic = "force-dynamic";

/** Siete campos cortos en JSON (ocho con el puntero de Yahoo, diez con la punta opcional, once con ambas) caben de sobra en 1 KB. */
const CUERPO_MAX_BYTES = 1024;
const PEDIDO_INVALIDO = "Solicitud inválida.";
/** El texto de la familia y de todo fallo ANTES de entrar a guardar. El cliente del dueño lo lee como «no se guardó» (solo se emite cuando todavía no se guardó): nunca se responde ya dentro de guardar. */
const NO_SE_PUDO = TEXTOS_SIMULADOR.FALLO;
const NO_SE_GUARDO = TEXTOS_SIMULADOR.NO_SE_GUARDO;
const NO_CONFIRMADO = TEXTOS_SIMULADOR.NO_CONFIRMADO;
const NO_SE_GUARDO_TAMANO = TEXTOS_SIMULADOR.NO_SE_GUARDO_TAMANO;
const DEMASIADAS = "Demasiadas simulaciones seguidas. Intente de nuevo en un momento.";

/** Un nombre de error para el registro: nunca su mensaje ni el DETAIL de la base (traerían montos o la fila). */
const nombreDe = (error: unknown): string => {
  if (!(error instanceof Error)) return "desconocido";
  const codigo = (error as { code?: unknown }).code;
  return typeof codigo === "string" ? `${error.name}:${codigo}` : error.name;
};

/**
 * POST /api/operar/simular · el simulador «¿Y si…?» de /operar (O2 con la tarifa de O5). Dos ramas según el rol (D-038, D1 de Fábrica):
 * - La FAMILIA simula SIN guardar, como siempre: ni transacción, ni fila, ni número, ni la decisión que calcula el sistema.
 * - El DUEÑO simula Y guarda la simulación en la MISMA transacción (`simularYGuardar`) y recibe `guardada` (número y fecha). Si la
 *   escritura o el cálculo fallan, no hay resultado ni número: 500 «La simulación no se guardó» (o, si la transacción rechazó tras el INSERT y no se sabe si quedó, «No se pudo confirmar si la simulación se guardó»).
 * Orden: Origin de la lista (CSRF) → sesión revalidada contra la base → el rol (la escritura es solo del dueño) → límite por usuario
 * (429 con Retry-After) → cuerpo JSON de 1 KB con EXACTAMENTE siete claves, o esas siete más las opcionales (el puntero de la barra de Yahoo y/o las tres de la punta) →
 * el motor. Los errores de lo escrito vuelven como texto con 200 y `ok: false` (sin fila); un cuerpo ilegible, 400. Siempre `no-store`.
 * Ante un error, un mensaje genérico; al registro, solo el nombre o el código del error (los RangeError del motor traen ids, nunca montos).
 */
export async function POST(pedido: Request): Promise<Response> {
  const rechazo = origenRechazado(pedido);
  if (rechazo) return rechazo;
  // Falso hasta que se sabe que es el dueño: un fallo de la sesión no es «no se guardó».
  let guardando = false;
  try {
    const sesion = await exigirSesionApi(pedido);
    if (!sesion.ok) return sesion.respuesta;
    if (!esDueno(sesion.usuario)) return await simularSinGuardar(pedido, sesion.usuario.id);
    guardando = true;
    const frecuencia = permitidoSimular(sesion.usuario.id, Date.now());
    if (!frecuencia.permitido) return respuestaJson({ error: DEMASIADAS }, 429, { "Retry-After": String(frecuencia.reintentarEnS) });
    const cuerpo = await leerCuerpoJson(pedido, CUERPO_MAX_BYTES);
    const leido = cuerpo.ok ? leerPedidoSimulacion(cuerpo.valor) : null;
    if (leido === null) return respuestaJson({ error: PEDIDO_INVALIDO }, 400);
    if (!leido.ok) return respuestaJson({ error: PEDIDO_INVALIDO, campos: leido.campos }, 400);
    // D6 (E2') · el comisionista del DUEÑO es fijo: TRII. Otro valor es 400 con el campo y sin fila. La familia conserva el selector.
    if (leido.valor.comisionista !== COMISIONISTA_DUENO) return respuestaJson({ error: PEDIDO_INVALIDO, campos: ["comisionista"] }, 400);
    return respuestaJson(await simularYGuardar(db, sesion.usuario.id, leido.valor), 200);
  } catch (error) {
    // B1: «no se guardó» solo cuando es seguro; si la transacción rechazó tras el INSERT, no se sabe.
    if (guardando && error instanceof GuardadoIncierto) {
      console.error(`[operar:simular] no se pudo confirmar el guardado (${nombreDe(error.causa)})`);
      return respuestaJson({ error: NO_CONFIRMADO }, 500);
    }
    // B2-bis: el resultado pasa de 64 KiB (falla cerrada, sin fila): al registro SOLO los tamaños en octetos; y repetirla no cambia nada.
    if (guardando && error instanceof ErrorFilaSimulacion && error.code === "TOPE_RESULTADO" && error.tamanos !== undefined) {
      const t = error.tamanos;
      console.error(`[operar:simular] tope resultado=${t.resultado} tecnica=${t.tecnica} practica=${t.practica} decision=${t.decision}`);
      return respuestaJson({ error: NO_SE_GUARDO_TAMANO }, 500);
    }
    console.error(`[operar:simular] ${guardando ? "no se guardó" : "no se pudo simular"} (${nombreDe(error)})`);
    return respuestaJson({ error: guardando ? NO_SE_GUARDO : NO_SE_PUDO }, 500);
  }
}

/**
 * La rama de la FAMILIA: exactamente lo de siempre. Simula sin guardar y sin transacción; sin la decisión (D-030: el servidor ni la calcula).
 * La respuesta no tiene tope de tamaño (R8c): sale tal cual.
 */
async function simularSinGuardar(pedido: Request, usuarioId: string): Promise<Response> {
  try {
    const frecuencia = permitidoSimular(usuarioId, Date.now());
    if (!frecuencia.permitido) return respuestaJson({ error: DEMASIADAS }, 429, { "Retry-After": String(frecuencia.reintentarEnS) });
    const cuerpo = await leerCuerpoJson(pedido, CUERPO_MAX_BYTES);
    const leido = cuerpo.ok ? leerPedidoSimulacion(cuerpo.valor) : null;
    if (leido === null) return respuestaJson({ error: PEDIDO_INVALIDO }, 400);
    if (!leido.ok) return respuestaJson({ error: PEDIDO_INVALIDO, campos: leido.campos }, 400);
    const hecha = await simularEnServidor(db, usuarioId, leido.valor, { practico: true });
    const practico = armarPractica(hecha, leido.valor, false).vista;
    return respuestaJson(respuestaDe(hecha, leido.valor, practico), 200);
  } catch (error) {
    console.error(`[operar:simular] no se pudo simular (${nombreDe(error)})`);
    return respuestaJson({ error: NO_SE_PUDO }, 500);
  }
}
