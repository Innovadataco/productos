/** Quién crea la comprobación de la clave: las ocho casillas del alta y del comando `clave:comprobar`. */
import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, test } from "vitest";
import { abreComprobacion, sellarComprobacion } from "@/cifrado/comprobacion";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";
import type { Llavero } from "@/cifrado/llavero";
import { altaEnTransaccion } from "@/comandos/alta";
import { leerArgumentos } from "@/comandos/argumentos";
import { CUENTAS_OCUPADAS } from "@/comandos/candado";
import { comprobarClaveEnTransaccion } from "@/comandos/clave";
import { despachar } from "@/comandos/despacho";
import type { Transaccion } from "@/db/con-cliente";

const llaveroDe = (clave = randomBytes(32)): Llavero => ({ activa: "v1", claves: new Map([["v1", clave]]) });
const LLAVERO = llaveroDe();
const OTRO = llaveroDe();
const MIGRADOR = { actual: "vs010_migrador", sesion: "vs010_migrador", rolsuper: false, rolbypassrls: false };
const DATOS = { nombre: "Cliente Ficticio", correo: "ejecutivo@ejemplo.example", rol: "ejecutivo" };

interface Llave {
  readonly cliente: string;
  readonly sobre: unknown;
  readonly kid: string;
}

const llaveCon = (llavero: Llavero): Llave => {
  const cliente = randomUUID();
  return { cliente, sobre: generarLlaveCliente(cliente, 1, llavero).sobre, kid: llavero.activa };
};
const destruida = (kid = "v1"): Llave => ({ cliente: randomUUID(), sobre: null, kid });

interface Mundo {
  readonly llaves?: readonly Llave[];
  readonly comprobacion?: Llavero;
  readonly ocupada?: boolean;
}

/** Una base falsa que anota en orden cada sentencia y guarda las comprobaciones que se insertan. */
function crearBase({ llaves = [], comprobacion, ocupada = false }: Mundo = {}) {
  const pasos: string[] = [];
  const guardadas = new Map<string, unknown>(
    comprobacion ? [["v1", sellarComprobacion("v1", comprobacion)]] : [],
  );
  const correr = async (partes: TemplateStringsArray, ...valores: unknown[]) => {
    const sql = partes.join("?").replace(/\s+/g, " ").trim();
    pasos.push(sql);
    if (ocupada && sql.includes("vs010:clave_maestra")) {
      throw Object.assign(new Error("inventado"), { meta: { code: "55P03" } });
    }
    if (sql.includes("pg_roles")) return [MIGRADOR];
    if (sql.startsWith("INSERT INTO clave_maestra_comprobacion")) {
      guardadas.set(String(valores[0]), JSON.parse(String(valores[1])));
      return 1;
    }
    if (sql.includes("FROM clave_maestra_comprobacion")) {
      const sobre = guardadas.get(String(valores[0]));
      return sobre ? [{ sobre }] : [];
    }
    if (sql.includes("FROM llave_cliente")) {
      return llaves.filter((l) => l.sobre !== null && l.kid === valores[0])
        .map((l) => ({ cliente: l.cliente, version: 1, sobre: l.sobre }));
    }
    if (sql.includes("FROM usuario")) return [];
    return sql.startsWith("SELECT") || sql.startsWith("SET") ? [] : 1;
  };
  const tx = { $queryRaw: correr, $executeRaw: correr } as unknown as Transaccion;
  const escrituras = () => pasos.filter((p) => p.startsWith("INSERT"));
  return { tx, pasos, guardadas, escrituras };
}

