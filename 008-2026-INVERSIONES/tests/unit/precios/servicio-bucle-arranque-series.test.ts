// La tarea `series` al arrancar el bucle (hallazgo H-3): la huella `series` vive en un tmpfs que se vacía en cada reinicio y la corrida
// de las 18:00 solo llega el siguiente día hábil; por eso el bucle corre UNA vez `series` (solo SELECT, sin red) al arrancar, por el mismo
// corredor, de a un hijo, con el plazo de las demás y sin reintentos. Un fallo se registra y NO tumba el bucle ni cuenta como la corrida diaria.
// Reloj, corredor y temporizador falsos; huella en una carpeta temporal. Datos inventados.
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { crearBucle, iniciarBucle, type Dependencias, type Senales } from "../../../src/servicio-precios/bucle";
import { leerClaveValor } from "../../../src/servicio-precios/estado";
import { CONFIG_INTRADIA_POR_OMISION } from "../../../src/servicio-precios/intradia-configuracion";
import { PLAZO_TAREA_MS, type Corredor, type ResultadoTarea, type Tarea } from "../../../src/servicio-precios/tareas";

const cot = (texto: string): number => new Date(`${texto.replace(" ", "T")}:00-05:00`).getTime();
const carpeta = (): string => mkdtempSync(path.join(tmpdir(), "inv-008-precios-arranque-"));
const leer = (dir: string, nombre: string): Record<string, string> => leerClaveValor(readFileSync(path.join(dir, nombre), "utf8"));
const hasta = (condicion: () => boolean): Promise<void> =>
  vi.waitFor(
    () => {
      if (!condicion()) throw new Error("todavía no");
    },
    { timeout: 5_000, interval: 5 },
  );

type Llamada = { tarea: Tarea; args: readonly string[]; plazoMs: number };

/**
 * Corredor falso. `retener(tarea)` deja esa tarea abierta hasta soltarla; `lanza` hace que correr rechace;
 * `enVuelo` cuenta los hijos a la vez (el corredor real corre uno solo).
 */
function corredorFalso(codigos: Partial<Record<Tarea, string>> = {}, opciones: { retener?: (t: Tarea) => boolean; lanza?: boolean } = {}) {
  const llamadas: Llamada[] = [];
  const pendientes: Array<() => void> = [];
  let detenido = 0;
  let enVuelo = 0;
  let maxEnVuelo = 0;
  const corredor: Corredor = {
    async correr(tarea, args, plazoMs) {
      if (detenido > 0) return { tarea, codigo: "DETENIDO", duracionMs: 0 };
      llamadas.push({ tarea, args, plazoMs });
      enVuelo += 1;
      maxEnVuelo = Math.max(maxEnVuelo, enVuelo);
      try {
        if (opciones.lanza && tarea === "series") throw new Error("postgresql://usuario:clave-ficticia@base/db no debe salir al log");
        if (opciones.retener?.(tarea)) await new Promise<void>((ok) => pendientes.push(ok));
        return { tarea, codigo: codigos[tarea] ?? "0", duracionMs: 7 } satisfies ResultadoTarea;
      } finally {
        enVuelo -= 1;
      }
    },
    detener() {
      detenido += 1;
      for (const ok of pendientes.splice(0)) ok();
    },
  };
  return { corredor, llamadas, soltar: () => pendientes.shift()?.(), maxEnVuelo: () => maxEnVuelo, detenidos: () => detenido, tareas: () => llamadas.map((l) => l.tarea) };
}

function armar(opciones: { inicio?: string; codigos?: Partial<Record<Tarea, string>>; retener?: (t: Tarea) => boolean; lanza?: boolean; credencialOk?: boolean; intradia?: boolean } = {}) {
  let t = cot(opciones.inicio ?? "2027-01-08 10:00");
  const mensajes: string[] = [];
  const programados: Array<{ ms: number; cancelado: boolean }> = [];
  const falso = corredorFalso(opciones.codigos, { retener: opciones.retener, lanza: opciones.lanza });
  const deps: Dependencias = {
    dir: carpeta(),
    ahora: () => t,
    registrar: (m) => mensajes.push(m),
    corredor: falso.corredor,
    credencial: opciones.credencialOk === false ? { ok: false, estado: "SIN_SECRETO", motivo: "sin secreto" } : { ok: true },
    programar: (_fn, ms) => {
      const p = { ms, cancelado: false };
      programados.push(p);
      return () => (p.cancelado = true);
    },
    ...(opciones.intradia ? { intradia: { ...CONFIG_INTRADIA_POR_OMISION, encendido: true } } : {}),
  };
  return { deps, mensajes, programados, falso, ir: (texto: string) => (t = cot(texto)) };
}

