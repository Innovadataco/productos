/**
 * Base de mentira para probar la lógica de `src/gasto` sin PostgreSQL: entiende solo las sentencias que ese código
 * escribe. No comprueba SQL, permisos, políticas ni disparadores: eso es de tests/integracion.
 */
import type { EnTransaccion } from "@/gasto/transaccion";

export interface CicloFalso {
  readonly cliente: string;
  readonly inicio: Date;
  readonly fin: Date;
  total_micro: bigint;
  previo_micro: bigint | null;
  tope_propio_micro: bigint;
}

export interface ReservaFalsa {
  readonly id: string;
  readonly cliente: string;
  readonly ciclo_inicio: Date;
  readonly dia: string;
  readonly peor_micro: bigint;
  readonly propio: boolean;
  estado: string;
  costo_micro: bigint | null;
}

type Fila = Record<string, unknown>;
type Sentencia = (cliente: string, v: readonly unknown[]) => Fila[] | number;

const fecha = (texto: unknown) => new Date(texto as string);
const mismoInstante = (a: Date, b: unknown) => a.getTime() === fecha(b).getTime();

export function crearBaseFalsa() {
  let ciclos: CicloFalso[] = [];
  let reservas: ReservaFalsa[] = [];
  const estados = new Map<string, Fila>();
  const parametros = new Map<string, unknown>();
  const sentencias: string[] = [];
  let turno: Promise<void> = Promise.resolve();

  const propios = (cliente: string) =>
    ciclos.filter((c) => c.cliente === cliente).sort((a, b) => b.inicio.getTime() - a.inicio.getTime());
  const registradoAntes = (cliente: string, inicio: Date) =>
    propios(cliente).some((c) => c.inicio < inicio && c.previo_micro !== null);

  const acciones: readonly (readonly [RegExp, Sentencia])[] = [
    [/^SELECT inicio, fin, total_micro, previo_micro, tope_propio_micro FROM gasto_ciclo/, (c) => propios(c).slice(0, 1).map((f) => ({ ...f }))],
    [/^SELECT EXISTS/, (c, [inicio]) => [{ registrado: registradoAntes(c, fecha(inicio)) }]],
    [
      /^INSERT INTO gasto_ciclo/,
      (cliente, [inicio, fin, topePropio]) => {
        // Lo que en la base hace el disparador `gasto_ciclo_previo`.
        const previo = registradoAntes(cliente, fecha(inicio)) ? 0n : null;
        const tope = BigInt(topePropio as number);
        const comun = { cliente, inicio: fecha(inicio), fin: fecha(fin), total_micro: 0n };
        const nuevo = { ...comun, previo_micro: previo, tope_propio_micro: tope };
        ciclos.push(nuevo);
        return [{ ...nuevo }];
      },
    ],
    [
      /^SELECT coalesce\(sum\(peor_micro\)/,
      (cliente, [dia]) => {
        const dudosas = reservas.filter(
          (r) => r.cliente === cliente && r.dia === dia && (r.estado === "abierta" || r.estado === "dudosa"),
        );
        return [{ total: dudosas.reduce((suma, r) => suma + r.peor_micro, 0n) }];
      },
    ],
    [
      /^INSERT INTO gasto_reserva/,
      (cliente, [inicio, dia, , peor, propio]) => {
        const id = `00000000-0000-4000-8000-${String(reservas.length + 1).padStart(12, "0")}`;
        const base = { id, cliente, ciclo_inicio: fecha(inicio), dia: dia as string, peor_micro: BigInt(peor as number) };
        reservas.push({ ...base, propio: propio as boolean, estado: "abierta", costo_micro: null });
        return [{ id }];
      },
    ],
    [
      /^UPDATE gasto_reserva/,
      (cliente, [estado, costo, , id]) => {
        const r = reservas.find((x) => x.id === id && x.cliente === cliente && x.estado === "abierta");
        if (!r) return [];
        r.estado = estado as string;
        r.costo_micro = costo === null ? null : BigInt(costo as number);
        return [{ ciclo_inicio: r.ciclo_inicio, peor_micro: r.peor_micro }];
      },
    ],
    [
      /^UPDATE gasto_ciclo SET total_micro/,
      (cliente, [delta, inicio]) => {
        const filas = propios(cliente).filter((c) => mismoInstante(c.inicio, inicio));
        for (const c of filas) c.total_micro += BigInt(delta as number);
        return filas.length;
      },
    ],
    [
      /^UPDATE gasto_ciclo SET tope_propio_micro/,
      (cliente, [tope, inicio]) => {
        const filas = propios(cliente).filter((c) => mismoInstante(c.inicio, inicio));
        for (const c of filas) c.tope_propio_micro = BigInt(tope as number);
        return filas.length;
      },
    ],
    [
      /^SELECT coalesce\(sum\(CASE/,
      (cliente, [inicio]) => {
        const deLoPropio = reservas.filter((r) => r.cliente === cliente && r.propio && mismoInstante(r.ciclo_inicio, inicio));
        const cuenta = (r: ReservaFalsa) => {
          if (r.estado === "confirmada") return r.costo_micro ?? 0n;
          return r.estado === "liberada" ? 0n : r.peor_micro;
        };
        return [{ total: deLoPropio.reduce((suma, r) => suma + cuenta(r), 0n) }];
      },
    ],
    [/^SELECT fallas/, (c) => (estados.has(c) ? [{ ...estados.get(c)! }] : [])],
    [
      /^INSERT INTO x_estado/,
      (c, [fallas, hasta, motivo, dia, sondeos, proximo]) => {
        const instante = (v: unknown) => (v === null ? null : fecha(v));
        estados.set(c, { fallas, hasta: instante(hasta), motivo, freno_dia: dia, freno_sondeos: sondeos, freno_proximo: instante(proximo) });
        return 1;
      },
    ],
  ];

  function ejecutar(cliente: string, partes: TemplateStringsArray, valores: readonly unknown[]) {
    const sql = partes.join("?").replace(/\s+/g, " ").trim();
    sentencias.push(sql);
    const accion = acciones.find(([forma]) => forma.test(sql));
    if (!accion) throw new Error(`la base falsa no entiende: ${sql}`);
    return accion[1](cliente, valores);
  }

  /** Cada transacción espera el candado de la anterior; si lanza, se deshace lo escrito con él. */
  const para = (cliente: string): EnTransaccion => async (fn) => {
    let soltar: (() => void) | null = null;
    let antes: { ciclos: CicloFalso[]; reservas: ReservaFalsa[] } | null = null;
    const bloquear = async () => {
      const previo = turno;
      turno = new Promise((seguir) => (soltar = seguir));
      await previo;
      antes = { ciclos: ciclos.map((c) => ({ ...c })), reservas: reservas.map((r) => ({ ...r })) };
    };
    const tx = {
      $executeRaw: async (partes: TemplateStringsArray, ...v: unknown[]) => {
        if (!partes.join("?").includes("pg_advisory_xact_lock")) return ejecutar(cliente, partes, v);
        sentencias.push("BLOQUEO");
        await bloquear();
        return 1;
      },
      $queryRaw: async (partes: TemplateStringsArray, ...v: unknown[]) => ejecutar(cliente, partes, v),
      parametro: {
        findFirst: async ({ where }: { where: { clave: string } }) =>
          parametros.has(where.clave) ? { valor: parametros.get(where.clave), version: 1 } : null,
      },
    };
    try {
      return await fn(tx as never);
    } catch (error) {
      if (antes) ({ ciclos, reservas } = antes);
      throw error;
    } finally {
      (soltar as (() => void) | null)?.();
    }
  };

  return {
    para,
    sentencias,
    parametros,
    estados,
    ciclos: () => ciclos,
    reservas: () => reservas,
    /** Lo que en la base hará quien tenga permiso de escribir `previo_micro`, sobre el último ciclo. */
    registrarPrevio(cliente: string, microUsd: number) {
      const ciclo = propios(cliente)[0]!;
      ciclo.total_micro += BigInt(microUsd) - (ciclo.previo_micro ?? 0n);
      ciclo.previo_micro = BigInt(microUsd);
    },
  };
}
