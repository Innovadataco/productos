import "server-only";
/**
 * La simulación de /operar como la calcula el servidor, para las dos rutas que la necesitan: POST /api/operar/simular (la
 * que ve el dueño y la familia) y POST /api/operar/explicar («Explicar con IA», que la RECALCULA para comparar la huella
 * de los cambios y armar el paquete: nunca se confía en lo que manda el cliente). Mismo camino y mismos motores
 * (src/analisis/ y src/proyecciones/, sin cambiar sus cálculos). Este módulo es solo de lectura y de cálculo: no escribe nada ni alcanza un
 * módulo que escriba (tests/unit/auth/escrituras.candado.test.ts, regla 3; tests/unit/operar/guardadas/camino-unico.candado.test.ts).
 * Guardar la simulación del dueño (D-038) es de la ruta de simular, por src/operar/guardadas/simular-y-guardar.ts, que llama a este módulo
 * dentro de la foto de la transacción; la familia y «Explicar con IA» no guardan nada.
 */
import { Prisma, type PrismaClient } from "@prisma/client";
import { aVistaAnalisis, type VistaAnalisisSimulacion } from "@/operar/analisis/vista";
import type { FuenteCaja } from "@/operar/analisis/tipos";
import { fechaEnBogota } from "@/precios/horario";
import { simularOperacion } from "@/operar/simulador/simular";
import { textoRegla } from "@/operar/simulador/textos";
import type { EstadoSimulado, OperacionSimulada, ResultadoSimulacion, Simulacion } from "@/operar/simulador/tipos";
import { sensibilidadDePrecio, type FilaPrecio } from "@/operar/practico/sensibilidad";
import { analizarSimulacion, type AnalisisSimulado } from "./analisis";
import type { PedidoSimulacion } from "./entrada";
import { leerEntradasSimulador, type EntradasSimulador } from "./leer";
import { conPrecioActual } from "./precio-actual";
import { calendarioConRespaldo } from "@/app/_comun/calendario-con-respaldo";
import { SEMILLA_PANTALLA, TRAYECTORIAS_PANTALLA } from "@/app/proyecciones/controles";
import { conTurno } from "@/app/proyecciones/turno";
import { leerPagosPendientesDeEspecie, leerProximos, leerProximosEnUsd } from "@/datos-oficiales/decretos/leer";
import type { Proximo } from "@/datos-oficiales/decretos/proximos";
import type { CalendarioBvc } from "@/precios/negociacion";
import type { SenalesDueno } from "@/operar/guardadas/dto-dueno";
import type { MovimientoTenencia } from "@/plan/tenencia";
import { movimientosDeEspecies } from "@/plan/resultados-lote";
import { aVistaDecision, type DecisionRespuesta, type SinCifras } from "@/app/operar/decision/vista";
import { calcularTodo } from "@/operar/decision/calcular";
import { asignarFifo, type LoteFifo } from "@/lotes/fifo";
import { PARAMETROS_ESPECIE } from "@/operar/practico/proyeccion";
import { validarParametros } from "@/proyecciones/parametros";
import { leerEntradas } from "@/proyecciones/leer";
import type { AccionEntrada, Cierre } from "@/proyecciones/tipos";
import { leerLotesAbiertos } from "./lotes-abiertos";
import { puntaLeida } from "./punta";

type Decimal = Prisma.Decimal;

/** El precio actual escrito para la especie operada y el día del último cierre con que se habría valorado (null si no tiene). */
export interface PrecioEscritoServidor {
  readonly precio: Decimal;
  readonly cierreFecha: Date | null;
}

