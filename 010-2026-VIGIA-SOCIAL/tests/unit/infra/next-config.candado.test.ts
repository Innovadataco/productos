/** Candado de next.config.ts: las cabeceras de seguridad cubren todas las rutas y no se aflojan en silencio. */
import { describe, expect, test } from "vitest";
import nextConfig from "../../../next.config";

describe("next.config", () => {
  test("aplica las seis cabeceras de seguridad, exactas, a todas las rutas", async () => {
    await expect(nextConfig.headers?.()).resolves.toEqual([
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), magnetometer=(), gyroscope=()",
          },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ]);
  });

  test("no anuncia el framework y compila en modo standalone", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(nextConfig.output).toBe("standalone");
  });

  test("mantiene apagada la caché en disco de Turbopack en `next dev`", () => {
    expect(nextConfig.experimental?.turbopackFileSystemCacheForDev).toBe(false);
  });

  test("Next no guarda en memoria más de 64 KB del cuerpo de un pedido", () => {
    expect(nextConfig.experimental?.proxyClientMaxBodySize).toBe("64kb");
  });
});
