import "server-only";
/**
 * D-038 · «Simular» del DUEÑO: calcula y guarda en UNA sola transacción (el orquestador de la ruta de simular; solo ella lo alcanza).
 *   enFotoYGuardar: lee y calcula en la foto de solo lectura (simularEnServidor sin análisis ni práctico, y la decisión) → arma la fila (precio usado verificado, versiones, condiciones, huella) → ya de lectura-escritura, `insertarSimulacion`.
 *   Después del COMMIT solo se formatea el número y la fecha (puro). Si algo falla, no hay fila, ni número, ni resultado: la excepción sube a la ruta.
 * - Partes OPCIONALES (D12): el calendario, los escenarios, las señales y la decisión leen cada una en su propio savepoint (en ese orden); si fallan se degradan como hoy y la simulación igual se
 *   guarda, con `degradadas` (solo el nombre del error, tal como lo vio la pantalla).
 * - E3b (b) · B3 · UN SOLO MOTOR: el paso de los ESCENARIOS (lector ampliado + `escenariosEspecie`, dentro del turno de la decisión) corre UNA vez, ANTES de las señales; de esa corrida salen la señal 8 y la decisión.
 *   Turno no concedido: la 8 sale SIN_DATO «OCUPADO» y la decisión «OCUPADO» (nada se degrada). Falla el lector o el motor: la 8 sale SIN_DATO «NO_CALCULADA» y la decisión «NO_CALCULADA», con UNA sola degradada «DECISION»
 *   (con el error original; el paso de escenarios no registra nada por su cuenta); las otras 7 señales siguen.
 * - D-039 fase 2 · lo que el dueño recibe y lo que se guarda es su vista reducida (`VistaDueno`, serializar-dueno.ts): la orden, las notas del precio, la decisión y las condiciones. NO el análisis, NI la vista
 *   práctica (`practica` va null), NI la caja ni los pesos: el cálculo del dueño no depende de la caja, y `versiones.fuenteCaja` es NO_APLICA (veredicto-v4).
 * - Solo el bloque de la decisión tiene tope (6 KiB, `>=`); la respuesta completa ya no lo tiene (R8c: la medía contra 16 KiB y el saldo podía voltear la decisión). Si el bloque no cabe, a la pantalla va
 *   PASA_DEL_TOPE y la calculada se GUARDA en `resultado.decisionNoEnviada` con `decisionEnviada: false` (D8); si pasa de 32 KiB, solo el marcador de su tamaño (B2, `decisionParaGuardar`).
 * - La familia NO pasa por aquí: simula sin guardar (la ruta decide por el rol, antes de llamar).
 */
import type { PrismaClient } from "@prisma/client";
import type { DecisionRespuesta } from "@/app/operar/decision/vista";
import type { RespuestaDueno } from "@/app/operar/tipos-simulador";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { calendarioConRespaldo } from "@/app/_comun/calendario-con-respaldo";
import type { PedidoSimulacion } from "@/operar/pantalla/entrada";
import type { PrecioVerificado } from "@/app/operar/serializar-simulacion";
import { LADO_DE_LA_ORDEN } from "@/operar/simulador/tipos";
import { respuestaDueno, respuestaDuenoConErrores } from "@/operar/pantalla/respuesta-simulacion";
import { DECISION_MAX_BYTES, decisionCalculada, simularEnServidor, type SimulacionServidor } from "@/operar/pantalla/simular-servidor";
import { COMISIONISTA_DUENO } from "./comisionista-dueno";
import { textoCondiciones } from "./condiciones";
import { decisionParaGuardar } from "./decision-guardada";
import { correrEscenarios } from "@/operar/senales-servidor/corrida-escenarios";
import { senalesDelDueno, umbralesDeSenales } from "@/operar/senales-servidor/ensamblar";
import type { CorridaEscenarios } from "@/operar/senales/escenarios";
import { copiarEntradasDueno, copiarPrecioDueno, copiarResultadoDueno, ESQUEMA_RESPUESTA_DUENO, type SenalesDueno } from "./dto-dueno";
import { clavesSobrantes } from "./esquema-claves";
import { armarFilaDueno, type FilaValidada } from "./fila";
import { infoSimulacion } from "./formato";
import { insertarSimulacion } from "./guardar";
import { resolverPrecioUsado } from "./precio-usado";
import { recibidasDe } from "./recibidas";
import { enFotoYGuardar, opcional, type TxGuardado } from "./transaccion";
import type { EntradasGuardadas, ParteDegradada, ParteDegradable, PuntaGuardada } from "./tipos";
import { versionesDeDueno } from "./versiones";

