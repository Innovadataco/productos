/**
 * Control de fechas del lockfile (orden del Líder): toda versión NUEVA de package-lock.json (cualquier paquete,
 * directo o transitivo) debe llevar publicada al menos 14 días. «Nueva» = el par ruta + versión no estaba en el
 * lockfile de la base. Este módulo no toca la red ni el disco: la parte pura (`evaluarFechas`) y el flujo de la CLI
 * (`correrControlFechas`, con todo inyectado) se prueban en tests/unit/scripts. La red y git viven en
 * scripts/verificar-fechas-lockfile.ts.
 * Salida: 0 todo cumple · 1 hay versiones recientes o sin fecha · 2 uso o lockfile ilegible.
 */

export const MINIMO_DIAS_POR_OMISION = 14;
export const REFERENCIA_POR_OMISION = "origin/main";
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const PREFIJO = "node_modules/";

export type Lockfile = { packages?: Record<string, { name?: string; version?: string; link?: boolean }> };

export type Infractor = { paquete: string; version: string; fecha: string; dias: number };
export type SinFecha = { paquete: string; version: string };
export type Resultado = {
  revisadas: number;
  infractores: Infractor[];
  sinFecha: SinFecha[];
};

type Candidata = { ruta: string; paquete: string; version: string };

/** Nombre real de la ruta: lo que sigue al último `node_modules/` (incluye el ámbito @x/y). */
function nombreDeRuta(ruta: string): string | null {
  const i = ruta.lastIndexOf(PREFIJO);
  if (i === -1) return null;
  const nombre = ruta.slice(i + PREFIJO.length);
  return nombre.length > 0 ? nombre : null;
}

function candidatas(lock: Lockfile): Candidata[] {
  const salida: Candidata[] = [];
  for (const [ruta, entrada] of Object.entries(lock.packages ?? {})) {
    const paquete = nombreDeRuta(ruta);
    if (paquete === null || entrada.link === true || typeof entrada.version !== "string") continue;
    salida.push({ ruta, paquete, version: entrada.version });
  }
  return salida;
}

/** Versiones nuevas: el par ruta + versión no estaba en la base. Sin repetir paquete@versión. */
export function versionesNuevas(base: Lockfile, nuevo: Lockfile): Array<{ paquete: string; version: string }> {
  const enBase = new Set(candidatas(base).map((c) => `${c.ruta}\u0000${c.version}`));
  const vistas = new Map<string, { paquete: string; version: string }>();
  for (const c of candidatas(nuevo)) {
    if (enBase.has(`${c.ruta}\u0000${c.version}`)) continue;
    vistas.set(`${c.paquete}@${c.version}`, { paquete: c.paquete, version: c.version });
  }
  return [...vistas.values()];
}

export function evaluarFechas(entrada: {
  base: Lockfile;
  nuevo: Lockfile;
  /** paquete@versión → fecha de publicación (ISO). */
  fechas: Record<string, string>;
  hoy: Date;
  minimoDias?: number;
}): Resultado {
  const minimo = entrada.minimoDias ?? MINIMO_DIAS_POR_OMISION;
  const nuevas = versionesNuevas(entrada.base, entrada.nuevo);
  const infractores: Infractor[] = [];
  const sinFecha: SinFecha[] = [];
  for (const { paquete, version } of nuevas) {
    const texto = entrada.fechas[`${paquete}@${version}`];
    const publicada = texto === undefined ? Number.NaN : Date.parse(texto);
    if (Number.isNaN(publicada)) {
      sinFecha.push({ paquete, version });
      continue;
    }
    const edad = entrada.hoy.getTime() - publicada;
    if (edad < minimo * MS_POR_DIA) {
      infractores.push({ paquete, version, fecha: texto as string, dias: Math.floor(edad / MS_POR_DIA) });
    }
  }
  return { revisadas: nuevas.length, infractores, sinFecha };
}

