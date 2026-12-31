/**
 * El almacén de la web sobre PostgreSQL. No lee `permiso_sobre` ni el turno: su rol no tiene esas columnas. El
 * cliente y el usuario son los de la transacción (`vs010_cliente_actual()` y `vs010_usuario_actual()`).
 */
import type { Transaccion } from "@/db/con-cliente";
import type { Sobre } from "@/cifrado/sobre";
import type { AlmacenWeb, Huellas, IntentoNuevo, PermisoCifrado } from "./almacen";
import { cambiarFila, conBloqueo, exigirPermisos, type DepsBaseX } from "./base-comun";
import type { MotivoX } from "./contrato";
import { motivoPermitido, pasoPorVencimiento, vencida } from "./transiciones";
import type { EstadoFila, FilaVisible } from "./tipos";

const HORA_MS = 3_600_000;
const ABIERTAS: readonly EstadoFila[] = ["canjeando", "identificando", "por_confirmar", "vigente"];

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
  readonly revisarEnX: boolean;
}

/** Las del cliente, en el orden en que se crearon. */
const filasDe = (tx: Transaccion) => tx.$queryRaw<FilaWeb[]>`
  SELECT id::text AS id, estado, motivo, iniciada_por::text AS "iniciadaPor",
    COALESCE(iniciada_por = vs010_usuario_actual(), false) AS mia, creada_en AS "creadaEn", vence_en AS "venceEn",
    confirmada_en AS "confirmadaEn", cuenta_x_id AS "cuentaId", cuenta_usuario AS "cuentaUsuario",
    cuenta_nombre AS "cuentaNombre", revisar_en_x AS "revisarEnX"
  FROM x_autorizacion ORDER BY creada_en, orden`;

const propia = async (tx: Transaccion, id: string) => (await filasDe(tx)).find((f) => f.id === id);

/** Mueve lo vencido antes de decidir nada: lo que nadie barrió no bloquea ni se confirma. */
async function apartar(d: DepsBaseX, tx: Transaccion): Promise<void> {
  const ahora = d.ahora();
  for (const f of (await filasDe(tx)).filter((x) => vencida(x.venceEn, ahora))) {
    const paso = pasoPorVencimiento(f.estado);
    if (!paso) continue;
    const extra = paso.a === "cerrada" ? { revisar_en_x: true } : { retiro_pedido_en: ahora };
    await cambiarFila(tx, f, { estado: paso.a, motivo: paso.motivo, ...extra });
  }
}

const abierta = async (tx: Transaccion) => (await filasDe(tx)).find((f) => ABIERTAS.includes(f.estado));

async function contarCanjes(d: DepsBaseX, tx: Transaccion): Promise<number> {
  const ahora = d.ahora();
  const desde = new Date(ahora.getTime() - HORA_MS);
  const recientes = (await filasDe(tx)).filter((f) => f.creadaEn > desde).length;
  const [vivos] = await tx.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM x_intento WHERE vence_en > ${ahora.toISOString()}::text::timestamptz`;
  return recientes + (vivos?.n ?? 0);
}

const DICE_LA_ABIERTA: Partial<Record<EstadoFila, "ya_conectada" | "por_confirmar">> = {
  vigente: "ya_conectada",
  por_confirmar: "por_confirmar",
};

const guardarIntento = (d: DepsBaseX) => (n: IntentoNuevo) =>
  conBloqueo(d, async (tx) => {
    await apartar(d, tx);
    const ya = await abierta(tx);
    if (ya) return DICE_LA_ABIERTA[ya.estado] ?? ("comprobando" as const);
    // Repetir «empezar» reemplaza el intento propio. Los canjes ya hechos siguen contando para el tope.
    await tx.$executeRaw`DELETE FROM x_intento WHERE usuario_id = vs010_usuario_actual()`;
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
    await apartar(d, tx);
    if (await abierta(tx)) return "ocupada" as const;
    await insertarCanje(d, tx, i.id);
    return i;
  });

const guardarCanje = (d: DepsBaseX) => async (id: string, p: PermisoCifrado) => {
  exigirPermisos(p);
  return conBloqueo(d, async (tx) => {
    const f = await propia(tx, id);
    if (!f || !f.mia || f.estado === "cerrada") return false;
    if (f.estado !== "canjeando") return true;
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

function visible(f: FilaWeb, revisarEnX: boolean): FilaVisible {
  const cuenta = f.cuentaId && f.cuentaUsuario !== null && f.cuentaNombre !== null
    ? { id: f.cuentaId, usuario: f.cuentaUsuario, nombre: f.cuentaNombre }
    : null;
  return {
    id: f.id, estado: f.estado, motivo: f.motivo, iniciadaPor: f.iniciadaPor, creadaEn: f.creadaEn,
    venceEn: f.venceEn, confirmadaEn: f.confirmadaEn, cuenta, revisarEnX,
  };
}

const ultima = (d: DepsBaseX) => () =>
  d.enTransaccion(async (tx) => {
    const filas = await filasDe(tx);
    const f = filas.find((x) => ABIERTAS.includes(x.estado))
      ?? filas.findLast((x) => x.estado === "por_retirar") ?? filas.at(-1);
    // La duda se acumula desde la última conexión confirmada.
    const desde = Math.max(0, filas.findLastIndex((x) => x.confirmadaEn !== null));
    return f ? visible(f, filas.slice(desde).some((x) => x.revisarEnX)) : null;
  });

export function crearAlmacenWebBase(d: DepsBaseX): AlmacenWeb {
  return {
    clienteId: d.clienteId,
    guardarIntento: guardarIntento(d),
    tomarIntento: tomarIntento(d),
    guardarCanje: guardarCanje(d),
    confirmar: confirmar(d),
    ultima: ultima(d),
    estadoDe: (id) => d.enTransaccion(async (tx) => (await propia(tx, id))?.estado ?? null),
    cerrarCanje: (id, c) =>
      conBloqueo(d, async (tx) => {
        const f = await propia(tx, id);
        if (!f || !f.mia || f.estado !== "canjeando") return;
        // Un motivo que no es de la web lo rechaza el disparador.
        await cambiarFila(tx, f, { estado: "cerrada", motivo: c.motivo, revisar_en_x: c.revisarEnX || f.revisarEnX });
      }),
    pedirRetiro: (id, motivo) =>
      conBloqueo(d, async (tx) => {
        const f = await propia(tx, id);
        if (!f || !motivoPermitido("web", f.estado, "por_retirar", motivo)) return false;
        return cambiarFila(tx, f, { estado: "por_retirar", motivo, retiro_pedido_en: d.ahora() });
      }),
  };
}