type RespuestaOk = Extract<RespuestaDueno, { readonly ok: true }>;
type Hecho = { readonly tipo: "ERRORES"; readonly respuesta: Extract<RespuestaDueno, { readonly ok: false }> } | { readonly tipo: "LISTO"; readonly fila: FilaValidada; readonly respuesta: RespuestaOk };

/**
 * D-038 R8 · la transacción rechazó DESPUÉS de que su callback terminó (falló el COMMIT o se perdió su confirmación): no se sabe si la fila quedó.
 * La ruta responde con el texto de incertidumbre, no con «no se guardó». `causa` es el error original (para el registro: solo su nombre).
 */
export class GuardadoIncierto extends Error {
  constructor(readonly causa: unknown) {
    super("La transacción rechazó después de insertar: no se sabe si se guardó.");
    this.name = "GuardadoIncierto";
  }
}

export interface OpcionesSimularYGuardar {
  /** El tope del bloque de la decisión; por omisión, el de siempre (6 KiB). Solo para las pruebas. */
  readonly decisionMaxBytes?: number;
}

const sinCifras = (motivo: "NO_CALCULADA" | "OCUPADO" | "PASA_DEL_TOPE"): DecisionRespuesta => ({ sinCifras: motivo });
const bytesDe = (valor: unknown): number => Buffer.byteLength(JSON.stringify(valor), "utf8");
const trae = (d: DecisionRespuesta): boolean => "secciones" in d;

/** El nombre de un error como lo acepta la fila (`[A-Za-z][A-Za-z0-9_.-]{0,63}`): «Nombre:CODIGO» pasa a «Nombre.CODIGO». Nunca el mensaje. */
function nombreParaLaFila(error: string): string {
  const limpio = error.replace(/[^A-Za-z0-9_.-]/g, ".").replace(/^[^A-Za-z]+/, "").slice(0, 64);
  return limpio === "" ? "desconocido" : limpio;
}

function puntaDe(pedido: PedidoSimulacion): PuntaGuardada | null {
  if (pedido.punta === undefined) return null;
  if (pedido.punta.estado === "IGNORADA") return { estado: "IGNORADA", motivo: pedido.punta.motivo };
  const { compra, venta, hora } = pedido.punta.punta;
  return { estado: "OK", compra: compra.toFixed(), venta: venta.toFixed(), hora };
}

function entradasDe(hecha: SimulacionServidor, pedido: PedidoSimulacion): EntradasGuardadas {
  const { operacion, comisionista, precioActual } = pedido;
  const operada = hecha.entradas.estado.posiciones.find((p) => p.instrumentoId === operacion.instrumentoId);
  // D-039 fase 2 (Rojo 1 y G3): lo escrito, también de una punta ignorada, con tope de 32 puntos de código; la marca solo si algo se cortó.
  const { recibidas, recortadas } = recibidasDe(pedido);
  return {
    instrumentoId: operacion.instrumentoId,
    nemotecnico: operada?.nemotecnico ?? "",
    lado: operacion.lado,
    cantidad: operacion.cantidad.toString(),
    precioLimite: operacion.precioLimite.toFixed(),
    comisionista,
    saldo: null,
    precioActual: precioActual === null ? null : precioActual.toFixed(),
    punta: puntaDe(pedido),
    recibidas,
    ...(recortadas.length === 0 ? {} : { recortadas }),
  };
}

/**
 * E2' · las señales del dueño (1 a 7, E3b), en su propio savepoint: emite, valida y copia en una sola llamada, ANTES de la decisión: la vista de la decisión se arma con esa misma copia (D10).
 * E3b (a) · D1 · la banda de la 7: el precio de trii cuenta SOLO si el pedido trae la marca «escrito por Jelk» (`precioEscritoPorDueno`, que `leerPedidoSimulacion` pone solo con la clave «SI» y un precio actual) y entonces es el precio actual del pedido;
 * si no, null (el precio de Yahoo, el prellenado o sin marca nunca cuentan; la regla «hay precio y no hay instante de Yahoo» no es respaldo). Es la misma decisión que guardan las entradas (`entradas.banda`, dto-dueno.ts).
 * Si algo falla, devuelve null y deja la degradada SENALES (solo el nombre del error, también al registro); la simulación y la fila siguen.
 */
