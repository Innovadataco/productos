/**
 * Deja al cliente listo para conectar otra cuenta de X: borra lo leído y su análisis, manda a retirar la conexión
 * abierta, borra los intentos, quita la cuenta fija y cierra el pico de alerta: la de la cuenta nueva avisa. La
 * siguiente que se confirme queda fija.
 */
import { cortarConexiones } from "@/conexion-x/baja-base";
import { filaAbierta } from "@/conexion-x/base-filas";
import { PAGINA_APPS_X } from "@/conexion-x/contrato";
import type { Transaccion } from "@/db/con-cliente";
import { conElCliente, type Salida } from "./comun";
import {
  borrarTodoLoLeido, comoConfirmar, confirmado, contarLoLeido, QUEDAN, type Confirmable, type LoLeido,
} from "./lo-leido";

interface Conexion {
  readonly intentos: number;
  readonly cuentaFija: boolean;
  readonly marcaDeDuena: boolean;
  readonly conexionesPorRetirar: number;
  readonly canjeAMedias: boolean;
}

const RECARGAR = "Hay que volver a cargar los nombres vigilados: sin eso no se clasifica.";
const SIN_MARCA = "Se pierde la marca de dueña: márquela otra vez con x:duena.";
const CON_AGENTE = "El retiro del permiso en X lo hace el agente: revise que está encendido.";
const REVISAR =
  "Revisar en X: se corta una conexión a medias y no consta que no haya quedado un permiso. " +
  `El cliente puede quitar la app (${PAGINA_APPS_X}).`;

async function mirarConexion(tx: Transaccion, clienteId: string): Promise<Conexion> {
  const [fila] = await tx.$queryRaw<Array<{ intentos: number; cuenta: boolean; duena: boolean; pendientes: number }>>`
    SELECT count(*)::int AS intentos,
      EXISTS (SELECT 1 FROM x_cuenta WHERE cliente_id = ${clienteId}::text::uuid) AS cuenta,
      EXISTS (SELECT 1 FROM x_cuenta WHERE cliente_id = ${clienteId}::text::uuid AND es_duena) AS duena,
      (SELECT count(*)::int FROM x_autorizacion
        WHERE cliente_id = ${clienteId}::text::uuid AND estado = 'por_retirar') AS pendientes
    FROM x_intento WHERE cliente_id = ${clienteId}::text::uuid`;
  const abierta = await filaAbierta(tx, clienteId);
  // Un canje a medias no tiene permiso que retirar: se cierra a revisar en X.
  const canjeAMedias = abierta?.estado === "canjeando";
  return {
    intentos: fila!.intentos, cuentaFija: fila!.cuenta, marcaDeDuena: fila!.duena,
    conexionesPorRetirar: fila!.pendientes + (abierta && !canjeAMedias ? 1 : 0),
    canjeAMedias,
  };
}

const avisoFinal = ({ marcaDeDuena, canjeAMedias, conexionesPorRetirar }: Conexion): string =>
  [
    marcaDeDuena ? SIN_MARCA : "",
    RECARGAR,
    canjeAMedias ? REVISAR : "",
    conexionesPorRetirar > 0 ? CON_AGENTE : "",
    QUEDAN,
  ].filter(Boolean).join("\n");

async function cambiar(tx: Transaccion, clienteId: string, borrado: LoLeido & Conexion): Promise<void> {
  await borrarTodoLoLeido(tx, clienteId);
  await cortarConexiones(tx, clienteId, "pedido");
  await tx.$executeRaw`DELETE FROM x_cuenta WHERE cliente_id = ${clienteId}::text::uuid`;
  // Al final, y con la fila del cliente tomada desde el principio: el ciclo «avisar» no abre otro mientras tanto.
  await tx.$executeRaw`UPDATE aviso_pico SET cerrado_en = greatest(clock_timestamp(), abierto_en)
    WHERE cliente_id = ${clienteId}::text::uuid AND cerrado_en IS NULL`;
  await tx.$executeRaw`INSERT INTO auditoria (cliente_id, accion, detalle)
    VALUES (${clienteId}::text::uuid, 'X_CUENTA_CAMBIADA', ${JSON.stringify(borrado)}::jsonb)`;
}

export async function cambiarCuentaEnTransaccion(tx: Transaccion, datos: Confirmable): Promise<Salida> {
  const { clienteId } = datos;
  return conElCliente(tx, clienteId, async () => {
    const ejecutar = confirmado(datos);
    const conexion = await mirarConexion(tx, clienteId);
    const todo = { ...(await contarLoLeido(tx, clienteId)), ...conexion };
    if (!ejecutar) {
      const aviso = `${comoConfirmar("cambiar-cuenta", clienteId)}\n${avisoFinal(conexion)}`;
      return { resultado: { borraria: todo }, aviso };
    }
    await cambiar(tx, clienteId, todo);
    return { resultado: { borrado: todo }, aviso: avisoFinal(conexion) };
  }, { conLaFila: true });
}
