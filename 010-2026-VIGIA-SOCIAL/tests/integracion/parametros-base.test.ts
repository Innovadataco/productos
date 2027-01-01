/**
 * La configuración no puede callar las alertas: la web no escribe parámetros y la base valida cada valor al guardarlo,
 * también al dueño. Datos inventados.
 */
import type { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "vitest";
import { CATALOGO, definicionDe, type ClaveParametro } from "@/parametros/catalogo";
import { conectar } from "./apoyo/conexiones";
import { CLIENTE_A, sembrarClientes, USUARIO } from "./apoyo/gasto";
import { vaciarBase } from "./apoyo/limpieza";
import { intentar, pasarARol, sinDejarRastro } from "./apoyo/transacciones";

let arranque: PrismaClient;

beforeAll(() => {
  arranque = conectar("ARRANQUE");
});
beforeEach(async () => {
  await sembrarClientes(arranque);
});
afterAll(async () => {
  if (arranque) await vaciarBase(arranque);
  await arranque?.$disconnect();
});

const claves = Object.keys(CATALOGO) as ClaveParametro[];
const deLaBase = claves.filter((c) => !definicionDe(c).soloEntorno);
const delEntorno = claves.filter((c) => definicionDe(c).soloEntorno);
const enteras = deLaBase.filter((c) => definicionDe(c).rango);

const VALIDOS: Partial<Record<ClaveParametro, unknown>> = {
  ...Object.fromEntries(enteras.map((c) => [c, definicionDe(c).rango!.minimo])),
  zona_horaria: "America/Bogota",
  temas: ["las vías"],
};

const literal = (texto: string): string => `'${texto.replaceAll("'", "''")}'`;
const alta = (clave: string, json: string): string =>
  `INSERT INTO parametro (cliente_id, clave, valor, version, autor_id, motivo)
   VALUES ('${CLIENTE_A}', ${literal(clave)}, ${literal(json)}::jsonb, 1, '${USUARIO}', 'alta inventada')`;

/** Como el superusuario: devuelve el error (vacío si entró). Se deshace. */
const guardar = async (clave: string, json: string): Promise<string> =>
  (await sinDejarRastro(arranque, [], (tx) => intentar(tx, alta(clave, json)))).error;

const comoRol = (rol: "vs010_app" | "vs010_agente", sentencia: string, cambios: string[] = []) =>
  sinDejarRastro(arranque, cambios, async (tx) => {
    await pasarARol(tx, rol, { cliente: CLIENTE_A, usuario: USUARIO });
    return (await intentar(tx, sentencia)).error;
  });

describe("la web no escribe ningún parámetro", () => {
  test.each(claves)("no inserta «%s»: sin permiso", async (clave) => {
    const sentencia = alta(clave, JSON.stringify(VALIDOS[clave] ?? 60));
    expect(await comoRol("vs010_app", sentencia)).toMatch(/permission denied/);
    expect(await comoRol("vs010_agente", sentencia)).toMatch(/permission denied/);
  });

  test.each(deLaBase)("aunque alguien le devuelva el permiso, «%s» no entra: no hay política", async (clave) => {
    const devuelto = ["GRANT INSERT ON TABLE parametro TO vs010_app"];
    expect(await comoRol("vs010_app", alta(clave, JSON.stringify(VALIDOS[clave])), devuelto)).toMatch(
      /row-level security/,
    );
  });
});

describe("la base valida al guardar, también al dueño", () => {
  test.each(enteras)("«%s»: los extremos entran; fuera de rango, decimal, texto y nulo, no", async (clave) => {
    const { minimo, maximo } = definicionDe(clave).rango!;
    for (const bueno of [minimo, maximo]) expect(await guardar(clave, String(bueno))).toBe("");
    const malos = [String(minimo - 1), String(maximo + 1), `${minimo}.5`, `"${minimo}"`, "null", `[${minimo}]`, "true"];
    for (const malo of malos) {
      expect(await guardar(clave, malo), malo).toContain(`debe ser un entero entre ${minimo} y ${maximo}`);
    }
  });

  test("el número vale como se escriba: 5.0 y 1e1", async () => {
    expect(await guardar("intervalo_lectura_min", "5.0")).toBe("");
    expect(await guardar("intervalo_lectura_min", "1e1")).toBe("");
  });

  test("el cero entra donde el rango lo admite", async () => {
    for (const clave of ["tope_x_ciclo_microusd", "tope_x_propio_microusd"]) expect(await guardar(clave, "0")).toBe("");
  });

  test.each(["", "Marte/Olimpo", "localtime", "posixrules", "Factory", "posix/America/Bogota", "right/UTC", "+05:00"])(
    "no entra la zona «%s»",
    async (zona) => {
      expect(await guardar("zona_horaria", JSON.stringify(zona))).toContain("debe ser una zona horaria IANA");
    },
  );

  test("los temas: una lista de hasta 20 textos de 2 a 40 caracteres", async () => {
    const veinte = Array.from({ length: 20 }, (_, i) => `tema ${i}`);
    for (const bueno of [[], ["ab"], ["á".repeat(40)], veinte]) {
      expect(await guardar("temas", JSON.stringify(bueno))).toBe("");
    }
    for (const malo of [["a"], [" a "], ["a".repeat(41)], [...veinte, "uno más"], [7], [null], "las vías", { a: "ab" }]) {
      expect(await guardar("temas", JSON.stringify(malo))).toContain("lista de hasta 20 textos de 2 a 40 caracteres");
    }
  });

  test.each([...delEntorno, "clave_inventada"])("«%s» no se guarda en la base", async (clave) => {
    expect(await guardar(clave, "60")).toContain("no se guarda en la base");
  });

  test("el error dice la clave, y no el valor", async () => {
    const marca = "valor-reconocible!8675309";
    for (const clave of ["intervalo_lectura_min", "zona_horaria", "temas", "clave_inventada"]) {
      const error = await guardar(clave, JSON.stringify(clave === "temas" ? [marca.repeat(3)] : marca));
      expect(error).toContain(clave);
      expect(error).not.toContain("8675309");
    }
  });
});

describe("las zonas de la base y las de la aplicación", () => {
  // Las condiciones del disparador: pasar las mil zonas por él tarda demasiado, así que se exige que sean las suyas.
  const FORMA = "~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$'";
  const FUERA = "NOT IN ('localtime', 'posixrules', 'Factory')";
  const SIN_PREFIJO = "!~ '^(posix|right)/'";
  const admitidas = async (): Promise<string[]> => {
    const filas = await arranque.$queryRawUnsafe<Array<{ name: string }>>(
      `SELECT name FROM pg_timezone_names WHERE name ${FORMA} AND name ${FUERA} AND name ${SIN_PREFIJO}`);
    return filas.map((f) => f.name);
  };

  test("las condiciones son las del disparador", async () => {
    const [fila] = await arranque.$queryRaw<Array<{ prosrc: string }>>`
      SELECT prosrc FROM pg_proc WHERE oid = 'public.vs010_parametro_valor()'::regprocedure`;
    const zona = fila!.prosrc.match(/IF v_zona [\s\S]*?THEN/)?.[0].replace(/\s+/g, " ");
    expect(zona).toBe(
      `IF v_zona ${FORMA} AND v_zona ${FUERA} AND v_zona ${SIN_PREFIJO} ` +
        "AND EXISTS (SELECT 1 FROM pg_timezone_names AS z WHERE z.name = v_zona) THEN",
    );
  });

  test("toda zona que Node enumera entra en la base", async () => {
    const enLaBase = new Set(await admitidas());
    expect(Intl.supportedValuesOf("timeZone").filter((zona) => !enLaBase.has(zona))).toEqual([]);
    for (const zona of ["UTC", "America/Bogota", "Europe/Madrid"]) {
      expect(await guardar("zona_horaria", JSON.stringify(zona))).toBe("");
    }
  });

  test("ninguna que la base admita la rechaza Node", async () => {
    const rechazadas = (await admitidas()).filter((zona) => {
      try {
        definicionDe("zona_horaria").validar(zona);
        return false;
      } catch {
        return true;
      }
    });
    expect(rechazadas).toEqual([]);
  });
});
