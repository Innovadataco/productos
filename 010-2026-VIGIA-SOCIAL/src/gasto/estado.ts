/** El estado de la lectura de X (pausa y freno) de un cliente, guardado en `x_estado`. */
import type { Transaccion } from "@/db/con-cliente";
import type { RepositorioEstado } from "./ciclo";
import type { EstadoCiclo, EstadoFreno } from "./freno";
import { MOTIVOS_DE_PAUSA, type MotivoPausa } from "./pausa";
import { ErrorRespuestaDeGasto, type EnTransaccion } from "./transaccion";

const INICIAL: EstadoCiclo = Object.freeze({
  pausa: Object.freeze({ fallas: 0, hasta: null, motivo: null }),
  freno: null,
});

const fechaONula = (valor: unknown): Date | null => {
  if (valor === null || valor instanceof Date) return valor;
  throw new ErrorRespuestaDeGasto();
};

function motivoDe(valor: unknown): MotivoPausa | null {
  if (valor === null) return null;
  const motivo = MOTIVOS_DE_PAUSA.find((m) => m === valor);
  if (!motivo) throw new ErrorRespuestaDeGasto();
  return motivo;
}

function frenoDe({ freno_dia, freno_sondeos, freno_proximo }: Record<string, unknown>): EstadoFreno | null {
  if (freno_dia === null) return null;
  const proximo = fechaONula(freno_proximo);
  if (typeof freno_dia !== "string" || typeof freno_sondeos !== "number" || !proximo) throw new ErrorRespuestaDeGasto();
  return Object.freeze({ dia: freno_dia, sondeos: freno_sondeos, proximo });
}

/** Sin fila, el estado inicial. Sirve también a la web. */
export async function leerEstadoDeLectura(tx: Transaccion): Promise<EstadoCiclo> {
  const [fila] = await tx.$queryRaw<Array<Record<string, unknown>>>`
    SELECT fallas, hasta, motivo, to_char(freno_dia, 'YYYY-MM-DD') AS freno_dia, freno_sondeos, freno_proximo
    FROM x_estado`;
  if (!fila) return INICIAL;
  if (typeof fila.fallas !== "number") throw new ErrorRespuestaDeGasto();
  const pausa = Object.freeze({ fallas: fila.fallas, hasta: fechaONula(fila.hasta), motivo: motivoDe(fila.motivo) });
  return Object.freeze({ pausa, freno: frenoDe(fila) });
}

async function guardarEstado(tx: Transaccion, { pausa, freno }: EstadoCiclo): Promise<void> {
  await tx.$executeRaw`
    INSERT INTO x_estado (cliente_id, fallas, hasta, motivo, freno_dia, freno_sondeos, freno_proximo)
    VALUES (vs010_cliente_actual(), ${pausa.fallas}::int, ${pausa.hasta?.toISOString() ?? null}::text::timestamptz,
      ${pausa.motivo}::text, ${freno?.dia ?? null}::text::date, ${freno?.sondeos ?? null}::int,
      ${freno?.proximo.toISOString() ?? null}::text::timestamptz)
    ON CONFLICT (cliente_id) DO UPDATE SET fallas = EXCLUDED.fallas, hasta = EXCLUDED.hasta, motivo = EXCLUDED.motivo,
      freno_dia = EXCLUDED.freno_dia, freno_sondeos = EXCLUDED.freno_sondeos, freno_proximo = EXCLUDED.freno_proximo`;
}

export function crearRepositorioEstado(enTransaccion: EnTransaccion): RepositorioEstado {
  return Object.freeze({
    leer: () => enTransaccion(leerEstadoDeLectura),
    guardar: (estado: EstadoCiclo) => enTransaccion((tx) => guardarEstado(tx, estado)),
  });
}
