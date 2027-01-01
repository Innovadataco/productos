/**
 * Lo que la web hace con los avisos, dentro de la sesión. Escribe el número cifrado y no lo vuelve a leer; escribe el
 * código y no recibe veredicto: lo evalúa el agente. Las políticas de fila limitan todo a la persona y al cliente.
 */
import { randomUUID } from "node:crypto";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import type { ContextoDeSesion } from "@/db/con-sesion";
import { ErrorMostrable } from "@/errores";
import { huellaDeCodigo } from "./codigo";
import { abrirLlaves, llaveVigente } from "./llaves";
import { cifrarNumero, normalizarNumero, REGLA_COLOMBIA, type ReglaDeNumero } from "./numero";

/** El texto de la pantalla del número. Si cambia, es otra versión y una migración nueva lo guarda. */
export const VERSION_DEL_TEXTO = 1;

/** Deja constancia de la aceptación y pide el código. Sin número, vale el último. Devuelve el id de la solicitud. */
export async function pedirCodigo(
  tx: Transaccion,
  { clienteId, usuarioId }: ContextoDeSesion,
  llavero: Llavero,
  numero: string | null,
  regla: ReglaDeNumero = REGLA_COLOMBIA,
): Promise<string> {
  const normalizado = numero === null ? null : normalizarNumero(numero, regla);
  const { version, llave } = llaveVigente(await abrirLlaves(tx, clienteId, llavero));
  const sobre = normalizado === null ? null : cifrarNumero(normalizado, { clienteId, usuarioId, version }, llave);
  const [aceptacionId, solicitudId] = [randomUUID(), randomUUID()];
  await tx.$executeRaw`INSERT INTO aviso_aceptacion (id, cliente_id, usuario_id, texto_version)
    VALUES (${aceptacionId}::uuid, ${clienteId}::uuid, ${usuarioId}::uuid, ${VERSION_DEL_TEXTO}::integer)`;
  await tx.$executeRaw`INSERT INTO aviso_solicitud (id, cliente_id, usuario_id, aceptacion_id, numero_sobre, llave_version)
    VALUES (${solicitudId}::uuid, ${clienteId}::uuid, ${usuarioId}::uuid, ${aceptacionId}::uuid,
      ${sobre === null ? null : JSON.stringify(sobre)}::jsonb, ${sobre === null ? null : version}::integer)`;
  return solicitudId;
}

export async function escribirCodigo(
  tx: Transaccion,
  { clienteId, usuarioId }: ContextoDeSesion,
  llavero: Llavero,
  solicitudId: string,
  codigo: string,
): Promise<string> {
  const { llave } = llaveVigente(await abrirLlaves(tx, clienteId, llavero));
  const huella = huellaDeCodigo({ clienteId, usuarioId, solicitudId, codigo }, llave);
  const id = randomUUID();
  await tx.$executeRaw`INSERT INTO aviso_intento (id, cliente_id, usuario_id, solicitud_id, codigo_huella)
    VALUES (${id}::uuid, ${clienteId}::uuid, ${usuarioId}::uuid, ${solicitudId}::uuid, ${huella})`;
  return id;
}

export interface Horario {
  readonly desde: string;
  readonly hasta: string;
}

export interface EstadoDeAviso {
  readonly destino: Readonly<{ ultimos: string; confirmadoEn: Date; horario: Horario | null }> | null;
  /** La última pedida. */
  readonly solicitud: Readonly<{
    id: string;
    estado: string;
    ultimos: string | null;
    restantes: number;
    venceEn: Date | null;
  }> | null;
}

export async function estadoDeAviso(tx: Transaccion): Promise<EstadoDeAviso> {
  const [destino] = await tx.$queryRaw<Array<{ ultimos: string; confirmadoEn: Date; desde: string | null; hasta: string | null }>>`
    SELECT ultimos, confirmado_en AS "confirmadoEn", left(horario_desde::text, 5) AS desde,
      left(horario_hasta::text, 5) AS hasta FROM aviso_destino`;
  const [solicitud] = await tx.$queryRaw<Array<NonNullable<EstadoDeAviso["solicitud"]>>>`
    SELECT id::text AS id, estado, ultimos, restantes::int AS restantes, vence_en AS "venceEn"
    FROM aviso_solicitud ORDER BY pedida_en DESC LIMIT 1`;
  return {
    destino: destino
      ? {
          ultimos: destino.ultimos,
          confirmadoEn: destino.confirmadoEn,
          horario: destino.desde === null || destino.hasta === null
            ? null
            : { desde: destino.desde, hasta: destino.hasta },
        }
      : null,
    solicitud: solicitud ?? null,
  };
}

const HORA = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
/** La misma regla está en la base: con menos, casi todo aviso llegaría tarde. */
const MINIMO_DE_HORARIO_MIN = 4 * 60;

const minutos = (hora: string): number => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3));

/** En la hora del cliente. Nulo, a cualquier hora. Aquí solo se guarda: lo aplica la cola de envíos. */
export async function ponerHorario(tx: Transaccion, horario: Horario | null): Promise<void> {
  if (horario && !(HORA.test(horario.desde) && HORA.test(horario.hasta) && horario.desde < horario.hasta)) {
    throw new ErrorMostrable("El horario no es válido.");
  }
  if (horario && minutos(horario.hasta) - minutos(horario.desde) < MINIMO_DE_HORARIO_MIN) {
    throw new ErrorMostrable("El horario debe ser de al menos 4 horas.");
  }
  const cambiados = await tx.$executeRaw`UPDATE aviso_destino
    SET horario_desde = ${horario?.desde ?? null}::time, horario_hasta = ${horario?.hasta ?? null}::time`;
  // Sin destino no hay dónde guardarlo: decir que quedó sería perderlo.
  if (cambiados === 0) throw new ErrorMostrable("El horario se pone cuando haya un número confirmado.");
}

/** En todos sus clientes. No devuelve nada: la respuesta es la misma esté en uno o en varios. */
export async function apagarAvisos(tx: Transaccion): Promise<void> {
  await tx.$executeRaw`SELECT public.vs010_aviso_apagar()`;
}