export interface SimulacionServidor {
  readonly resultado: ResultadoSimulacion;
  readonly estado: EstadoSimulado;
  readonly entradas: EntradasSimulador;
  readonly precioEscrito: PrecioEscritoServidor | null;
  /** La vigencia real de cada regla del plan que usó la simulación (reglaId → AAAA-MM-DD); vacío sin plan vigente. */
  readonly vigencias: ReadonlyMap<string, string>;
  /** El análisis crudo (los cambios de puntos y los nombres), o null si el motor falló o la simulación no es válida. */
  readonly analisis: AnalisisSimulado | null;
  /** El análisis como texto para la pantalla (con la huella de los cambios), o null. */
  readonly vista: VistaAnalisisSimulacion | null;
  /** D-038 (D12) · el nombre del error del análisis si se degradó dentro de un savepoint (con `ejecutarOpcional`); ausente si no. */
  readonly analisisDegradado?: string;
  /** El instante con que se simuló (el reloj, o el inyectado). */
  readonly ahora: Date;
  /** El resultado a −2 %, −1 %, el límite, +1 % y +2 % del precio; vacío si no se pidió el práctico o la simulación no es válida. */
  readonly sensibilidad: readonly FilaPrecio[];
}

export interface OpcionesSimulacionServidor {
  /** El instante de la simulación; por omisión, ahora. */
  readonly ahora?: Date;
  /** Para el resultado práctico de /operar: la sensibilidad del precio y los datos de la especie. La ruta de «Explicar con IA» no lo pide. */
  readonly practico?: boolean;
  /**
   * D-038 (D12) · corre el análisis (parte OPCIONAL) en su propio savepoint: si falla, la base queda sana (sin 25P02) y se devuelve el nombre del error
   * en `analisisDegradado`. Sin esto (la familia, «Explicar con IA») el análisis corre como siempre y, si falla, la simulación sigue sin él.
   */
  readonly ejecutarOpcional?: EjecutarOpcional;
  /**
   * D-039 fase 1 · el análisis del DUEÑO no conoce el plan: ni las reglas entran a `analizarSimulacion` (no hay cambios «REGLA_*») ni la frase «Su plan para esta especie» llega a las
   * frases. Una sola fuente de verdad: lo que se guarda es lo mismo que recibe el dueño. La familia (y «Explicar con IA») siguen igual: sin esta opción.
   */
  readonly sinPlan?: boolean;
  /**
   * D-039 fase 2 · el DUEÑO no recibe ni guarda el análisis del portafolio ni la sensibilidad: no se calculan (`analisis`, `vista` y `sensibilidad` quedan en null/vacío, sin llamar a `analizarSimulacion`).
   * El motor (`simularOperacion`) sigue igual. La lectura de la caja (`hecha.entradas.caja` y `fuenteCaja`) también se sigue haciendo para el dueño, aunque su respuesta y su fila ya no la citan: es una lectura de más (deuda anotada, no una fuga: el DTO del dueño no la copia). La familia y «Explicar con IA» no la usan.
   */
  readonly sinAnalisis?: boolean;
}

/** Corre `fn` como parte opcional: nunca lanza por un error de `fn`; devuelve su valor o el nombre del error. */
export type EjecutarOpcional = <T>(fn: () => Promise<T>) => Promise<{ readonly ok: true; readonly valor: T } | { readonly ok: false; readonly error: string }>;

/**
 * El análisis del antes y el después. Si falla, la simulación sale igual, sin análisis; al registro, solo el nombre del
 * error. Con `ejecutar` (D-038), el análisis corre en su propio savepoint y el error vuelve como dato.
 */
