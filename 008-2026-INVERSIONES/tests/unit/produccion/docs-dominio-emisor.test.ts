// La documentación del dominio del emisor de una especie (INV-SPEC-17 / D-042, W4) dice lo que el código hace y lo que Fábrica Inv ordenó:
// - el rastro del dominio NO va en el ESTADO.md de la gestión ni en ningún repo: el Líder lo anota en su registro privado, fuera del repo y fuera de la gestión
//   (el dominio junto al nemotécnico delata qué especies tiene el dueño); el pie de versión lleva solo la línea, sin valores;
// - la sentencia del UPDATE no interpola el valor en el texto: usa \set y :'dom' / :'nem', con los SET de registro al inicio, por stdin y nunca con -c;
// - la app NO rechaza el dominio «al escribir» (no lo escribe): lo revalida al leer y un dominio guardado que no pasa validarDominioEmisor no respalda enlaces;
// - la cabecera de la migración y §10 no afirman que «no corre nada de Inversiones que retenga tablas»: solo se detienen la app y el respaldo.
// Solo lee texto del repo; sin valores reales.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = path.join(__dirname, "..", "..", "..");
const leer = (ruta: string): string => readFileSync(path.join(raiz, ruta), "utf8");
const MIGRACION = "prisma/migrations/20261221150000_decretos_referencia_emisor/migration.sql";
const produccion = leer("docs/despliegue/produccion.md");

/** El texto de un apartado: desde su encabezado hasta el siguiente encabezado del mismo nivel o mayor. */
function apartado(texto: string, encabezado: string, nivel: number): string {
  const inicio = texto.indexOf(encabezado);
  expect(inicio, encabezado).toBeGreaterThan(-1);
  const resto = texto.slice(inicio + encabezado.length);
  const fin = resto.search(new RegExp(`\\n#{1,${nivel}} `));
  return fin === -1 ? resto : resto.slice(0, fin);
}
const w4 = apartado(produccion, "### Poner el dominio del emisor de una especie (D-042, W4)", 3);
const sec10 = apartado(produccion, "## 10 · Si una migración falla (P3009)", 2);

describe("el rastro del dominio NO va en ESTADO.md ni en el repo (orden obligatoria de Fábrica Inv)", () => {
  it("W4, «Rastro»: el Líder lo anota en su registro privado, fuera del repo y fuera de la gestión; el pie de versión lleva solo la línea sin valores", () => {
    const rastro = /- \*\*Rastro:\*\*[^\n]*/.exec(w4)?.[0] ?? "";
    expect(rastro).toContain("registro privado del Líder, fuera del repo y fuera de la gestión");
    expect(rastro).toMatch(/sin valores/);
    expect(rastro).not.toMatch(/ESTADO/);
  });

  it("ninguna línea de W4 manda escribir la especie o el dominio en ESTADO.md", () => {
    expect(w4).not.toMatch(/ESTADO/);
  });

  it.each([
    "docs/despliegue/produccion.md",
    "AGENTS.md",
    "docker/migrador/privilegios.sql",
    MIGRACION,
    "tests/integracion/instrumento-dominio-emisor.test.ts",
    "src/datos-oficiales/decretos/dominio-emisor.ts",
    "src/datos-oficiales/decretos/guardar.ts",
  ])("%s: ninguna línea junta el dominio (o el rastro del dominio) con ESTADO.md", (ruta) => {
    const lineas = leer(ruta).split("\n").filter((l) => /ESTADO/.test(l) && /\bdominio|dominioEmisor|rastro/i.test(l));
    expect(lineas.map((l) => l.slice(0, 100))).toEqual([]);
  });
});

