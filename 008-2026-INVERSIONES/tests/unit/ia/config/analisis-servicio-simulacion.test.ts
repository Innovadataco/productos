// El cliente de la app hacia el servicio para «Explicar con IA» (frente C, C4): POST /analizar-simulacion con EXACTAMENTE
// `{"paquete"}` y el token; el estado trae el hash de lo que corre o espera (así la app reconoce su pedido). Nada lanza;
// una respuesta con otra forma se descarta. Datos inventados.
import { describe, expect, it, vi } from "vitest";
import { clienteAnalisis } from "@/ia/config/analisis-servicio";
import { ORIGEN_SERVICIO_IA, RUTA_ANALIZAR_SIMULACION, type BuscarServicio } from "@/ia/config/sonda-servicio";
import { construirPaquete } from "@/ia/paquete";
import { entradaSimulacion } from "../apoyo/hechos.ficticio";

const TOKEN = "t0ken-FICTICIO_".repeat(3);
const PAQUETE = construirPaquete(entradaSimulacion());
const OTRO_HASH = "ab12".repeat(16);
const responder = (status: number, cuerpo: unknown): BuscarServicio => vi.fn(async () => ({ status, text: async () => (typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo)) }));
const cliente = (buscar: BuscarServicio) => clienteAnalisis(buscar, TOKEN, ORIGEN_SERVICIO_IA);
const ESTADO = { enCurso: null, enEspera: null, hashEnCurso: null, hashEnEspera: null, reintentarEnS: 0, ultimo: null };

