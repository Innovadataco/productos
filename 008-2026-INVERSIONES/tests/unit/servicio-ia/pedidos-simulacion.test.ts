// POST /analizar-simulacion del servicio inv-008-ia (frente C, C4): con el token, el cuerpo EXACTO `{"paquete"}`, el
// paquete releído con `leerPaquete` (adulterado: 400 SIN llamar a nada: ni a la configuración ni a la cola), y la
// respuesta enseguida: 202 con el lugar y el hash, o el descarte (403, 409 o 429). Datos inventados.
import { describe, expect, it, vi } from "vitest";
import { RUTA_ANALIZAR_SIMULACION } from "@/ia/config/sonda-servicio";
import { construirPaquete } from "@/ia/paquete";
import type { AnalisisDemanda, ResultadoPedido } from "@/servicio-ia/analisis";
import { crearAtencion, type PedidoHttp } from "@/servicio-ia/pedidos";
import { entradaDiario, entradaSimulacion } from "../ia/apoyo/hechos.ficticio";
import { VIGENTE_FICTICIA } from "../ia/config/apoyo/config.ficticio";

const TOKEN = "t0ken-FICTICIO_".repeat(3);
const PAQUETE = construirPaquete(entradaSimulacion());
const ESTADO_LIBRE = Object.freeze({ enCurso: null, enEspera: null, hashEnCurso: null, hashEnEspera: null, reintentarEnS: 0, ultimo: null });

function montar(resultado: ResultadoPedido = { ok: true, lugar: "EN_CURSO" }, hoy: string = PAQUETE.hoy) {
  const analisis: AnalisisDemanda = { pedir: vi.fn(async () => resultado), pedirSimulacion: vi.fn(async () => resultado), estado: vi.fn(() => ESTADO_LIBRE) };
  const leerConfig = vi.fn(async () => VIGENTE_FICTICIA);
  const sonda = { tipo: "DIRECTA" as const, identificar: vi.fn(), probar: vi.fn() };
  return { analisis, leerConfig, atender: crearAtencion({ token: TOKEN, leerConfig, sonda, analisis, hoyEnBogota: () => hoy }) };
}
const enviar = (cuerpo: unknown, extra: Partial<PedidoHttp> = {}): PedidoHttp => ({
  metodo: "POST", ruta: RUTA_ANALIZAR_SIMULACION, autorizacion: `Bearer ${TOKEN}`, cuerpo: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo), ...extra,
});
const copia = () => JSON.parse(JSON.stringify(PAQUETE)) as Record<string, unknown> & { hechos: Record<string, unknown>[] };

describe("la ruta", () => {
  it("es /analizar-simulacion (por configuración de la app: la constante es de sonda-servicio)", () => {
    expect(RUTA_ANALIZAR_SIMULACION).toBe("/analizar-simulacion");
  });

  it("sin el token exacto: 401 antes de mirar nada", async () => {
    const m = montar();
    for (const autorizacion of [undefined, "", `Bearer otro-token-que-no-es-el-del-servicio-4613`, TOKEN]) {
      expect(await m.atender(enviar({ paquete: PAQUETE }, { autorizacion }))).toEqual({ estado: 401, cuerpo: { error: "NO_AUTORIZADO" } });
    }
    expect(m.analisis.pedirSimulacion).not.toHaveBeenCalled();
  });

  it("solo POST: GET es 405", async () => {
    const m = montar();
    expect((await m.atender(enviar({ paquete: PAQUETE }, { metodo: "GET" }))).estado).toBe(405);
    expect(m.analisis.pedirSimulacion).not.toHaveBeenCalled();
  });
});

