/**
 * El almacén de la web sobre PostgreSQL. No lee `permiso_sobre` ni el turno: su rol no tiene esas columnas. El
 * cliente y el usuario son los de la transacción (`vs010_cliente_actual()` y `vs010_usuario_actual()`). Ninguna
 * consulta trae más de una fila. «La más reciente» es la de mayor `orden`, que pone la base: no depende del reloj.
 */
import type { Transaccion } from "@/db/con-cliente";
import type { Sobre } from "@/cifrado/sobre";
import type { AlmacenWeb, Huellas, IntentoNuevo, PermisoCifrado } from "./almacen";
import { cambiarFila, conBloqueo, exigirPermisos, type DepsBaseX } from "./base-comun";
import type { MotivoX } from "./contrato";
import { motivoDeRechazo, motivoPermitido, pasoPorVencimiento, vencida } from "./transiciones";
import type { EstadoFila, FilaVisible } from "./tipos";

export interface DepsAlmacenWeb extends DepsBaseX {
  /** Dentro de la transacción que guarda: `false` si la sesión ya no es la misma. */
  readonly sesionViva: (tx: Transaccion) => Promise<boolean>;
}

const HORA_MS = 3_600_000;

interface FilaWeb {
  readonly id: string;
  readonly estado: EstadoFila;
  readonly motivo: MotivoX | null;
  readonly iniciadaPor: string;
  readonly mia: boolean;
  readonly creadaEn: Date;
  readonly venceEn: Date | null;
  readonly confirmadaEn: Date | null;
  readonly cuentaId: string | null;
  readonly cuentaUsuario: string | null;
  readonly cuentaNombre: string | null;
}

const COLUMNAS = `id::text AS id, estado, motivo, iniciada_por::text AS "iniciadaPor",
    COALESCE(iniciada_por = (SELECT vs010_usuario_actual()), false) AS mia, creada_en AS "creadaEn", vence_en AS "venceEn",
    confirmada_en AS "confirmadaEn", cuenta_x_id AS "cuentaId", cuenta_usuario AS "cuentaUsuario",
    cuenta_nombre AS "cuentaNombre"`;
// En un `SELECT` aparte, la función se evalúa una vez y no por fila.
const DEL_CLIENTE = "FROM x_autorizacion WHERE cliente_id = (SELECT vs010_cliente_actual())";
const ES_ABIERTA = "estado IN ('canjeando', 'identificando', 'por_confirmar', 'vigente')";

const POR_ID = `SELECT ${COLUMNAS} ${DEL_CLIENTE} AND id = $1::text::uuid LIMIT 1`;
const ABIERTA = `SELECT ${COLUMNAS} ${DEL_CLIENTE} AND ${ES_ABIERTA} LIMIT 1`;
/**
 * La abierta; si no, la última que se está retirando; si no, la más reciente. En una sola sentencia para que todo
 * salga de la misma foto, también la duda, que se acumula desde la última confirmada.
 */
const MOSTRADA = `SELECT f.*, EXISTS (
    SELECT 1 ${DEL_CLIENTE} AND revisar_en_x AND orden >= COALESCE(
      (SELECT orden ${DEL_CLIENTE} AND confirmada_en IS NOT NULL ORDER BY orden DESC LIMIT 1), 0)
  ) AS "revisarEnX"
  FROM (
    (SELECT ${COLUMNAS}, 1 AS prioridad ${DEL_CLIENTE} AND ${ES_ABIERTA} LIMIT 1)
    UNION ALL (SELECT ${COLUMNAS}, 2 AS prioridad ${DEL_CLIENTE} AND estado = 'por_retirar' ORDER BY orden DESC LIMIT 1)
    UNION ALL (SELECT ${COLUMNAS}, 3 AS prioridad ${DEL_CLIENTE} ORDER BY orden DESC LIMIT 1)
  ) AS f ORDER BY f.prioridad LIMIT 1`;

async function propia(tx: Transaccion, id: string): Promise<FilaWeb | undefined> {
  const [fila] = await tx.$queryRawUnsafe<FilaWeb[]>(POR_ID, id);
  return fila;
}

/**
 * La abierta, después de mover lo vencido: lo que nadie barrió no bloquea. La base no admite dos abiertas y solo
 * las que están a medias tienen plazo, así que basta con mirar esa.
 */
