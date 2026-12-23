// La transacción del camino único de dividendo_decretado (fase C, C4a: guardarDecretos) contra una base de mentira que
// anota cada llamada: desde C5b (el motor de proyecciones ya cruza por ventana) aplica en CUALQUIER base, sin consultar
// su nombre (la guarda CRUCE_PENDIENTE de C4a se retiró), el retiro va antes de la inserción y, si no cuenta 1, la
// inserción no ocurre (CONFLICTO_CONCURRENTE); un P2002 al insertar el decreto (otro escritor se adelantó con esa
// vigente o esa versión) también es CONFLICTO_CONCURRENTE, pero uno en la fila cruda es un defecto propio y sube; la
// transacción fija su lock_timeout; sin cambios no se crea la carga; otro error sube tal cual. La integración (tests/integracion/decretos-importar.test.ts) lo repite
// contra PostgreSQL. Datos inventados.
import { randomBytes } from "node:crypto";
import { Prisma, type PrismaClient } from "@prisma/client";
import { describe, expect, it } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import { guardarDecretos, type DecretoResuelto, type EntradaGuardar } from "@/datos-oficiales/decretos/guardar";
import type { DecretoLeido } from "@/datos-oficiales/decretos/filas";
import { DOMINIO } from "./dominio-emisor.casos";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
const DECRETO: DecretoLeido = {
  linea: 2, especie: "FICTA", tipo: "ORDINARIO", fechaAnuncio: dia("2021-03-17"), cuota: 1, valorPorAccion: "1873.204517", moneda: "COP",
  fechaEx: dia("2021-04-14"), fechaPago: dia("2021-04-21"), referencia: "sfc:FICT-4613", anulada: false, nota: null,
};
const RESUELTO: DecretoResuelto = { instrumentoId: "ins-a", fila: { decreto: DECRETO, crudo: { especie: "FICTA" } } };
/** El recálculo es obligatorio y se inyecta: aquí, un doble que no hace nada (su contrato lo prueba guardar-recalcular.test.ts). */
const SIN_RECALCULO = async (): Promise<void> => undefined;
const entrada = (resueltos: readonly DecretoResuelto[] = [RESUELTO]): EntradaGuardar => ({ usuarioId: "u-1", sha256: "e".repeat(64), resueltos, llavero: LLAVERO, recalcular: SIN_RECALCULO });

interface Opciones {
  readonly base?: string;
  readonly guardadas?: readonly Record<string, unknown>[];
  readonly retirados?: number;
  readonly fallaCrear?: unknown;
  readonly fallaFilaFuente?: unknown;
  readonly fallaVista?: unknown;
  /** Lo que lanza «SET CONSTRAINTS ALL IMMEDIATE»: el rechazo de un constraint trigger diferido (23514). */
  readonly fallaDiferida?: unknown;
  /** El dominio del emisor guardado de la especie `ins-a` (D-042); por omisión, ninguno. */
  readonly dominio?: string | null;
}

/** Una base de mentira: `$transaction` corre el cuerpo con un cliente que anota lo que se le pide, en orden. */
function baseFalsa(o: Opciones = {}) {
  const llamadas: string[] = [];
  const creados: Record<string, unknown>[] = [];
  const pedidosDeDominios: unknown[] = [];
  const anotar = (nombre: string, valor: unknown = undefined) => async (..._args: unknown[]) => {
    llamadas.push(nombre);
    return valor;
  };
  const tx = {
    // Una base que NO es de pruebas: si alguien volviera a preguntar su nombre, la llamada queda anotada.
    $queryRaw: anotar("nombreDeLaBase", [{ nombre: o.base ?? "inversiones" }]),
    $executeRaw: async (partes: TemplateStringsArray) => {
      const sql = partes.join("?");
      if (sql.includes("SET CONSTRAINTS")) {
        llamadas.push("constraintsInmediatos");
        if (o.fallaDiferida) throw o.fallaDiferida;
        return 0;
      }
      llamadas.push(sql.includes("lock_timeout") ? "lockTimeout" : "candado");
      return 0;
    },
    dividendoDecretado: {
      findMany: anotar("leerVersiones", o.guardadas ?? []),
      updateMany: anotar("retirar", { count: o.retirados ?? 1 }),
      create: async (args: { data: Record<string, unknown> }) => {
        creados.push(args.data);
        llamadas.push("crearDecreto");
        if (o.fallaCrear) throw o.fallaCrear;
        return { id: "dec-nuevo" };
      },
    },
    // D-042: los dominios de las especies de las filas, en la MISMA transacción, después de las versiones y antes de planificar.
    instrumento: {
      findMany: async (args: unknown) => {
        llamadas.push("leerDominios");
        pedidosDeDominios.push(args);
        return [{ id: "ins-a", dominioEmisor: o.dominio ?? null }];
      },
    },
    cargaArchivo: { create: anotar("crearCarga", { id: "carga-1" }) },
    filaFuente: {
      create: async () => {
        llamadas.push("crearFilaFuente");
        if (o.fallaFilaFuente) throw o.fallaFilaFuente;
        return { id: "fila-nueva" };
      },
    },
    filaDeCarga: {
      create: async () => {
        llamadas.push("verFila");
        if (o.fallaVista) throw o.fallaVista;
        return {};
      },
    },
  };
  const db = { $transaction: async (cuerpo: (t: typeof tx) => Promise<unknown>) => cuerpo(tx) } as unknown as PrismaClient;
  return { db, llamadas, creados, pedidosDeDominios };
}