describe("pedirSimulacion", () => {
  it("POST /analizar-simulacion con exactamente {paquete} y el token; 202 trae el lugar y el hash", async () => {
    const buscar = responder(202, { estado: "ACEPTADO", lugar: "EN_CURSO", hash: PAQUETE.hash });
    expect(await cliente(buscar).pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_CURSO", hash: PAQUETE.hash });
    const [url, init] = vi.mocked(buscar).mock.calls[0]!;
    expect(RUTA_ANALIZAR_SIMULACION).toBe("/analizar-simulacion");
    expect(url).toBe(`${ORIGEN_SERVICIO_IA}${RUTA_ANALIZAR_SIMULACION}`);
    expect(init).toMatchObject({ method: "POST", redirect: "error", headers: { authorization: `Bearer ${TOKEN}` } });
    expect(Object.keys(JSON.parse(init.body))).toEqual(["paquete"]);
    expect(JSON.parse(init.body).paquete).toEqual(JSON.parse(JSON.stringify(PAQUETE)));
  });

  it("en espera: el lugar EN_ESPERA", async () => {
    expect(await cliente(responder(202, { estado: "ACEPTADO", lugar: "EN_ESPERA", hash: PAQUETE.hash })).pedirSimulacion(PAQUETE)).toEqual({ ok: true, lugar: "EN_ESPERA", hash: PAQUETE.hash });
  });

  it.each([
    [403, { error: "ANALISIS_APAGADO" }, { ok: false, motivo: "ANALISIS_APAGADO" }],
    [409, { error: "TAREA_INACTIVA" }, { ok: false, motivo: "TAREA_INACTIVA" }],
    [429, { error: "OCUPADO" }, { ok: false, motivo: "OCUPADO" }],
    [429, { error: "ESPERA_MINIMA", reintentarEnS: 75 }, { ok: false, motivo: "ESPERA_MINIMA", reintentarEnS: 75 }],
    [400, { error: "PAQUETE_INVALIDO" }, { ok: false, motivo: "PAQUETE_INVALIDO" }],
    [400, { error: "CUERPO_INVALIDO" }, { ok: false, motivo: "PAQUETE_INVALIDO" }],
    [413, { error: "CUERPO_DEMASIADO_GRANDE" }, { ok: false, motivo: "PAQUETE_INVALIDO" }],
    [401, { error: "NO_AUTORIZADO" }, { ok: false, motivo: "SERVICIO_TOKEN" }],
    [500, { error: "ERROR_INTERNO" }, { ok: false, motivo: "SERVICIO_NO_DISPONIBLE" }],
  ])("el estado %i del servicio con %j: %j", async (estado, cuerpo, esperado) => {
    expect(await cliente(responder(estado, cuerpo)).pedirSimulacion(PAQUETE)).toEqual(esperado);
  });

  it.each([
    ["sin hash", { estado: "ACEPTADO", lugar: "EN_CURSO" }],
    ["con el hash de otro paquete (no es el nuestro)", { estado: "ACEPTADO", lugar: "EN_CURSO", hash: OTRO_HASH }],
    ["con un hash que no es sha256", { estado: "ACEPTADO", lugar: "EN_CURSO", hash: "xyz" }],
    ["con otro lugar", { estado: "ACEPTADO", lugar: "OTRO", hash: PAQUETE.hash }],
    ["que no es JSON", "no es json"],
    ["un arreglo", []],
  ])("un 202 %s se descarta como RESPUESTA_INVALIDA", async (_nombre, cuerpo) => {
    expect(await cliente(responder(202, cuerpo)).pedirSimulacion(PAQUETE)).toEqual({ ok: false, motivo: "RESPUESTA_INVALIDA" });
  });

  it("el servicio no contesta: SERVICIO_NO_DISPONIBLE, sin excepción y sin el mensaje", async () => {
    const buscar: BuscarServicio = vi.fn(async () => { throw new TypeError("fetch failed 4613"); });
    const r = await cliente(buscar).pedirSimulacion(PAQUETE);
    expect(r).toEqual({ ok: false, motivo: "SERVICIO_NO_DISPONIBLE" });
    expect(JSON.stringify(r)).not.toContain("4613");
  });

  it("un paquete que no es de SIMULACION no se manda: PAQUETE_INVALIDO sin llamar al servicio", async () => {
    const buscar = responder(202, {});
    const otro = { ...PAQUETE, tipo: "DIARIO" } as unknown as typeof PAQUETE;
    expect(await cliente(buscar).pedirSimulacion(otro)).toEqual({ ok: false, motivo: "PAQUETE_INVALIDO" });
    expect(buscar).not.toHaveBeenCalled();
  });
});

describe("estado con los hashes", () => {
  it("copia el hash de lo que corre, de lo que espera y del último, y acepta SIMULACION como tarea", async () => {
    const hash2 = "cd34".repeat(16);
    const estado = { enCurso: "SIMULACION", enEspera: "DIARIO", hashEnCurso: PAQUETE.hash, hashEnEspera: null, reintentarEnS: 0, ultimo: { tarea: "SIMULACION", estado: "RECHAZADO", hash: hash2 } };
    const buscar = responder(200, estado);
    expect(await cliente(buscar).estado()).toEqual({ ok: true, estado: { ...estado } });
    expect(vi.mocked(buscar).mock.calls[0]![1].body).toBe("{}");
  });

  it("un servicio anterior sin los campos del hash: quedan en null (sin romper «Analizar»)", async () => {
    const viejo = { enCurso: "DIARIO", enEspera: null, reintentarEnS: 0, ultimo: { tarea: "REGLAS", estado: "PUBLICADO" } };
    expect(await cliente(responder(200, viejo)).estado()).toEqual({ ok: true, estado: { ...viejo, hashEnCurso: null, hashEnEspera: null } });
  });

  it.each([
    ["un hash que no es sha256 en curso", { ...ESTADO, enCurso: "SIMULACION", hashEnCurso: "xyz" }],
    ["un hash en espera con un número", { ...ESTADO, enEspera: "SIMULACION", hashEnEspera: 7 }],
    ["un último con un hash malo", { ...ESTADO, ultimo: { tarea: "SIMULACION", estado: "PUBLICADO", hash: "no" } }],
    ["una tarea desconocida", { ...ESTADO, enCurso: "OPERAR" }],
  ])("%s: RESPUESTA_INVALIDA", async (_nombre, estado) => {
    expect(await cliente(responder(200, estado)).estado()).toEqual({ ok: false, motivo: "RESPUESTA_INVALIDA" });
  });
});
