/**
 * Una mención tomada, de principio a fin. La que estaba en el aire cuando algo falló siempre paga; la sonda solo
 * decide si el ciclo sigue.
 */
import { anotarSinCaer } from "@/agente/ciclo";
import type { EstadoDelModelo } from "@/agente/estado-del-modelo";
import type { Reloj } from "@/agente/reloj";
import type { Apertura, Cierre, ClientePreparado, Cola, ContextoUsado, MencionTomada } from "@/analisis/cola";
import { ErrorDelContador } from "@/analisis/contador-vigilado";
import { decidir, trasSonda, type CodigoDeParada, type CodigoDeSondeo, type Decision } from "@/analisis/decidir";
import type { Clasificador, Mencion, Resultado } from "@/clasificador/clasificador";
import { motivoMostrable } from "@/errores";
import type { Registro } from "@/registro/log";

export interface DepsDeMencion {
  readonly cola: Cola;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly modelo: EstadoDelModelo;
}

export interface Encargo {
  readonly cliente: string;
  readonly tomada: MencionTomada;
  readonly abrir: ClientePreparado["abrir"];
  readonly clasificador: Clasificador;
  readonly senal: AbortSignal;
}

/** «saltar»: ese cliente no se vuelve a atender en esta tarea. */
export interface Paso {
  readonly cerrada: boolean;
  readonly sigue: "seguir" | "saltar" | "parar";
}

interface Intento {
  readonly decision: Decision;
  /** Falta cuando la llamada lanzó. */
  readonly resultado?: Resultado;
  readonly contexto: ContextoUsado;
}

type Abierta = Extract<Apertura, { estado: "abierta" }>;

const paso = (cerrada: boolean, sigue: Paso["sigue"]): Paso => Object.freeze({ cerrada, sigue });

function anotarFallo(registro: Registro, cliente: string, msg: string, datos: Record<string, unknown>): void {
  anotarSinCaer(msg, () => registro.warn(msg, { ciclo: "clasificar", cliente, ...datos }));
}

/** Si la base falla no se reintenta en caliente: el turno vence solo. */
async function escribir(d: DepsDeMencion, cliente: string, operacion: () => Promise<boolean>): Promise<boolean> {
  try {
    const hecho = await operacion();
    if (!hecho) anotarFallo(d.registro, cliente, "el turno ya no valía", {});
    return hecho;
  } catch (error) {
    anotarFallo(d.registro, cliente, "no se pudo escribir en la cola", { error: motivoMostrable(error) });
    return false;
  }
}

async function cerrar(d: DepsDeMencion, { cliente, tomada }: Encargo, cierre: Cierre): Promise<Paso> {
  const hecho = await escribir(d, cliente, () => d.cola.cerrar(cliente, tomada.turnoId, cierre, d.reloj.ahora()));
  return paso(hecho, hecho ? "seguir" : "saltar");
}

const soltar = (d: DepsDeMencion, { cliente, tomada }: Encargo, motivo?: "sin_saldo") =>
  escribir(d, cliente, () => d.cola.soltar(cliente, tomada.turnoId, { ahora: d.reloj.ahora(), motivo }));

async function llamar(d: DepsDeMencion, e: Encargo, mencion: Mencion, contexto: ContextoUsado): Promise<Intento> {
  try {
    const resultado = await e.clasificador.clasificar(mencion, e.senal);
    return { decision: decidir(resultado, mencion.contexto !== undefined), resultado, contexto };
  } catch (error) {
    anotarFallo(d.registro, e.cliente, "la clasificación lanzó", { error: motivoMostrable(error) });
    const decision: Decision =
      error instanceof ErrorDelContador
        ? { tipo: "detener", codigo: "contador" }
        : decidir("excepcion", mencion.contexto !== undefined);
    return { decision, contexto };
  }
}

/** Si no cabe con su contexto, una vez más sin él y con el mismo turno. */
async function intentar(d: DepsDeMencion, e: Encargo, { mencion, contexto }: Abierta): Promise<Intento> {
  const primero = await llamar(d, e, mencion, contexto);
  if (primero.decision.tipo !== "sin_contexto") return primero;
  return llamar(d, e, { texto: mencion.texto }, "sin_contexto");
}

/** Campo a campo: el resultado trae usuarios que no se guardan. */
function cierreClasificada(decision: Extract<Decision, { tipo: "guardar" }>, i: Intento): Cierre {
  const { modelo, versionInstrucciones, duracionMs } = i.resultado as Resultado;
  const { etiquetas } = decision;
  return { tipo: "clasificada", etiquetas, contexto: i.contexto, modelo, versionInstrucciones, duracionMs };
}

async function trasFallo(d: DepsDeMencion, e: Encargo, codigo: CodigoDeSondeo): Promise<Paso> {
  const prueba = await d.modelo.probar(e.senal);
  const { mencion } = trasSonda(prueba !== "caido", e.tomada.fallosPropios, d.reloj.ahora());
  anotarFallo(d.registro, e.cliente, "falló una mención", { codigo, sonda: prueba, fallos: mencion.fallosPropios });
  const cierre: Cierre =
    mencion.estado === "por_revisar"
      ? { tipo: "por_revisar", motivo: mencion.motivo, fallosPropios: mencion.fallosPropios }
      : { tipo: "fallo", fallosPropios: mencion.fallosPropios, proximoEn: mencion.proximoEn };
  const cerrado = await cerrar(d, e, cierre);
  // Se marca después de cerrar: el cierre quitaría la marca de la que estaba en el aire.
  if (prueba === "caido") await d.modelo.parar(true, e.senal);
  return prueba === "vivo" ? cerrado : paso(cerrado.cerrada, "parar");
}

async function detener(d: DepsDeMencion, e: Encargo, codigo: CodigoDeParada): Promise<Paso> {
  const sinSaldo = codigo === "sin_saldo";
  await soltar(d, e, sinSaldo ? "sin_saldo" : undefined);
  anotarFallo(d.registro, e.cliente, "no se puede clasificar", { codigo });
  // Sin saldo el modelo responde: decir que no responde sería falso.
  await d.modelo.parar(!sinSaldo, e.senal);
  return paso(false, "parar");
}

async function aplicar(d: DepsDeMencion, e: Encargo, intento: Intento): Promise<Paso> {
  const { decision } = intento;
  switch (decision.tipo) {
    case "guardar":
      return cerrar(d, e, cierreClasificada(decision, intento));
    case "revisar":
      return cerrar(d, e, { tipo: "por_revisar", motivo: decision.motivo });
    case "sin_texto":
      return cerrar(d, e, { tipo: "sin_texto" });
    case "sondear":
      return trasFallo(d, e, decision.codigo);
    case "detener":
      return detener(d, e, decision.codigo);
    case "soltar":
      await soltar(d, e);
      return paso(false, "parar");
    case "sin_contexto":
      // El segundo intento ya va sin contexto y no puede volver a pedirlo.
      throw new Error("Se pidió quitar un contexto que ya no estaba.");
  }
}

export async function tratarMencion(d: DepsDeMencion, e: Encargo): Promise<Paso> {
  let apertura: Apertura;
  try {
    apertura = await e.abrir(e.tomada);
  } catch (error) {
    await soltar(d, e);
    throw error;
  }
  if (apertura.estado === "ilegible") return cerrar(d, e, { tipo: "por_revisar", motivo: "ilegible" });
  if (apertura.estado === "sin_llave") {
    await soltar(d, e);
    anotarFallo(d.registro, e.cliente, "no abre la llave del cliente", {});
    return paso(false, "saltar");
  }
  return aplicar(d, e, await intentar(d, e, apertura));
}
