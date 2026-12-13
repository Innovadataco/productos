// Política de ritmo de la descarga de la historia (E2b-Y, plan §3): pausa fija, topes, reintentos, cortes y el tope
// diario con su contador en un archivo 600 que falla cerrado. Sin red ni reloj: `pedir` y `esperar` son dobles.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ESPERA_429_MS, ESPERAS_REINTENTO_MS, MAX_ESPECIES_CORRIDA, PAUSA_FIJA_MS, SALIDA_CORTE, TOPE_PEDIDOS_DIA, abrirContadorDia, pedirConPolitica,
  type RespuestaPolitica,
} from "@/precios/historia/politica";

const BIEN: RespuestaPolitica = { ok: true };
const falla = (codigo: string): RespuestaPolitica => ({ ok: false, codigo });

/** Un `pedir` que responde en orden lo dado; si se le pide de más, lanza (la prueba habría pedido de más). */
function guion(...respuestas: RespuestaPolitica[]) {
  let i = 0;
  const pedir = async (): Promise<RespuestaPolitica> => {
    const r = respuestas[i];
    i += 1;
    if (!r) throw new Error("se pidió de más");
    return r;
  };
  return { pedir, pedidos: () => i };
}
function esperas() {
  const ms: number[] = [];
  return { esperar: async (n: number) => void ms.push(n), ms };
}

describe("constantes de la política", () => {
  it("pausa fija de 10 s, 40 especies por corrida, reintentos a 30 y 60 s, 429 espera 5 min, tope de 160 y salida 7", () => {
    expect(PAUSA_FIJA_MS).toBe(10_000);
    expect(MAX_ESPECIES_CORRIDA).toBe(40);
    expect(ESPERAS_REINTENTO_MS).toEqual([30_000, 60_000]);
    expect(ESPERA_429_MS).toBe(300_000);
    expect(TOPE_PEDIDOS_DIA).toBe(160);
    expect(SALIDA_CORTE).toBe(7);
  });
});

describe("pedirConPolitica · reintentos", () => {
  it("un pedido bueno: un solo pedido, sin esperas ni corte", async () => {
    const g = guion(BIEN);
    const e = esperas();
    expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: BIEN, pedidos: 1, corte: null });
    expect(e.ms).toEqual([]);
  });

  for (const codigo of ["YAHOO_RED", "YAHOO_HTTP_500", "YAHOO_HTTP_502", "YAHOO_HTTP_503"]) {
    it(`${codigo}: un fallo y luego bien → reintenta a los 30 s`, async () => {
      const g = guion(falla(codigo), BIEN);
      const e = esperas();
      expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: BIEN, pedidos: 2, corte: null });
      expect(e.ms).toEqual([30_000]);
    });

    it(`${codigo}: tres fallos seguidos → 2 reintentos (30 s y 60 s) y la especie queda con ese código, sin corte`, async () => {
      const g = guion(falla(codigo), falla(codigo), falla(codigo));
      const e = esperas();
      expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: falla(codigo), pedidos: 3, corte: null });
      expect(e.ms).toEqual([30_000, 60_000]);
    });
  }

  it("un código que no es de red ni 5xx (404, formato, sin datos) no se reintenta", async () => {
    for (const codigo of ["YAHOO_HTTP_404", "YAHOO_FORMATO", "YAHOO_SIN_DATOS", "YAHOO_CON_SPLIT", "YAHOO_GRANULARIDAD", "YAHOO_MONEDA_NO_COP"]) {
      const g = guion(falla(codigo));
      const e = esperas();
      expect(await pedirConPolitica(g.pedir, e.esperar), codigo).toMatchObject({ resultado: falla(codigo), pedidos: 1, corte: null });
      expect(e.ms, codigo).toEqual([]);
    }
  });
});