export type EntradaCli = {
  argv: string[];
  leerBase: (ref: string) => Promise<string>;
  leerNuevo: () => Promise<string>;
  /** Mapa versión → fecha de un paquete (campo `time` del registro). Lanza si no se pudo obtener. */
  obtenerTiempos: (paquete: string) => Promise<Record<string, string>>;
  hoy: Date;
  salida: (linea: string) => void;
  error: (linea: string) => void;
  /** Peticiones en paralelo al registro. */
  paralelo?: number;
};

const PARALELO_POR_OMISION = 6;

function leerArgumentos(argv: string[]): { ref: string; minimoDias: number } | null {
  let ref = REFERENCIA_POR_OMISION;
  let minimoDias = MINIMO_DIAS_POR_OMISION;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a === "--dias") {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 0) return null;
      minimoDias = n;
    } else if (a.startsWith("-")) {
      return null;
    } else {
      ref = a;
    }
  }
  return { ref, minimoDias };
}

function interpretar(texto: string): Lockfile {
  const valor: unknown = JSON.parse(texto);
  if (typeof valor !== "object" || valor === null) throw new Error("no es un objeto");
  return valor as Lockfile;
}

/** Corre una lista de tareas con a lo sumo `tope` en vuelo. */
async function enParalelo<T>(items: T[], tope: number, tarea: (item: T) => Promise<void>): Promise<void> {
  let siguiente = 0;
  const trabajadores = Array.from({ length: Math.max(1, Math.min(tope, items.length)) }, async () => {
    while (siguiente < items.length) {
      await tarea(items[siguiente++] as T);
    }
  });
  await Promise.all(trabajadores);
}

export async function correrControlFechas(e: EntradaCli): Promise<number> {
  const args = leerArgumentos(e.argv);
  if (args === null) {
    e.error("Uso: verificar-fechas-lockfile [<ref-base>] [--dias N]   (por omisión origin/main y 14 días)");
    return 2;
  }

  let base: Lockfile;
  let nuevo: Lockfile;
  try {
    base = interpretar(await e.leerBase(args.ref));
  } catch (err) {
    e.error(`No se pudo leer el lockfile de la base (${args.ref}): ${err instanceof Error ? err.message : "error"}`);
    return 2;
  }
  try {
    nuevo = interpretar(await e.leerNuevo());
  } catch (err) {
    e.error(`No se pudo leer el package-lock.json actual: ${err instanceof Error ? err.message : "error"}`);
    return 2;
  }

  const nuevas = versionesNuevas(base, nuevo);
  const nombres = [...new Set(nuevas.map((n) => n.paquete))].sort();
  const tiempos = new Map<string, Record<string, string>>();
  await enParalelo(nombres, e.paralelo ?? PARALELO_POR_OMISION, async (nombre) => {
    try {
      tiempos.set(nombre, await e.obtenerTiempos(nombre));
    } catch {
      // Queda sin fecha: el control falla de forma cerrada.
    }
  });

  const fechas: Record<string, string> = {};
  for (const { paquete, version } of nuevas) {
    const f = tiempos.get(paquete)?.[version];
    if (typeof f === "string") fechas[`${paquete}@${version}`] = f;
  }

  const r = evaluarFechas({ base, nuevo, fechas, hoy: e.hoy, minimoDias: args.minimoDias });
  e.salida(`Base: ${args.ref} · mínimo ${args.minimoDias} días · hoy ${e.hoy.toISOString()}`);
  for (const i of [...r.infractores].sort((a, b) => a.dias - b.dias)) {
    e.salida(`  RECIENTE  ${i.paquete}@${i.version}  ${i.fecha}  ${i.dias} días`);
  }
  for (const s of r.sinFecha) {
    e.salida(`  SIN FECHA ${s.paquete}@${s.version}  (no se pudo obtener la fecha de publicación)`);
  }
  const fallas = r.infractores.length + r.sinFecha.length;
  e.salida(
    `${r.revisadas} versiones nuevas revisadas · ${r.infractores.length} con menos de ${args.minimoDias} días · ${r.sinFecha.length} sin fecha · ${fallas === 0 ? "CUMPLE" : "NO CUMPLE"}`,
  );
  return fallas === 0 ? 0 : 1;
}
