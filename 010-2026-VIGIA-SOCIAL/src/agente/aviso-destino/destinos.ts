/** A quién avisar, pedido justo antes de cada envío: así lo apagado o dado de baja ya no sale. */
import { abrirLlaves } from "@/avisos/llaves";
import type { Horario } from "@/avisos/web";
import type { Llavero } from "@/cifrado/llavero";
import type { Transaccion } from "@/db/con-cliente";
import { leerParametro } from "@/parametros/leer";
import { abrirDe, registrarAviso, type Registrar, type SobreDeUsuario } from "./abrir";

export interface Destino {
  readonly usuarioId: string;
  readonly numero: string;
  /** En `zona`. Nulo, a cualquier hora. Lo aplica quien envía. */
  readonly horario: Horario | null;
  readonly zona: string;
}

export interface OpcionesDeDestinos {
  readonly registrar?: Registrar;
  readonly entorno?: Readonly<Record<string, string | undefined>>;
}

type Fila = SobreDeUsuario & Readonly<{ desde: string | null; hasta: string | null }>;

export async function destinosDe(
  tx: Transaccion,
  clienteId: string,
  llavero: Llavero,
  { registrar = registrarAviso, entorno = process.env }: OpcionesDeDestinos = {},
): Promise<readonly Destino[]> {
  const filas = await tx.$queryRaw<Fila[]>`
    SELECT usuario::text AS usuario, sobre, llave_version AS version, desde, hasta FROM public.vs010_aviso_destinos()`;
  if (filas.length === 0) return [];
  const llaves = await abrirLlaves(tx, clienteId, llavero);
  const zona = String((await leerParametro(tx, "zona_horaria", entorno)).valor);
  return filas.flatMap((fila) => {
    const numero = abrirDe(fila, clienteId, llaves, registrar);
    if (numero === null) return [];
    const horario = fila.desde === null || fila.hasta === null ? null : { desde: fila.desde, hasta: fila.hasta };
    return [{ usuarioId: fila.usuario, numero, horario, zona }];
  });
}
