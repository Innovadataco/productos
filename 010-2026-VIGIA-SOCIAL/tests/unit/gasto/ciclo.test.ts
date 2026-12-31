import { describe, expect, test } from "vitest";
import { ejecutarCiclo, type Leer } from "@/gasto/ciclo";
import type { EstadoCiclo } from "@/gasto/freno";
import * as errores from "@/x/errores";
import { AJUSTES, INICIO, montarCiclo } from "./apoyo/montaje";

const enMin = (min: number) => new Date(INICIO.getTime() + min * 60_000);
const tras = (fallas: number): EstadoCiclo => ({ pausa: { fallas, hasta: INICIO, motivo: "caida" }, freno: null });

/** Lectura de mentira: reserva y confirma, o falla con el error del guion. */
function guion(...pasos: (Error | "bien")[]) {
  const modos: string[] = [];
  const leer: Leer<string> = async (modo) => {
    const paso = pasos[modos.length] ?? "bien";
    modos.push(modo);
    if (paso !== "bien") throw paso;
    return modo;
  };
  return { leer, modos };
}

/** Deja dudoso el límite entero, como haría una lectura cortada. */
async function frenar(m: ReturnType<typeof montarCiclo>) {
  const reserva = await m.contador.para("normal").reservar(AJUSTES.limiteDudosoMicroUsd);
  await reserva?.darPorGastado();
}

describe("ejecutarCiclo", () => {
  test("un ciclo bueno lee normal y dice el fin del ciclo de cobro", async () => {
    const m = montarCiclo();
    const g = guion();
    expect(await ejecutarCiclo(m.deps, g.leer)).toEqual({
      resultado: "leido",
      valor: "normal",
      situacion: { modo: "normal", motivo: null, hasta: null, finDeCiclo: new Date("2030-01-07T00:00:00.000Z") },
    });
  });

  test("tres fallas seguidas pausan y mientras tanto no se lee", async () => {
    const m = montarCiclo();
    const g = guion(...[1, 2, 3].map(() => new errores.ErrorXNoDisponible()));
    for (let i = 0; i < 3; i += 1) await ejecutarCiclo(m.deps, g.leer);
    m.avanzar();
    const r = await ejecutarCiclo(m.deps, g.leer);
    expect(r.resultado).toBe("no_toca");
    expect(r.situacion).toMatchObject({ modo: "esperar", motivo: "caida", hasta: enMin(30) });
    expect(g.modos).toHaveLength(3);
  });

  test("tras la pausa sondea y, si sale bien, sigue el ciclo normal", async () => {
    const m = montarCiclo({ estado: tras(3) });
    const g = guion();
    const r = await ejecutarCiclo(m.deps, g.leer);
    expect(g.modos).toEqual(["sondeo", "normal"]);
    expect(r.resultado).toBe("leido");
    expect(m.estado().pausa).toEqual({ fallas: 0, hasta: null, motivo: null });
  });

  test("el sondeo bueno no pone las fallas en cero", async () => {
    const m = montarCiclo({ estado: tras(3) });
    const g = guion("bien", new errores.ErrorXNoDisponible());
    await ejecutarCiclo(m.deps, g.leer);
    expect(m.estado().pausa).toEqual({ fallas: 4, hasta: enMin(60), motivo: "caida" });
  });

  test("un sondeo que falla dobla la pausa y no sigue", async () => {
    const m = montarCiclo({ estado: tras(3) });
    const g = guion(new errores.ErrorXRespuestaInvalida());
    const r = await ejecutarCiclo(m.deps, g.leer);
    expect(r.resultado).toBe("falla");
    expect(g.modos).toEqual(["sondeo"]);
    expect(m.estado().pausa).toEqual({ fallas: 4, hasta: enMin(60), motivo: "respuesta_invalida" });
  });

  test("con freno, el sondeo bueno no sigue ni reinicia", async () => {
    const m = montarCiclo();
    await frenar(m);
    const g = guion();
    expect((await ejecutarCiclo(m.deps, g.leer)).situacion).toMatchObject({ motivo: "freno", hasta: enMin(30) });
    m.avanzar(30);
    const r = await ejecutarCiclo(m.deps, g.leer);
    expect(r.resultado).toBe("sondeo_bueno");
    expect(r.situacion).toMatchObject({ modo: "esperar", motivo: "freno", hasta: enMin(90) });
    expect(g.modos).toEqual(["sondeo"]);
  });

  test("el freno se levanta al día siguiente", async () => {
    const m = montarCiclo();
    await frenar(m);
    await ejecutarCiclo(m.deps, guion().leer);
    m.avanzar(24 * 60);
    const g = guion();
    await ejecutarCiclo(m.deps, g.leer);
    expect(g.modos).toEqual(["normal"]);
  });

  test("si la negó el freno, dice freno", async () => {
    const m = montarCiclo();
    const r = await ejecutarCiclo(m.deps, async (_modo, contador) => {
      await frenar(m);
      if ((await contador.reservar(1)) === null) throw new errores.ErrorXSinSaldo();
    });
    expect(r.resultado).toBe("freno");
    expect(r.situacion).toMatchObject({ modo: "esperar", motivo: "freno", hasta: enMin(30) });
  });

  test("si la negó el tope, dice tope de gasto hasta el fin del ciclo", async () => {
    const m = montarCiclo({ topeMicroUsd: 0 });
    const r = await ejecutarCiclo(m.deps, async (_modo, contador) => {
      if ((await contador.reservar(1)) === null) throw new errores.ErrorXSinSaldo();
    });
    const fin = new Date("2030-01-07T00:00:00.000Z");
    expect(r.resultado).toBe("tope_de_gasto");
    expect(r.situacion).toEqual({ modo: "esperar", motivo: "tope_de_gasto", hasta: fin, finDeCiclo: fin });
  });

  test("un sondeo negado por el tope no cuenta como falla", async () => {
    const m = montarCiclo({ estado: tras(3) });
    const r = await ejecutarCiclo(m.deps, guion(new errores.ErrorXSinSaldo()).leer);
    expect(r.resultado).toBe("tope_de_gasto");
    expect(m.estado().pausa).toEqual(tras(3).pausa);
  });

  test("un límite de X espera lo que pide, sin contar falla", async () => {
    const m = montarCiclo();
    await ejecutarCiclo(m.deps, guion(new errores.ErrorXLimite(enMin(12))).leer);
    expect(m.estado().pausa).toEqual({ fallas: 0, hasta: enMin(12), motivo: "limite" });
  });

  test.each([
    ["cancelado", new errores.ErrorXCancelado()],
    ["de configuración", new errores.ErrorXConfiguracion()],
    ["de paginación repetida", new errores.ErrorXPaginacionRepetida()],
  ])("un error %s se vuelve a lanzar y no cambia la pausa, tampoco en un sondeo", async (_nombre, error) => {
    for (const estado of [tras(1), tras(3)]) {
      const m = montarCiclo({ estado });
      await expect(ejecutarCiclo(m.deps, guion(error).leer)).rejects.toBe(error);
      expect(m.estado().pausa).toEqual(estado.pausa);
    }
  });

  test.each([
    [1, 2, INICIO],
    [3, 4, enMin(60)],
  ])("un error desconocido con %i falla(s) cuenta como «interno» y se vuelve a lanzar", async (antes, fallas, hasta) => {
    const m = montarCiclo({ estado: tras(antes) });
    const error = new Error("la base no responde");
    await expect(ejecutarCiclo(m.deps, guion(error).leer)).rejects.toBe(error);
    expect(m.estado().pausa).toMatchObject({ fallas, motivo: fallas < 3 ? null : "interno" });
    if (fallas >= 3) expect(m.estado().pausa.hasta).toEqual(hasta);
  });

  test("en un sondeo, otro neutro no restaura: queda la pausa anotada", async () => {
    const m = montarCiclo({ estado: tras(3) });
    const error = new errores.ErrorXPeticionRechazada(400);
    await expect(ejecutarCiclo({ ...m.deps, teniaCursor: () => true }, guion(error).leer)).rejects.toBe(error);
    expect(m.estado().pausa).toMatchObject({ fallas: 4, hasta: enMin(60) });
  });

  test("un rechazo con cursor se vuelve a lanzar para el recorrido", async () => {
    const m = montarCiclo();
    const error = new errores.ErrorXPeticionRechazada(400);
    const deps = { ...m.deps, teniaCursor: () => true };
    await expect(ejecutarCiclo(deps, guion(error).leer)).rejects.toBe(error);
    expect(m.estado().pausa.fallas).toBe(0);
  });

  test.each([undefined, 0, 32])("con el día de ciclo %s no lee y lo dice", async (diaDeCiclo) => {
    const m = montarCiclo({ ajustes: { diaDeCiclo } });
    const g = guion();
    expect(await ejecutarCiclo(m.deps, g.leer)).toEqual({
      resultado: "sin_dia_de_ciclo",
      situacion: { modo: "esperar", motivo: "sin_dia_de_ciclo", hasta: null, finDeCiclo: null },
    });
    expect(g.modos).toEqual([]);
  });
});

