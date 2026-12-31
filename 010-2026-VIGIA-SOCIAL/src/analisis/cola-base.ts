/**
 * La cola de análisis sobre PostgreSQL. Cada operación es una transacción corta, sin red, ya con su cliente fijado, y
 * toma el candado del cliente antes de leer. La hora entra de fuera. El cliente no va en las consultas: es el de la
 * transacción (políticas de fila).
 */
import { randomUUID } from "node:crypto";
import type { Transaccion } from "@/db/con-cliente";
import type { EnTransaccion } from "@/gasto/transaccion";
import { pedirCandado } from "./candado";
import type { Cierre, Cola, MencionTomada, Suelta, Toma } from "./cola";
import { trasSonda } from "./decidir";

export interface DepsColaBase {
  clientes(): Promise<readonly string[]>;
  enCliente(cliente: string): EnTransaccion;
  /**
   * El texto cifrado y su contexto, con la misma transacción que toma la mención. Si lanza, la toma se deshace y la
   * misma fila vuelve a salir primero: por algo de esa fila devuelve un sobre que no abre, no lanza.
   */
  leerSobre(tx: Transaccion, publicacionId: string): Promise<unknown>;
  /** El sello vigente del cliente de la transacción; nulo si hoy no se puede clasificar. */
  leerSello(tx: Transaccion): Promise<string | null>;
}

interface Tomada {
  readonly id: string;
  readonly publicacion: string;
  readonly fallos: number;
}

/** Lo que cambia al cerrar. `fallos` nulo: se queda como estaba. */
interface Cambio {
  readonly estado: "pendiente" | "clasificada" | "por_revisar" | "sin_texto";
  readonly fallos: number | null;
  readonly proximoEn: Date | null;
  readonly motivo: string | null;
  readonly clasificada: Extract<Cierre, { tipo: "clasificada" }> | null;
}

const texto = (fecha: Date): string => fecha.toISOString();
const NADA = { fallos: null, proximoEn: null, motivo: null, clasificada: null } as const;

function cambioDe(cierre: Cierre): Cambio {
  switch (cierre.tipo) {
    case "clasificada":
      return { ...NADA, estado: "clasificada", clasificada: cierre };
    case "por_revisar":
      return { ...NADA, estado: "por_revisar", motivo: cierre.motivo, fallos: cierre.fallosPropios ?? null };
    case "sin_texto":
      return { ...NADA, estado: "sin_texto" };
    case "fallo":
      return { ...NADA, estado: "pendiente", fallos: cierre.fallosPropios, proximoEn: cierre.proximoEn };
  }
}

/** Escribe el cambio y suelta el turno. Quien llama ya tiene el candado y sabe que el turno es ese. */
async function escribir(tx: Transaccion, turnoId: string, c: Cambio, ahora: Date): Promise<number> {
  const { etiquetas, contexto, modelo, versionInstrucciones, duracionMs } = c.clasificada ?? {};
  const cerradaEn = c.estado === "pendiente" ? null : texto(ahora);
  return tx.$executeRaw`
    UPDATE analisis_mencion SET turno_id = NULL, turno_vence_en = NULL, estado = ${c.estado},
      motivo = ${c.motivo}, fallos_propios = COALESCE(${c.fallos}::int, fallos_propios),
      proximo_en = ${c.proximoEn && texto(c.proximoEn)}::text::timestamptz, cerrada_en = ${cerradaEn}::text::timestamptz,
      postura = ${etiquetas?.postura ?? null}, tema = ${etiquetas?.tema ?? null}, gravedad = ${etiquetas?.gravedad ?? null},
      contexto = ${contexto ?? null}, modelo = ${modelo ?? null}, version_instrucciones = ${versionInstrucciones ?? null},
      duracion_ms = ${duracionMs ?? null}::int
    WHERE turno_id = ${turnoId}::text::uuid AND estado = 'pendiente'`;
}

async function tomar(tx: Transaccion, { ahora, turnoMs }: Toma, leer: DepsColaBase["leerSobre"]): Promise<MencionTomada | null> {
  const turnoId = randomUUID();
  const venceTurno = new Date(ahora.getTime() + turnoMs);
  const [fila] = await tx.$queryRaw<Tomada[]>`
    UPDATE analisis_mencion SET turno_id = ${turnoId}::text::uuid, turno_vence_en = ${texto(venceTurno)}::text::timestamptz,
      ultimo_intento_en = ${texto(ahora)}::text::timestamptz
    WHERE id = (SELECT id FROM analisis_mencion
      WHERE estado = 'pendiente' AND turno_id IS NULL AND vence_en > ${texto(ahora)}::text::timestamptz
        AND (proximo_en IS NULL OR proximo_en <= ${texto(ahora)}::text::timestamptz)
      ORDER BY (fallos_propios > 0), creada_en DESC LIMIT 1)
    RETURNING id::text AS id, publicacion_id::text AS publicacion, fallos_propios::int AS fallos`;
  if (!fila) return null;
  return { id: fila.id, turnoId, fallosPropios: fila.fallos, sobre: await leer(tx, fila.publicacion) };
}

