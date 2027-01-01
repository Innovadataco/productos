/**
 * El ciclo «enviar»: alertas y cortes. La base decide qué sale, justo antes de cada envío. Cada mensaje va en tres
 * tiempos: tomar (una transacción), el canal (fuera de toda transacción) y cerrar (otra).
 */
import { abrirDe, abrirLlavesDeAvisos, ErrorAvisosSinLlave } from "@/agente/aviso-destino/abrir";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import type { EnTransaccion } from "@/gasto/transaccion";
import { leerParametro } from "@/parametros/leer";
import type { Registro } from "@/registro/log";
import { crearAnotador, type Anotador } from "./anotar";
import { cerrar, encender, noAbre, resultadoDe, revisar, sinLlave, tomar, type Pareja, type Revisada, type Toma } from "./base";
import type { Canal, Respuesta } from "./canal";
import { enviarConPlazo } from "./con-plazo";
import { textoDeAlerta, textoDeCorte } from "./textos";
import type { Topes } from "./topes";

export interface DepsEnviar {
  clientes(): Promise<readonly string[]>;
  enCliente(cliente: string): EnTransaccion;
  readonly reloj: Reloj;
  readonly registro: Registro;
  readonly entorno: Readonly<Record<string, string | undefined>>;
  llavero(): LlaveroVigente;
  readonly canal: Canal;
  readonly topes: Topes;
}

const CLIENTES_A_LA_VEZ = 4;
const MENSAJES_POR_PASADA = 5;

interface Turno {
  readonly d: DepsEnviar;
  readonly anotar: Anotador;
  readonly cliente: string;
  readonly zona: string;
  readonly llaves: ReadonlyMap<number, Buffer>;
}

type Tomado =
  | { readonly numero: string; readonly toma: Toma }
  | { readonly numero: null; readonly motivo: string | null };

/** Tomar, abrir el número y, si no abre, soltarlo: todo en la misma transacción. */
function tomarUno({ d, anotar, cliente, zona, llaves }: Turno, pareja: Pareja): Promise<Tomado> {
  return d.enCliente(cliente)(async (tx) => {
    const toma = await tomar(tx, pareja, d.canal.nombre, zona, d.topes);
    if (!toma?.sale) return { numero: null, motivo: toma?.cambio ? toma.motivo : null };
    const sobre = { usuario: pareja.usuario, sobre: toma.sobre, version: toma.llave_version };
    const numero = abrirDe(sobre, cliente, llaves, anotar.registrar);
    if (numero !== null) return { numero, toma };
    await noAbre(tx, toma);
    return { numero: null, motivo: "numero_no_abre" };
  });
}

function textoDe({ d, zona }: Turno, { tipo, desde, dice_tope }: Toma): string {
  const ahora = d.reloj.ahora();
  return tipo === "alerta" ? textoDeAlerta(desde, ahora, zona, dice_tope) : textoDeCorte(desde, ahora, zona);
}

function motivoDe(respuesta: Respuesta): string | null {
  if (respuesta.tipo === "enviado") return null;
  if (respuesta.tipo === "no_se_sabe") return "incierto";
  return respuesta.definitivo ? "numero_invalido" : "fallo_canal";
}

/** `true` si se le pasó un mensaje al canal. Nunca rechaza. */
async function uno(turno: Turno, pareja: Pareja): Promise<boolean> {
  const { d, anotar, cliente } = turno;
  const datos = { cliente, ...pareja };
  let tomado: Tomado;
  try {
    tomado = await tomarUno(turno, pareja);
  } catch (error) {
    anotar.falla("tomar", cliente, error);
    return false;
  }
  if (tomado.numero === null) {
    if (tomado.motivo !== null) anotar.motivo(tomado.motivo, datos);
    return false;
  }
  const { numero, toma } = tomado;
  try {
    const mensaje = { numero, texto: textoDe(turno, toma) };
    const opciones = { registrar: anotar.registrar, datos: { cliente, envio: toma.envio } };
    const respuesta = await enviarConPlazo(d.canal, mensaje, opciones);
    const motivo = motivoDe(respuesta);
    if (motivo !== null) anotar.motivo(motivo, datos);
    // Si falla, no se reenvía: queda «enviando» y la base lo declarará incierto.
    await d.enCliente(cliente)((tx) => cerrar(tx, toma, resultadoDe(respuesta)));
  } catch (error) {
    anotar.falla("cerrar", cliente, error);
  }
  return true;
}

/** Las llaves se abren antes de tomar nada. Nulo: no abren, y queda anotado en la base. */
async function llavesDe(d: DepsEnviar, cliente: string): Promise<ReadonlyMap<number, Buffer> | null> {
  try {
    return await d.enCliente(cliente)((tx) => abrirLlavesDeAvisos(tx, cliente, d.llavero()));
  } catch (error) {
    if (!(error instanceof ErrorAvisosSinLlave)) throw error;
    await d.enCliente(cliente)((tx) => sinLlave(tx, d.canal.nombre));
    return null;
  }
}

/** Registra lo que `revisar` acaba de escribir y devuelve las parejas que tocan. */
function anotarRevisadas(anotar: Anotador, cliente: string, filas: readonly Revisada[]): readonly Pareja[] {
  return filas.flatMap(({ aviso, usuario, motivo }) => {
    if (motivo !== null) anotar.motivo(motivo, { cliente, aviso, ...(usuario === null ? {} : { usuario }) });
    else if (usuario !== null) return [{ aviso, usuario }];
    return [];
  });
}

async function atender(d: DepsEnviar, anotar: Anotador, cliente: string, senal: AbortSignal): Promise<void> {
  const { zona, filas } = await d.enCliente(cliente)(async (tx) => {
    const { valor } = await leerParametro(tx, "zona_horaria", d.entorno);
    return { zona: valor, filas: await revisar(tx, d.canal.nombre, valor) };
  });
  const parejas = anotarRevisadas(anotar, cliente, filas);
  if (parejas.length === 0) return;
  const llaves = await llavesDe(d, cliente);
  if (!llaves) return anotar.motivo("llave_no_abre", { cliente });
  const turno: Turno = { d, anotar, cliente, zona, llaves };
  let mensajes = 0;
  for (const pareja of parejas) {
    // Al parar no empieza otro.
    if (senal.aborted || mensajes >= MENSAJES_POR_PASADA) return;
    if (await uno(turno, pareja)) mensajes += 1;
  }
}

export function crearTareaEnviar(d: DepsEnviar): (senal: AbortSignal) => Promise<void> {
  const anotar = crearAnotador(d.registro, d.reloj, "enviar");
  let vueltas = 0;
  let encendido = false;
  /** Es de todos: basta con que salga bien desde un cliente. Sin ella, la base no sabe qué es anterior. */
  const encendida = async (clientes: readonly string[]): Promise<boolean> => {
    for (const cliente of clientes) {
      if (encendido) break;
      try {
        await d.enCliente(cliente)((tx) => encender(tx, d.canal.nombre));
        encendido = true;
      } catch (error) {
        anotar.falla("encender", cliente, error);
      }
    }
    return encendido;
  };
  return async (senal) => {
    const vuelta = vueltas++;
    const clientes = await d.clientes();
    if (senal.aborted || !(await encendida(clientes))) return;
    const alFallar = (cliente: string, error: unknown): void => anotar.falla("revisar", cliente, error);
    await porCadaCliente(clientes, { vuelta, aLaVez: CLIENTES_A_LA_VEZ, senal, alFallar }, (cliente) =>
      atender(d, anotar, cliente, senal),
    );
  };
}