describe("contador en memoria", () => {
  test("cambiar el día a mitad del ciclo no trae un total nuevo", async () => {
    let dia = 7;
    const { crearContadorMemoria } = await import("./apoyo/contador-memoria");
    const m = crearContadorMemoria({
      ahora: () => INICIO,
      topeMicroUsd: 10,
      limiteDudosoMicroUsd: 100,
      diaDeCiclo: () => dia,
    });
    await m.contador.para("normal").reservar(10);
    dia = 2;
    expect(await m.contador.para("normal").reservar(1)).toBeNull();
  });
});

describe("guardar falla mientras se atiende otro error", () => {
  test.each([
    ["de X", new errores.ErrorXNoDisponible()],
    ["ajeno", new errores.ErrorXCancelado()],
    ["desconocido", new Error("la base no guarda la página")],
    ["de saldo", new errores.ErrorXSinSaldo()],
  ])("se lanza el original (%s) y el segundo se registra sin su mensaje", async (_nombre, original) => {
    const m = montarCiclo();
    let roto = false;
    const guardado = new TypeError("fila con texto de un tercero");
    const repositorio = {
      leer: m.deps.repositorio.leer,
      guardar: async (e: EstadoCiclo) => {
        if (roto) throw guardado;
        await m.deps.repositorio.guardar(e);
      },
    };
    const leer = async () => {
      roto = true;
      throw original;
    };
    await expect(ejecutarCiclo({ ...m.deps, repositorio }, leer)).rejects.toBe(original);
    expect(m.registrado).toEqual([["no se pudo anotar el fallo de la lectura", { error: "TypeError" }]]);
  });
});

test("sondeo: si el tope negó la primera reserva, insistir no la convierte en «caida»", async () => {
  const m = montarCiclo({ estado: tras(3), topeMicroUsd: 0 });
  const r = await ejecutarCiclo(m.deps, async (_modo, contador) => {
    await contador.reservar(1);
    if ((await contador.reservar(1)) === null) throw new errores.ErrorXSinSaldo();
  });
  expect(r.resultado).toBe("tope_de_gasto");
  expect(m.estado().pausa).toEqual(tras(3).pausa);
});