describe("arranqueSeries · la tarea series corre una vez al arrancar", () => {
  it("corre SOLO series, sin argumentos y con el plazo de las demás tareas (15 min), una sola vez", async () => {
    const { deps, falso } = armar();
    const bucle = crearBucle(deps);
    await bucle.arranqueSeries();
    expect(falso.llamadas).toEqual([{ tarea: "series", args: [], plazoMs: PLAZO_TAREA_MS }]);
    expect(PLAZO_TAREA_MS).toBe(15 * 60_000);
  });

  it("solo una vez por bucle: un segundo llamado no vuelve a correr series", async () => {
    const { deps, falso } = armar();
    const bucle = crearBucle(deps);
    await bucle.arranqueSeries();
    await bucle.arranqueSeries();
    expect(falso.tareas()).toEqual(["series"]);
  });

  it("respeta el plazo inyectado (plazoMs) como la corrida diaria", async () => {
    const { deps, falso } = armar();
    await crearBucle({ ...deps, plazoMs: 4613 }).arranqueSeries();
    expect(falso.llamadas[0]).toMatchObject({ tarea: "series", plazoMs: 4613 });
  });

  it("lo registra en el log (código y duración), sin ultima-corrida ni candado", async () => {
    const { deps, mensajes } = armar();
    await crearBucle(deps).arranqueSeries();
    expect(mensajes.some((m) => m.includes("series") && m.includes("arranque") && m.includes("0"))).toBe(true);
    expect(existsSync(path.join(deps.dir, "ultima-corrida"))).toBe(false);
    expect(existsSync(path.join(deps.dir, "corrida.candado"))).toBe(false);
  });

  it("un fallo (1, TIEMPO, NO_ARRANCO, SENAL_SIGKILL) se registra con su código, no rechaza y no reintenta", async () => {
    for (const codigo of ["1", "2", "TIEMPO", "NO_ARRANCO", "SENAL_SIGKILL"]) {
      const { deps, mensajes, falso } = armar({ codigos: { series: codigo } });
      await expect(crearBucle(deps).arranqueSeries(), codigo).resolves.toBeUndefined();
      expect(falso.tareas(), codigo).toEqual(["series"]);
      expect(mensajes.some((m) => m.includes("series") && m.includes(codigo) && /falló|fallo/i.test(m)), codigo).toBe(true);
    }
  });

  it("si el corredor mismo rechaza, lo registra solo con el nombre del error (nunca el mensaje) y no rechaza", async () => {
    const { deps, mensajes } = armar({ lanza: true });
    await expect(crearBucle(deps).arranqueSeries()).resolves.toBeUndefined();
    expect(mensajes.some((m) => m.includes("series") && m.includes("Error"))).toBe(true);
    expect(mensajes.join("\n")).not.toContain("clave-ficticia");
  });

  it("un fallo NO cuenta como la corrida diaria: la de las 18:00 corre completa, con su ultima-corrida", async () => {
    const { deps, falso, ir } = armar({ inicio: "2027-01-08 17:58", codigos: { series: "1" } });
    const bucle = crearBucle(deps);
    await bucle.arranqueSeries();
    expect(existsSync(path.join(deps.dir, "ultima-corrida"))).toBe(false);
    ir("2027-01-08 18:00");
    await bucle.tic();
    await bucle.esperar();
    expect(falso.tareas()).toEqual(["series", "precios", "fondo", "dividendos", "trm", "series"]);
    expect(leer(deps.dir, "ultima-corrida")).toMatchObject({ modo: "bucle", resultado: "FALLO", series: "1" });
  });

  it("un arranque que sale bien tampoco consume la corrida de las 18:00 (la próxima sigue siendo la de las 18:00)", async () => {
    const { deps, falso, ir } = armar({ inicio: "2027-01-08 17:58" });
    const bucle = crearBucle(deps);
    await bucle.arranqueSeries();
    await bucle.tic();
    expect(leer(deps.dir, "bucle")).toMatchObject({ estado: "ESPERANDO", proxima: String(cot("2027-01-08 18:00") / 1000) });
    ir("2027-01-08 18:00");
    await bucle.tic();
    await bucle.esperar();
    expect(falso.tareas()).toEqual(["series", "precios", "fondo", "dividendos", "trm", "series"]);
  });

  it("el bucle sigue vivo tras un fallo del arranque: el latido se escribe y el estado no queda en un fallo", async () => {
    const { deps } = armar({ codigos: { series: "TIEMPO" } });
    const bucle = crearBucle(deps);
    await bucle.arranqueSeries();
    await bucle.tic();
    expect(leer(deps.dir, "bucle")).toMatchObject({ estado: "ESPERANDO" });
  });

  it("sin el secreto (o con una credencial ajena) no corre (la tarea necesita la base) y lo dice", async () => {
    const { deps, falso, mensajes } = armar({ credencialOk: false });
    await crearBucle(deps).arranqueSeries();
    expect(falso.llamadas).toEqual([]);
    expect(mensajes.some((m) => m.includes("series") && m.includes("SIN_SECRETO"))).toBe(true);
  });

  it("detenido antes de empezar: no lanza nada ni lo cuenta como un fallo", async () => {
    const { deps, falso, mensajes } = armar();
    const bucle = crearBucle(deps);
    await bucle.detener();
    await bucle.arranqueSeries();
    expect(falso.llamadas).toEqual([]);
    expect(mensajes.some((m) => /series.*fall/i.test(m))).toBe(false);
  });

  it("detener con el arranque en vuelo: detiene al hijo, espera y no lo cuenta como un fallo", async () => {
    const { deps, falso, mensajes } = armar({ retener: (t) => t === "series" });
    const bucle = crearBucle(deps);
    const arranque = bucle.arranqueSeries();
    await hasta(() => falso.llamadas.length === 1);
    await bucle.detener();
    await arranque;
    expect(falso.detenidos()).toBe(1);
    expect(mensajes.some((m) => /series.*fall/i.test(m))).toBe(false);
  });
});