async function analisisDe(db: PrismaClient, usuarioId: string, hoy: Date, operacion: OperacionSimulada, s: Simulacion, estado: EstadoSimulado, caja: FuenteCaja, precioActual: Decimal | null, ahora: Date, conEspecie: boolean, sinPlan: boolean, ejecutar: EjecutarOpcional | undefined): Promise<{ readonly analisis: AnalisisSimulado; readonly vista: VistaAnalisisSimulacion } | { readonly degradado: string } | null> {
  const id = operacion.instrumentoId;
  const calcular = async () => {
    const cantidadDespues = s.especies.find((e) => e.instrumentoId === id)?.despues.cantidad ?? 0n;
    const a = await analizarSimulacion(db, { hoy, usuarioId, instrumentoId: id, cantidadDespues, reglas: sinPlan ? [] : estado.reglas, caja: { antes: s.cajaAntes, despues: s.cajaDespues }, precioActual, precioLimite: operacion.precioLimite, ahora, conEspecie });
    const nombre = estado.posiciones.find((p) => p.instrumentoId === id)?.nemotecnico ?? "";
    const regla = estado.reglas.find((r) => r.instrumentoId === id);
    const vista = aVistaAnalisis({ ...a, operadaId: id, lado: operacion.lado, plan: sinPlan || regla === undefined ? null : textoRegla(regla, nombre), caja });
    return { analisis: a, vista };
  };
  if (ejecutar !== undefined) {
    const r = await ejecutar(calcular);
    if (r.ok) return r.valor;
    console.error(`[operar:simular] análisis no calculado (${r.error})`);
    return { degradado: r.error };
  }
  try {
    return await calcular();
  } catch (error) {
    console.error(`[operar:simular] análisis no calculado (${error instanceof Error ? error.name : "desconocido"})`);
    return null;
  }
}

export async function simularEnServidor(db: PrismaClient, usuarioId: string, valor: PedidoSimulacion, opciones: OpcionesSimulacionServidor = {}): Promise<SimulacionServidor> {
  const { operacion, comisionista, precioActual } = valor;
  const ahora = opciones.ahora ?? new Date();
  const practico = opciones.practico === true;
  const entradas = await leerEntradasSimulador(db, fechaEnBogota(ahora), comisionista);
  // D-039 · la caja es siempre la certificada de A&V (el saldo escrito ya no existe).
  // Con el precio actual escrito, la especie operada se valora con él y no con su último cierre (solo en esta simulación).
  const estado = precioActual === null ? entradas.estado : conPrecioActual(entradas.estado, operacion.instrumentoId, precioActual);
  const precioEscrito = precioActual === null ? null : { precio: precioActual, cierreFecha: entradas.estado.posiciones.find((p) => p.instrumentoId === operacion.instrumentoId)?.cierre?.fecha ?? null };
  const resultado = simularOperacion(estado, operacion, entradas.contexto);
  const fuenteCaja: FuenteCaja = entradas.caja.fechaCorte === null ? "SIN_CERTIFICACION" : "AV";
  const hecho = resultado.ok && opciones.sinAnalisis !== true ? await analisisDe(db, usuarioId, entradas.contexto.hoy, operacion, resultado.simulacion, estado, fuenteCaja, precioActual, ahora, practico, opciones.sinPlan === true, opciones.ejecutarOpcional) : null;
  const logrado = hecho !== null && "analisis" in hecho ? hecho : null;
  const desde = entradas.plan?.vigenteDesde ?? null;
  const vigencias = new Map<string, string>(desde === null ? [] : estado.reglas.map((r) => [r.id, desde.toISOString().slice(0, 10)] as const));
  const sensibilidad = practico && resultado.ok && opciones.sinAnalisis !== true ? sensibilidadDePrecio(estado, operacion, entradas.contexto) : [];
  const degradado = hecho !== null && "degradado" in hecho ? { analisisDegradado: hecho.degradado } : {};
  return { resultado, estado, entradas, precioEscrito, vigencias, analisis: logrado?.analisis ?? null, vista: logrado?.vista ?? null, ahora, sensibilidad, ...degradado };
}

/** Tope del bloque de la decisión en la respuesta (JSON en UTF-8): las filas a pintar, no el resultado crudo. */
export const DECISION_MAX_BYTES = 6 * 1024;
const VENTA_SIMULADA = "venta-simulada";
/** Sufijo de la clave del turno de la decisión: cuota propia, distinta de la del análisis de la misma simulación. */
const CLAVE_TURNO = ":decision";