export async function calcularSenales(
  foto: PrismaClient,
  hecha: SimulacionServidor,
  pedido: PedidoSimulacion,
  calendario: Awaited<ReturnType<typeof calendarioConRespaldo>>,
  corrida: CorridaEscenarios,
  ejecutarOpcional: <T>(fn: () => Promise<T>) => ReturnType<typeof opcional<T>>,
  degradar: (parte: ParteDegradable, error: string) => void,
): Promise<SenalesDueno | null> {
  const operadaParaSenales = hecha.entradas.estado.posiciones.find((p) => p.instrumentoId === pedido.operacion.instrumentoId);
  const emitidas = await ejecutarOpcional(async () => {
    // Una simulación válida siempre trae su posición (`revisarOperacion` da ESPECIE_DESCONOCIDA si no): sin ella no se afirma nada; degrada SENALES.
    if (operadaParaSenales === undefined) throw new RangeError("Señales: la especie operada no está entre las posiciones.");
    return senalesDelDueno(foto, {
      instrumentoId: pedido.operacion.instrumentoId,
      nemotecnico: operadaParaSenales.nemotecnico,
      lado: LADO_DE_LA_ORDEN[pedido.operacion.lado],
      cantidad: pedido.operacion.cantidad,
      precio: pedido.operacion.precioLimite,
      tenencia: operadaParaSenales.cantidad,
      hoy: hecha.entradas.contexto.hoy,
      tarifas: hecha.entradas.contexto.tarifas ?? {},
      calendario,
      costo: operadaParaSenales.costoVivoConComision === undefined || operadaParaSenales.cantidad <= 0n ? null : { costoConComision: operadaParaSenales.costoVivoConComision, cantidad: operadaParaSenales.cantidad },
      punta: pedido.punta ?? null,
      precioTrii: pedido.precioEscritoPorDueno === true && pedido.precioActual !== null ? { precio: pedido.precioActual, escritoPorJelk: true } : null,
      corrida,
    });
  });
  if (emitidas.ok) return emitidas.valor;
  console.error(`[operar:simular] señales no calculadas (${emitidas.error})`);
  degradar("SENALES", emitidas.error);
  return null;
}

/** Lo que dejó el paso de los escenarios: la corrida para la señal 8 (OCUPADO o FALLO sin cifras) y, si falló, el nombre del error original (para la UNA degradada de la decisión). */
interface PasoEscenarios {
  readonly corrida: CorridaEscenarios;
  readonly error: string | null;
}

/**
 * B3 · el paso de los ESCENARIOS, en su propio savepoint y ANTES de las señales (orden: calendario, escenarios, señales, decisión): lector ampliado y UNA corrida del motor dentro del turno de la decisión.
 * No registra nada si falla: la corrida queda `FALLO` y el error original lo registra, una sola vez, la decisión. Sin la posición operada (inalcanzable por la ruta) no se afirma nada: falla igual.
 */
async function pasoDeEscenarios(foto: PrismaClient, usuarioId: string, hecha: SimulacionServidor, pedido: PedidoSimulacion, ejecutarOpcional: <T>(fn: () => Promise<T>) => ReturnType<typeof opcional<T>>): Promise<PasoEscenarios> {
  const operada = hecha.entradas.estado.posiciones.find((p) => p.instrumentoId === pedido.operacion.instrumentoId);
  const hecho = await ejecutarOpcional(async () => {
    if (operada === undefined) throw new RangeError("Escenarios: la especie operada no está entre las posiciones.");
    return correrEscenarios(foto, {
      usuarioId, hoy: hecha.entradas.contexto.hoy, instrumentoId: pedido.operacion.instrumentoId, nemotecnico: operada.nemotecnico, cantidad: operada.cantidad,
      precioActual: pedido.precioActual, cierrePosicion: operada.cierre?.precio ?? null, ahoraMs: Date.now(),
    });
  });
  return hecho.ok ? { corrida: hecho.valor, error: null } : { corrida: { estado: "FALLO" }, error: hecho.error };
}

