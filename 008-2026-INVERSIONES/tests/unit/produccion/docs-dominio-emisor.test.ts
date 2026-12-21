// La documentación del dominio del emisor de una especie (INV-SPEC-17 / D-042, W4) dice lo que el código hace y lo que Fábrica Inv ordenó:
// - el rastro del dominio NO va en el ESTADO.md de la gestión ni en ningún repo: el Líder lo anota en su registro privado, fuera del repo y fuera de la gestión
//   (el dominio junto al nemotécnico delata qué especies tiene el dueño); el pie de versión lleva solo la línea, sin valores;
// - la sentencia del UPDATE no interpola el valor en el texto: usa \set y :'dom' / :'nem', SIN SET log_* (inv_dueno no es superusuario: no hacen nada), por stdin y nunca con -c;
// - antes de escribir, el Líder lee como postgres los tres SHOW de registro (lectura previa obligatoria) y decide con Jelk si el servidor deja la sentencia en su registro;
//   el ALTER ROLE ... SET va solo como OPCIÓN persistente del Líder, con su costo; el archivo con dominio y nemotécnico se escribe con umask 077 y se borra al terminar;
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

  it("el bloque SQL NO trae SET log_* (inv_dueno no es superusuario: no hacen nada); fuera de la opción ALTER ROLE del Líder, ninguna línea de W4 manda un SET de registro", () => {
    const sentencia = /```sql\n([\s\S]*?)```/.exec(w4)?.[1] ?? "";
    expect(sentencia).toContain("UPDATE");
    expect(sentencia).not.toMatch(/\bSET\s+log_/i);
    const fuera = w4.split("\n").filter((l) => !/ALTER ROLE/.test(l)).join("\n");
    expect(fuera).not.toMatch(/\bSET\s+log_(statement|min_error_statement)\s*=/);
    expect(w4).not.toMatch(/ni siquiera si falla/);
  });

  it("paso 0 del procedimiento, ANTES del paso 1: LECTURA PREVIA obligatoria del Líder, como postgres, con los tres SHOW; si el servidor deja la sentencia en su registro, decide con Jelk antes de escribir", () => {
    const procedimiento = w4.slice(w4.indexOf("**Procedimiento:**"));
    const previo = /\n {2}0\. [^\n]*/.exec(procedimiento)?.[0] ?? "";
    expect(previo, "falta el paso 0 del procedimiento").not.toBe("");
    expect(procedimiento.indexOf(previo)).toBeLessThan(procedimiento.indexOf("\n  1. "));
    expect(previo).toMatch(/obligatoria/);
    expect(previo).toContain("`SHOW log_statement; SHOW log_min_duration_statement; SHOW log_min_error_statement;`");
    expect(previo).toMatch(/como `postgres`/);
    expect(previo).toMatch(/`log_statement` es `all` o `mod`, o `log_min_duration_statement` es `0`/);
    expect(previo).toMatch(/quedará en el registro del servidor/);
    expect(previo).toMatch(/decide con Jelk antes de escribir/);
    expect(previo).toMatch(/delata qué especies tiene el dueño/);
  });

  it("deja dicho que con inv_dueno NO hay forma de silenciarlo (esos parámetros son de superusuario)", () => {
    expect(w4).toMatch(/Con `inv_dueno` no hay forma de silenciarlo[^\n]*superusuario/);
  });

  it("el ALTER ROLE inv_dueno SET va SOLO como opción del Líder: persistente, sin ejecutarse sin su orden y su decisión con Jelk, y con su costo (con 'panic' se pierde el texto de las sentencias fallidas)", () => {
    const opcion = /\n {3}- \*\*Opción del Líder[^\n]*/.exec(w4)?.[0] ?? "";
    expect(opcion, "falta la opción del Líder").not.toBe("");
    expect(opcion).toContain("ALTER ROLE inv_dueno SET log_statement = 'none';");
    expect(opcion).toContain("ALTER ROLE inv_dueno SET log_min_error_statement = 'panic';");
    expect(opcion).toMatch(/persistente/);
    expect(opcion).toMatch(/no se ejecuta sin su orden y su decisión con Jelk/);
    expect(opcion).toMatch(/con `'panic'` se pierde también el texto de las sentencias fallidas de `inv_dueno`[^\n]*único rastro de error/);
    // Es la única mención de ALTER ROLE en W4: no está en el bloque SQL ni en otro paso.
    expect(w4.match(/ALTER ROLE/g)?.length).toBe(2);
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

describe("W4 · el comando de verificación y el archivo con dominio y nemotécnico", () => {
  const procedimiento = w4.slice(w4.indexOf("**Procedimiento:**"));

  it("el valor que se valida es, byte a byte, el que se teclea: el comando no recorta nada", () => {
    expect(w4).not.toMatch(/\.trim\(\)/);
    expect(w4).toContain("validarDominioEmisor(require('node:fs').readFileSync(0,'utf8'))");
    expect(w4).toMatch(/sin recortar/);
  });

  it("el comando lee el dominio con `IFS= read -rs D`: sin `IFS=` vacío, read recorta espacios y tabuladores y la frase «sin recortar nada» sería falsa", () => {
    expect(w4).toContain("`IFS= read -rs D;");
    // Ninguna lectura del dominio sin IFS= delante (en zsh y en bash, `read -rs D` a secas recorta los bordes).
    expect(w4).not.toMatch(/(?<!IFS= )read -rs D/);
  });

  it("el archivo con dominio y nemotécnico se escribe con `umask 077` y se borra al terminar (con su `rm` explícito)", () => {
    const paso4 = /\n {2}4\. [\s\S]*?(?=\n {2}5\. )/.exec(procedimiento)?.[0] ?? "";
    expect(paso4, "falta el paso 4").not.toBe("");
    expect(paso4).toMatch(/`umask 077`/);
    expect(paso4).toMatch(/`rm [^`]*run\/[^`]*`/);
    expect(paso4.indexOf("umask 077")).toBeLessThan(paso4.indexOf("rm "));
    expect(paso4).toMatch(/se borra al terminar/);
  });

  it("el nemotécnico es solo [A-Z0-9] y se verifica con un `case` simple antes del `\\set`", () => {
    expect(w4).toMatch(/nemotécnico es solo `\[A-Z0-9\]`/);
    expect(w4).toMatch(/case "\$NEM" in[^\n]*\*\[!A-Z0-9\]\*/);
    expect(w4).toMatch(/antes del `\\set`/);
  });

  it("el nemotécnico se lee con `IFS= read -r NEM` (no un literal que el Líder edita en la línea) y el `case` corre con LC_ALL=C: el rango [A-Z] no depende de la configuración regional", () => {
    const paso4 = /\n {2}4\. [\s\S]*?(?=\n {2}5\. )/.exec(procedimiento)?.[0] ?? "";
    expect(paso4).toContain("IFS= read -r NEM");
    expect(paso4).not.toMatch(/NEM='/);
    expect(paso4).toMatch(/LC_ALL=C[^\n]*case "\$NEM" in/);
  });

  it("el largo «2 a 20 caracteres» lo comprueba el mismo comando (${#NEM}), o la frase no está", () => {
    const dice = /2 a 20 caracteres/.test(w4);
    const comprueba = /\$\{#NEM\}[^\n]*-ge 2/.test(w4) && /\$\{#NEM\}[^\n]*-le 20/.test(w4);
    expect(!dice || comprueba).toBe(true);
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

describe("pruebas de decretos · los dominios ficticios son .test (convención de AGENTS y de dominio-emisor.casos.ts)", () => {
  it("guardar-planificar.test.ts no usa un host https/http con sufijo .com.co (un espacio registrable real)", () => {
    const hosts = leer("tests/unit/datos-oficiales/decretos/guardar-planificar.test.ts").match(/https?:\/\/[^\s"'`/]*\.com\.co\b/g) ?? [];
    // Solo la BVC, que es real y pública y está en la lista cerrada de respaldos de la app.
    expect(hosts.filter((h) => !/^https?:\/\/www\.bvc\.com\.co$/.test(h))).toEqual([]);
  });
});