const vigente = (cambios: Record<string, unknown> = {}) => ({
  id: "dec-1", instrumentoId: "ins-a", tipo: "ORDINARIO", fechaAnuncio: DECRETO.fechaAnuncio, cuota: 1, version: 1, reemplazadoEn: null,
  valorPorAccion: new Prisma.Decimal("4.6137"), fechaEx: DECRETO.fechaEx, fechaPago: DECRETO.fechaPago, referenciaOficial: DECRETO.referencia,
  moneda: "COP", nota: null, anulada: false, filaFuenteId: "fila-1", ...cambios,
});

describe("decretos · guardarDecretos (la transacción)", () => {
  it("--aplicar funciona fuera de una base de pruebas (C5b retiró la guarda): aplica y nunca consulta el nombre de la base", async () => {
    for (const base of ["inversiones", "inversiones_test_x", "otra", "inversiones_test"]) {
      const { db, llamadas } = baseFalsa({ base });
      expect(await guardarDecretos(db, entrada()), base).toMatchObject({ estado: "APLICADO", conteos: { nuevos: 1 } });
      expect(llamadas, base).not.toContain("nombreDeLaBase");
      expect(llamadas[0], base).toBe("candado");
    }
  });

  it("un decreto nuevo: candado (sin lock_timeout: otra carga puede tardar más), lock_timeout, relee, crea la carga, la fila cruda (y su visto) y la v1", async () => {
    const { db, llamadas } = baseFalsa();
    const r = await guardarDecretos(db, entrada());
    expect(r).toEqual({ estado: "APLICADO", cargaId: "carga-1", conteos: { filas: 1, nuevos: 1, versiones: 0, anulaciones: 0, sinCambios: 0 } });
    expect(llamadas).toEqual(["candado", "lockTimeout", "leerVersiones", "leerDominios", "crearCarga", "crearFilaFuente", "verFila", "crearDecreto", "constraintsInmediatos"]);
  });

  it("la moneda del decreto leído es la que se guarda: USD se guarda USD (nunca COP por omisión) y COP, COP", async () => {
    for (const moneda of ["USD", "COP"] as const) {
      const { db, creados } = baseFalsa();
      const usd: DecretoResuelto = { ...RESUELTO, fila: { ...RESUELTO.fila, decreto: { ...DECRETO, moneda, valorPorAccion: "0.2" } } };
      await guardarDecretos(db, entrada([usd]));
      expect(creados, moneda).toHaveLength(1);
      expect(creados[0], moneda).toMatchObject({ moneda });
      expect(String(creados[0]!["valorPorAccion"]), moneda).toBe("0.2");
    }
  });

  it("un decreto guardado en COP que se vuelve a registrar igual en USD es una versión nueva (retira la vigente)", async () => {
    const { db, llamadas, creados } = baseFalsa({ guardadas: [vigente({ valorPorAccion: new Prisma.Decimal("1873.204517") })] });
    const usd: DecretoResuelto = { ...RESUELTO, fila: { ...RESUELTO.fila, decreto: { ...DECRETO, moneda: "USD" } } };
    expect(await guardarDecretos(db, entrada([usd]))).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1, sinCambios: 0 } });
    expect(llamadas).toContain("retirar");
    expect(creados[0]).toMatchObject({ moneda: "USD", version: 2 });
  });

  it("un cambio: primero el retiro de la vigente y después la versión siguiente", async () => {
    const { db, llamadas } = baseFalsa({ guardadas: [vigente()] });
    expect(await guardarDecretos(db, entrada())).toMatchObject({ estado: "APLICADO", conteos: { versiones: 1 } });
    expect(llamadas.slice(4)).toEqual(["crearCarga", "retirar", "crearFilaFuente", "verFila", "crearDecreto", "constraintsInmediatos"]);
  });

  it("si el retiro no cuenta 1 (otro lo retiró): CONFLICTO_CONCURRENTE con su línea, y la versión siguiente no se inserta", async () => {
    const { db, llamadas } = baseFalsa({ guardadas: [vigente()], retirados: 0 });
    expect(await guardarDecretos(db, entrada())).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "CONFLICTO_CONCURRENTE" }] });
    expect(llamadas).not.toContain("crearDecreto");
    expect(llamadas).not.toContain("crearFilaFuente");
  });

  it("un P2002 al insertar el decreto (otro escritor se adelantó) es CONFLICTO_CONCURRENTE con su línea; otro error sube tal cual", async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "x" });
    expect(await guardarDecretos(baseFalsa({ fallaCrear: p2002 }).db, entrada())).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "CONFLICTO_CONCURRENTE" }] });
    const otro = new Prisma.PrismaClientKnownRequestError("otro", { code: "P2034", clientVersion: "x" });
    await expect(guardarDecretos(baseFalsa({ fallaCrear: otro }).db, entrada())).rejects.toBe(otro);
  });

  it("un P2002 en la fila cruda (la clave de esa versión ya está ocupada por otra fila) es CLAVE_OCUPADA con su línea: un rechazo claro, no un 500, y no se disfraza de concurrencia", async () => {
    const p2002 = new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "x", meta: { target: ["tipoFuente", "claveNatural", "ocurrencia"] } });
    const { db, llamadas } = baseFalsa({ fallaFilaFuente: p2002 });
    expect(await guardarDecretos(db, entrada())).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "CLAVE_OCUPADA" }] });
    expect(llamadas).not.toContain("crearDecreto");
  });

  it("otro error al guardar la fila cruda sí sube tal cual", async () => {
    const otro = new Error("la base se cayó");
    await expect(guardarDecretos(baseFalsa({ fallaFilaFuente: otro }).db, entrada())).rejects.toBe(otro);
  });

  it("sin cambios: no se crea la carga ni nada más", async () => {
    const { db, llamadas } = baseFalsa({ guardadas: [vigente({ valorPorAccion: new Prisma.Decimal("1873.204517") })] });
    expect(await guardarDecretos(db, entrada())).toEqual({ estado: "SIN_CAMBIOS", conteos: { filas: 1, nuevos: 0, versiones: 0, anulaciones: 0, sinCambios: 1 } });
    expect(llamadas).toEqual(["candado", "lockTimeout", "leerVersiones", "leerDominios"]);
  });

  it("la cadena rota que aparece al releer dentro de la transacción rechaza sin escribir", async () => {
    const { db, llamadas } = baseFalsa({ guardadas: [vigente({ version: 2 })] });
    expect(await guardarDecretos(db, entrada())).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: null, codigo: "CADENA_ROTA" }] });
    expect(llamadas).toEqual(["candado", "lockTimeout", "leerVersiones", "leerDominios"]);
  });

  it("un P2002 de fila_de_carga (la vista), o de una fila_fuente sin su llave natural, NO es CLAVE_OCUPADA: sube tal cual", async () => {
    for (const target of [["cargaId", "filaNo"], "fila_de_carga_pkey", undefined]) {
      const p2002 = new Prisma.PrismaClientKnownRequestError("único", { code: "P2002", clientVersion: "x", ...(target === undefined ? {} : { meta: { target } }) });
      await expect(guardarDecretos(baseFalsa({ fallaVista: p2002 }).db, entrada()), JSON.stringify(target)).rejects.toBe(p2002);
    }
  });

  it("con cambios, al final fuerza los constraints diferidos (SET CONSTRAINTS ALL IMMEDIATE): el rechazo de uno llega como error, no como APLICADO", async () => {
    const rechazo = Object.assign(new Error("dividendo_decretado: no se retira una versión sin crear la siguiente"), { code: "23514" });
    await expect(guardarDecretos(baseFalsa({ fallaDiferida: rechazo }).db, entrada())).rejects.toBe(rechazo);
  });
});

