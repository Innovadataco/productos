/** De una página de X a lo que se guarda: solo lo nuevo, ya cifrado, y las cifras de lo propio. */
import type { PublicacionX } from "@/x/esquema";
import type { Almacen, LotePagina, PublicacionNueva } from "./almacen";
import type { CifradorDeCliente } from "./cifrar-publicacion";
import { filtrarPublicacion } from "./filtrar";
import type { AjustesLectura, Fuente } from "./tipos";

export interface DepsLote {
  readonly almacen: Almacen;
  readonly cifrador: CifradorDeCliente;
  readonly ajustes: AjustesLectura;
  /** Uuid de cada fila nueva. */
  readonly nuevoId: () => string;
}

interface Contexto {
  readonly fuente: Fuente;
  readonly cuentaId: string;
  readonly ahora: Date;
}

function preparar(d: DepsLote, c: Contexto, p: PublicacionX, huella: Buffer): readonly PublicacionNueva[] {
  // Lo ya guardado no se reescribe nunca: aquí toda publicación se lee por primera vez.
  const f = filtrarPublicacion(p, { ...c, primeraLecturaEn: null, ajustes: d.ajustes });
  if (!f.guardar) return [];
  const id = d.nuevoId();
  const { texto, ...resto } = f.fila;
  const textoSobre = texto === null ? null : d.cifrador.cifrarTexto(id, texto);
  const fila = { ...resto, id, textoSobre, llaveVersion: d.cifrador.version };
  return [{ fila, terceros: f.terceros, huella, huellaVenceEn: f.huellaVenceEn }];
}

export async function armarLote(
  d: DepsLote,
  c: Contexto,
  publicaciones: readonly PublicacionX[],
): Promise<Omit<LotePagina, "estado">> {
  const leidas = publicaciones.map((p) => ({ p, huella: d.cifrador.huella(p.id) }));
  const { presentes, conHuella } = await d.almacen.consultar(leidas.map(({ p, huella }) => ({ xId: p.id, huella })));
  const nuevas = leidas
    .filter(({ p }) => !presentes.has(p.id) && !conHuella.has(p.id))
    .flatMap(({ p, huella }) => preparar(d, c, p, huella));
  // Solo llegan en las propias. El almacén descarta las de lo que no queda guardado.
  const cifras = publicaciones.flatMap((p) => (p.cifras ? [{ xId: p.id, leidaEn: c.ahora, cifras: p.cifras }] : []));
  return { nuevas, cifras };
}