async function abiertaSinLoVencido(d: DepsBaseX, tx: Transaccion): Promise<FilaWeb | undefined> {
  const [f] = await tx.$queryRawUnsafe<FilaWeb[]>(ABIERTA);
  if (!f || !vencida(f.venceEn, d.ahora())) return f;
  const paso = pasoPorVencimiento(f.estado);
  if (!paso) return f;
  const extra = paso.a === "cerrada" ? { revisar_en_x: true } : {};
  await cambiarFila(tx, f, { estado: paso.a, motivo: paso.motivo, ...extra });
  return undefined;
}

/** Las filas de la última hora, contando solo hasta el tope, más los intentos vivos. */
async function contarCanjes(d: DepsBaseX, tx: Transaccion): Promise<number> {
  const ahora = d.ahora();
  const desde = new Date(ahora.getTime() - HORA_MS);
  const [recientes] = await tx.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM (SELECT 1 FROM x_autorizacion WHERE cliente_id = (SELECT vs010_cliente_actual())
      AND creada_en > ${desde.toISOString()}::text::timestamptz LIMIT ${d.ajustes.canjesPorHora}::int) AS recientes`;
  const [vivos] = await tx.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM x_intento WHERE vence_en > ${ahora.toISOString()}::text::timestamptz`;
  return (recientes?.n ?? 0) + (vivos?.n ?? 0);
}

const DICE_LA_ABIERTA: Partial<Record<EstadoFila, "ya_conectada" | "por_confirmar">> = {
  vigente: "ya_conectada",
  por_confirmar: "por_confirmar",
};

const guardarIntento = (d: DepsBaseX) => (n: IntentoNuevo) =>
  conBloqueo(d, async (tx) => {
    const ya = await abiertaSinLoVencido(d, tx);
    if (ya) return DICE_LA_ABIERTA[ya.estado] ?? ("comprobando" as const);
    // Repetir «empezar» reemplaza el intento propio. Los canjes ya hechos siguen contando para el tope.
    await tx.$executeRaw`DELETE FROM x_intento WHERE usuario_id = (SELECT vs010_usuario_actual())`;
    if ((await contarCanjes(d, tx)) >= d.ajustes.canjesPorHora) return "demasiados" as const;
    const ahora = d.ahora();
    const vence = new Date(ahora.getTime() + d.ajustes.intentoMs);
    await tx.$executeRaw`INSERT INTO x_intento (id, cliente_id, usuario_id, state_huella, sesion_huella,
        verificador_sobre, llave_version, creado_en, vence_en)
      VALUES (${n.id}::text::uuid, vs010_cliente_actual(), vs010_usuario_actual(), ${n.huellas.state},
        ${n.huellas.sesion}, ${JSON.stringify(n.verificadorSobre)}::text::jsonb, ${n.llaveVersion}::int,
        ${ahora.toISOString()}::text::timestamptz, ${vence.toISOString()}::text::timestamptz)`;
    return "guardado" as const;
  });

async function insertarCanje(d: DepsBaseX, tx: Transaccion, id: string): Promise<void> {
  const ahora = d.ahora();
  const vence = new Date(ahora.getTime() + d.ajustes.canjeMs);
  await tx.$executeRaw`INSERT INTO x_autorizacion (id, cliente_id, iniciada_por, creada_en, estado, vence_en)
    VALUES (${id}::text::uuid, vs010_cliente_actual(), vs010_usuario_actual(),
      ${ahora.toISOString()}::text::timestamptz, 'canjeando', ${vence.toISOString()}::text::timestamptz)`;
}

/** Un solo uso: el `DELETE … RETURNING` lo gasta aunque después no haya sitio. */
const tomarIntento = (d: DepsBaseX) => (h: Huellas, abrirCanje: boolean) =>
  conBloqueo(d, async (tx) => {
    const [i] = await tx.$queryRaw<Array<{ id: string; verificadorSobre: Sobre; llaveVersion: number }>>`
      DELETE FROM x_intento WHERE state_huella = ${h.state} AND sesion_huella = ${h.sesion}
        AND vence_en > ${d.ahora().toISOString()}::text::timestamptz
      RETURNING id::text AS id, verificador_sobre AS "verificadorSobre", llave_version AS "llaveVersion"`;
    if (!i) return null;
    if (!abrirCanje) return i;
    if (await abiertaSinLoVencido(d, tx)) return "ocupada" as const;
    await insertarCanje(d, tx, i.id);
    return i;
  });