/** El costo de los lotes que vendería una orden de `cantidad` acciones hoy (FIFO sobre los lotes abiertos); null si no alcanzan. */
export function costoDeLotesDeVenta(lotes: readonly LoteFifo[], cantidad: bigint, hoy: Date): Decimal | null {
  const r = asignarFifo(lotes, [{ id: VENTA_SIMULADA, fecha: hoy, cantidad }]);
  return r.ok ? r.asignaciones.reduce((suma, a) => suma.add(a.costoBase), new Prisma.Decimal(0)) : null;
}

/** Un nombre de error para el registro: nunca su mensaje (puede traer montos). */
const nombreDe = (error: unknown): string => (error instanceof Error ? error.name : "desconocido");
const sinCifras = (motivo: SinCifras): DecisionRespuesta => ({ sinCifras: motivo });

/**
 * «El sistema calcula, la IA opina» (D-035): lo que calcula el sistema para una simulación válida del DUEÑO (quien llama decide
 * que sea el dueño: la familia ni lo calcula, D-030), ya como las filas a pintar (`aVistaDecision`): ni el resultado crudo ni campos
 * que no se pintan viajan. Lee los decretos próximos, los lotes abiertos de la especie (el costo FIFO de una venta), la historia de
 * cierres y el calendario; las tarifas de los dos lados y el plan son los de la simulación. Corre `calcularTodo` dentro del turno de
 * las proyecciones con SU clave (síncrono: bloquea). Sin cifras: NO_CALCULADA si algo falla (al registro, solo el nombre del
 * error), OCUPADO si el turno no corre (al registro, el motivo) y PASA_DEL_TOPE (código DECISION_PASA_DEL_TOPE) si las filas pasan
 * de `maxBytes`. Solo lectura.
 */
export async function calcularDecisionEnServidor(db: PrismaClient, usuarioId: string, hecha: SimulacionServidor, pedido: PedidoSimulacion, maxBytes = DECISION_MAX_BYTES, senales: SenalesDueno | null = null): Promise<DecisionRespuesta> {
  if (!hecha.resultado.ok) return sinCifras("NO_CALCULADA");
  try {
    const vista = await decisionCalculada(db, usuarioId, hecha, pedido, undefined, senales);
    if ("sinCifras" in vista) return vista;
    if (Buffer.byteLength(JSON.stringify(vista), "utf8") >= maxBytes) {
      console.error("[operar:simular] decisión no enviada (DECISION_PASA_DEL_TOPE)");
      return sinCifras("PASA_DEL_TOPE");
    }
    return vista;
  } catch (error) {
    console.error(`[operar:simular] decisión no calculada (${nombreDe(error)})`);
    return sinCifras("NO_CALCULADA");
  }
}

/**
 * La decisión calculada, SIN tope de tamaño y SIN tragar errores (D-038: quien guarda necesita la calculada aunque no quepa en la pantalla, D8, y que un
 * error de la base llegue a su savepoint, D12). Lanza si algo falla; devuelve `OCUPADO` si el turno no corre. `calendario` ya leído (si no, lo lee con respaldo).
 * Requiere una simulación válida. Solo lectura.
 * `senales` (E2', D10): la MISMA copia de las señales del dueño que va a la respuesta y a la fila, o null si SENALES se degradó: las cifras de dinero de la vista salen de ellas (P8) o dicen «sin dato».
 */
