/**
 * El ciclo «confirmar»: evalúa los códigos escritos, emite y envía los pedidos y manda el último mensaje al número
 * anterior. Va aparte de «enviar» para que nada de esto atrase una alerta.
 */
import { emitirCodigos, evaluarIntentos, type CodigoPorEnviar } from "@/agente/aviso-destino/codigos";
import { despedidasDe, type Despedida } from "@/agente/aviso-destino/despedidas";
import { porCadaCliente } from "@/agente/por-cliente";
import type { Reloj } from "@/agente/reloj";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import type { ReglaDeNumero } from "@/avisos/numero";
import type { EnTransaccion } from "@/gasto/transaccion";
import type { Registro } from "@/registro/log";
import { crearAnotador, type Anotador } from "./anotar";
import { resultadoDe, resultadoDeDespedida, tomarDespedida } from "./base";
import type { Canal, Mensaje } from "./canal";
import { enviarConPlazo } from "./con-plazo";
import { textoDeCodigo, TEXTO_NUMERO_ANTERIOR } from "./textos";

export interface DepsConfirmar {
  clientes(): Promise<readonly string[]>;
  enCliente(cliente: string): EnTransaccion;
  readonly reloj: Reloj;
  readonly registro: Registro;
  llavero(): LlaveroVigente;
  readonly canal: Canal;
  readonly llaveDeNumero: Buffer;
  /** Por omisión, la de Colombia. */
  readonly regla?: ReglaDeNumero;
}

const CLIENTES_A_LA_VEZ = 2;

interface Turno {
  readonly d: DepsConfirmar;
  readonly anotar: Anotador;
  readonly cliente: string;
  readonly senal: AbortSignal;
}

const enviar = ({ d, anotar }: Turno, mensaje: Mensaje, datos: Readonly<Record<string, string>>) =>
  enviarConPlazo(d.canal, mensaje, { registrar: anotar.registrar, datos });

/** El que falla se anota y los demás siguen; al parar no empieza otro. */
async function paso({ anotar, cliente, senal }: Turno, nombre: string, fn: () => Promise<unknown>): Promise<void> {
  if (senal.aborted) return;
  try {
    await fn();
  } catch (error) {
    anotar.falla(nombre, cliente, error);
  }
}

/** Una sola vez: no se repite ni se guarda. Si no sale, la persona pide otro. */
async function enviarCodigo(turno: Turno, { usuarioId, numero, codigo }: CodigoPorEnviar): Promise<void> {
  const datos = { cliente: turno.cliente, usuario: usuarioId };
  const { tipo } = await enviar(turno, { numero, texto: textoDeCodigo(codigo) }, datos);
  if (tipo !== "enviado") turno.anotar.registrar("aviso_codigo_no_salio", datos);
}

function codigos(turno: Turno): Promise<unknown> {
  const { d, anotar, cliente, senal } = turno;
  return emitirCodigos({
    clienteId: cliente, llavero: d.llavero(), llaveDeNumero: d.llaveDeNumero, regla: d.regla,
    registrar: anotar.registrar, enCliente: d.enCliente(cliente), senal,
    alEmitir: (codigo) => enviarCodigo(turno, codigo),
  });
}

async function despedir(turno: Turno, { id, usuarioId, numero }: Despedida): Promise<void> {
  const { d, cliente } = turno;
  const intento = await d.enCliente(cliente)((tx) => tomarDespedida(tx, id));
  if (intento === null) return;
  const datos = { cliente, usuario: usuarioId };
  const respuesta = await enviar(turno, { numero, texto: TEXTO_NUMERO_ANTERIOR }, datos);
  if (respuesta.tipo !== "enviado") turno.anotar.registrar("aviso_despedida_no_salio", datos);
  await d.enCliente(cliente)((tx) => resultadoDeDespedida(tx, { id, intento }, resultadoDe(respuesta)));
}

async function despedidas(turno: Turno): Promise<void> {
  const { d, anotar, cliente } = turno;
  // Sin llave no devuelve ninguna y lo dice por `registrar`: nada se envía ni se cierra.
  const { despedidas: pendientes } = await d.enCliente(cliente)((tx) =>
    despedidasDe(tx, cliente, d.llavero(), { registrar: anotar.registrar }),
  );
  for (const una of pendientes) await paso(turno, "despedida", () => despedir(turno, una));
}

async function atender(turno: Turno): Promise<void> {
  const { d, cliente } = turno;
  await paso(turno, "evaluar", () => d.enCliente(cliente)(evaluarIntentos));
  await paso(turno, "codigos", () => codigos(turno));
  await paso(turno, "despedidas", () => despedidas(turno));
}

export function crearTareaConfirmar(d: DepsConfirmar): (senal: AbortSignal) => Promise<void> {
  const anotar = crearAnotador(d.registro, d.reloj, "confirmar");
  let vueltas = 0;
  return async (senal) => {
    const vuelta = vueltas++;
    const alFallar = (cliente: string, error: unknown): void => anotar.falla("confirmar", cliente, error);
    const opciones = { vuelta, aLaVez: CLIENTES_A_LA_VEZ, senal, alFallar };
    await porCadaCliente(await d.clientes(), opciones, (cliente) => atender({ d, anotar, cliente, senal }));
  };
}
