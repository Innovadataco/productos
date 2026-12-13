// Guarda de INV_ROLES_PG_REAL (POSITIVA): solo acepta el clúster efímero conocido y falla cerrado ante todo lo demás.
// Datos ficticios.
import { describe, expect, it } from "vitest";
import {
  BASE_EFIMERA,
  BASES_PERMITIDAS,
  guardaPgReal,
  PUERTO_EFIMERO,
  validarClusterPgReal,
  validarUrlPgReal,
} from "./guarda-roles-pg-real";

const urlCon = (host: string, puerto: string, base: string) => `postgresql://postgres:clave-ficticia@${host}${puerto}/${base}`;
const URL_OK = urlCon("127.0.0.1", `:${PUERTO_EFIMERO}`, BASE_EFIMERA);
const LIMPIO = ["postgres", "template0", "template1", "inv_efimera_test"];

describe("constantes que el guion de la corrida compara", () => {
  it("el puerto es 5448 y la base inv_efimera_test", () => {
    expect(PUERTO_EFIMERO).toBe("5448");
    expect(BASE_EFIMERA).toBe("inv_efimera_test");
  });
  it("la lista permitida es exactamente esas cinco bases", () => {
    expect([...BASES_PERMITIDAS].sort()).toEqual(["inv_efimera_test", "inv_roles_test", "postgres", "template0", "template1"]);
  });
});

describe("validarUrlPgReal", () => {
  it("acepta 5448, loopback e inv_efimera_test", () => {
    expect(() => validarUrlPgReal(URL_OK)).not.toThrow();
  });
  it.each(["127.0.0.1", "localhost", "[::1]"])("acepta el host de loopback %s", (h) => {
    expect(() => validarUrlPgReal(urlCon(h, ":5448", BASE_EFIMERA))).not.toThrow();
  });
  it.each(["192.0.2.10", "db.ejemplo.invalid", "0.0.0.0", "127.0.0.1.ejemplo.invalid"])("rechaza el host no loopback «%s»", (h) => {
    expect(() => validarUrlPgReal(urlCon(h, ":5448", BASE_EFIMERA))).toThrow(/host/);
  });
  it("rechaza un host vacío (la URL ni se parsea o el host no es loopback)", () => {
    expect(() => validarUrlPgReal("postgresql://postgres:clave-ficticia@:5448/inv_efimera_test")).toThrow(/URL/);
    expect(() => validarUrlPgReal("postgresql:///inv_efimera_test")).toThrow(/host/);
  });
  it.each(["5438", "5009", "5432", "5449", "5447", "65448"])("rechaza el puerto %s: solo vale 5448", (p) => {
    expect(() => validarUrlPgReal(urlCon("127.0.0.1", `:${p}`, BASE_EFIMERA))).toThrow(/puerto/);
  });
  it("rechaza una URL sin puerto", () => {
    expect(() => validarUrlPgReal(urlCon("127.0.0.1", "", BASE_EFIMERA))).toThrow(/puerto/);
  });
  it.each(["inversiones", "otra_test", "inv_roles_test", "inv_efimera_test2", "postgres"])("rechaza la base «%s»: solo vale inv_efimera_test", (b) => {
    expect(() => validarUrlPgReal(urlCon("127.0.0.1", ":5448", b))).toThrow(/base/);
  });
  it("admite solo el parámetro schema (o ninguno)", () => {
    expect(() => validarUrlPgReal(`${URL_OK}?schema=public`)).not.toThrow();
    expect(() => validarUrlPgReal(URL_OK)).not.toThrow();
  });
  it.each(["host=/tmp", "port=5438", "hostaddr=192.0.2.10", "socket=/tmp/s", "Host=/tmp", "schema=public&port=5438", "options=-c%20x=1", "sslmode=disable"])(
    "rechaza el parámetro de URL «?%s» que movería la conexión",
    (q) => {
      expect(() => validarUrlPgReal(`${URL_OK}?${q}`)).toThrow(/parámetro/);
    },
  );
  it.each([undefined, "", "no es una url"])("rechaza una URL ausente o inválida (%s)", (u) => {
    expect(() => validarUrlPgReal(u)).toThrow();
  });
  it("nunca imprime la URL ni la clave en el mensaje", () => {
    const malas = [
      urlCon("127.0.0.1", ":5438", BASE_EFIMERA),
      urlCon("127.0.0.1", ":5448", "inversiones"),
      urlCon("db.ejemplo.invalid", ":5448", BASE_EFIMERA),
      urlCon("127.0.0.1", "", BASE_EFIMERA),
      "clave-ficticia no es una url",
    ];
    for (const malo of malas) {
      let mensaje = "";
      try {
        validarUrlPgReal(malo);
      } catch (e) {
        mensaje = String((e as Error).message);
      }
      expect(mensaje).not.toBe("");
      expect(mensaje).not.toContain("clave-ficticia");
      expect(mensaje).not.toContain("postgresql://");
      expect(mensaje).not.toContain("db.ejemplo.invalid");
    }
  });
});

describe("validarClusterPgReal", () => {
  it("un clúster limpio pasa: postgres, template0, template1 e inv_efimera_test", () => {
    expect(() => validarClusterPgReal(LIMPIO)).not.toThrow();
  });
  it.each(["postgres", "template0", "template1", "inv_efimera_test", "inv_roles_test"])("%s tiene que pasar", (b) => {
    expect(() => validarClusterPgReal([b])).not.toThrow();
  });
  it("inv_roles_test sobrante de una corrida anterior pasa junto a las demás", () => {
    expect(() => validarClusterPgReal([...LIMPIO, "inv_roles_test"])).not.toThrow();
  });
  it("una base extra falla y solo se nombra la base", () => {
    expect(() => validarClusterPgReal([...LIMPIO, "inversiones_trabajo"])).toThrow(/inversiones_trabajo/);
  });
  it("una base extra llamada «inversiones» falla cerrado", () => {
    expect(() => validarClusterPgReal([...LIMPIO, "inversiones"])).toThrow(/inversiones/);
  });
  it("otra base *_test también cuenta como extra", () => {
    expect(() => validarClusterPgReal([...LIMPIO, "otra_test"])).toThrow(/otra_test/);
  });
});

describe("guardaPgReal", () => {
  it("consulta el clúster y pasa si está limpio", async () => {
    await expect(guardaPgReal(URL_OK, async () => LIMPIO)).resolves.toBeUndefined();
  });
  it("falla con una base extra", async () => {
    await expect(guardaPgReal(URL_OK, async () => [...LIMPIO, "extra"])).rejects.toThrow(/extra/);
  });
  it("falla cerrado si el clúster tiene la base «inversiones»", async () => {
    await expect(guardaPgReal(URL_OK, async () => [...LIMPIO, "inversiones"])).rejects.toThrow(/inversiones/);
  });
  it("con la URL mala ni consulta el clúster", async () => {
    let consultas = 0;
    await expect(guardaPgReal(urlCon("127.0.0.1", ":5438", BASE_EFIMERA), async () => (consultas++, LIMPIO))).rejects.toThrow();
    expect(consultas).toBe(0);
  });
  it("si la consulta falla, falla cerrado sin filtrar su mensaje", async () => {
    const falla = async () => {
      throw new Error("clave-ficticia");
    };
    await expect(guardaPgReal(URL_OK, falla)).rejects.toThrow(/no se pudo listar/);
    await expect(guardaPgReal(URL_OK, falla)).rejects.not.toThrow(/clave-ficticia/);
  });
});