async function cerrar(tx: Transaccion, turnoId: string, cierre: Cierre, ahora: Date, d: DepsColaBase): Promise<boolean> {
  const vale = await tx.$queryRaw<unknown[]>`
    SELECT 1 FROM analisis_mencion WHERE turno_id = ${turnoId}::text::uuid
      AND turno_vence_en > ${texto(ahora)}::text::timestamptz AND vence_en > ${texto(ahora)}::text::timestamptz`;
  if (vale.length !== 1) return false;
  // Cambió la cuenta o los nombres mientras el modelo respondía: no se sabe de quién habla el resultado.
  if (cierre.tipo === "clasificada" && cierre.sello !== (await d.leerSello(tx))) {
    await soltar(tx, turnoId, { ahora });
    return false;
  }
  return (await escribir(tx, turnoId, cambioDe(cierre), ahora)) === 1;
}

async function barrerTurnos(tx: Transaccion, ahora: Date): Promise<number> {
  const vencidos = await tx.$queryRaw<Array<{ turno: string; fallos: number }>>`
    SELECT turno_id::text AS turno, fallos_propios::int AS fallos FROM analisis_mencion
    WHERE turno_id IS NOT NULL AND turno_vence_en <= ${texto(ahora)}::text::timestamptz`;
  for (const { turno, fallos } of vencidos) {
    const { mencion } = trasSonda(true, fallos, ahora);
    const cierre: Cierre =
      mencion.estado === "por_revisar"
        ? { tipo: "por_revisar", motivo: mencion.motivo, fallosPropios: mencion.fallosPropios }
        : { tipo: "fallo", fallosPropios: mencion.fallosPropios, proximoEn: mencion.proximoEn };
    await escribir(tx, turno, cambioDe(cierre), ahora);
  }
  return vencidos.length;
}

async function soltar(tx: Transaccion, turnoId: string, { motivo }: Suelta): Promise<boolean> {
  const filas = await tx.$executeRaw`
    UPDATE analisis_mencion SET turno_id = NULL, turno_vence_en = NULL, motivo = COALESCE(${motivo ?? null}, motivo)
    WHERE turno_id = ${turnoId}::text::uuid`;
  return filas === 1;
}

const marcar = (tx: Transaccion, ahora: Date) => tx.$executeRaw`
  UPDATE analisis_mencion SET motivo = 'modelo_no_responde', ultimo_intento_en = ${texto(ahora)}::text::timestamptz
  WHERE id = (SELECT id FROM analisis_mencion
    WHERE estado = 'pendiente' AND turno_id IS NULL AND vence_en > ${texto(ahora)}::text::timestamptz
    ORDER BY (fallos_propios > 0), creada_en DESC LIMIT 1)`;

const limpiar = (tx: Transaccion) => tx.$executeRaw`
  UPDATE analisis_mencion SET motivo = NULL WHERE estado = 'pendiente' AND motivo = 'modelo_no_responde'`;

export function crearColaBase(d: DepsColaBase): Cola {
  /** Un cliente dado de baja a mitad de la ronda no es una falla: no hay nada que hacer con él. */
  const conCandado = <T, N>(cliente: string, nada: N, fn: (tx: Transaccion) => Promise<T>): Promise<T | N> =>
    d.enCliente(cliente)(async (tx) => ((await pedirCandado(tx)) ? fn(tx) : nada));
  const cola: Cola = {
    clientes: () => d.clientes(),
    barrerTurnosVencidos: (cliente, ahora) => conCandado(cliente, 0, (tx) => barrerTurnos(tx, ahora)),
    tomar: (cliente, toma) => conCandado(cliente, null, (tx) => tomar(tx, toma, d.leerSobre)),
    cerrar: (cliente, turnoId, cierre, ahora) => conCandado(cliente, false, (tx) => cerrar(tx, turnoId, cierre, ahora, d)),
    soltar: (cliente, turnoId, suelta) => conCandado(cliente, false, (tx) => soltar(tx, turnoId, suelta)),
    marcarSinRespuesta: async (cliente, ahora) => void (await conCandado(cliente, 0, (tx) => marcar(tx, ahora))),
    limpiarSinRespuesta: async (cliente) => void (await conCandado(cliente, 0, limpiar)),
  };
  return Object.freeze(cola);
}
