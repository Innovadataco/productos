/** Almacén de lectura en memoria, con las reglas que la base tendrá que cumplir (`contratoDelAlmacen`). */
import {
  ErrorTurnoPerdido,
  type Almacen,
  type Borradas,
  type CifraSeguidores,
  type ClaveDePublicacion,
  type EstadoRelectura,
  type FilaCifrada,
  type LotePagina,
  type LoteRelectura,
} from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import type { RepositorioEstado } from "@/gasto/ciclo";
import type { EstadoCiclo } from "@/gasto/freno";
import type { EstadoFuente, Fuente, RegistroTerceros } from "@/lectura/tipos";
import type { AlmacenDePrueba } from "./contrato-almacen";

interface Datos {
  readonly filas: readonly FilaCifrada[];
  readonly terceros: readonly RegistroTerceros[];
  readonly cifras: LotePagina["cifras"];
  /** Huella en hexadecimal y hasta cuándo vale. */
  readonly huellas: ReadonlyMap<string, Date>;
  readonly estados: ReadonlyMap<Fuente, EstadoFuente>;
  readonly relectura: EstadoRelectura;
  /** Cuándo se insertó cada fila, por id de X. */
  readonly leidas: ReadonlyMap<string, Date>;
  readonly seguidores: readonly CifraSeguidores[];
}

const VACIO: Datos = {
  filas: [],
  terceros: [],
  cifras: [],
  huellas: new Map(),
  estados: new Map(),
  relectura: { horaHasta: null, horaNoAntesDe: null, dia: null, seguidoresDia: null },
  seguidores: [],
  leidas: new Map(),
};

const vigente = (d: Datos, huella: Buffer, ahora: Date) => (d.huellas.get(huella.toString("hex")) ?? ahora) > ahora;

const soloGuardadas = (d: Datos, cifras: LotePagina["cifras"]) => {
  const guardadas = new Set(d.filas.map((f) => f.xId));
  return cifras.filter((c) => guardadas.has(c.xId));
};

function borrar(d: Datos, ahora: Date, maximo: number): { readonly datos: Datos; readonly borradas: Borradas } {
  const vence = (fecha: Date | null) => fecha !== null && fecha <= ahora;
  const menciones = new Set(
    d.filas.filter((f) => f.origen === "mencion" && vence(f.venceEn)).slice(0, maximo).map((f) => f.xId),
  );
  const terceros = new Set(d.terceros.filter((t) => vence(t.venceEn)).slice(0, maximo));
  const huellas = new Set([...d.huellas].filter(([, hasta]) => vence(hasta)).slice(0, maximo).map(([h]) => h));
  const datos = {
    ...d,
    filas: d.filas.filter((f) => !menciones.has(f.xId)),
    cifras: d.cifras.filter((c) => !menciones.has(c.xId)),
    terceros: d.terceros.filter((t) => !terceros.has(t)),
    huellas: new Map([...d.huellas].filter(([h]) => !huellas.has(h))),
    leidas: new Map([...d.leidas].filter(([xId]) => !menciones.has(xId))),
  };
  return { datos, borradas: { menciones: menciones.size, terceros: terceros.size, huellas: huellas.size } };
}

function anotar(d: Datos, { cifras = [], seguidores, ...cambios }: LoteRelectura): Datos {
  // Como el CHECK de la tabla. Va antes de tocar nada: todo o nada.
  if (cifras.some((c) => Object.values(c.cifras).some((n) => n < 0))) throw new Error("cifra negativa");
  const repetida = seguidores === undefined || d.seguidores.some((s) => s.dia === seguidores.dia);
  return {
    ...d,
    cifras: [...d.cifras, ...soloGuardadas(d, cifras)],
    relectura: structuredClone({ ...d.relectura, ...cambios }),
    seguidores: repetida ? d.seguidores : [...d.seguidores, seguidores],
  };
}

