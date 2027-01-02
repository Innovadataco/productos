/**
 * Candado de la base del recorrido conectado: sale de VIGIA_URL_RECORRIDO, sin omisión, y solo vale una base local
 * `vigia_entrada_test`. Ningún error muestra la URL ni la clave. No se conecta a nada.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const VARIABLE = "VIGIA_URL_RECORRIDO";
const CLAVE = "clave-inventada-del-recorrido";
const url = (host = "127.0.0.1", base = "vigia_entrada_test", resto = "", protocolo = "postgresql:"): string =>
  `${protocolo}//arranque_inventado:${CLAVE}@${host}:1/${base}${resto}`;

const entorno = () => import("../../e2e-conectada/apoyo/entorno");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv(VARIABLE, url());
});
afterEach(() => vi.unstubAllEnvs());

function motivoDe(hacer: () => unknown): string {
  try {
    hacer();
  } catch (error) {
    return error instanceof Error ? inspect(error, { showHidden: true }) : String(error);
  }
  throw new Error("Se esperaba un rechazo.");
}

describe("baseDelRecorrido", () => {
  test.each([
    ["localhost", "postgresql:"],
    ["127.0.0.1", "postgres:"],
    ["[::1]", "postgresql:"],
  ])("admite %s con %s", async (host, protocolo) => {
    const { baseDelRecorrido } = await entorno();
    const base = baseDelRecorrido({ [VARIABLE]: url(host, "vigia_entrada_test", "?schema=public", protocolo) });
    expect(base).toEqual({
      usuario: "arranque_inventado",
      clave: CLAVE,
      destino: `${host}:1/vigia_entrada_test?schema=public`,
    });
  });

  test.each([
    ["falta", undefined, /Falta VIGIA_URL_RECORRIDO/],
    ["está vacía", "", /Falta VIGIA_URL_RECORRIDO/],
    ["no es una URL", `sin forma ${CLAVE}`, /no es una URL/],
    ["el protocolo es otro", url("127.0.0.1", "vigia_entrada_test", "", "mysql:"), /protocolo/],
    ["el host no es local", url("base.example"), /host local/],
    ["el host solo parece local", url("localhost.example"), /host local/],
    ["no trae usuario", "postgresql://127.0.0.1:1/vigia_entrada_test", /usuario/],
    ["no trae puerto", `postgresql://u:${CLAVE}@127.0.0.1/vigia_entrada_test`, /puerto/],
    ["la base es la de desarrollo", url("127.0.0.1", "vigia_dev"), /vigia_entrada_test/],
    ["la base es la de integración", url("127.0.0.1", "vigia_test"), /vigia_entrada_test/],
    ["la base es una variante", url("127.0.0.1", "vigia_entrada_test2"), /vigia_entrada_test/],
    ["la base va en mayúsculas", url("127.0.0.1", "VIGIA_ENTRADA_TEST"), /vigia_entrada_test/],
    ["la base trae algo detrás", url("127.0.0.1", "vigia_entrada_test/"), /vigia_entrada_test/],
    ["no trae base", url("127.0.0.1", ""), /vigia_entrada_test/],
    ["un parámetro cambia el host", url("127.0.0.1", "vigia_entrada_test", "?host=base.example"), /parámetro/],
    ["trae otro parámetro", url("127.0.0.1", "vigia_entrada_test", "?schema=public&connection_limit=1"), /parámetro/],
    ["el esquema es otro", url("127.0.0.1", "vigia_entrada_test", "?schema=otro"), /parámetro/],
  ])("se niega si %s, sin mostrar la URL ni la clave", async (_caso, valor, motivo) => {
    const { baseDelRecorrido } = await entorno();
    const dicho = motivoDe(() => baseDelRecorrido({ [VARIABLE]: valor }));
    expect(dicho).toMatch(motivo);
    expect(dicho).toContain(VARIABLE);
    expect(dicho).not.toContain(CLAVE);
    expect(dicho).not.toMatch(/postgres(ql)?:\/\//);
    expect(dicho).not.toContain("arranque_inventado");
    expect(dicho).not.toContain("base.example");
  });
});

describe("lo que usan las pruebas del recorrido", () => {
  const DESTINO = "127.0.0.1:1/vigia_entrada_test?schema=public";

  test("el dueño sale de la URL y los roles van a la misma base", async () => {
    vi.stubEnv("VIGIA_CLAVE_APP", "");
    const { URL_DEL_DUENO, urlDeRol } = await entorno();
    expect(URL_DEL_DUENO).toBe(`postgresql://arranque_inventado:${CLAVE}@${DESTINO}`);
    expect(urlDeRol("app")).toBe(`postgresql://vs010_app:desarrollo-vs010-app@${DESTINO}`);
  });

  test("la web no recibe la URL del superusuario", async () => {
    const { entornoDelServidor } = await entorno();
    const delServidor = entornoDelServidor();
    expect(delServidor).toMatchObject({ VIGIA_URL_RECORRIDO: "", DATABASE_URL_TEST: "" });
    expect(Object.values(delServidor).join("\n")).not.toContain(CLAVE);
  });

  test("sin la variable, la configuración del recorrido no carga y la nombra", async () => {
    vi.stubEnv(VARIABLE, "");
    await expect(import("../../../playwright.conectada.config")).rejects.toThrow(/Falta VIGIA_URL_RECORRIDO/);
  });

  test("el script test:e2e:conectada usa esa configuración", async () => {
    const { default: paquete } = await import("../../../package.json");
    expect(paquete.scripts).toMatchObject({
      "test:e2e:conectada": "playwright test --config playwright.conectada.config.ts",
    });
  });
});