describe("pedirConPolitica · 429 y cortes", () => {
  it("un 429 y luego bien: espera 5 min, reintenta una vez y sigue sin corte", async () => {
    const g = guion(falla("YAHOO_HTTP_429"), BIEN);
    const e = esperas();
    expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: BIEN, pedidos: 2, corte: null });
    expect(e.ms).toEqual([300_000]);
  });

  it("el segundo 429 seguido corta (con el código) y no se pide más", async () => {
    const g = guion(falla("YAHOO_HTTP_429"), falla("YAHOO_HTTP_429"));
    const e = esperas();
    expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: falla("YAHOO_HTTP_429"), pedidos: 2, corte: "YAHOO_HTTP_429" });
    expect(e.ms).toEqual([300_000]);
    expect(g.pedidos()).toBe(2);
  });

  for (const codigo of ["YAHOO_HTTP_401", "YAHOO_HTTP_403", "YAHOO_HTTP_999"]) {
    it(`${codigo} corta al primero: un pedido, sin esperas ni reintentos`, async () => {
      const g = guion(falla(codigo));
      const e = esperas();
      expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: falla(codigo), pedidos: 1, corte: codigo });
      expect(e.ms).toEqual([]);
    });
  }

  it("un 429 que se recupera con un fallo de red en medio: el fallo de red sigue su propia cuenta de reintentos", async () => {
    const g = guion(falla("YAHOO_HTTP_429"), falla("YAHOO_RED"), BIEN);
    const e = esperas();
    expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: BIEN, pedidos: 3, corte: null });
    expect(e.ms).toEqual([300_000, 30_000]);
  });

  for (const codigo of ["TOPE_DIARIO", "CONTADOR_ERROR"]) {
    it(`${codigo} corta al primero y no reintenta`, async () => {
      const g = guion(falla(codigo));
      const e = esperas();
      expect(await pedirConPolitica(g.pedir, e.esperar)).toMatchObject({ resultado: falla(codigo), pedidos: 1, corte: codigo });
      expect(e.ms).toEqual([]);
    });
  }
});


describe("pedirConPolitica · los 429 se cuentan por corrida (el tercero corta)", () => {
  it("cuenta los 429 de la especie en n429 (sin 429: 0)", async () => {
    expect((await pedirConPolitica(guion(BIEN).pedir, esperas().esperar)).n429).toBe(0);
    expect((await pedirConPolitica(guion(falla("YAHOO_HTTP_429"), BIEN).pedir, esperas().esperar)).n429).toBe(1);
    expect((await pedirConPolitica(guion(falla("YAHOO_HTTP_429"), falla("YAHOO_HTTP_429")).pedir, esperas().esperar)).n429).toBe(2);
  });

  it("con 2 de la corrida ya vistos, el primer 429 de esta especie es el tercero: corta sin esperar los 5 min", async () => {
    const g = guion(falla("YAHOO_HTTP_429"), BIEN);
    const e = esperas();
    expect(await pedirConPolitica(g.pedir, e.esperar, 2)).toMatchObject({ resultado: falla("YAHOO_HTTP_429"), pedidos: 1, corte: "YAHOO_HTTP_429", n429: 1 });
    expect(e.ms).toEqual([]);
    expect(g.pedidos()).toBe(1);
  });

  it("con 1 ya visto, un 429 que se recupera sigue sin corte; si vuelve a fallar con 429, corta (segundo seguido)", async () => {
    const e = esperas();
    expect(await pedirConPolitica(guion(falla("YAHOO_HTTP_429"), BIEN).pedir, e.esperar, 1)).toMatchObject({ corte: null, n429: 1 });
    expect(e.ms).toEqual([300_000]);
    expect(await pedirConPolitica(guion(falla("YAHOO_HTTP_429"), falla("YAHOO_HTTP_429")).pedir, esperas().esperar, 1)).toMatchObject({ corte: "YAHOO_HTTP_429", pedidos: 2 });
  });

  it("con 0 ya vistos todo sigue como antes: un 429 espera 5 min y reintenta", async () => {
    const e = esperas();
    expect(await pedirConPolitica(guion(falla("YAHOO_HTTP_429"), BIEN).pedir, e.esperar, 0)).toMatchObject({ corte: null });
    expect(e.ms).toEqual([300_000]);
  });
});

