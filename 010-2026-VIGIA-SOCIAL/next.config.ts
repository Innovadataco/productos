import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad en TODAS las rutas. Copia de las de 008 (008-2026-INVERSIONES/next.config.ts), sin sus
 * redirecciones: no hay pantallas retiradas en 010. La CSP, con un nonce por pedido, la pone src/proxy.ts.
 */
const CABECERAS_DE_SEGURIDAD = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

/** Extensiones de página de siempre (el repo no admite JS: tsconfig `allowJs: false`). */
export const EXTENSIONES_BASE: readonly string[] = ["tsx", "ts"];
/** Extensión de las páginas de la vitrina de componentes: solo existen si el build se hace con VIGIA_VITRINA=1. */
export const EXTENSION_VITRINA = "vitrina.tsx";
/** Carpeta de salida del build normal (la que sirve `next start`) y la de la vitrina, que nunca se sirve en producción. */
export const SALIDA_NORMAL = ".next";
export const SALIDA_VITRINA = ".next-vitrina";

type EntornoDeBuild = Readonly<Record<string, string | undefined>>;

/** La vitrina se enciende únicamente con el valor exacto «1»: cualquier otro valor, o ninguno, la deja apagada. */
export function vitrinaEncendida(entorno: EntornoDeBuild): boolean {
  return entorno.VIGIA_VITRINA === "1";
}

/**
 * Extensiones de página según el entorno: con la vitrina encendida se agregan las páginas `*.vitrina.tsx`. El build
 * normal (`npm run build`) fuerza la señal apagada y lo comprueba scripts/comprobar-vitrina.mjs.
 */
export function extensionesDePagina(entorno: EntornoDeBuild): string[] {
  return vitrinaEncendida(entorno) ? [...EXTENSIONES_BASE, EXTENSION_VITRINA] : [...EXTENSIONES_BASE];
}

/** Con la vitrina encendida, el build va a otra carpeta: `next start` (que lee .next) no puede servirla. */
export function carpetaDeSalida(entorno: EntornoDeBuild): string {
  return vitrinaEncendida(entorno) ? SALIDA_VITRINA : SALIDA_NORMAL;
}

const nextConfig: NextConfig = {
  output: "standalone",
  pageExtensions: extensionesDePagina(process.env),
  distDir: carpetaDeSalida(process.env),
  poweredByHeader: false,
  // `next dev` anota cada pedido con su consulta, y la del retorno de X lleva el código. Compara contra ruta y consulta.
  logging: { incomingRequests: { ignore: [/^\/api\/x\/retorno(?:\?|$)/] } },
  // `next dev` no escribe instrucciones para agentes de IA en AGENTS.md (ese archivo tiene dueño).
  agentRules: false,
  experimental: {
    // Sin caché en disco de Turbopack en `next dev`: puede recargar sin fin (https://github.com/vercel/next.js/issues/100267).
    turbopackFileSystemCacheForDev: false,
    // Por haber proxy, Next guarda en memoria el cuerpo de cada pedido antes de pasarlo a la ruta, hasta 10 MB si no se
    // le dice otra cosa. Del trozo que pasa del tope en adelante lo descarta: a la ruta le puede llegar un cuerpo corto.
    proxyClientMaxBodySize: "64kb",
  },
  async headers() {
    return [{ source: "/:path*", headers: CABECERAS_DE_SEGURIDAD }];
  },
};

export default nextConfig;
