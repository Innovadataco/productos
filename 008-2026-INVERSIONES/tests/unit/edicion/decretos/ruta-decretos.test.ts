// POST /api/decretos con la sesión y el camino único simulados (D1, R5): el Origin (CSRF) antes que la sesión; solo el dueño (la
// familia, 403, sin tocar nada); el cuerpo con claves exactas (400 con campo y código, nunca el valor); las reglas del dominio
// (422 con campos); 409 si otra pestaña se adelantó; 201 al guardar y 200 SIN_CAMBIOS; el autor sale de la sesión, nunca del
// cuerpo; errores desconocidos, 500 genérico sin valores. Datos inventados.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORIGENES_DESARROLLO } from "@/auth/origen";
import { MENSAJE_SOLO_LECTURA } from "@/auth/respuestas";

const exigirDuenoApi = vi.hoisted(() => vi.fn());
const registrarDecreto = vi.hoisted(() => vi.fn());
vi.mock("@/auth/sesion", () => ({ exigirDuenoApi }));
vi.mock("@/lib/db", () => ({ db: { soy: "la base" } }));
vi.mock("@/datos-oficiales/decretos/registrar", async (original) => ({ ...(await original<typeof import("@/datos-oficiales/decretos/registrar")>()), registrarDecreto }));

import { POST } from "@/app/api/decretos/route";

const ORIGEN = ORIGENES_DESARROLLO[0]!;
const DUENO = { ok: true, usuario: { id: "u-dueno-ficticio", email: "dueno@ejemplo.invalid", rol: "DUENO" } };
const CUOTA = { cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null };
const CUERPO = { especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-ruta", nota: null, cuotas: [CUOTA] };
const CONTEOS = { filas: 1, nuevos: 1, versiones: 0, anulaciones: 0, sinCambios: 0 };
const pedido = (cuerpo: unknown, cabeceras: Record<string, string> = {}) =>
  new Request(`${ORIGEN}/api/decretos`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGEN, ...cabeceras }, body: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) });

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  exigirDuenoApi.mockResolvedValue(DUENO);
  registrarDecreto.mockResolvedValue({ estado: "APLICADO", conteos: CONTEOS });
});
afterEach(() => {
  vi.unstubAllEnvs();
  for (const f of [exigirDuenoApi, registrarDecreto]) f.mockReset();
  vi.restoreAllMocks();
});

describe("POST /api/decretos", () => {
  it("el dueño guarda: 201 con los conteos, sin caché, y el autor es el de la sesión", async () => {
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(201);
    expect(await r.json()).toEqual({ estado: "APLICADO", conteos: CONTEOS });
    expect(r.headers.get("cache-control")).toMatch(/no-store/);
    expect(registrarDecreto).toHaveBeenCalledTimes(1);
    expect(registrarDecreto).toHaveBeenCalledWith({ soy: "la base" }, expect.objectContaining({ especie: "FICTICIAA", cuotas: [CUOTA] }), { autorId: "u-dueno-ficticio" });
  });

  it("reenviar lo mismo es 200 SIN_CAMBIOS", async () => {
    registrarDecreto.mockResolvedValue({ estado: "SIN_CAMBIOS", conteos: { ...CONTEOS, nuevos: 0, sinCambios: 1 } });
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ estado: "SIN_CAMBIOS", conteos: { ...CONTEOS, nuevos: 0, sinCambios: 1 } });
  });

  it("la familia (el guardián responde 403) no llega al camino único", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(JSON.stringify({ error: MENSAJE_SOLO_LECTURA }), { status: 403 }) });
    const r = await POST(pedido(CUERPO));
    expect(r.status).toBe(403);
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("sin sesión, la respuesta del guardián (401)", async () => {
    exigirDuenoApi.mockResolvedValue({ ok: false, respuesta: new Response(null, { status: 401 }) });
    expect((await POST(pedido(CUERPO))).status).toBe(401);
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("un Origin ajeno (o ninguno) se rechaza (403) antes de mirar la sesión", async () => {
    expect((await POST(pedido(CUERPO, { origin: "https://ajeno.invalid" }))).status).toBe(403);
    expect(exigirDuenoApi).not.toHaveBeenCalled();
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("el autor no se acepta del cuerpo: una clave de más es 400 y no guarda", async () => {
    const r = await POST(pedido({ ...CUERPO, registradoPorId: "otro" }));
    expect(r.status).toBe(400);
    expect(await r.json()).toMatchObject({ codigo: "DATOS_INVALIDOS", campos: [{ campo: "cuerpo", codigo: "FORMATO_INVALIDO" }] });
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("un cuerpo que no es JSON, sin content-type o demasiado grande: 400 sin guardar", async () => {
    expect((await POST(pedido("{no es json"))).status).toBe(400);
    expect((await POST(pedido(JSON.stringify(CUERPO), { "content-type": "text/plain" }))).status).toBe(400);
    expect((await POST(pedido("x".repeat(200_000)))).status).toBe(400);
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("un error de forma (tipos, 13 cuotas) es 400 con su campo y su código, sin repetir el valor", async () => {
    const r = await POST(pedido({ ...CUERPO, cuotas: [{ ...CUOTA, valorPorAccion: 4613 }] }));
    expect(r.status).toBe(400);
    const cuerpo = (await r.json()) as { campos: { campo: string; codigo: string }[] };
    expect(cuerpo.campos).toEqual([{ campo: "cuota1.valorPorAccion", codigo: "FORMATO_INVALIDO" }]);
    expect(JSON.stringify(cuerpo)).not.toContain("4613");
    expect(registrarDecreto).not.toHaveBeenCalled();
  });

  it("las reglas del dominio (422): los campos con su código, nunca el valor", async () => {
    registrarDecreto.mockResolvedValue({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" }, { campo: "cuota1.fechaEx", codigo: "FECHAS_INCOHERENTES" }] });
    const r = await POST(pedido({ ...CUERPO, referencia: "secreto-ficticio" }));
    expect(r.status).toBe(422);
    const cuerpo = (await r.json()) as { codigo: string; campos: unknown[] };
    expect(cuerpo).toMatchObject({ codigo: "DATOS_INVALIDOS", campos: [{ campo: "referencia", codigo: "REFERENCIA_NO_OFICIAL" }, { campo: "cuota1.fechaEx", codigo: "FECHAS_INCOHERENTES" }] });
    expect(JSON.stringify(cuerpo)).not.toContain("secreto-ficticio");
  });

  it("otra pestaña se adelantó (CONFLICTO_CONCURRENTE) o la cadena está rota (CADENA_ROTA): 409 con su código", async () => {
    for (const codigo of ["CONFLICTO_CONCURRENTE", "CADENA_ROTA"]) {
      registrarDecreto.mockResolvedValue({ estado: "CONFLICTO", codigo });
      const r = await POST(pedido(CUERPO));
      expect(r.status, codigo).toBe(409);
      expect(await r.json()).toMatchObject({ codigo, campos: [] });
    }
  });

  it("un error desconocido es 500 genérico: el registro lleva solo el nombre del error, nunca valores", async () => {
    const registro = vi.spyOn(console, "error").mockImplementation(() => {});
    registrarDecreto.mockRejectedValue(new Error("valor-secreto-ficticio en la consulta"));
    const r = await POST(pedido({ ...CUERPO, referencia: "sfc:secreto-ficticio" }));
    expect(r.status).toBe(500);
    expect(JSON.stringify(await r.json())).not.toContain("secreto-ficticio");
    expect(registro).toHaveBeenCalledTimes(1);
    expect(String(registro.mock.calls[0]![0])).not.toContain("secreto-ficticio");
  });
});