describe("W4 · la sentencia del UPDATE", () => {
  it("el dominio y el nemotécnico entran por \\set y :'dom' / :'nem' (nunca interpolados entre comillas en el texto)", () => {
    expect(w4).toContain("\\set dom '<DOMINIO>'");
    expect(w4).toContain("\\set nem '<NEMOTECNICO>'");
    expect(w4).toContain(`"dominioEmisor" = :'dom'`);
    expect(w4).toContain("nemotecnico = :'nem'");
    expect(w4).not.toMatch(/"dominioEmisor" = '<DOMINIO>'/);
    expect(w4).not.toMatch(/nemotecnico = '<NEMOTECNICO>'/);
  });

  it("al inicio fija log_statement = 'none' y log_min_error_statement = 'panic' (el patrón de crear-roles-prod.sh)", () => {
    const sentencia = /```sql\n([\s\S]*?)```/.exec(w4)?.[1] ?? "";
    expect(sentencia.indexOf("SET log_statement = 'none';")).toBeGreaterThan(-1);
    expect(sentencia.indexOf("SET log_min_error_statement = 'panic';")).toBeGreaterThan(-1);
    expect(sentencia.indexOf("SET log_statement")).toBeLessThan(sentencia.indexOf("UPDATE"));
    expect(sentencia.indexOf("SET log_min_error_statement")).toBeLessThan(sentencia.indexOf("UPDATE"));
    expect(leer("scripts/crear-roles-prod.sh")).toContain(`"SET log_min_error_statement = 'panic';" "SET log_statement = 'none';"`);
  });

  it("COMMIT solo si el UPDATE tocó UNA fila y ROLLBACK si no; sigue por stdin y nunca con -c", () => {
    const sentencia = /```sql\n([\s\S]*?)```/.exec(w4)?.[1] ?? "";
    expect(sentencia).toMatch(/\bBEGIN;/);
    expect(sentencia).toMatch(/count\(\*\) = 1/);
    expect(sentencia).toMatch(/\\if :un_cambio[\s\S]*COMMIT;[\s\S]*\\else[\s\S]*ROLLBACK;[\s\S]*\\endif/);
    expect(w4).toMatch(/por stdin, nunca en la línea de comandos/);
    expect(w4).toMatch(/UPDATE 1/);
  });

  it("dice que un UPDATE posterior degrada a texto los enlaces ya guardados (sin historial del dominio) y que los subdominios del dominio guardado se aceptan (riesgo residual)", () => {
    expect(w4).toMatch(/UPDATE posterior[^\n]*degrada a texto/);
    expect(w4).toMatch(/sin historial del dominio/);
    expect(w4).toMatch(/subdominios del dominio guardado se aceptan/);
  });
});

describe("la frase falsa «los sufijos genéricos y www. los rechaza la app al escribir»", () => {
  it.each(["docs/despliegue/produccion.md", "tests/integracion/instrumento-dominio-emisor.test.ts"])("%s no la dice", (ruta) => {
    expect(leer(ruta)).not.toMatch(/rechaza(n)? la app al escribir/);
  });

  it("W4, paso 3: la app trata como texto un dominio guardado que no pasa validarDominioEmisor, y el Líder lo compara antes del UPDATE (lo que la base no frena, listado)", () => {
    expect(w4).toMatch(/dominio guardado que no pase `validarDominioEmisor`[^\n]*texto/);
    expect(w4).toMatch(/com\.co/);
    expect(w4).toMatch(/gov\.co/);
    expect(w4).toMatch(/www\./);
    expect(w4).toMatch(/github\.io/);
    expect(w4).toMatch(/lo compara el Líder a mano/);
  });
});

describe("lo que corre mientras migra la 20261221150000 (código MEDIO / base MEDIO)", () => {
  const FALSA = /no corre nada de Inversiones que retenga tablas/i;

  it("la cabecera de la migración y §10 no lo afirman", () => {
    expect(leer(MIGRACION)).not.toMatch(FALSA);
    expect(sec10).not.toMatch(FALSA);
  });

  it("dicen que solo se detienen la app y el respaldo; que siguen ia, alertas, precios y vigía; el lock_timeout de 5 s, la reversión entera y P3009 con reintento tras §10", () => {
    const cabecera = leer(MIGRACION).split("SET LOCAL lock_timeout")[0]!;
    const bloque = /\*\*Antes de desplegar la migración `20261221150000_decretos_referencia_emisor`[\s\S]*?\n\n## 11/.exec(sec10 + "\n\n## 11")?.[0] ?? "";
    for (const texto of [cabecera, bloque]) {
      expect(texto).toMatch(/solo se detienen la app y el respaldo/i);
      expect(texto).toMatch(/ia, alertas, precios y (el )?vig[ií]a/);
      expect(texto).toMatch(/lock_timeout/);
      expect(texto).toMatch(/P3009/);
    }
  });
});

describe("guardar.ts · el comentario del orden de bloqueos", () => {
  it("menciona instrumento (leerDominios) y que la migración toma instrumento y luego dividendo_decretado (no se reordena)", () => {
    const cabecera = /^\/\*\*[\s\S]*?\*\//.exec(leer("src/datos-oficiales/decretos/guardar.ts"))?.[0] ?? "";
    expect(cabecera).toMatch(/leerDominios/);
    expect(cabecera).toMatch(/instrumento/);
    expect(cabecera).toMatch(/instrumento y luego dividendo_decretado/);
    expect(cabecera).toMatch(/no reordenar/i);
  });
});
