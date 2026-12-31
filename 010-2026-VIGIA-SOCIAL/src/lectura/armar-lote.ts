/** De una página de X a lo que se guarda: solo lo nuevo, ya cifrado, y las cifras de lo propio. */
import type { randomUUID } from "node:crypto";
import type { PublicacionX } from "@/x/esquema";
import type { Almacen, CifrasLeidas, LotePagina, PublicacionNueva } from "./almacen";
import { defectoDeCreada, defectoDeId, exigirPlazos, type MotivoApartada } from "./apartar";
import type { CifradorDeCliente } from "./cifrar-publicacion";
import { filtrarPublicacion } from "./filtrar";
import type { AjustesLectura, Fuente } from "./tipos";

export interface DepsLote {
  readonly almacen: Almacen;
  /** Para leer solo hace falta cifrar: descifrar no entra. */
  readonly cifrador: Omit<CifradorDeCliente, "descifrarTexto">;
  readonly ajustes: AjustesLectura;
  /** Uuid de cada fila nueva. */
  readonly nuevoId: typeof randomUUID;
}

interface Contexto {
  readonly fuente: Fuente;
  readonly cuentaId: string;
  readonly ahora: Date;
}

type Preparada = PublicacionNueva | MotivoApartada;

function preparar(d: DepsLote, c: Contexto, p: PublicacionX): readonly Preparada[] {
  // Lo ya guardado no se reescribe nunca: aquí toda publicación se lee por primera vez.
  const f = filtrarPublicacion(p, { ...c, primeraLecturaEn: null, ajustes: d.ajustes });
  if (!f.guardar) return [];
  // Se aparta solo por lo que dijo X: un plazo nuestro que no sale es una falla y no debe apartar nada.
  const defecto = defectoDeCreada(f.fila.creadaEn);
  if (defecto !== null) return [defecto];
  exigirPlazos([f.fila.venceEn, f.huellaVenceEn]);
  const id = d.nuevoId();
  const { texto, ...resto } = f.fila;
  const textoSobre = texto === null ? null : d.cifrador.cifrarTexto(id, texto);
  const fila = { ...resto, id, textoSobre, llaveVersion: d.cifrador.version };
  return [{ fila, terceros: f.terceros, huella: d.cifrador.huella(p.id), huellaVenceEn: f.huellaVenceEn }];
}

const esMotivo = (x: Preparada): x is MotivoApartada => typeof x === "string";

/** Solo las de la cuenta propia, una por id. El almacén descarta las de lo que no está guardado. */
export function cifrasPropias(
  publicaciones: readonly PublicacionX[],
  cuentaId: string,
  leidaEn: Date,
): readonly CifrasLeidas[] {
  return unaPorId(publicaciones).flatMap((p) =>
    p.cifras && p.autorId === cuentaId ? [{ xId: p.id, leidaEn, cifras: p.cifras }] : [],
  );
}

/** X puede repetir un id dentro de una página. */
const unaPorId = (publicaciones: readonly PublicacionX[]): readonly PublicacionX[] => [
  ...new Map(publicaciones.map((p) => [p.id, p])).values(),
];

export async function armarLote(
  d: DepsLote,
  c: Contexto,
  publicaciones: readonly PublicacionX[],
): Promise<Omit<LotePagina, "estado"> & { readonly apartadas: readonly MotivoApartada[] }> {
  const todas = unaPorId(publicaciones);
  const sinId = todas.flatMap((p) => defectoDeId(p.id) ?? []);
  const leidas = todas.filter((p) => defectoDeId(p.id) === null).map((p) => ({ p, huella: d.cifrador.huella(p.id) }));
  const { presentes, conHuella } = await d.almacen.consultar(leidas.map(({ p, huella }) => ({ xId: p.id, huella })));
  const preparadas = leidas
    .filter(({ p }) => !presentes.has(p.id) && !conHuella.has(p.id))
    .flatMap(({ p }) => preparar(d, c, p));
  return {
    nuevas: preparadas.filter((x): x is PublicacionNueva => !esMotivo(x)),
    cifras: cifrasPropias(publicaciones, c.cuentaId, c.ahora),
    apartadas: [...sinId, ...preparadas.filter(esMotivo)],
  };
}