// INV-SPEC-17 / D-042 · el dominio del emisor entra a la transacción del camino único.
describe("decretos · guardarDecretos con el dominio del emisor de la especie (D-042)", () => {
  const conReferencia = (referencia: string): DecretoResuelto => ({ ...RESUELTO, fila: { ...RESUELTO.fila, decreto: { ...DECRETO, referencia } } });

  it("lee los dominios de las especies de las filas (solo sus ids, solo id y dominioEmisor) dentro de la transacción, una sola vez", async () => {
    const { db, llamadas, pedidosDeDominios } = baseFalsa();
    await guardarDecretos(db, entrada([RESUELTO, { ...RESUELTO, fila: { ...RESUELTO.fila, decreto: { ...DECRETO, linea: 3, cuota: 2 } } }]));
    expect(llamadas.filter((l) => l === "leerDominios")).toHaveLength(1);
    expect(pedidosDeDominios).toEqual([{ where: { id: { in: ["ins-a"] } }, select: { id: true, dominioEmisor: true } }]);
  });

  it("una referencia del dominio de la especie se guarda tal cual (el emisor y sus subdominios)", async () => {
    for (const ref of ["https://emisor-ficticio.test/ir/aviso", "https://ir.emisor-ficticio.test/ir/aviso"]) {
      const { db, creados } = baseFalsa({ dominio: DOMINIO });
      expect(await guardarDecretos(db, entrada([conReferencia(ref)])), ref).toMatchObject({ estado: "APLICADO" });
      expect(creados[0], ref).toMatchObject({ referenciaOficial: ref });
    }
  });

  it("una referencia de otro dominio es REFERENCIA_FUERA_DEL_EMISOR con su línea y NO escribe nada (ni la carga, ni el retiro, ni el decreto)", async () => {
    for (const ref of ["https://otro-emisor-ficticio.test/x", "https://emisor-ficticio.test.otro.test/x"]) {
      const { db, llamadas } = baseFalsa({ dominio: DOMINIO, guardadas: [vigente()] });
      expect(await guardarDecretos(db, entrada([conReferencia(ref)])), ref).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
      for (const escritura of ["crearCarga", "retirar", "crearFilaFuente", "verFila", "crearDecreto", "constraintsInmediatos"]) expect(llamadas, `${ref} · ${escritura}`).not.toContain(escritura);
    }
  });

  it("una especie sin dominio guardado con el https de un emisor: EMISOR_SIN_DOMINIO, sin escribir; con la SFC, la BVC o el radicado, escribe", async () => {
    const sin = baseFalsa({ dominio: null });
    expect(await guardarDecretos(sin.db, entrada([conReferencia("https://emisor-ficticio.test/x")]))).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: "referencia", codigo: "EMISOR_SIN_DOMINIO" }] });
    expect(sin.llamadas).not.toContain("crearCarga");
    for (const ref of ["https://www.superfinanciera.gov.co/ficticio/x", "https://www.bvc.com.co/ficticio/x", "sfc:FICT-9"]) {
      expect(await guardarDecretos(baseFalsa({ dominio: null }).db, entrada([conReferencia(ref)])), ref).toMatchObject({ estado: "APLICADO" });
    }
  });

  it("el rechazo no lleva el dominio ni la referencia: solo línea, columna y código", async () => {
    const r = await guardarDecretos(baseFalsa({ dominio: DOMINIO }).db, entrada([conReferencia("https://otro-emisor-ficticio.test/x")]));
    expect(r.estado).toBe("RECHAZADO");
    expect(JSON.stringify(r)).not.toMatch(/ficticio|https|\.test/);
  });

  it("la anulación con la referencia IDÉNTICA a la de la vigente no se compara con el dominio (aunque ya no sea del dominio); con otra, sí", async () => {
    const vieja = "https://otro-emisor-ficticio.test/vieja";
    const anulacion = (referencia: string): DecretoResuelto => ({ ...RESUELTO, fila: { ...RESUELTO.fila, decreto: { ...DECRETO, referencia, anulada: true, nota: "registrado con la cuota equivocada" } } });
    const mismos = baseFalsa({ dominio: DOMINIO, guardadas: [vigente({ referenciaOficial: vieja })] });
    expect(await guardarDecretos(mismos.db, entrada([anulacion(vieja)]))).toMatchObject({ estado: "APLICADO", conteos: { anulaciones: 1 } });
    expect(mismos.llamadas).toContain("retirar");
    const distinta = baseFalsa({ dominio: DOMINIO, guardadas: [vigente({ referenciaOficial: vieja })] });
    expect(await guardarDecretos(distinta.db, entrada([anulacion(`${vieja}2`)]))).toEqual({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
    expect(distinta.llamadas).not.toContain("retirar");
  });
});
