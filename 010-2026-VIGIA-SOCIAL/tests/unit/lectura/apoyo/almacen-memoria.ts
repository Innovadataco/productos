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
import { SIN_RELECTURA } from "./sin-relectura";

interface Datos {
  readonly filas: readonly FilaCifrada[];
  readonly terceros: readonly RegistroTerceros[];
  readonly cifras: LotePagina["cifras"];
  /** Huella en hexadecimal y hasta cuándo vale. */
  readonly huellas: ReadonlyMap<string, Date>;
  readonly estados: ReadonlyMap<Fuente, EstadoFuente>;
  readonly relectura: EstadoRelectura;
  readonly seguidores: readonly CifraSeguidores[];
}

const VACIO: Datos = {
  filas: [],
  terceros: [],
  cifras: [],
  huellas: new Map(),
  estados: new Map(),
  relectura: SIN_RELECTURA,
  seguidores: [],
};

/** La pausa de lo propio, la espera de los extras y lo ya intentado hoy no son de lo leído. */
const loQueQueda = (r: EstadoRelectura): EstadoRelectura => ({
  ...SIN_RELECTURA,
  horaDia: r.horaDia,
  dia: r.dia,
  seguidoresDia: r.seguidoresDia,
  propioFallas: r.propioFallas,
  propioHasta: r.propioHasta,
  propioMotivo: r.propioMotivo,
  propioSinLeerDesde: r.propioSinLeerDesde,
  extrasNoAntesDe: r.extrasNoAntesDe,
});

const vigente = (d: Datos, huella: Buffer, ahora: Date) => (d.huellas.get(huella.toString("hex")) ?? ahora) > ahora;

/** Como los índices de la base. Los datos no se tocan: cada lista nueva se indexa una sola vez. */
function indice<T, R>(crear: (lista: readonly T[]) => R): (lista: readonly T[]) => R {
  const hechos = new WeakMap<readonly T[], R>();
  return (lista) => {
    const hecho = hechos.get(lista) ?? crear(lista);
    hechos.set(lista, hecho);
    return hecho;
  };
}

const idsDe = indice((filas: readonly FilaCifrada[]) => new Set(filas.map((f) => f.xId)));
const porId = indice((filas: readonly FilaCifrada[]) => new Map(filas.map((f) => [f.xId, f])));

const ultimasCifras = indice((cifras: LotePagina["cifras"]) => {
  const ultimas = new Map<string, Date>();
  for (const { xId, leidaEn } of cifras) if (!(ultimas.get(xId)! >= leidaEn)) ultimas.set(xId, leidaEn);
  return ultimas;
});

/** A una mención ya vencida no se le agrega nada aunque todavía no se haya borrado. Igual que en la base. */
const soloGuardadas = (d: Datos, cifras: LotePagina["cifras"], ahora: Date) =>
  cifras.filter((c) => {
    const fila = porId(d.filas).get(c.xId);
    return fila !== undefined && (fila.venceEn === null || fila.venceEn > ahora);
  });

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
  };
  return { datos, borradas: { menciones: menciones.size, terceros: terceros.size, huellas: huellas.size } };
}

function anotar(d: Datos, { cifras = [], seguidores, ...cambios }: LoteRelectura, ahora: Date): Datos {
  // Como el CHECK de la tabla. Va antes de tocar nada: todo o nada.
  if (cifras.some((c) => Object.values(c.cifras).some((n) => n < 0))) throw new Error("cifra negativa");
  const repetida = seguidores === undefined || d.seguidores.some((s) => s.dia === seguidores.dia);
  return {
    ...d,
    cifras: [...d.cifras, ...soloGuardadas(d, cifras, ahora)],
    relectura: structuredClone({ ...d.relectura, ...cambios }),
    seguidores: repetida ? d.seguidores : [...d.seguidores, seguidores],
  };
}

/** La base no admite años fuera de 1 a 9999: la página entera se cae. */
function exigirFechas(nuevas: LotePagina["nuevas"]): void {
  for (const { fila, huellaVenceEn } of nuevas) {
    for (const f of [fila.creadaEn, fila.venceEn, huellaVenceEn]) {
      const anio = f?.getUTCFullYear() ?? 2000;
      if (anio < 1 || anio > 9999) throw new Error("fecha fuera de rango");
    }
  }
}

function aplicar(antes: Datos, lote: LotePagina, ahora: Date): Datos {
  exigirFechas(lote.nuevas);
  let d = antes;
  const idsDeFila = new Set(d.filas.map((f) => f.id));
  for (const n of lote.nuevas) {
    if (idsDe(d.filas).has(n.fila.xId) || vigente(d, n.huella, ahora)) continue;
    if (idsDeFila.has(n.fila.id)) throw new Error("uuid de fila repetido");
    idsDeFila.add(n.fila.id);
    d = {
      ...d,
      filas: [...d.filas, n.fila],
      terceros: n.terceros ? [...d.terceros, n.terceros] : d.terceros,
      huellas: n.huellaVenceEn ? new Map(d.huellas).set(n.huella.toString("hex"), n.huellaVenceEn) : d.huellas,
    };
  }
  return {
    ...d,
    cifras: [...d.cifras, ...soloGuardadas(d, lote.cifras, ahora)],
    estados: new Map(d.estados).set(lote.estado.fuente, structuredClone(lote.estado)),
  };
}

interface Opciones {
  readonly ahora: () => Date;
  readonly turnoMs: number;
  readonly clienteId?: string;
  /** Dónde queda la pausa; el montaje pasa la suya para mirarla. */
  readonly ciclo?: RepositorioEstado;
}

function pausaEnMemoria(): RepositorioEstado {
  let estado: EstadoCiclo = { pausa: { fallas: 0, hasta: null, motivo: null }, freno: null };
  return { leer: async () => estado, guardar: async (e) => void (estado = structuredClone(e)) };
}

export function crearAlmacenMemoria({ ahora, turnoMs, clienteId = "inventado", ciclo = pausaEnMemoria() }: Opciones) {
  let datos = VACIO;
  let turno: { readonly id: string; readonly hasta: number } | null = null;
  const darTurno = (id: string) => void (turno = { id, hasta: ahora().getTime() + turnoMs });

  const almacen: Almacen = {
    clienteId,
    turnoMs,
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
        presentes: ids((c) => idsDe(datos.filas).has(c.xId)),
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
          .map((f) => ({ creadaEn: f.creadaEn, cifraEn: ultimasCifras(datos.cifras).get(f.xId) ?? null })),
      ),
    async guardarRelectura(id, lote) {
      if (turno?.id !== id) throw new ErrorTurnoPerdido();
      datos = anotar(datos, lote, ahora());
      darTurno(id);
    },
  };

  const prueba: AlmacenDePrueba = {
    async borrarLoLeido() {
      // Quien tenía el turno lo pierde; al terminar queda libre.
      turno = null;
      datos = { ...VACIO, huellas: datos.huellas, relectura: loQueQueda(datos.relectura) };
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