const guardarCanje = (d: DepsAlmacenWeb) => async (id: string, p: PermisoCifrado) => {
  exigirPermisos(p);
  return conBloqueo(d, async (tx) => {
    const f = await propia(tx, id);
    if (!f || !f.mia || f.estado === "cerrada") return false;
    if (f.estado !== "canjeando") return true;
    // Con el bloqueo tomado: la sesión pudo cerrarse o cambiar de cliente mientras X contestaba.
    if (!(await d.sesionViva(tx))) return false;
    const ahora = d.ahora();
    if (vencida(f.venceEn, ahora)) return false;
    return cambiarFila(tx, f, {
      estado: "identificando", permiso_sobre: p.sobre, llave_version: p.llaveVersion, permisos: p.permisos,
      acceso_vence_en: p.accesoVenceEn, acceso_emitido_en: ahora,
      vence_en: new Date(ahora.getTime() + d.ajustes.identificarMs),
    });
  });
};

/** La cuenta fija: la primera confirmada se queda; otra no entra. */
async function fijarCuenta(tx: Transaccion, cuentaId: string): Promise<boolean> {
  const [fija] = await tx.$queryRaw<Array<{ id: string }>>`SELECT cuenta_x_id AS id FROM x_cuenta`;
  if (fija) return fija.id === cuentaId;
  await tx.$executeRaw`INSERT INTO x_cuenta (cliente_id, cuenta_x_id)
    VALUES (vs010_cliente_actual(), ${cuentaId}::text)`;
  return true;
}

const confirmar = (d: DepsBaseX) => (id: string) =>
  conBloqueo(d, async (tx) => {
    const f = await propia(tx, id);
    const ahora = d.ahora();
    if (!f || f.estado !== "por_confirmar" || !f.mia || !f.cuentaId || vencida(f.venceEn, ahora)) return false;
    if (!(await fijarCuenta(tx, f.cuentaId))) return false;
    return cambiarFila(tx, f, { estado: "vigente", vence_en: null, confirmada_en: ahora });
  });

function visible(f: FilaWeb & { readonly revisarEnX: boolean }): FilaVisible {
  const cuenta = f.cuentaId && f.cuentaUsuario !== null && f.cuentaNombre !== null
    ? { id: f.cuentaId, usuario: f.cuentaUsuario, nombre: f.cuentaNombre }
    : null;
  return {
    id: f.id, estado: f.estado, motivo: f.motivo, iniciadaPor: f.iniciadaPor, creadaEn: f.creadaEn,
    venceEn: f.venceEn, confirmadaEn: f.confirmadaEn, cuenta, revisarEnX: f.revisarEnX,
  };
}

/**
 * La abierta; si no hay, la última que se está retirando; si no, la más reciente. Su `revisarEnX` acumula las filas
 * creadas desde la última con `confirmadaEn`, incluida ella (sin ninguna, todas): por eso cerrar una fila no la borra.
 * Solo lee: sirve también en una transacción de solo lectura.
 */
export async function leerMostrada(tx: Transaccion): Promise<FilaVisible | null> {
  const [f] = await tx.$queryRawUnsafe<Array<FilaWeb & { readonly revisarEnX: boolean }>>(MOSTRADA);
  return f ? visible(f) : null;
}

const rechazar = (d: DepsBaseX) => (id: string) =>
  conBloqueo(d, async (tx) => {
    const f = await propia(tx, id);
    const motivo = f?.mia ? motivoDeRechazo(f.estado) : null;
    return f && motivo ? cambiarFila(tx, f, { estado: "por_retirar", motivo }) : false;
  });

export function crearAlmacenWebBase(d: DepsAlmacenWeb): AlmacenWeb {
  return {
    clienteId: d.clienteId,
    guardarIntento: guardarIntento(d),
    tomarIntento: tomarIntento(d),
    guardarCanje: guardarCanje(d),
    confirmar: confirmar(d),
    rechazar: rechazar(d),
    estadoDe: (id) => d.enTransaccion(async (tx) => (await propia(tx, id))?.estado ?? null),
    cerrarCanje: (id, c) =>
      conBloqueo(d, async (tx) => {
        const f = await propia(tx, id);
        if (!f || !f.mia || f.estado !== "canjeando") return;
        // Un motivo que no es de la web lo rechaza el disparador.
        const revisar = c.revisarEnX ? { revisar_en_x: true } : {};
        await cambiarFila(tx, f, { estado: "cerrada", motivo: c.motivo, ...revisar });
      }),
    pedirRetiro: (id, motivo) =>
      conBloqueo(d, async (tx) => {
        const f = await propia(tx, id);
        if (!f || !motivoPermitido("web", f.estado, "por_retirar", motivo)) return false;
        return cambiarFila(tx, f, { estado: "por_retirar", motivo });
      }),
  };
}