describe("cliente:alta", () => {
  test("sin comprobación y sin llaves: la crea junto con la primera llave", async () => {
    const base = crearBase();
    await altaEnTransaccion(base.tx, DATOS, LLAVERO);
    expect(abreComprobacion("v1", base.guardadas.get("v1"), LLAVERO)).toBe(true);
    expect(base.escrituras().filter((s) => /INTO (llave_cliente|clave_maestra)/.test(s))).toHaveLength(2);
  });

  test("las llaves destruidas no cuentan como llaves", async () => {
    const base = crearBase({ llaves: [destruida(), destruida()] });
    await altaEnTransaccion(base.tx, DATOS, LLAVERO);
    expect(base.guardadas.has("v1")).toBe(true);
  });

  test("sin comprobación y con llaves: se niega, manda a clave:comprobar y no escribe nada", async () => {
    const base = crearBase({ llaves: [llaveCon(LLAVERO)] });
    await expect(altaEnTransaccion(base.tx, DATOS, LLAVERO)).rejects.toThrow(/clave:comprobar/);
    expect(base.escrituras()).toEqual([]);
  });

  test("de las llaves que ya hay solo pregunta si existen: no pide los sobres ni las abre", async () => {
    const base = crearBase({ llaves: [llaveCon(LLAVERO)] });
    await expect(altaEnTransaccion(base.tx, DATOS, LLAVERO)).rejects.toThrow(/clave:comprobar/);
    const sobreLlaves = base.pasos.filter((p) => p.includes("FROM llave_cliente"));
    expect(sobreLlaves).toEqual([expect.stringMatching(/^SELECT 1 AS uno FROM llave_cliente .* LIMIT 1$/)]);
  });

  test("con comprobación que abre: alta normal, sin crear otra", async () => {
    const base = crearBase({ comprobacion: LLAVERO, llaves: [llaveCon(LLAVERO)] });
    await altaEnTransaccion(base.tx, DATOS, LLAVERO);
    expect(base.escrituras().some((s) => s.includes("clave_maestra"))).toBe(false);
    expect(base.escrituras().some((s) => s.includes("INTO llave_cliente"))).toBe(true);
  });

  test("con comprobación que no abre: se niega sin escribir nada", async () => {
    const base = crearBase({ comprobacion: LLAVERO });
    await expect(altaEnTransaccion(base.tx, DATOS, OTRO)).rejects.toThrow(/no abre/);
    expect(base.escrituras()).toEqual([]);
  });

  test.each([false, true])("pone el plazo y toma el candado antes de mirar (administrador: %s)", async (administrador) => {
    const base = crearBase();
    await altaEnTransaccion(base.tx, { ...DATOS, administrador }, LLAVERO);
    const en = (trozo: string) => base.pasos.findIndex((p) => p.includes(trozo));
    expect(en("lock_timeout")).toBeGreaterThanOrEqual(0);
    expect(en("lock_timeout")).toBeLessThan(en("vs010:clave_maestra"));
    expect(en("vs010:clave_maestra")).toBeLessThan(en("FROM clave_maestra_comprobacion"));
    expect(en("vs010:clave_maestra")).toBeLessThan(en("FROM usuario"));
    // El mismo orden que `cuenta:alta-admin`: los administradores primero.
    if (administrador) expect(en("LOCK TABLE")).toBeLessThan(en("vs010:clave_maestra"));
  });

  test("con el candado ocupado, el mensaje de los comandos", async () => {
    const base = crearBase({ ocupada: true });
    await expect(altaEnTransaccion(base.tx, DATOS, LLAVERO)).rejects.toThrow(CUENTAS_OCUPADAS);
    expect(base.escrituras()).toEqual([]);
  });
});