describe("aceptado y descartado", () => {
  it("aceptado: 202 con el lugar y el hash; la cola recibe el paquete releído", async () => {
    const m = montar();
    expect(await m.atender(enviar({ paquete: PAQUETE }))).toEqual({ estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_CURSO", hash: PAQUETE.hash } });
    expect(m.analisis.pedirSimulacion).toHaveBeenCalledTimes(1);
    expect(m.analisis.pedirSimulacion).toHaveBeenCalledWith(PAQUETE);
    const [recibido] = (m.analisis.pedirSimulacion as ReturnType<typeof vi.fn>).mock.calls[0] as [unknown];
    expect(Object.isFrozen(recibido)).toBe(true);
  });

  it("en espera: 202 con el lugar EN_ESPERA", async () => {
    const m = montar({ ok: true, lugar: "EN_ESPERA" });
    expect(await m.atender(enviar({ paquete: PAQUETE }))).toEqual({ estado: 202, cuerpo: { estado: "ACEPTADO", lugar: "EN_ESPERA", hash: PAQUETE.hash } });
  });

  it.each([
    [{ ok: false, motivo: "APAGADO" }, 403, { error: "ANALISIS_APAGADO" }],
    [{ ok: false, motivo: "TAREA_INACTIVA" }, 409, { error: "TAREA_INACTIVA" }],
    [{ ok: false, motivo: "OCUPADO" }, 429, { error: "OCUPADO" }],
    [{ ok: false, motivo: "ESPERA_MINIMA", reintentarEnS: 75 }, 429, { error: "ESPERA_MINIMA", reintentarEnS: 75 }],
  ] as const)("el descarte %j: %i", async (resultado, estado, cuerpo) => {
    expect(await montar(resultado as ResultadoPedido).atender(enviar({ paquete: PAQUETE }))).toEqual({ estado, cuerpo });
  });

  it("una excepción de la cola no sale: 500 con un código, sin el mensaje", async () => {
    const m = montar();
    (m.analisis.pedirSimulacion as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error("fila con 42.5"));
    const r = await m.atender(enviar({ paquete: PAQUETE }));
    expect(r).toEqual({ estado: 500, cuerpo: { error: "ERROR_INTERNO" } });
  });

  it("no se frena con el «uno a la vez» de identificar y probar", async () => {
    const m = montar();
    expect((await m.atender(enviar({ paquete: PAQUETE }))).estado).toBe(202);
    expect((await m.atender(enviar({ paquete: PAQUETE }))).estado).toBe(202);
  });
});

describe("el cuerpo y el paquete: 400 SIN llamar a nada", () => {
  const sinLlamar = (m: ReturnType<typeof montar>) => {
    expect(m.analisis.pedirSimulacion).not.toHaveBeenCalled();
    expect(m.analisis.pedir).not.toHaveBeenCalled();
    expect(m.leerConfig).not.toHaveBeenCalled();
  };

  it.each([
    ["no es JSON", "{no es json"],
    ["un arreglo", "[]"],
    ["null", "null"],
    ["vacío", "{}"],
    ["sin la clave paquete", { otro: 1 }],
    ["una clave de más", { paquete: null, tarea: "SIMULACION" }],
    ["el paquete mezclado con la tarea", { tarea: "SIMULACION" }],
  ])("el cuerpo %s: CUERPO_INVALIDO", async (_nombre, cuerpo) => {
    const m = montar();
    const r = await m.atender(enviar(typeof cuerpo === "string" ? cuerpo : cuerpo));
    expect(r).toEqual({ estado: 400, cuerpo: { error: "CUERPO_INVALIDO" } });
    sinLlamar(m);
  });

  it.each([
    ["el hash cambiado", (p: ReturnType<typeof copia>) => ({ ...p, hash: "0".repeat(64) })],
    ["un valor cambiado a mano con el hash de antes", (p: ReturnType<typeof copia>) => { p.hechos[1]!.valor = "99.9"; return p; }],
    ["una presentación cambiada", (p: ReturnType<typeof copia>) => { p.hechos[1]!.presentacion = "1,0 %"; return p; }],
    ["un rango cambiado", (p: ReturnType<typeof copia>) => { p.hechos[1]!.rango = "MODERADA"; return p; }],
    ["un hecho quitado", (p: ReturnType<typeof copia>) => ({ ...p, hechos: p.hechos.slice(0, -1) })],
    ["un campo de más en la raíz", (p: ReturnType<typeof copia>) => ({ ...p, lado: "COMPRAR" })],
    ["un campo de más en un hecho (el lado de la orden)", (p: ReturnType<typeof copia>) => { p.hechos[2]!.cantidad = "10"; return p; }],
    ["la versión de hechos", (p: ReturnType<typeof copia>) => ({ ...p, version: "hechos-v1" })],
    ["sin la versión", (p: ReturnType<typeof copia>) => { delete p.version; return p; }],
    ["un paquete que no es un objeto", () => "texto"],
    ["un paquete nulo", () => null],
  ])("un paquete adulterado (%s): PAQUETE_INVALIDO", async (_nombre, adulterar) => {
    const m = montar();
    expect(await m.atender(enviar({ paquete: adulterar(copia()) }))).toEqual({ estado: 400, cuerpo: { error: "PAQUETE_INVALIDO" } });
    sinLlamar(m);
  });

  it("M-2: un paquete de otro día de Bogotá (el de ayer, o uno futuro): PAQUETE_INVALIDO, antes de entrar a la cola", async () => {
    for (const hoy of ["2027-03-18", "2027-03-16", "2028-01-01"]) {
      const m = montar({ ok: true, lugar: "EN_CURSO" }, hoy);
      expect(await m.atender(enviar({ paquete: PAQUETE }))).toEqual({ estado: 400, cuerpo: { error: "PAQUETE_INVALIDO" } });
      sinLlamar(m);
    }
  });

  it("un paquete válido de otro tipo (DIARIO): PAQUETE_INVALIDO; por aquí solo entra SIMULACION", async () => {
    const m = montar();
    expect(await m.atender(enviar({ paquete: construirPaquete(entradaDiario()) }))).toEqual({ estado: 400, cuerpo: { error: "PAQUETE_INVALIDO" } });
    sinLlamar(m);
  });

  it("otra versión de los puntos: PAQUETE_INVALIDO", async () => {
    const m = montar();
    const otro = construirPaquete({ ...entradaSimulacion(), versionesCalculo: { puntos: "puntos-v0" } });
    expect(await m.atender(enviar({ paquete: otro }))).toEqual({ estado: 400, cuerpo: { error: "PAQUETE_INVALIDO" } });
    sinLlamar(m);
  });

  it("el control positivo: el mismo paquete sin adulterar sí pasa (la guarda muerde, no bloquea todo)", async () => {
    const m = montar();
    expect((await m.atender(enviar({ paquete: copia() }))).estado).toBe(202);
  });
});

describe("«Analizar» no puede pedir SIMULACION por su ruta", () => {
  it("POST /analizar con la tarea SIMULACION: 400 y no entra a la cola", async () => {
    const m = montar();
    const r = await m.atender({ metodo: "POST", ruta: "/analizar", autorizacion: `Bearer ${TOKEN}`, cuerpo: JSON.stringify({ tarea: "SIMULACION" }) });
    expect(r).toEqual({ estado: 400, cuerpo: { error: "CUERPO_INVALIDO" } });
    expect(m.analisis.pedir).not.toHaveBeenCalled();
    expect(m.analisis.pedirSimulacion).not.toHaveBeenCalled();
  });
});
