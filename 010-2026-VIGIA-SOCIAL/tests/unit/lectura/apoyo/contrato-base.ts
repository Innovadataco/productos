/** Lo que comparten las partes de la batería de contrato: la fábrica, los datos inventados y el montaje. */
import type {
  Almacen,
  CifraSeguidores,
  ClaveDePublicacion,
  FilaCifrada,
  LotePagina,
  PublicacionNueva,
} from "@/lectura/almacen";
import { estadoInicial } from "@/lectura/recorrido";
import type { RegistroTerceros } from "@/lectura/tipos";
import type { CifrasX } from "@/x/esquema";

export interface Volcado {
  readonly filas: readonly FilaCifrada[];
  readonly terceros: readonly RegistroTerceros[];
  readonly cifras: LotePagina["cifras"];
  readonly seguidores: readonly CifraSeguidores[];
  /** Hasta cuándo vale cada huella guardada, también las ya vencidas. */
  readonly huellas: readonly Date[];
}

export interface AlmacenDePrueba {
  readonly almacen: Almacen;
  /** Los mismos datos por otra conexión: la base la da aparte, para que «a la vez» sea de verdad. */
  otraConexion(): Almacen;
  volcar(): Promise<Volcado>;
  /** Borra la publicación y deja su huella hasta esa fecha, como hará la base. */
  olvidar(clave: ClaveDePublicacion, venceEn: Date): Promise<void>;
  /**
   * Borra todo lo leído, como hará una función del migrador: publicaciones, cifras, seguidores, ids de terceros,
   * marcas, cursores y estado de relectura. Deja huellas, pausa y freno. Toma el turno: quien leía lo pierde.
   */
  borrarLoLeido(): Promise<void>;
}

/** Cada llamada da datos vacíos, y cada `Almacen` que entrega (con `otraConexion`) usa su propia conexión. */
export type FabricaAlmacen = (o: { readonly ahora: () => Date; readonly turnoMs: number }) => Promise<AlmacenDePrueba>;

export const TURNO_MS = 300_000;
/**
 * Mañana, al segundo. Contra la base, `leida_en` es su hora real y un vencimiento de mención tiene que quedar
 * después y a menos de 30 días.
 */
export const INICIO = new Date((Math.floor(Date.now() / 1_000) + 86_400) * 1_000);
export const CIFRAS: CifrasX = { vistas: 5, meGusta: 4, reposts: 3, citas: 2, respuestas: 1 };
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const huella = (n: number) => Buffer.alloc(32, n);
export const clave = (n: number): ClaveDePublicacion => ({ xId: String(n), huella: huella(n) });

/** Una propia: no lleva vencimiento de huella, porque al leerla no se deja ninguna. */
export function nueva(n: number, idFila = n): PublicacionNueva {
  return {
    fila: {
      id: uuid(idFila),
      xId: String(n),
      origen: "propia",
      autorXId: null,
      tipo: "respuesta",
      conversacionXId: null,
      respondeAXId: null,
      creadaEn: INICIO,
      venceEn: null,
      textoSobre: { v: 1, kid: "v1", iv: "aXY=", tag: "dGFn", ct: "Y3Q=" },
      llaveVersion: 1,
    },
    terceros: { xId: String(n), respondeAXId: "95", conversacionXId: "90", venceEn: new Date(INICIO.getTime() + 1_000) },
    huella: huella(n),
    huellaVenceEn: null,
  };
}

/** Una mención, con la huella que deja al leerse. */
export function mencionNueva(n: number, venceMs = 30_000, huellaMs = 60_000): PublicacionNueva {
  const { fila } = nueva(n);
  const en = (ms: number) => new Date(INICIO.getTime() + ms);
  return {
    fila: { ...fila, origen: "mencion", autorXId: "200", venceEn: en(venceMs) },
    terceros: null,
    huella: huella(n),
    huellaVenceEn: en(huellaMs),
  };
}

export async function montar(fabrica: FabricaAlmacen) {
  let ahora = INICIO;
  const p = await fabrica({ ahora: () => ahora, turnoMs: TURNO_MS });
  const lote = (cambios: Partial<LotePagina> = {}): LotePagina => ({
    estado: { ...estadoInicial("propias"), marca: "9" },
    nuevas: [],
    cifras: [],
    ...cambios,
  });
  const avanzar = (ms: number) => void (ahora = new Date(ahora.getTime() + ms));
  const ids = async () => (await p.volcar()).filas.map((f) => f.xId).sort();
  return { ...p, lote, avanzar, ids };
}
export type Montado = Awaited<ReturnType<typeof montar>>;