describe("abrirContadorDia · el tope diario, con su archivo 600 que falla cerrado", () => {
  const carpeta = () => mkdtempSync(path.join(tmpdir(), "inv-contador-ficticio-"));
  const HOY = "2026-12-08";
  const modo = (ruta: string) => statSync(ruta).mode & 0o777;

  it("sin archivo: lo crea 600 con la cuenta en cero del día", () => {
    const ruta = path.join(carpeta(), "contador");
    const r = abrirContadorDia(ruta, HOY);
    expect(r.ok && r.contador.pedidosHoy).toBe(0);
    expect(existsSync(ruta)).toBe(true);
    expect(modo(ruta)).toBe(0o600);
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 0\n`);
  });

  it("registrar cuenta cada pedido en el archivo y puedePedir se acaba al llegar al tope (160 por omisión)", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, `${HOY} 158\n`, { mode: 0o600 });
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(r.contador.pedidosHoy).toBe(158);
    expect(r.contador.puedePedir()).toBe(true);
    r.contador.registrar();
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 159\n`);
    expect(r.contador.puedePedir()).toBe(true);
    r.contador.registrar();
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 160\n`);
    expect(r.contador.puedePedir()).toBe(false);
    expect(r.contador.pedidosHoy).toBe(160);
    expect(modo(ruta)).toBe(0o600);
  });

  it("un tope propio se respeta", () => {
    const ruta = path.join(carpeta(), "contador");
    const r = abrirContadorDia(ruta, HOY, 2);
    if (!r.ok) throw new Error(r.codigo);
    r.contador.registrar();
    expect(r.contador.puedePedir()).toBe(true);
    r.contador.registrar();
    expect(r.contador.puedePedir()).toBe(false);
  });

  it("la cuenta de otro día no cuenta: el día nuevo empieza en cero", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, "2026-12-07 160\n", { mode: 0o600 });
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(r.contador.pedidosHoy).toBe(0);
    r.contador.registrar();
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 1\n`);
  });

  it("falla cerrado: permisos distintos de 600 (sin tocar el archivo)", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, `${HOY} 3\n`, { mode: 0o600 });
    chmodSync(ruta, 0o644);
    expect(abrirContadorDia(ruta, HOY)).toEqual({ ok: false, codigo: "CONTADOR_PERMISOS" });
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 3\n`);
  });

  for (const [nombre, texto] of [
    ["basura", "hola\n"], ["sin salto de línea final", `${HOY} 3`], ["cuenta negativa", `${HOY} -1\n`], ["cuenta con exponente", `${HOY} 1e3\n`],
    ["cuenta con ceros a la izquierda", `${HOY} 007\n`], ["dos líneas", `${HOY} 3\n${HOY} 4\n`], ["fecha mal formada", "08/12/2026 3\n"], ["vacío", ""],
    ["cuenta enorme", `${HOY} 99999999999999999999\n`],
  ] as const) {
    it(`falla cerrado: contenido inválido (${nombre})`, () => {
      const ruta = path.join(carpeta(), "contador");
      writeFileSync(ruta, texto, { mode: 0o600 });
      expect(abrirContadorDia(ruta, HOY)).toEqual({ ok: false, codigo: "CONTADOR_INVALIDO" });
    });
  }

  it("falla cerrado: una carpeta o un enlace simbólico no son un contador", () => {
    const dir = carpeta();
    const subcarpeta = path.join(dir, "es-carpeta");
    mkdirSync(subcarpeta, { mode: 0o700 });
    expect(abrirContadorDia(subcarpeta, HOY)).toEqual({ ok: false, codigo: "CONTADOR_NO_REGULAR" });
    const real = path.join(dir, "real");
    writeFileSync(real, `${HOY} 1\n`, { mode: 0o600 });
    const enlace = path.join(dir, "enlace");
    symlinkSync(real, enlace);
    expect(abrirContadorDia(enlace, HOY)).toEqual({ ok: false, codigo: "CONTADOR_NO_REGULAR" });
  });

  it("falla cerrado: si no puede crear el archivo (la carpeta no existe)", () => {
    expect(abrirContadorDia(path.join(carpeta(), "no-existe", "contador"), HOY)).toEqual({ ok: false, codigo: "CONTADOR_ESCRITURA" });
  });

  it("falla cerrado al registrar: si no se puede escribir, registrar lanza y no cuenta en silencio", () => {
    const dir = carpeta();
    const ruta = path.join(dir, "contador");
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(existsSync(ruta)).toBe(true);
    chmodSync(dir, 0o500);
    try {
      expect(() => r.contador.registrar()).toThrow();
    } finally {
      chmodSync(dir, 0o700);
    }
    expect(r.contador.pedidosHoy).toBe(0);
  });

  it("registrar escribe de forma atómica: un temporal 600 en la misma carpeta y rename (el archivo cambia de inodo y no queda ningún temporal)", () => {
    const dir = carpeta();
    const ruta = path.join(dir, "contador");
    writeFileSync(ruta, `${HOY} 5\n`, { mode: 0o600 });
    const antes = statSync(ruta).ino;
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    r.contador.registrar();
    expect(statSync(ruta).ino).not.toBe(antes);
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 6\n`);
    expect(modo(ruta)).toBe(0o600);
    expect(readdirSync(dir)).toEqual(["contador"]);
  });

  it("si no se puede crear el temporal (carpeta sin escritura), registrar lanza y el contador queda como estaba", () => {
    const dir = carpeta();
    const ruta = path.join(dir, "contador");
    writeFileSync(ruta, `${HOY} 5\n`, { mode: 0o600 });
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    chmodSync(dir, 0o500);
    try {
      expect(() => r.contador.registrar()).toThrow();
      expect(() => r.contador.cortar()).toThrow();
    } finally {
      chmodSync(dir, 0o700);
    }
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 5\n`);
    expect(r.contador.pedidosHoy).toBe(5);
    expect(r.contador.puedePedir()).toBe(true);
  });
});

describe("abrirContadorDia · la marca de corte del día", () => {
  const carpeta = () => mkdtempSync(path.join(tmpdir(), "inv-corte-ficticio-"));
  const HOY = "2026-12-08";

  it("un contador nuevo no está cortado", () => {
    const r = abrirContadorDia(path.join(carpeta(), "contador"), HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(r.contador.corteHoy).toBe(false);
    expect(r.contador.puedePedir()).toBe(true);
  });

  it("cortar() escribe «AAAA-MM-DD CORTE» (600) y puedePedir() es falso desde ya, aunque falte mucho para el tope", () => {
    const ruta = path.join(carpeta(), "contador");
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    r.contador.registrar();
    r.contador.cortar();
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} CORTE\n`);
    expect(statSync(ruta).mode & 0o777).toBe(0o600);
    expect(r.contador.corteHoy).toBe(true);
    expect(r.contador.puedePedir()).toBe(false);
  });

  it("al reabrir el mismo día: sigue cortado, puedePedir() es falso todo el día", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, `${HOY} CORTE\n`, { mode: 0o600 });
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(r.contador.corteHoy).toBe(true);
    expect(r.contador.puedePedir()).toBe(false);
  });

  it("al día siguiente el contador arranca de nuevo: sin corte, en cero, y registrar escribe el día nuevo", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, "2026-12-07 CORTE\n", { mode: 0o600 });
    const r = abrirContadorDia(ruta, HOY);
    if (!r.ok) throw new Error(r.codigo);
    expect(r.contador.corteHoy).toBe(false);
    expect(r.contador.pedidosHoy).toBe(0);
    expect(r.contador.puedePedir()).toBe(true);
    r.contador.registrar();
    expect(readFileSync(ruta, "utf8")).toBe(`${HOY} 1\n`);
  });

  for (const [nombre, texto] of [
    ["CORTE sin fecha", "CORTE\n"], ["corte en minúsculas", `${HOY} corte\n`], ["CORTE sin salto de línea", `${HOY} CORTE`],
    ["CORTE con cuenta", `${HOY} CORTE 3\n`], ["CORTE doble", `${HOY} CORTE\n${HOY} CORTE\n`], ["CORTE con espacio al final", `${HOY} CORTE \n`],
  ] as const) {
    it(`falla cerrado: formato inválido (${nombre})`, () => {
      const ruta = path.join(carpeta(), "contador");
      writeFileSync(ruta, texto, { mode: 0o600 });
      expect(abrirContadorDia(ruta, HOY)).toEqual({ ok: false, codigo: "CONTADOR_INVALIDO" });
    });
  }

  it("con la marca de corte y 600, pero 644: falla cerrado por permisos", () => {
    const ruta = path.join(carpeta(), "contador");
    writeFileSync(ruta, `${HOY} CORTE\n`, { mode: 0o600 });
    chmodSync(ruta, 0o644);
    expect(abrirContadorDia(ruta, HOY)).toEqual({ ok: false, codigo: "CONTADOR_PERMISOS" });
  });
});