describe("arranqueSeries · un hijo a la vez, sin pisar a las otras corridas", () => {
  it("la corrida de las 18:00 que llega con el arranque en vuelo espera a que termine (nunca dos hijos a la vez)", async () => {
    const { deps, falso, ir } = armar({ inicio: "2027-01-08 17:59", retener: (t) => t === "series" });
    const bucle = crearBucle(deps);
    const arranque = bucle.arranqueSeries();
    await hasta(() => falso.llamadas.length === 1);
    ir("2027-01-08 18:00");
    await bucle.tic();
    expect(leer(deps.dir, "bucle")).toMatchObject({ estado: "CORRIENDO" });
    await new Promise((r) => setTimeout(r, 30));
    expect(falso.tareas()).toEqual(["series"]);
    falso.soltar(); // termina el arranque
    await arranque;
    await hasta(() => falso.llamadas.length >= 2);
    falso.soltar(); // la series de la corrida diaria
    await bucle.esperar();
    expect(falso.tareas()).toEqual(["series", "precios", "fondo", "dividendos", "trm", "series"]);
    expect(falso.maxEnVuelo()).toBe(1);
  });

  it("con la corrida de las 18:00 en curso, el arranque espera su turno (un solo hijo a la vez)", async () => {
    const { deps, falso, ir } = armar({ inicio: "2027-01-08 17:59", retener: (t) => t === "precios" });
    const bucle = crearBucle(deps);
    ir("2027-01-08 18:00");
    await bucle.tic();
    await hasta(() => falso.llamadas.length === 1);
    const arranque = bucle.arranqueSeries();
    await new Promise((r) => setTimeout(r, 30));
    expect(falso.tareas()).toEqual(["precios"]);
    falso.soltar();
    await bucle.esperar();
    await arranque;
    expect(falso.tareas()).toEqual(["precios", "fondo", "dividendos", "trm", "series", "series"]);
    expect(falso.maxEnVuelo()).toBe(1);
  });

  it("con un ciclo intradía en curso, el arranque espera a que termine", async () => {
    const { deps, falso } = armar({ inicio: "2027-02-09 10:00", intradia: true, retener: (t) => t === "intradia" });
    const bucle = crearBucle(deps);
    const ciclo = bucle.cicloIntradia();
    await hasta(() => falso.llamadas.some((l) => l.tarea === "intradia"));
    const arranque = bucle.arranqueSeries();
    await new Promise((r) => setTimeout(r, 30));
    expect(falso.tareas().includes("series")).toBe(false);
    while (!falso.tareas().includes("series")) {
      falso.soltar();
      await new Promise((r) => setTimeout(r, 5));
    }
    await ciclo;
    await arranque;
    expect(falso.maxEnVuelo()).toBe(1);
    expect(falso.tareas().filter((x) => x === "series")).toHaveLength(1);
  });

  it("mientras el arranque está en vuelo, un ciclo intradía no arranca (queda para el siguiente tic)", async () => {
    const { deps, falso } = armar({ inicio: "2027-02-09 10:00", intradia: true, retener: (t) => t === "series" });
    const bucle = crearBucle(deps);
    const arranque = bucle.arranqueSeries();
    await hasta(() => falso.llamadas.length === 1);
    await bucle.cicloIntradia();
    expect(falso.tareas()).toEqual(["series"]);
    falso.soltar();
    await arranque;
    await bucle.cicloIntradia();
    expect(falso.tareas().filter((x) => x === "intradia").length).toBeGreaterThan(0);
    expect(falso.maxEnVuelo()).toBe(1);
  });
});