/** El simulado más lo que hace falta para guardarlo: lo que lee y calcula dentro de la foto, y la fila (todo puro menos el precio usado, que lee la base). */
async function leerYArmar(foto: PrismaClient, usuarioId: string, pedido: PedidoSimulacion, ahora: Date, opciones: OpcionesSimularYGuardar): Promise<Hecho> {
  const degradadas: ParteDegradada[] = [];
  const degradar = (parte: ParteDegradable, error: string): void => void degradadas.push({ parte, error: nombreParaLaFila(error) });
  const ejecutarOpcional = <T>(fn: () => Promise<T>) => opcional(foto, fn);
  const hecha = await simularEnServidor(foto, usuarioId, pedido, { ahora, ejecutarOpcional, sinAnalisis: true });
  if (!hecha.resultado.ok) return { tipo: "ERRORES", respuesta: respuestaDuenoConErrores(hecha) };

  // El calendario (opcional, en su savepoint): lo usan las señales y la decisión.
  const calendario = await calendarioConRespaldo(foto, "operar:simular", { ejecutar: ejecutarOpcional, alDegradar: (e) => degradar("CALENDARIO", e) });

  // Los escenarios (opcional, en su savepoint): UNA corrida del motor; de ella salen la señal 8 y la decisión.
  const escenarios = await pasoDeEscenarios(foto, usuarioId, hecha, pedido, ejecutarOpcional);

  const senales = await calcularSenales(foto, hecha, pedido, calendario, escenarios.corrida, ejecutarOpcional, degradar);

  // La decisión: sobre esa misma corrida (opcional, en su savepoint); si el turno estaba ocupado, «ocupado»; si falló el lector o el motor o el cálculo, «no calculada» como la ve la pantalla y UNA sola degradada «DECISION».
  let decision: DecisionRespuesta;
  if (escenarios.corrida.estado === "OCUPADO") decision = sinCifras("OCUPADO");
  else if (escenarios.corrida.estado === "FALLO") {
    const error = escenarios.error ?? "desconocido";
    console.error(`[operar:simular] decisión no calculada (${error})`);
    degradar("DECISION", error);
    decision = sinCifras("NO_CALCULADA");
  } else {
    const calculos = escenarios.corrida.escenarios;
    const calculada = await ejecutarOpcional(() => decisionCalculada(foto, hecha, pedido, calendario, senales, calculos));
    if (calculada.ok) decision = calculada.valor;
    else {
      console.error(`[operar:simular] decisión no calculada (${calculada.error})`);
      degradar("DECISION", calculada.error);
      decision = sinCifras("NO_CALCULADA");
    }
  }
  // D8: la decisión calculada que no cabe va a la pantalla como PASA_DEL_TOPE y se guarda, marcada.
  const noCabe = trae(decision) && bytesDe(decision) >= (opciones.decisionMaxBytes ?? DECISION_MAX_BYTES);
  const noEnviada: DecisionRespuesta | null = noCabe ? decision : null;
  if (noCabe) {
    console.error("[operar:simular] decisión no enviada (DECISION_PASA_DEL_TOPE)");
    decision = sinCifras("PASA_DEL_TOPE");
  }

  // E3b (a) · la MISMA fila de umbrales (marcada, o null sin fila) va a las entradas (la banda de las puntas) y a las versiones: la fila v7 no las separa.
  const umbrales = senales === null ? null : umbralesDeSenales(senales);
  const entradas = copiarEntradasDueno(entradasDe(hecha, pedido), umbrales);
  const operada = hecha.entradas.estado.posiciones.find((p) => p.instrumentoId === pedido.operacion.instrumentoId);
  const cierre = operada?.cierre?.fecha === undefined || operada.cierre === null ? null : { ...operada.cierre, fecha: operada.cierre.fecha };
  const precio = await resolverPrecioUsado(foto, {
    instrumentoId: pedido.operacion.instrumentoId,
    precioActual: entradas.precioActual,
    instanteYahoo: pedido.instanteYahoo ?? null,
    cierre: cierre === null ? null : { precio: cierre.precio, fecha: cierre.fecha, traidoEn: cierre.traidoEn },
  });
  // D6 (R5b): primero el precio usado VERIFICADO: los rótulos de las dos pestañas lo siguen, igual que la fila.
  const verificado: PrecioVerificado = { precioUsado: precio, ahora: hecha.ahora };

  // D-039 fase 2 (G2): la caja y el plan no entran a lo que el dueño recibe ni guarda: la fila no los cita (NO_APLICA, sin id ni corte; plan null). Su tipo no admite saldo, certificación ni plan.
  const versiones = versionesDeDueno({
    instanteCalculo: hecha.ahora,
    hoy: hecha.entradas.contexto.hoy,
    cierre,
    tarifas: hecha.entradas.contexto.tarifas ?? {},
    semilla: SEMILLA_PANTALLA,
    trayectorias: TRAYECTORIAS_PANTALLA,
  }, umbrales);
  const condiciones = textoCondiciones({ nemotecnico: entradas.nemotecnico, lado: entradas.lado, cantidad: pedido.operacion.cantidad, precioLimite: pedido.operacion.precioLimite, precio });

  // La respuesta no tiene tope de tamaño (R8c): solo el bloque de la decisión tiene el suyo (arriba). D-039 fase 2: la respuesta es la vista reducida del dueño, que no trae partes que dependan de la caja.
  const respuesta = respuestaDueno(hecha, pedido, decision, verificado, condiciones, senales);
  // Seguridad #1 · lo que sale por HTTP no trae claves de más: se comprueba en ejecución sobre el MISMO objeto (`guardada` se le suma después, ya con la fila confirmada). Va aquí, en la lectura, ANTES del INSERT: si sobra una, la excepción sube por el camino de error de siempre y no queda fila. Mensaje fijo: no cita la clave ni lo recibido.
  if (clavesSobrantes(respuesta, ESQUEMA_RESPUESTA_DUENO).length > 0) throw new RangeError("La respuesta del dueño trae claves que no son suyas.");

  // `resultado.tecnica` es la vista que recibió el dueño; `practica` ya no existe para él. Las cuatro partes de la fila se ARMAN campo por campo (DTO cerrado, dto-dueno.ts) y `armarFilaDueno` solo las acepta así.
  const resultado = copiarResultadoDueno({
    tecnica: respuesta.vista,
    decisionEnviada: noEnviada === null,
    decisionNoEnviada: noEnviada === null ? null : decisionParaGuardar(noEnviada),
    degradadas,
    senales,
  });
  const fila = armarFilaDueno({ entradas, precio: copiarPrecioDueno(precio), versiones, resultado });
  return { tipo: "LISTO", fila, respuesta };
}

