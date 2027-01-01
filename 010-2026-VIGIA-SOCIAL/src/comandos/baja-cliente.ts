/**
 * `cliente:baja`: corta el uso de la conexión con X, espera a que el agente retire el permiso y da de baja. No llama a
 * X. Son varias transacciones cortas: ninguna queda abierta mientras espera, y la de la baja vuelve a mirar con los
 * bloqueos tomados.
 */
import { retirarParaBaja } from "@/conexion-x/baja";
import { crearAlmacenBajaBase } from "@/conexion-x/baja-base";
import type { Transaccion } from "@/db/con-cliente";
import { exigirUuid } from "@/validacion/uuid";
import { bajaEnTransaccion, FILA_OCUPADA } from "./baja";
import { avisoDeRevision, mirarRetiros, negativaDe, puedeDejarDeEsperar } from "./baja-retiros";
import { ponerPlazoDeCandado, traduciendoOcupado } from "./candado";
import { ErrorComando } from "./errores";
import { exigirMigrador } from "./exigir-migrador";
import { tomarCandadosDelCliente, tomarFilaDelCliente } from "./x/candados";
import { CLIENTE_OCUPADO, estadoDelCliente, SIN_CLIENTE_ACTIVO, type Salida } from "./x/comun";

export const ESPERA_DE_BAJA_MS = 180_000;
export const PAUSA_DE_BAJA_MS = 2_000;

const CORTADA = "La conexión con X ya quedó cortada.";
const ESPERANDO = `${CORTADA} Se espera hasta 3 minutos a que el agente retire el permiso.\n`;
const CORTADA_Y_FALLO = `${CORTADA} Se puede repetir la baja: si llegó a hacerse, lo dirá.\n`;
const OCUPADA_AL_FINAL =
  "Hay otra operación en curso sobre este cliente: la baja no se hizo. Repítala en unos segundos.";

export interface PedidoDeBaja {
  readonly clienteId: string;
  readonly aunqueXNoResponda?: boolean;
}

export interface DepsBajaCliente {
  readonly transaccion: <T>(fn: (tx: Transaccion) => Promise<T>) => Promise<T>;
  readonly ahora: () => Date;
  readonly esperar: (ms: number) => Promise<unknown>;
  readonly avisar: (texto: string) => unknown;
}

async function repetida(clienteId: string, d: DepsBajaCliente): Promise<Salida> {
  const revision = await d.transaccion((tx) => avisoDeRevision(tx, clienteId));
  const aviso = ["El cliente ya estaba de baja: no se cambió nada.", revision].filter(Boolean).join("\n");
  return { resultado: { yaEstabaDeBaja: true }, aviso };
}

async function esperarRetiro(pedido: PedidoDeBaja, d: DepsBajaCliente): Promise<void> {
  const { clienteId, aunqueXNoResponda = false } = pedido;
  const limite = d.ahora().getTime() + ESPERA_DE_BAJA_MS;
  for (let vuelta = 0; ; vuelta += 1) {
    const retiros = await d.transaccion((tx) => mirarRetiros(tx, clienteId, d.ahora()));
    if (puedeDejarDeEsperar(retiros, aunqueXNoResponda) || d.ahora().getTime() >= limite) return;
    if (vuelta === 0) d.avisar(ESPERANDO);
    await d.esperar(PAUSA_DE_BAJA_MS);
  }
}

/** `alCortar` se llama si había algo de la conexión: desde ahí está cortado aunque la baja no salga. */
async function cortarYEsperar(pedido: PedidoDeBaja, d: DepsBajaCliente, alCortar: () => void): Promise<void> {
  const base = crearAlmacenBajaBase({
    clienteId: pedido.clienteId,
    ahora: d.ahora,
    enTransaccion: (fn) => traduciendoOcupado(() => d.transaccion(async (tx) => {
      await ponerPlazoDeCandado(tx);
      return fn(tx);
    }), CLIENTE_OCUPADO),
  });
  const almacen = {
    ...base,
    cortar: async () => {
      const ids = await base.cortar();
      if (ids.length > 0) alCortar();
      return ids;
    },
  };
  await retirarParaBaja({ almacen, retirar: () => esperarRetiro(pedido, d) });
}

/** Lo que se lanza cuando la conexión ya quedó cortada. Un fallo ajeno pasa tal cual: su texto no se enseña. */
function trasElCorte(error: unknown, d: DepsBajaCliente): unknown {
  if (!(error instanceof ErrorComando)) {
    d.avisar(CORTADA_Y_FALLO);
    return error;
  }
  // Estos dos dicen «no se cambió nada», que ya no es cierto.
  const motivo = [FILA_OCUPADA, CLIENTE_OCUPADO].includes(error.message) ? OCUPADA_AL_FINAL : error.message;
  return new ErrorComando(`${CORTADA} ${motivo}`);
}

const darla = ({ clienteId, aunqueXNoResponda = false }: PedidoDeBaja, d: DepsBajaCliente): Promise<Salida> =>
  traduciendoOcupado(() => d.transaccion(async (tx) => {
    await exigirMigrador(tx);
    await ponerPlazoDeCandado(tx);
    // La fila antes que los candados, como `x:cambiar-cuenta`: al revés, los dos a la vez se interbloquean.
    await tomarFilaDelCliente(tx, clienteId);
    await tomarCandadosDelCliente(tx, clienteId);
    const negativa = negativaDe(await mirarRetiros(tx, clienteId, d.ahora()), aunqueXNoResponda);
    if (negativa) throw new ErrorComando(negativa);
    const resultado = await bajaEnTransaccion(tx, clienteId);
    return { resultado, aviso: await avisoDeRevision(tx, clienteId) };
  }), OCUPADA_AL_FINAL);

export async function darDeBajaCliente(pedido: PedidoDeBaja, d: DepsBajaCliente): Promise<Salida> {
  const { clienteId } = pedido;
  exigirUuid(clienteId, "cliente");
  const estado = await d.transaccion(async (tx) => {
    await exigirMigrador(tx);
    return estadoDelCliente(tx, clienteId);
  });
  if (estado === "baja") return repetida(clienteId, d);
  if (estado !== "activo") throw new ErrorComando(SIN_CLIENTE_ACTIVO);

  let cortada = false;
  try {
    await cortarYEsperar(pedido, d, () => void (cortada = true));
    return await darla(pedido, d);
  } catch (error) {
    throw cortada ? trasElCorte(error, d) : error;
  }
}