describe("iniciarBucle · lanza el arranque de series", () => {
  const senales = (): { s: Senales; emitir: (n: "SIGTERM" | "SIGINT") => void } => {
    const m = new Map<string, (senal: NodeJS.Signals) => void>();
    return { s: { once: (n, f) => void m.set(n, f), removeListener: () => undefined }, emitir: (n) => m.get(n)!(n) };
  };

  it("al arrancar corre series una vez, sin esperar a las 18:00, y no escribe ultima-corrida; el tic y el latido siguen", async () => {
    const { deps, falso } = armar({ inicio: "2027-01-08 10:00" });
    const { s, emitir } = senales();
    const fin = iniciarBucle(deps, s);
    await hasta(() => falso.llamadas.length === 1 && existsSync(path.join(deps.dir, "bucle")));
    expect(falso.llamadas).toEqual([{ tarea: "series", args: [], plazoMs: PLAZO_TAREA_MS }]);
    expect(existsSync(path.join(deps.dir, "ultima-corrida"))).toBe(false);
    emitir("SIGTERM");
    expect(await fin).toBe(0);
  });

  it("un fallo del arranque no tumba el bucle: sale con 0 al recibir la señal", async () => {
    const { deps, falso, mensajes } = armar({ codigos: { series: "1" } });
    const { s, emitir } = senales();
    const fin = iniciarBucle(deps, s);
    await hasta(() => mensajes.some((m) => m.includes("series") && /fall/i.test(m)));
    expect(falso.tareas()).toEqual(["series"]);
    emitir("SIGINT");
    expect(await fin).toBe(0);
  });

  it("SIGTERM con el arranque en vuelo: espera al hijo detenido y sale con 0", async () => {
    const { deps, falso } = armar({ retener: (t) => t === "series" });
    const { s, emitir } = senales();
    const fin = iniciarBucle(deps, s);
    await hasta(() => falso.llamadas.length === 1);
    emitir("SIGTERM");
    expect(await fin).toBe(0);
    expect(falso.detenidos()).toBe(1);
  });

  it("sin secreto: no corre series", async () => {
    const { deps, falso, mensajes } = armar({ credencialOk: false });
    const { s, emitir } = senales();
    const fin = iniciarBucle(deps, s);
    await hasta(() => existsSync(path.join(deps.dir, "bucle")));
    expect(falso.llamadas).toEqual([]);
    expect(mensajes.some((m) => m.includes("series"))).toBe(true);
    emitir("SIGTERM");
    await fin;
  });
});