describe("clave:comprobar", () => {
  test("sin comprobación y sin llaves: no la crea, no hay con qué comparar", async () => {
    const base = crearBase({ llaves: [destruida()] });
    await expect(comprobarClaveEnTransaccion(base.tx, {}, LLAVERO)).resolves.toEqual({
      version: "v1", resultado: "sin_llaves", llavesQueAbren: 0,
    });
    expect(base.escrituras()).toEqual([]);
  });

  test("sin comprobación y con llaves: la crea solo si abren todas las vivas", async () => {
    const base = crearBase({ llaves: [llaveCon(LLAVERO), llaveCon(LLAVERO), destruida()] });
    await expect(comprobarClaveEnTransaccion(base.tx, {}, LLAVERO)).resolves.toEqual({
      version: "v1", resultado: "creada", llavesQueAbren: 2,
    });
    expect(abreComprobacion("v1", base.guardadas.get("v1"), LLAVERO)).toBe(true);
  });

  test("con una que no abre: no crea nada y dice cuántas abren y de quién son las otras", async () => {
    const mala = llaveCon(OTRO);
    const base = crearBase({ llaves: [llaveCon(LLAVERO), mala] });
    const informe = await comprobarClaveEnTransaccion(base.tx, {}, LLAVERO);
    expect(informe).toEqual({
      version: "v1", resultado: "llaves_que_no_abren", llavesQueAbren: 1, clientesQueNoAbren: [mala.cliente],
    });
    expect(base.escrituras()).toEqual([]);
    expect(JSON.stringify(informe)).not.toContain((mala.sobre as { ct: string }).ct);
  });

  test("una fila de v1 con el sobre de otra versión cargada no prueba la v1", async () => {
    const llavero = { activa: "v1", claves: new Map([...LLAVERO.claves, ["v2", randomBytes(32)]]) };
    const cruzada = { ...llaveCon({ ...llavero, activa: "v2" }), kid: "v1" };
    const base = crearBase({ llaves: [cruzada] });
    await expect(comprobarClaveEnTransaccion(base.tx, {}, llavero)).resolves.toMatchObject({
      resultado: "llaves_que_no_abren", llavesQueAbren: 0, clientesQueNoAbren: [cruzada.cliente],
    });
    expect(base.escrituras()).toEqual([]);
  });

  test("con comprobación que abre: dice que ya está y no escribe", async () => {
    const base = crearBase({ comprobacion: LLAVERO, llaves: [llaveCon(LLAVERO)] });
    await expect(comprobarClaveEnTransaccion(base.tx, {}, LLAVERO)).resolves.toEqual({
      version: "v1", resultado: "ya_comprobada", llavesQueAbren: 1,
    });
    expect(base.escrituras()).toEqual([]);
  });

  test("con comprobación que no abre: se niega sin escribir", async () => {
    const llave = llaveCon(LLAVERO);
    const base = crearBase({ comprobacion: LLAVERO, llaves: [llave] });
    await expect(comprobarClaveEnTransaccion(base.tx, {}, OTRO)).resolves.toEqual({
      version: "v1", resultado: "comprobacion_no_abre", llavesQueAbren: 0, clientesQueNoAbren: [llave.cliente],
    });
    expect(base.escrituras()).toEqual([]);
  });

  test("admite otra versión cargada y pone el candado antes de mirar", async () => {
    const llavero = { activa: "v1", claves: new Map([...LLAVERO.claves, ["v2", randomBytes(32)]]) };
    const llave = llaveCon({ ...llavero, activa: "v2" });
    const base = crearBase({ llaves: [llave] });
    await expect(comprobarClaveEnTransaccion(base.tx, { version: "v2" }, llavero)).resolves.toMatchObject({
      version: "v2", resultado: "creada", llavesQueAbren: 1,
    });
    const en = (trozo: string) => base.pasos.findIndex((p) => p.includes(trozo));
    expect(en("lock_timeout")).toBeLessThan(en("vs010:clave_maestra"));
    expect(en("vs010:clave_maestra")).toBeLessThan(en("FROM clave_maestra_comprobacion"));
  });

  test.each(["v9", "1", "v0", ""])("una versión que no está cargada o mal escrita (%j) se rechaza", async (version) => {
    const base = crearBase();
    await expect(comprobarClaveEnTransaccion(base.tx, { version }, LLAVERO)).rejects.toThrow(/versión/);
    expect(base.escrituras()).toEqual([]);
  });

  test("con el candado ocupado, el mensaje de los comandos", async () => {
    await expect(comprobarClaveEnTransaccion(crearBase({ ocupada: true }).tx, {}, LLAVERO))
      .rejects.toThrow(CUENTAS_OCUPADAS);
  });
});

describe("la orden", () => {
  test("con y sin --version", () => {
    expect(leerArgumentos(["clave-comprobar"])).toEqual({ comando: "clave-comprobar", datos: {} });
    expect(leerArgumentos(["clave-comprobar", "--version", "v2"]))
      .toEqual({ comando: "clave-comprobar", datos: { version: "v2" } });
    expect(() => leerArgumentos(["clave-comprobar", "--otra"])).toThrow(/Uso/);
  });

  test.each([
    ["creada", { llaves: [llaveCon(LLAVERO)] }, 0],
    ["sin_llaves", {}, 1],
    ["ya_comprobada", { comprobacion: LLAVERO }, 0],
    ["llaves_que_no_abren", { llaves: [llaveCon(OTRO)] }, 1],
    ["comprobacion_no_abre", { comprobacion: OTRO }, 1],
  ] as const)("%s: escribe el JSON y sale con su código", async (resultado, mundo, codigo) => {
    const base = crearBase(mundo);
    const escrito: string[] = [];
    const salida = await despachar({ comando: "clave-comprobar", datos: {} }, {
      env: {}, llavero: () => LLAVERO, leerNumero: async () => "", avisar: () => {},
      escribir: (t) => escrito.push(t), transaccion: (fn) => fn(base.tx),
    });
    expect(salida).toBe(codigo);
    expect(JSON.parse(escrito.join(""))).toMatchObject({ version: "v1", resultado });
  });
});