export async function decisionCalculada(db: PrismaClient, usuarioId: string, hecha: SimulacionServidor, pedido: PedidoSimulacion, calendarioLeido: CalendarioBvc | undefined, senales: SenalesDueno | null): Promise<DecisionRespuesta> {
  const { operacion, precioActual } = pedido;
  if (!hecha.resultado.ok) throw new RangeError("La simulación no es válida: no hay decisión que calcular.");
  const simulacion = hecha.resultado.simulacion;
  const hoy = hecha.entradas.contexto.hoy;
  const [proximos, proximosUsd, pagosPendientes, movimientos, lotes, historia, calendario] = await Promise.all([
    leerProximos(db, hoy),
    leerProximosEnUsd(db, hoy),
    // La ex ya pasada con el pago pendiente: lo cobra quien tenía las acciones a tiempo, aunque venda (solo una venta lo muestra).
    operacion.lado === "VENDER" ? leerPagosPendientesDeEspecie(db, hoy, operacion.instrumentoId) : Promise.resolve([] as readonly Proximo[]),
    operacion.lado === "VENDER" ? movimientosDeEspecies(db, [operacion.instrumentoId], hoy) : Promise.resolve(new Map<string, MovimientoTenencia[]>()),
    operacion.lado === "VENDER" ? leerLotesAbiertos(db, operacion.instrumentoId) : Promise.resolve([] as LoteFifo[]),
    leerEntradas(db, hoy),
    calendarioLeido ?? calendarioConRespaldo(db, "operar:simular"),
  ]);
  const costoDeLotes = operacion.lado === "VENDER" ? costoDeLotesDeVenta(lotes, operacion.cantidad, hoy) : null;
  if (operacion.lado === "VENDER" && costoDeLotes === null) throw new RangeError("Los lotes abiertos no alcanzan para la venta.");
  const posicion = hecha.estado.posiciones.find((p) => p.instrumentoId === operacion.instrumentoId);
  const accion = historia.posiciones.find((p): p is AccionEntrada => p.tipo === "ACCION" && p.instrumentoId === operacion.instrumentoId) ?? sinCierres(operacion.instrumentoId, posicion?.nemotecnico ?? "");
  const referencia = (precioActual ?? posicion?.cierre?.precio)?.toNumber() ?? ultimoCierre(accion.cierres) ?? REFERENCIA_SIN_CIERRES;
  const parametros = validarParametros({ ...PARAMETROS_ESPECIE, trayectorias: TRAYECTORIAS_PANTALLA, semilla: SEMILLA_PANTALLA });
  if (!parametros.ok) throw new RangeError("Parámetros de la decisión inválidos.");
  const turno = await conTurno(`${usuarioId}${CLAVE_TURNO}`, Date.now(), async () =>
    calcularTodo({
      operacion, tarifas: hecha.entradas.contexto.tarifas ?? {}, hoy, costoDeLotes, tenenciaActual: tenenciaDe(simulacion, operacion.instrumentoId),
      especie: posicion?.nemotecnico ?? "", proximos, proximosUsd, calendario,
      ...(operacion.lado === "VENDER" ? { pagosPendientes, movimientos: movimientos.get(operacion.instrumentoId) ?? [] } : {}), escenarios: { historia, accion, referencia, parametros: parametros.valor },
      punta: puntaLeida(pedido),
    }),
  );
  if (!turno.ok) {
    console.error(`[operar:simular] decisión no calculada (TURNO_${turno.motivo})`);
    return sinCifras("OCUPADO");
  }
  return aVistaDecision(turno.valor, senales);
}

/** Una acción sin cierres: el motor la da por «sin cierres» y no sortea nada. */
const sinCierres = (instrumentoId: string, nombre: string): AccionEntrada => ({ tipo: "ACCION", instrumentoId, nombre, cantidad: 0, cierres: [], dividendos: [], decretos: [], movimientos: [] });
/** Solo para una especie sin ningún precio: el motor ni lo mira (sin cierres no hay trayectorias). */
const REFERENCIA_SIN_CIERRES = 1;
const ultimoCierre = (cierres: readonly Cierre[]): number | null => cierres[cierres.length - 1]?.precio ?? null;
const tenenciaDe = (s: Simulacion, instrumentoId: string): bigint => s.especies.find((e) => e.instrumentoId === instrumentoId)?.antes.cantidad ?? 0n;
