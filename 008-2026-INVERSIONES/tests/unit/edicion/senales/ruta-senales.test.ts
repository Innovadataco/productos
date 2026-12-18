// POST /api/senales/umbrales con la sesión y la base simuladas: el Origin (CSRF) antes que la sesión; solo el dueño (la familia, 403, sin tocar la base); el cuerpo con
// claves exactas (400, con el campo y el código, nunca el valor); 409 si otra versión entró en medio; 403 si el autor no existe; 201 con la versión; si algo pasa la app y la
// CHECK de la base lo rechaza (23514), 500 genérico y el registro guarda solo el nombre del error. El autor sale SIEMPRE de la sesión. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { MENSAJE_SOLO_LECTURA } from "@/auth/respuestas";

const exigirDuenoApi = vi.hoisted(() => vi.fn());
const crearVersionUmbralSenal = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDuenoApi }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/app/edicion/senales/crear", async (original) => ({ ...(await original<typeof import("@/app/edicion/senales/crear")>()), crearVersionUmbralSenal }));

import { POST } from "@/app/api/senales/umbrales/route";
import { ErrorUmbralSenal } from "@/app/edicion/senales/errores";
import { MENSAJE_CONFLICTO, MENSAJE_FALLO } from "@/plan/edicion/http";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-4613", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const UMBRALES = { dividendoDiasAviso: 20, comisionPctAviso: "1,5", historiaDistanciaPctAviso: 12, puntasDiferenciaPctAviso: "2,25", puntasBandaPct: 10, puntasBandaToleranciaPct: "0,5" };
const CUERPO = { umbrales: UMBRALES, motivo: "Motivo ficticio", versionBase: 2 };
const pedido = (cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
  new Request(`${ORIGEN}/api/senales/umbrales`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN, ...cabeceras }, body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) });

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  exigirDuenoApi.mockResolvedValue(DUENO);
  crearVersionUmbralSenal.mockResolvedValue({ version: 3 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const f of [exigirDuenoApi, crearVersionUmbralSenal]) f.mockReset();
  vi.restoreAllMocks();
});

