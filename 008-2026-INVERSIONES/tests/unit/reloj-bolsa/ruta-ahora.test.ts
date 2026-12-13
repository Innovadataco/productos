// GET /api/bolsa/ahora (reloj de la bolsa, rebanada 9): solo la hora del servidor, sin caché y pública (el proxy la deja pasar).
import { afterEach, describe, expect, it, vi } from "vitest";
import { dynamic, GET } from "@/app/api/bolsa/ahora/route";
import { esPublica } from "@/auth/rutas";

afterEach(() => vi.useRealTimers());

describe("GET /api/bolsa/ahora", () => {
  it("devuelve la hora del servidor en milisegundos y nada más", async () => {
    vi.useFakeTimers({ now: new Date("2027-02-10T20:42:10.000Z") });
    const r = GET();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ahoraMs: Date.parse("2027-02-10T20:42:10.000Z") });
  });

  it("no se guarda en ninguna caché", () => {
    expect(GET().headers.get("Cache-Control")).toBe("no-store");
    expect(dynamic).toBe("force-dynamic");
  });

  it("es pública: el proxy no exige sesión para GET y HEAD, pero sí para otros métodos y rutas parecidas", () => {
    expect(esPublica("GET", "/api/bolsa/ahora")).toBe(true);
    expect(esPublica("HEAD", "/api/bolsa/ahora")).toBe(true);
    expect(esPublica("POST", "/api/bolsa/ahora")).toBe(false);
    expect(esPublica("GET", "/api/bolsa")).toBe(false);
  });
});