function aplicar(antes: Datos, lote: LotePagina, ahora: Date): Datos {
  let d = antes;
  const idsDeFila = new Set(d.filas.map((f) => f.id));
  for (const n of lote.nuevas) {
    if (d.filas.some((f) => f.xId === n.fila.xId) || vigente(d, n.huella, ahora)) continue;
    if (idsDeFila.has(n.fila.id)) throw new Error("uuid de fila repetido");
    idsDeFila.add(n.fila.id);
    d = {
      ...d,
      filas: [...d.filas, n.fila],
      terceros: n.terceros ? [...d.terceros, n.terceros] : d.terceros,
      huellas: n.huellaVenceEn ? new Map(d.huellas).set(n.huella.toString("hex"), n.huellaVenceEn) : d.huellas,
      leidas: new Map(d.leidas).set(n.fila.xId, ahora),
    };
  }
  return {
    ...d,
    cifras: [...d.cifras, ...soloGuardadas(d, lote.cifras)],
    estados: new Map(d.estados).set(lote.estado.fuente, structuredClone(lote.estado)),
  };
}

interface Opciones {
  readonly ahora: () => Date;
  readonly turnoMs: number;
  /** Dónde queda la pausa; el montaje pasa la suya para mirarla. */
  readonly ciclo?: RepositorioEstado;
}

function pausaEnMemoria(): RepositorioEstado {
  let estado: EstadoCiclo = { pausa: { fallas: 0, hasta: null, motivo: null }, freno: null };
  return { leer: async () => estado, guardar: async (e) => void (estado = structuredClone(e)) };
}

export function crearAlmacenMemoria({ ahora, turnoMs, ciclo = pausaEnMemoria() }: Opciones) {
  let datos = VACIO;
  let turno: { readonly id: string; readonly hasta: number } | null = null;
  const darTurno = (id: string) => void (turno = { id, hasta: ahora().getTime() + turnoMs });

  const almacen: Almacen = {
    async tomarTurno(id) {
      if (turno !== null && turno.hasta > ahora().getTime()) return false;
      darTurno(id);
      return true;
    },
    async soltarTurno(id) {
      if (turno?.id === id) turno = null;
    },
    estadoDeCiclo: (id) => ({
      leer: () => ciclo.leer(),
      async guardar(estado) {
        if (turno?.id !== id) throw new ErrorTurnoPerdido();
        darTurno(id);
        await ciclo.guardar(estado);
      },
    }),
    leerEstado: async (fuente) => structuredClone(datos.estados.get(fuente) ?? estadoInicial(fuente)),
    async consultar(claves) {
      const ids = (cumple: (c: ClaveDePublicacion) => boolean) => new Set(claves.filter(cumple).map((c) => c.xId));
      return {
        presentes: ids((c) => datos.filas.some((f) => f.xId === c.xId)),
        conHuella: ids((c) => vigente(datos, c.huella, ahora())),
      };
    },
    async guardarPagina(id, lote) {
      if (turno?.id !== id) throw new ErrorTurnoPerdido();
      datos = aplicar(datos, lote, ahora());
      darTurno(id);
    },
    async borrarVencido(maximo) {
      const resultado = borrar(datos, ahora(), maximo);
      datos = resultado.datos;
      return resultado.borradas;
    },
    leerRelectura: async () => structuredClone(datos.relectura),
    propiasDesde: async (desde) =>
      structuredClone(
        datos.filas
          .filter((f) => f.origen === "propia" && f.creadaEn >= desde)
          .map((f) => ({ creadaEn: f.creadaEn, leidaEn: datos.leidas.get(f.xId)! })),
      ),
    async guardarRelectura(id, lote) {
      if (turno?.id !== id) throw new ErrorTurnoPerdido();
      datos = anotar(datos, lote);
      darTurno(id);
    },
  };

  const prueba: AlmacenDePrueba = {
    async borrarLoLeido() {
      // Quien tenía el turno lo pierde; al terminar queda libre.
      turno = null;
      datos = { ...VACIO, huellas: datos.huellas };
    },
    almacen,
    // En memoria no hay conexiones: es el mismo objeto.
    otraConexion: () => almacen,
    volcar: async () => {
      const { filas, terceros, cifras, seguidores, huellas } = datos;
      return structuredClone({ filas, terceros, cifras, seguidores, huellas: [...huellas.values()] });
    },
    async olvidar({ xId, huella }, venceEn) {
      datos = {
        ...datos,
        filas: datos.filas.filter((f) => f.xId !== xId),
        terceros: datos.terceros.filter((t) => t.xId !== xId),
        cifras: datos.cifras.filter((c) => c.xId !== xId),
        huellas: new Map(datos.huellas).set(huella.toString("hex"), venceEn),
      };
    },
  };

  return {
    ...prueba,
    reponerEstado: async (e: EstadoFuente) => void (datos = { ...datos, estados: new Map(datos.estados).set(e.fuente, e) }),
  };
}
