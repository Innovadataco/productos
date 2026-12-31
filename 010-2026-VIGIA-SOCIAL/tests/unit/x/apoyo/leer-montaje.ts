/** Montaje común de las pruebas de lectura: X simulado, contador en memoria y páginas inventadas. */
import type { Lector } from "@/x/lectura";
import { Secreto } from "@/x/secreto";
import type { DependenciasX } from "@/x/transporte";
import { crearContador, type OpcionesContador } from "./contador-simulado";
import { crearXSimulado, dependencias, type Paso } from "./x-simulado";

export interface Montaje {
  readonly dependencias?: Partial<DependenciasX>;
  readonly contador?: OpcionesContador;
  readonly ajustes?: Lector["ajustes"];
  readonly cuentaPropia?: Lector["cuentaPropia"];
}

export function montarLector(guion: readonly Paso[], m: Montaje = {}) {
  const x = crearXSimulado(guion);
  const gasto = crearContador(m.contador);
  const { d, esperas } = dependencias(x.fetch, m.dependencias);
  const lector: Lector = Object.freeze({
    token: new Secreto("token-inventado"),
    contador: gasto.contador,
    dependencias: d,
    ajustes: m.ajustes,
    cuentaPropia: m.cuentaPropia,
  });
  const consulta = (n = 0) => Object.fromEntries(x.peticiones[n]?.url.searchParams ?? []);
  const rutas = () => x.peticiones.map((p) => p.url.pathname);
  return { ...x, ...gasto, lector, esperas, consulta, rutas };
}

export const usuario = { id: "200", username: "cuenta_ejemplo", name: "Cuenta de Ejemplo" };

export const publicacion = (id: string) => ({
  id,
  author_id: "200",
  created_at: "2030-01-01T10:00:00.000Z",
  text: "texto inventado",
  public_metrics: { impression_count: 5, like_count: 4, retweet_count: 3, quote_count: 2, reply_count: 1 },
});

/** Una página de X: con `token` hay otra después. */
export function hoja(ids: readonly string[], token?: string, resto: Record<string, unknown> = {}): Paso {
  const meta = { result_count: ids.length, ...(token === undefined ? {} : { next_token: token }) };
  return { cuerpo: { data: ids.map(publicacion), meta, ...resto } };
}

export async function recoger<T>(paginas: AsyncIterable<T>): Promise<T[]> {
  const vistas: T[] = [];
  for await (const pagina of paginas) vistas.push(pagina);
  return vistas;
}