describe("POST /api/senales/umbrales", () => {
  it("el dueño guarda una versión: 201 con su número, sin caché, el autor de la sesión y la versión de partida del formulario", async () => {
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ version: 3 });
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(crearVersionUmbralSenal).toHaveBeenCalledTimes(1);
    expect(crearVersionUmbralSenal).toHaveBeenCalledWith(
      { soy: "la base" },
      { umbrales: { dividendoDiasAviso: 20, comisionPctAviso: 1.5, historiaDistanciaPctAviso: 12, puntasDiferenciaPctAviso: 2.25, puntasBandaPct: 10, puntasBandaToleranciaPct: 0.5 }, motivo: "Motivo ficticio" },
      { autorId: "u-dueno-4613", ultimaEsperada: 2 },
    );
  });

  it("un Origin ajeno se rechaza (403) antes de mirar la sesión y sin guardar", async () => {
    const r = await POST(pedido(CUERPO, { origin: "https://ajeno.invalid" }));
    expect(r.status).toBe(403);
    expect(exigirDuenoApi).not.toHaveBeenCalled();
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("sin Origin tampoco pasa (403)", async () => {
    const sinOrigen = new Request(`${ORIGEN}/api/senales/umbrales`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(CUERPO) });
    expect((await POST(sinOrigen)).status).toBe(403);
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("la familia (el guardián responde 403) no llega a la base", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(JSON.stringify({ error: MENSAJE_SOLO_LECTURA }), { status: 403 }) });
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(403);
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("sin sesión, la respuesta del guardián (401)", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(null, { status: 401 }) });
    expect((await POST(pedido(CUERPO))).status).toBe(401);
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("el orden: Origen → dueño → cuerpo; con la familia, un cuerpo inválido no se llega a leer (403, no 400)", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(null, { status: 403 }) });
    expect((await POST(pedido({ cualquier: "cosa" }))).status).toBe(403);
  });

  it("un cuerpo con claves de más (también autorId: el autor sale de la sesión) es 400 sin guardar", async () => {
    for (const cuerpo of [{ ...CUERPO, autorId: "otro-usuario" }, { ...CUERPO, creadaEn: "2020-01-01" }, { ...CUERPO, umbrales: { ...UMBRALES, autorId: "x" } }]) {
      const r = await POST(pedido(cuerpo));
      expect(r.status).toBe(400);
      expect(JSON.stringify(await r.json())).not.toMatch(/otro-usuario|2020/);
    }
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("un valor fuera de rango es 400 con su campo y su código, sin repetir el valor y sin guardar", async () => {
    const r = await POST(pedido({ ...CUERPO, umbrales: { ...UMBRALES, comisionPctAviso: "77" } }));
    expect(r.status).toBe(400);
    const cuerpo = (await r.json()) as { codigo: string; campos: { campo: string; codigo: string }[] };
    expect(cuerpo.codigo).toBe("DATOS_INVALIDOS");
    expect(cuerpo.campos).toEqual([{ campo: "comisionPctAviso", codigo: "FUERA_DE_RANGO" }]);
    expect(JSON.stringify(cuerpo)).not.toContain("77");
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("un umbral que falta es 400 con su campo (FALTA)", async () => {
    const { puntasBandaPct: _q, ...cinco } = UMBRALES;
    const r = await POST(pedido({ ...CUERPO, umbrales: cinco }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ campos: [{ campo: "puntasBandaPct", codigo: "FALTA" }] });
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("un cuerpo que no es JSON, sin content-type JSON o demasiado grande: 400 sin guardar", async () => {
    expect((await POST(pedido("{no es json"))).status).toBe(400);
    expect((await POST(pedido(JSON.stringify(CUERPO), { "content-type": "text/plain" }))).status).toBe(400);
    expect((await POST(pedido("x".repeat(20_000)))).status).toBe(400);
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });

  it("si otra versión entró en medio, 409 genérico con la versión de partida marcada", async () => {
    crearVersionUmbralSenal.mockRejectedValue(new ErrorUmbralSenal("UMBRAL_CAMBIO"));
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(409);
    expect(await r.json()).toEqual({ error: MENSAJE_CONFLICTO, campos: [{ campo: "versionBase", codigo: "UMBRAL_CAMBIO" }] });
  });

  it("un autor que ya no existe es 403 genérico", async () => {
    crearVersionUmbralSenal.mockRejectedValue(new ErrorUmbralSenal("AUTOR_INEXISTENTE"));
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: MENSAJE_FALLO, campos: [{ campo: "cuerpo", codigo: "AUTOR_INEXISTENTE" }] });
  });

  it("si la CHECK de la base lo rechaza (23514), 500 genérico y el registro guarda solo el nombre del error, nunca el mensaje ni los valores", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const error = Object.assign(new Error('new row violates check constraint "umbral_senal_version_banda_chk" (23514) con 4613 y 1,5'), { name: "PrismaClientUnknownRequestError" });
    crearVersionUmbralSenal.mockRejectedValue(error);
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(500);
    expect(await r.json()).toEqual({ error: MENSAJE_FALLO });
    const escrito = registro.mock.calls.flat().join(" ");
    expect(escrito).toMatch(/PrismaClientUnknownRequestError/);
    expect(escrito).not.toMatch(/4613|1,5|23514|check constraint|umbral_senal_version/);
  });

  it("un error desconocido es 500 genérico y el registro no lleva el mensaje (puede traer valores)", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    crearVersionUmbralSenal.mockRejectedValue(new Error("detalle con 3,5 y 4613"));
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toMatch(/4613|3,5/);
    expect(registro.mock.calls.flat().join(" ")).not.toMatch(/4613|3,5/);
  });

  it("si el guardián mismo falla, 500 genérico y no se guarda nada", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    exigirDuenoApi.mockRejectedValue(new Error("la base cayó con 4613"));
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toMatch(/4613/);
    expect(crearVersionUmbralSenal).not.toHaveBeenCalled();
  });
});
