/**
 * Candado estático: la base repite la lista de claves y los rangos del catálogo, y la web no tiene con qué escribir
 * parámetros. Lee el texto de la migración y de los privilegios; contra la base real, tests/integracion/parametros-base.
 */
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { CATALOGO } from "@/parametros/catalogo";

const texto = (ruta: string): string => readFileSync(new URL(`../../../${ruta}`, import.meta.url), "utf8");
const migracion = texto("prisma/migrations/0057_configuracion_no_calla/migration.sql");
const privilegios = texto("prisma/privilegios.sql").replaceAll(/--.*$/gm, "");

/** Los de la base: las claves enteras que se guardan en ella. */
const delCatalogo = Object.entries(CATALOGO)
  .flatMap(([clave, p]) => (!("soloEntorno" in p) && "rango" in p ? [[clave, p.rango.minimo, p.rango.maximo]] : []));

describe("la base y el catálogo", () => {
  test("cada clave entera tiene en la base su mismo rango, y no hay ninguna de más", () => {
    const deLaBase = [...migracion.matchAll(/\('([a-z_]+)', (\d+), (\d+)\)/g)].map(([, c, a, b]) => [c, Number(a), Number(b)]);
    expect(deLaBase).toEqual(delCatalogo);
    expect(delCatalogo).toHaveLength(11);
  });

  test("toda clave que se guarda en la base está en la lista, y las de solo entorno, no", () => {
    for (const [clave, p] of Object.entries(CATALOGO)) {
      expect(migracion.includes(`'${clave}'`), clave).toBe(!("soloEntorno" in p));
    }
  });
});

describe("la web no escribe parámetros", () => {
  test("los privilegios no le conceden insertar ni la función del autor", () => {
    expect(privilegios).not.toContain("vs010_autor_habilitado");
    expect(privilegios.match(/GRANT [^;]*\bparametro\b[^;]*;/g)).toEqual([
      "GRANT SELECT (id, cliente_id, clave, valor, version) ON TABLE parametro TO vs010_app;",
      "GRANT SELECT ON TABLE parametro TO vs010_agente;",
    ]);
  });

  test("la migración quita las tres políticas de alta, el permiso y la función", () => {
    for (const politica of ["parametro_inquilino_alta", "parametro_dia_de_cobro_cerrado", "parametro_de_la_alerta_cerrados"]) {
      expect(migracion).toContain(`DROP POLICY ${politica} ON parametro;`);
    }
    expect(migracion).toContain("REVOKE INSERT ON TABLE parametro FROM vs010_app;");
    expect(migracion).toContain("DROP FUNCTION vs010_autor_habilitado();");
  });
});