/**
 * Simula y guarda para el dueño. Devuelve la respuesta de siempre más `guardada` (ok), o los errores del formulario sin fila (ok: false).
 * Cualquier otro fallo LANZA: ni fila, ni número, ni resultado (la ruta responde «La simulación no se guardó. Intente de nuevo.»; si el fallo vino tras el INSERT, lanza `GuardadoIncierto` y la ruta dice que no se pudo confirmar).
 */
export async function simularYGuardar(db: PrismaClient, usuarioId: string, pedido: PedidoSimulacion, ahora: Date = new Date(), opciones: OpcionesSimularYGuardar = {}): Promise<RespuestaDueno> {
  // D6 (H3) · la guarda del comisionista también aquí, no solo en la ruta: sin transacción, sin lectura y sin fila. Mensaje fijo, sin citar lo recibido.
  if (pedido.comisionista !== COMISIONISTA_DUENO) throw new RangeError("El comisionista del dueño es fijo: Trii.");
  // Verdadero cuando el INSERT ya terminó (el callback de `$transaction` está a punto de devolver): si desde ahí la transacción rechaza, no se sabe si quedó.
  let callbackTerminado = false;
  const salida = await enFotoYGuardar(
    db,
    (foto) => leerYArmar(foto, usuarioId, pedido, ahora, opciones),
    async (tx: TxGuardado, hecho: Hecho) => {
      if (hecho.tipo === "ERRORES") return { hecho, insertada: null };
      const insertada = await insertarSimulacion(tx, hecho.fila, usuarioId);
      callbackTerminado = true;
      return { hecho, insertada };
    },
  ).catch((error: unknown) => {
    throw callbackTerminado ? new GuardadoIncierto(error) : error;
  });
  if (salida.hecho.tipo === "ERRORES" || salida.insertada === null) return salida.hecho.respuesta;
  // Ya confirmada: solo se formatea (puro).
  // R8b: la fila ya está confirmada; si el formateo falla, no se sabe qué decirle al dueño: nunca «no se guardó».
  try {
    return { ...salida.hecho.respuesta, guardada: infoSimulacion(salida.insertada.numero, salida.insertada.creadaEn) };
  } catch (error) {
    throw new GuardadoIncierto(error);
  }
}
