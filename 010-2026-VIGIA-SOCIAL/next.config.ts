import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad en TODAS las rutas. Copia de las de 008 (008-2026-INVERSIONES/next.config.ts), sin sus
 * redirecciones: no hay pantallas retiradas en 010. La CSP con nonce llega con el login (PR 3 de la fase A).
 */
const CABECERAS_DE_SEGURIDAD = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Robots-Tag", value: "noindex, nofollow" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  // `next dev` no escribe instrucciones para agentes de IA en AGENTS.md (ese archivo tiene dueño).
  agentRules: false,
  async headers() {
    return [{ source: "/:path*", headers: CABECERAS_DE_SEGURIDAD }];
  },
};

export default nextConfig;
