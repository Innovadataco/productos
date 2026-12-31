/**
 * X de mentira para pruebas largas: sirve menciones y publicaciones propias de una lista, paginando según lo
 * que se le pida, y el perfil de la cuenta propia. Como `x-simulado`, rechaza todo destino que no conozca. Datos inventados.
 */
export interface Entrada {
  readonly id: string;
  readonly autorId: string;
  readonly creadaEn: Date;
  readonly texto: string;
  readonly conversacionId?: string;
  readonly respondeA?: string;
  readonly republica?: string;
}

export interface Cronologias {
  readonly menciones: readonly Entrada[];
  readonly propias: readonly Entrada[];
  /** De la cuenta propia; `null`: X no los entrega. */
  readonly seguidores?: number | null;
}

export type Desvio = (n: number, url: URL) => Response | undefined | Promise<Response | undefined>;

const RUTA = /^\/2\/users\/(me|7\/(tweets|mentions))$/;
const METRICAS = { impression_count: 5, like_count: 4, retweet_count: 3, quote_count: 2, reply_count: 1 };

const cruda = (e: Entrada) => ({
  id: e.id,
  author_id: e.autorId,
  created_at: e.creadaEn.toISOString(),
  text: e.texto,
  conversation_id: e.conversacionId ?? e.id,
  ...(e.respondeA === undefined ? {} : { referenced_tweets: [{ type: "replied_to", id: e.respondeA }] }),
  ...(e.republica === undefined ? {} : { referenced_tweets: [{ type: "retweeted", id: e.republica }] }),
  public_metrics: METRICAS,
});

function perfil(seguidores: number | null): Response {
  const metricas = seguidores === null ? {} : { public_metrics: { followers_count: seguidores } };
  const data = { id: "7", username: "inventada", name: "Cuenta inventada", ...metricas };
  return new Response(JSON.stringify({ data }), { status: 200 });
}

/** Ids de X como números sin convertirlos: sin ceros delante, el más largo es mayor. */
const comparar = (a: string, b: string): number => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** `end_time`, excluyente: el caso estricto. */
function pagina(todas: readonly Entrada[], q: URLSearchParams, entregar: (n: number) => void): Response {
  const desde = q.get("since_id");
  const inicio = q.get("start_time");
  const fin = q.get("end_time");
  const validas = todas
    .filter((e) => desde === null || comparar(e.id, desde) > 0)
    .filter((e) => inicio === null || e.creadaEn >= new Date(inicio))
    .filter((e) => fin === null || e.creadaEn < new Date(fin))
    .sort((a, b) => comparar(b.id, a.id));
  const salto = Number(q.get("pagination_token")?.slice(1) ?? 0);
  const trozo = validas.slice(salto, salto + Number(q.get("max_results")));
  const hasta = salto + trozo.length;
  entregar(trozo.length);
  const meta = {
    result_count: trozo.length,
    ...(trozo[0] ? { newest_id: trozo[0].id } : {}),
    ...(hasta < validas.length ? { next_token: `p${hasta}` } : {}),
  };
  return new Response(JSON.stringify({ data: trozo.map(cruda), meta }), { status: 200 });
}

export function crearXCronologia(datos: Cronologias) {
  const peticiones: URL[] = [];
  /** Lo que X cobraría: los recursos entregados en cada petición de cronología atendida. */
  const entregas: { readonly url: URL; readonly recursos: number }[] = [];
  let desvio: Desvio = () => undefined;
  const fetch = (async (entrada: string | URL | Request, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    const fuente = RUTA.exec(url.pathname)?.[1];
    if (url.origin !== "https://api.x.com" || !fuente || (opciones.method ?? "GET") !== "GET") {
      throw new Error("X de mentira: petición no permitida");
    }
    peticiones.push(url);
    const propio = await desvio(peticiones.length, url);
    if (propio) return propio;
    if (fuente === "me") return perfil(datos.seguidores === undefined ? 1_234 : datos.seguidores);
    const lista = fuente.endsWith("mentions") ? datos.menciones : datos.propias;
    return pagina(lista, url.searchParams, (recursos) => entregas.push({ url, recursos }));
  }) as typeof globalThis.fetch;
  return { fetch, peticiones, entregas, desviar: (d: Desvio) => void (desvio = d) };
}
