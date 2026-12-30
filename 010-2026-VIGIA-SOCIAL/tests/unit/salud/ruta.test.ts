import { afterEach, describe, expect, test, vi } from "vitest";
import { GET, dynamic } from "@/app/api/salud/route";

describe("GET /api/salud", () => {
  afterEach(() => vi.unstubAllEnvs());

  test("responde 200, sin caché, solo con estado y versión", async () => {
    vi.stubEnv("APP_VERSION", "abc123");
    const respuesta = await GET();
    expect(respuesta.status).toBe(200);
    expect(respuesta.headers.get("Cache-Control")).toBe("no-store");
    expect(await respuesta.json()).toEqual({ estado: "ok", version: "abc123" });
  });

  test("sin APP_VERSION reporta la omisión documentada", async () => {
    vi.stubEnv("APP_VERSION", "");
    expect(await (await GET()).json()).toEqual({ estado: "ok", version: "local" });
  });

  test("es dinámica: la versión se lee en cada petición", () => {
    expect(dynamic).toBe("force-dynamic");
  });
});
