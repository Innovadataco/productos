// El MODELO del módulo del dominio del emisor para el control de mutación (dominio-emisor.mutacion.test.ts): una reescritura independiente y corta
// de hostEnDominio, hostDeReferencia y referenciaAceptada, con un interruptor por mutación. Sin mutar es fiel a la batería (la prueba lo exige y lo
// compara con el módulo real); cada interruptor reproduce una de las mutaciones que las pruebas deben matar. No es una prueba (no termina en .test.ts).

export interface Variante {
  /** (1) `endsWith` sin el punto: `otro-emisor-ficticio.test` pasa por terminar igual. */
  readonly endsWithSinPunto?: boolean;
  /** (2) `includes`: el dominio en cualquier parte del host. */
  readonly includes?: boolean;
  /** (3) sin la forma canónica (`new URL(x).href === x`): lo que el analizador arregla pasa. */
  readonly sinCanonica?: boolean;
  /** (4) sin la revisión de usuario, clave y puerto. */
  readonly sinUsuarioNiPuerto?: boolean;
  /** (5) la comparación con el dominio de la especie se salta: cualquier https bien formado vale. */
  readonly sinComparacion?: boolean;
  /** (6) una especie sin dominio guardado «acepta todo». */
  readonly sinDominioAceptaTodo?: boolean;
  /** (7) el dominio de OTRA especie (el de A se usa en B y al revés). */
  readonly dominioDeOtraEspecie?: boolean;
  /** (9) lo que respalda el emisor se rotula «SFC». */
  readonly emisorRotuladoSfc?: boolean;
}

const SFC = "www.superfinanciera.gov.co";
const BVC = "www.bvc.com.co";
const RADICADO = /^sfc:[A-Za-z0-9._-]{1,60}$/;
const SEGURO = /^[A-Za-z0-9._~/?=&%#:+-]+$/;
const MAX = 500;

export function hostEnDominioModelo(host: string, dominio: string, v: Variante = {}): boolean {
  if (v.includes === true) return host.includes(dominio);
  if (v.endsWithSinPunto === true) return host.endsWith(dominio);
  return host === dominio || host.endsWith(`.${dominio}`);
}

export function hostDeReferenciaModelo(referencia: unknown, v: Variante = {}): string | null {
  if (typeof referencia !== "string" || referencia.length > MAX) return null;
  let u: URL;
  try {
    u = new URL(referencia);
  } catch {
    return null;
  }
  if (v.sinCanonica !== true && u.href !== referencia) return null;
  if (u.protocol !== "https:") return null;
  if (v.sinUsuarioNiPuerto !== true && (u.username !== "" || u.password !== "" || u.port !== "")) return null;
  const host = u.hostname;
  if (host.startsWith("[") || host.endsWith(".") || /^[0-9.]+$/.test(host)) return null;
  if (u.pathname === "/" || !SEGURO.test(u.pathname + u.search + u.hash)) return null;
  return host;
}

const OTRA: Readonly<Record<string, string>> = { "emisor-ficticio.test": "otro-emisor-ficticio.test", "otro-emisor-ficticio.test": "emisor-ficticio.test" };

export function referenciaAceptadaModelo(referencia: unknown, dominio: string | null, v: Variante = {}): "SFC" | "BVC" | "EMISOR" | null {
  if (typeof referencia === "string" && RADICADO.test(referencia)) return "SFC";
  const host = hostDeReferenciaModelo(referencia, v);
  if (host === null) return null;
  if (host === SFC) return "SFC";
  if (host === BVC) return "BVC";
  const rotulo = v.emisorRotuladoSfc === true ? "SFC" : "EMISOR";
  if (v.sinComparacion === true) return rotulo;
  if (dominio === null) return v.sinDominioAceptaTodo === true ? rotulo : null;
  const usado = v.dominioDeOtraEspecie === true ? (OTRA[dominio] ?? dominio) : dominio;
  return hostEnDominioModelo(host, usado, v) ? rotulo : null;
}
