// desplegar-prod.sh · H-1 reducido: el log del despliegue no imprime ids de imagen o de contenedor (hex), sha256 ni
// URLs con clave, ni la salida cruda de `docker load` y `docker image rm`. Un id o un sha256 no es una credencial, pero
// se enmascaran («hex»); la URL con clave sí es secreta («credencial»). Lista blanca: el sha de la imagen enviada (S) y
// el sha que corre (PROD), solo si el tramo es EXACTAMENTE uno de los dos. Fuera de alcance (ver produccion.md §5): el
// paso 0 y crear-roles-prod.sh, produccion-comun.sh, la salida en vivo de compose, medir-memoria, vigilar-convivencia
// y el stderr de respaldar-base. Todo con datos ficticios y falsos (docker, curl, flock…).
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { carpetaTemporal, correr, crearFalsos, crearRepo, entorno, envProduccionFicticio, funcion, git, ruta008, type Entorno } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const script = ruta008("scripts/desplegar-prod.sh");
const COPIAR = [
  "Dockerfile",
  "docker-compose.prod.yml",
  "scripts/produccion-comun.sh",
  "scripts/desplegar-prod.sh",
  "scripts/crear-roles-prod.sh",
  "scripts/crear-roles-prod.sql",
  "scripts/respaldar-base.sh",
  "scripts/medir-memoria.sh",
  "scripts/vigilar-convivencia.sh",
];
const ID = `sha256:${"d".repeat(64)}`;
const HEX = "«hex»";
const hex = (c: string, n: number) => c.repeat(n);

// ───────────────────────── enmascarar y limpiar_control (unidad) ─────────────────────────
const S = "5".repeat(40);
const P = "6".repeat(40);
const envUnidad = (): Entorno => entorno(crearFalsos(carpetaTemporal("log-unidad")));

/** `enmascarar` sobre `texto`, con SHA (S) y LOG_SHA_PROD (PROD) opcionales. */
function enmascarar(texto: string, opciones: { sha?: string; prod?: string } = {}) {
  const previo = [opciones.sha !== undefined ? `SHA='${opciones.sha}'` : "", opciones.prod !== undefined ? `LOG_SHA_PROD='${opciones.prod}'` : ""].filter(Boolean).join("; ");
  const r = funcion(script, `${previo ? `${previo}; ` : ""}enmascarar "$TEXTO"`, { ...envUnidad(), TEXTO: texto });
  expect(r.status, r.stderr).toBe(0);
  expect(r.stderr).toBe("");
  return r.stdout;
}

describe("enmascarar · tramos hex", () => {
  it("E1: 12 hex o más pasan a «hex»; 11 quedan intactos", () => {
    expect(enmascarar(`id ${hex("a", 12)} fin`)).toBe(`id ${HEX} fin`);
    expect(enmascarar(`id ${hex("a", 11)} fin`)).toBe(`id ${hex("a", 11)} fin`);
    expect(enmascarar(`id ${hex("0123456789ab", 5)}`)).toBe(`id ${HEX}`);
    expect(enmascarar(hex("a", 12))).toBe(HEX);
  });

  it("E2: sha256:<64> queda sha256:«hex»", () => {
    expect(enmascarar(`la imagen sha256:${hex("d", 64)} no está`)).toBe(`la imagen sha256:${HEX} no está`);
  });

  it("E3: las mayúsculas cuentan como hex", () => {
    expect(enmascarar(`id ${hex("ABCDEF", 2)}.`)).toBe(`id ${HEX}.`);
    expect(enmascarar(`id ${hex("aBcDeF", 3)}.`)).toBe(`id ${HEX}.`);
  });

  it("E4: S (el sha de la imagen) y PROD (el que corre) pasan intactos", () => {
    const texto = `imagen sha ${S} corre ${P} fin`;
    expect(enmascarar(texto, { sha: S, prod: P })).toBe(texto);
  });

  it("E4b: sin PROD, S pasa y el otro sha se enmascara; sin S, PROD pasa y S se enmascara", () => {
    expect(enmascarar(`${S} ${P}`, { sha: S })).toBe(`${S} ${HEX}`);
    expect(enmascarar(`${S} ${P}`, { prod: P })).toBe(`${HEX} ${P}`);
  });

  it("E5: un tramo que contiene S como parte de algo más largo (o un trozo de S) se enmascara", () => {
    expect(enmascarar(`0${S}`, { sha: S })).toBe(HEX);
    expect(enmascarar(`${S}a`, { sha: S })).toBe(HEX);
    expect(enmascarar(`${S}${P}`, { sha: S, prod: P })).toBe(HEX);
    expect(enmascarar(S.slice(0, 39), { sha: S })).toBe(HEX);
    expect(enmascarar(S.slice(1), { sha: S })).toBe(HEX);
    expect(enmascarar(`${S.slice(0, 39)}${P.slice(0, 20)}`, { sha: S, prod: P })).toBe(HEX);
  });

  it("E5b: S o PROD con una letra que no es hex pegada al lado sí quedan (el tramo hex es exactamente S)", () => {
    expect(enmascarar(`${S}-x`, { sha: S })).toBe(`${S}-x`);
    expect(enmascarar(`inv-008-app:${S}`, { sha: S })).toBe(`inv-008-app:${S}`);
  });

  it("E6: otro sha de 40 hex se enmascara", () => {
    expect(enmascarar(`otro ${hex("7", 40)}`, { sha: S, prod: P })).toBe(`otro ${HEX}`);
  });

  it("E6b: una S o PROD que no son un sha de 40 hex minúsculas (variable dañada) no dejan pasar nada", () => {
    const raro = hex("a", 20);
    expect(enmascarar(`x ${raro} y`, { sha: raro, prod: raro })).toBe(`x ${HEX} y`);
    expect(enmascarar(`x ${hex("A", 40)} y`, { sha: hex("A", 40) })).toBe(`x ${HEX} y`);
    expect(enmascarar(`x ${hex("a", 12)} y`, { sha: "", prod: "" })).toBe(`x ${HEX} y`);
  });

  it("E7: sin SHA definido (set -u) todo se enmascara y no hay error", () => {
    expect(enmascarar(`${S} ${hex("a", 12)}`)).toBe(`${HEX} ${HEX}`);
  });

  it("E8: dos ids en una línea se enmascaran los dos; texto entre ellos intacto", () => {
    expect(enmascarar(`a ${hex("1", 12)} b ${hex("2", 64)} c ${hex("3", 12)}`)).toBe(`a ${HEX} b ${HEX} c ${HEX}`);
    expect(enmascarar(`${hex("1", 12)}${"-"}${hex("2", 12)}`)).toBe(`${HEX}-${HEX}`);
  });

  it("E10: tildes, eñes, «» y emojis pasan intactos", () => {
    const texto = "ñandú «ya» ~ tilde áéíóú ⚠️  se sigue — fin";
    expect(enmascarar(texto)).toBe(texto);
    expect(enmascarar(`${texto} ${hex("a", 12)}`)).toBe(`${texto} ${HEX}`);
  });

  it("E11: texto vacío y sin nada que enmascarar", () => {
    expect(enmascarar("")).toBe("");
    expect(enmascarar("sin ids ni claves, 4613 y deadbeef")).toBe("sin ids ni claves, 4613 y deadbeef");
  });

  it("E12: muchos ids en un texto largo terminan (sin bucle) y se enmascaran todos", () => {
    const n = 300;
    const texto = Array.from({ length: n }, (_, i) => `id${i} ${hex("c", 12 + (i % 5))}`).join(" ; ");
    const esperado = Array.from({ length: n }, (_, i) => `id${i} ${HEX}`).join(" ; ");
    expect(enmascarar(texto)).toBe(esperado);
  });
});

describe("enmascarar · URLs con credencial", () => {
  it("E9: la clave desaparece y queda «credencial»@host; la URL sin credencial queda intacta", () => {
    const con = "postgresql://usuario-ficticio:clave-ficticia-4613@inv-008-db:5432/x";
    const salida = enmascarar(`conecta a ${con} y a https://ejemplo.invalid/a/b?c=1`);
    expect(salida).toBe("conecta a postgresql://«credencial»@inv-008-db:5432/x y a https://ejemplo.invalid/a/b?c=1");
    expect(salida).not.toContain("clave-ficticia-4613");
    expect(salida).not.toContain("usuario-ficticio");
  });

  it("E9b: dos URLs con credencial en la misma línea (sin bucle) y esquemas con +, . y -", () => {
    expect(enmascarar("a://u1:c1@h1 y postgres+x.y-z://u2:c2@h2/db")).toBe("a://«credencial»@h1 y postgres+x.y-z://«credencial»@h2/db");
  });

  it("E9c: una clave de 64 hex dentro de la URL no deja rastro (ni «hex» suelto: queda «credencial»)", () => {
    expect(enmascarar(`postgresql://inv_app:${hex("c", 64)}@inv-008-db:5432/x`)).toBe("postgresql://«credencial»@inv-008-db:5432/x");
  });

  it("E9d: un «@» sin esquema delante, o separado por espacio o «/», no se toca", () => {
    expect(enmascarar("correo ficticio@ejemplo.invalid y ruta /a/b@c")).toBe("correo ficticio@ejemplo.invalid y ruta /a/b@c");
  });
});

// Los locales de E14 y E14b dependen del sistema: el Mac los tiene todos y el runner Ubuntu del CI solo C y en_US.UTF-8. Un
// locale que no existe hace que bash escriba «setlocale: LC_ALL: cannot change locale» en stderr y la prueba falle por eso,
// no por el enmascarado. Cada caso corre solo si el sistema tiene el locale; el que no se prueba sale OMITIDO con su nombre,
// nunca pasa en silencio, y E14d falla si no queda ningún locale UTF-8 donde probar.
/** Mismo nombre para el mismo locale en glibc (`en_US.utf8`) y en macOS (`en_US.UTF-8`): la codificación en minúsculas y sin guiones. */
function normalizarLocale(locale: string): string {
  const [base, codificacion] = locale.trim().split(".");
  return codificacion === undefined ? base : `${base}.${codificacion.toLowerCase().replace(/-/g, "")}`;
}
/** Los locales que el sistema tiene de verdad (`locale -a`, normalizados). Vacío si `locale` no existe: entonces solo cuenta C. */
const LOCALES_DEL_SISTEMA = new Set(
  spawnSync("locale", ["-a"], { encoding: "utf8" })
    .stdout.split("\n")
    .map(normalizarLocale)
    .filter((l) => l !== ""),
);
const hayLocale = (locale: string): boolean => locale === "C" || LOCALES_DEL_SISTEMA.has(normalizarLocale(locale));
const LOCALES_E14 = ["C", "en_US.UTF-8", "es_CO.UTF-8", "en_US.ISO8859-1"];
const LOCALES_E14B = ["es_ES.UTF-8", "en_US.UTF-8"];

describe("locales del sistema (para E14 y E14b)", () => {
  it("normalizarLocale: el mismo locale se llama igual en glibc (en_US.utf8) y en macOS (en_US.UTF-8)", () => {
    expect(normalizarLocale("en_US.UTF-8")).toBe("en_US.utf8");
    expect(normalizarLocale("en_US.utf8")).toBe("en_US.utf8");
    expect(normalizarLocale("en_US.ISO8859-1")).toBe("en_US.iso88591");
    expect(normalizarLocale("C")).toBe("C");
  });

  it("hayLocale: C siempre; un locale que el sistema no tiene, no", () => {
    expect(hayLocale("C")).toBe(true);
    expect(hayLocale("xx_XX.UTF-8")).toBe(false);
  });

  // El bash 3.2 de macOS no avisa con un locale inexistente (pasaría en silencio: otra razón para omitir); el de Linux sí.
  it.skipIf(process.platform === "darwin")("premisa: con un locale inexistente bash avisa por stderr (por eso el caso se omite y no se compara con vacío)", () => {
    const r = funcion(script, "enmascarar abcdef123456", { ...envUnidad(), LC_ALL: "xx_XX.UTF-8" });
    expect(r.stderr).toContain("setlocale");
  });

  it("E14d: el sistema tiene al menos un locale UTF-8 de E14b donde probar el byte inválido", () => {
    expect(LOCALES_E14B.filter(hayLocale), `locales de E14b que existen: ninguno (el sistema tiene: ${[...LOCALES_DEL_SISTEMA].join(" ")})`).not.toHaveLength(0);
  });
});

// El bash 3.2 del Mac, en un locale UTF-8 (el de una terminal normal), toma el primer byte de «»  como parte del nombre de
// la variable: `$antes«hex»` se lee como `$antes\xC2` (set -u: «unbound variable»). Todo `$var` pegado a «» va entre llaves.
describe("enmascarar · locales (el bash 3.2 del Mac en UTF-8 y en C)", () => {
  for (const locale of LOCALES_E14) {
    it.skipIf(!hayLocale(locale))(`E14 (${locale}): hex, S, PROD y URL con clave dan lo mismo que en el locale por omisión`, () => {
      const texto = `a ${hex("a", 12)} b ${S} c ${P} d postgresql://u:clave-ficticia-4613@h/x e ${hex("B", 64)} ñ «ya»`;
      const r = funcion(script, `SHA='${S}'; LOG_SHA_PROD='${P}'; enmascarar "$TEXTO"`, { ...envUnidad(), TEXTO: texto, LC_ALL: locale });
      expect(r.stderr).toBe("");
      expect(r.status).toBe(0);
      expect(r.stdout).toBe(`a ${HEX} b ${S} c ${P} d postgresql://«credencial»@h/x e ${HEX} ñ «ya»`);
    });
  }

  // M-1 (security-reviewer, PR #1147): con un byte UTF-8 inválido en un locale UTF-8, `regexec` da error (no «no coincide»)
  // y los dos `[[ =~ ]]` fallan abiertos: no se enmascaraba NADA de la línea. `enmascarar` trabaja por bytes (LC_ALL=C
  // local). Los bytes inválidos se arman con printf dentro de bash (el entorno de Node solo lleva UTF-8 válido).
  // OJO: estos casos solo DISTINGUEN el defecto donde `regexec` falla abierto, que es el bash 3.2 del Mac: sin la línea
  // `local LC_ALL=C` los cuatro dan rojo allí. En Linux (glibc, bash 5.2.15, probado en un contenedor Debian) el enmascarado
  // funciona con o sin la línea: en el CI estos casos pasan, pero no prueban el arreglo. Los locales ausentes salen omitidos.
  const BYTES_INVALIDOS = [
    ["\\xff suelto", "x\\377y abcdef123456 http://u:p@h", "x\uFFFDy «hex» http://«credencial»@h"],
    ["\\xc2 suelto (UTF-8 cortado)", "x\\302 abcdef123456 http://u:p@h", "x\uFFFD «hex» http://«credencial»@h"],
  ] as const;
  for (const locale of LOCALES_E14B) {
    for (const [nombre, entrada, esperado] of BYTES_INVALIDOS) {
      it.skipIf(!hayLocale(locale))(`E14b (${locale}): con ${nombre} en la línea, el hex y la credencial se enmascaran igual`, () => {
        const r = funcion(script, `texto="$(printf '${entrada}')"; enmascarar "$texto"`, { ...envUnidad(), LC_ALL: locale });
        expect(r.stderr).toBe("");
        expect(r.status).toBe(0);
        expect(r.stdout).toBe(esperado);
      });
    }
  }

  it("E14c: LC_ALL=C dentro de enmascarar no se escapa: el locale de quien llama queda intacto", () => {
    const r = funcion(script, 'LC_ALL=es_ES.UTF-8; enmascarar "abcdef123456" >/dev/null; printf "%s" "$LC_ALL"', envUnidad());
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("es_ES.UTF-8");
  });
});

describe("limpiar_control", () => {
  const limpiar = (texto: string) => {
    const r = funcion(script, 'limpiar_control "$TEXTO"', { ...envUnidad(), TEXTO: texto });
    expect(r.status, r.stderr).toBe(0);
    return r.stdout;
  };

  it("E13: el retorno de carro pasa a salto de línea; los códigos de control (ESC, NUL…) se borran; tab y salto se conservan", () => {
    expect(limpiar("a\rb\u001b[31mc\u0007d\te\nf\u007fg")).toBe("a\nb[31mcd\te\nfg");
  });

  it("E13b: caracteres no ASCII intactos", () => {
    expect(limpiar("ñandú «ya»\r\u001bfin")).toBe("ñandú «ya»\nfin");
  });
});

// ───────────────────────── sitios del script (con falsos) ─────────────────────────
function preparar(extra: Record<string, string> = {}) {
  const repo = crearRepo(COPIAR);
  const base = carpetaTemporal("desplegar-log");
  envProduccionFicticio(base);
  mkdirSync(path.join(base, "respaldos"), { recursive: true });
  const cgroup = path.join(base, "cgroup");
  mkdirSync(path.join(cgroup, "system.slice"), { recursive: true });
  writeFileSync(path.join(cgroup, "system.slice", "memory.events"), "oom 0\noom_kill 0\n");
  const falsos = crearFalsos(base);
  const archivoMem = path.join(base, "meminfo");
  writeFileSync(archivoMem, "MemTotal: 8000000 kB\nMemAvailable: 4000000 kB\nSwapTotal: 4194300 kB\nSwapFree: 2590000 kB\n");
  const env = entorno(falsos, {
    INV_PROYECTO: "inv-008-prueba",
    INV_BASE: base,
    INV_MEMINFO: archivoMem,
    INV_CGROUP: cgroup,
    INV_ESPERA_MEDICION_S: "0",
    FALSO_ID: ID,
    FALSO_SHA: repo.sha,
    FALSO_SALUD: JSON.stringify({ estado: "ok", version: repo.sha }),
    FALSO_SALUD_ARCHIVO: path.join(base, "salud-falsa.json"),
    FALSO_CHECKS: JSON.stringify({
      total_count: 2,
      check_runs: [
        { name: "inv-gate", status: "completed", conclusion: "success", completed_at: "2026-11-20T10:00:00Z" },
        { name: "app-008", status: "completed", conclusion: "success", completed_at: "2026-11-20T09:59:00Z" },
      ],
    }),
    FALSO_COMPARE: JSON.stringify({ status: "ahead" }),
    FALSO_RESPALDOS_DIR: path.join(base, "respaldos"),
    FALSO_TAGS: path.join(base, "tags.txt"),
    ...extra,
  });
  const estado = path.join(base, "estado");
  const ponerEstado = (valores: Record<string, string>) => {
    mkdirSync(estado, { recursive: true });
    for (const [k, v] of Object.entries(valores)) writeFileSync(path.join(estado, k), `${v}\n`);
  };
  return { repo, base, falsos, env, script: path.join(repo.dir008, "scripts/desplegar-prod.sh"), ponerEstado };
}
type Preparado = ReturnType<typeof preparar>;

/** Un .tar con su manifest.json (como el de `docker save`) y su sha256. */
function crearTar(dir: string, etiquetas: string[]) {
  const fuente = carpetaTemporal("tar-log");
  writeFileSync(path.join(fuente, "manifest.json"), JSON.stringify([{ Config: "x", RepoTags: etiquetas, Layers: [] }]));
  const tar = path.join(dir, "imagenes.tar");
  spawnSync("tar", ["-cf", tar, "-C", fuente, "manifest.json"]);
  const sha = funcion(ruta008("scripts/produccion-comun.sh"), `sha256_de "${tar}"`).stdout.trim();
  return { tar, sha };
}
const tresEtiquetas = (sha: string) => [`inv-008-app:${sha}`, `inv-008-migrador:${sha}`, `inv-008-vigia:${sha}`];

/** Los tramos de 12 hex o más del texto que no son exactamente uno de los permitidos. */
const tramosSueltos = (texto: string, permitidos: string[]) => (texto.match(/[0-9a-fA-F]{12,}/g) ?? []).filter((t) => !permitidos.includes(t));
const linea = (texto: string, contiene: string) => texto.split("\n").find((l) => l.includes(contiene)) ?? "";

describe("desplegar-prod.sh · log enmascarado · docker load (l.219)", () => {
  // printf %b del falso: ids de capa de 12 hex, \r de la barra de progreso, ESC de color y el ID de la imagen.
  const salidaLoad = (sha: string) =>
    [
      `${hex("a1b2c3", 4)}: Loading layer  1.2MB/4.5MB\\r${hex("a1b2c3", 4)}: Loading layer  4.5MB/4.5MB`,
      `\\033[31mLoaded image: inv-008-app:${sha}\\033[0m`,
      `Loaded image ID: sha256:${hex("e", 64)}`,
    ].join("\\n");

  it("L1: --cargar feliz: ni stdout ni stderr traen \\r, ESC ni tramos de 12 hex que no sean el sha; sigue «DEPLOY VERIFICADO» al final", async () => {
    const p = preparar();
    const { tar, sha } = crearTar(p.base, tresEtiquetas(p.repo.sha));
    const r = await correr(p.script, [ID, "--cargar", tar, sha], { ...p.env, FALSO_LOAD_SALIDA: salidaLoad(p.repo.sha) });
    expect(r.status, r.stderr).toBe(0);
    const todo = `${r.stdout}\n${r.stderr}`;
    expect(todo).not.toMatch(/\r/);
    expect(todo).not.toMatch(/\u001b/);
    expect(tramosSueltos(todo, [p.repo.sha])).toEqual([]);
    expect(r.stdout.trim().split("\n").at(-1)).toBe(`DEPLOY VERIFICADO ${p.repo.sha}`);
    // La salida de docker load sigue a la vista, línea a línea y enmascarada, con su rótulo.
    expect(r.stderr).toContain(`[desplegar-prod] docker load: ${HEX}: Loading layer  1.2MB/4.5MB\n`);
    expect(r.stderr).toContain(`[desplegar-prod] docker load: ${HEX}: Loading layer  4.5MB/4.5MB\n`);
    // Al cargar, SHA todavía no se leyó (lo lee verificar_imagenes después): ningún sha está en la lista blanca, ni el de la etiqueta.
    expect(r.stderr).toContain(`[desplegar-prod] docker load: [31mLoaded image: inv-008-app:${HEX}[0m\n`);
    expect(r.stderr).toContain(`[desplegar-prod] docker load: Loaded image ID: sha256:${HEX}\n`);
  });

  it("L1b: con docker load sin salida el despliegue sigue igual (la salida por omisión del falso)", async () => {
    const p = preparar();
    const { tar, sha } = crearTar(p.base, tresEtiquetas(p.repo.sha));
    const r = await correr(p.script, [ID, "--cargar", tar, sha], p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout.trim().split("\n").at(-1)).toBe(`DEPLOY VERIFICADO ${p.repo.sha}`);
    expect(p.falsos.llamadas().find((l) => l[1] === "load")).toEqual(["docker", "load", "-i", tar]);
  });

  it("L2: docker load que falla aborta: código ≠ 0, «docker load falló (código 1)», su salida enmascarada y nada levantado", async () => {
    const p = preparar();
    const { tar, sha } = crearTar(p.base, tresEtiquetas(p.repo.sha));
    const r = await correr(p.script, [ID, "--cargar", tar, sha], { ...p.env, FALSO_LOAD_RC: "1", FALSO_LOAD_SALIDA: `Error: layer ${hex("9", 64)} corrupta\\n` });
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    expect(r.stderr).toMatch(/docker load falló \(código 1\)/);
    expect(r.stderr).toContain(`docker load: Error: layer ${HEX} corrupta`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
    expect(p.falsos.llamadas().some((l) => l[0] === "docker" && l[1] === "compose")).toBe(false);
  });
});

describe("desplegar-prod.sh · log enmascarado · docker image rm (l.967)", () => {
  const script2 = ruta008("scripts/desplegar-prod.sh");
  const actual = "a".repeat(40);
  const viejo = "c".repeat(40);
  const fijar = [
    '[ "$(command -v docker)" = "$FALSO_BIN/docker" ] || exit 97',
    "INV_PROYECTO_ACTIVO='inv-008-prod'",
    'INV_RAIZ="$T_BASE"',
    'INV_ESTADO_DIR="$T_BASE/estado"',
    `SHA='${actual}'`,
  ].join("; ");

  function prepararRetencion(extra: Record<string, string>) {
    const base = carpetaTemporal("retencion-log");
    const falsos = crearFalsos(base);
    mkdirSync(path.join(base, "estado"));
    writeFileSync(path.join(base, "estado", "sha-anterior"), `${"b".repeat(40)}\n`);
    mkdirSync(path.join(base, "imagenes"));
    const imagenes = [...tresEtiquetas(viejo), ...tresEtiquetas(actual), "pi-app:latest", ""];
    return entorno(falsos, { FALSO_BIN: falsos.fijos, FALSO_IMAGENES: imagenes.join("\\n"), T_BASE: base, ...extra });
  }

  it("R1: la línea «no se pudo borrar…» no trae 12 hex, conserva el texto del error (enmascarado) y no trae ESC; solo la primera línea", async () => {
    const env = prepararRetencion({
      FALSO_RM_IMAGEN_RC: "1",
      FALSO_RM_IMAGEN_REF: `inv-008-migrador:${viejo}`,
      FALSO_RM_IMAGEN_ERR: `\\033[31mError response from daemon: unable to delete inv-008-migrador:${viejo}: ficticio\\033[0m\\nsegunda línea ${hex("b", 64)}`,
    });
    const r = funcion(script2, `${fijar}; purgar_imagenes`, env);
    expect(r.status, r.stderr).toBe(0);
    const l = linea(r.stderr, "no se pudo borrar la imagen inv-008-migrador");
    expect(l, r.stderr).toContain(`unable to delete inv-008-migrador:${HEX}: ficticio`);
    expect(l).toContain("no se pudo borrar la imagen inv-008-migrador:ccccccc (se sigue): ");
    expect(r.stderr).not.toMatch(/\u001b/);
    expect(r.stderr).not.toContain("segunda línea");
    expect(tramosSueltos(r.stderr, [actual])).toEqual([]);
  });

  it("R1b: con el error por omisión del falso (id largo en el texto) tampoco queda el id; el error sin texto no deja «: » colgado", async () => {
    const env = prepararRetencion({ FALSO_RM_IMAGEN_RC: "1", FALSO_RM_IMAGEN_REF: `inv-008-app:${viejo}` });
    const r = funcion(script2, `${fijar}; purgar_imagenes`, env);
    expect(r.status, r.stderr).toBe(0);
    expect(linea(r.stderr, "no se pudo borrar la imagen inv-008-app")).toContain(`unable to delete inv-008-app:${HEX}: ficticio`);
    expect(tramosSueltos(r.stderr, [actual])).toEqual([]);
  });

  it("R1c: el error con \\r dentro (barra de progreso) no corta ni cuela el resto: solo la primera línea limpia", async () => {
    const env = prepararRetencion({ FALSO_RM_IMAGEN_RC: "1", FALSO_RM_IMAGEN_REF: `inv-008-vigia:${viejo}`, FALSO_RM_IMAGEN_ERR: `uno\\rdos ${hex("f", 64)}` });
    const r = funcion(script2, `${fijar}; purgar_imagenes`, env);
    expect(r.status, r.stderr).toBe(0);
    const l = linea(r.stderr, "no se pudo borrar la imagen inv-008-vigia");
    expect(l).toMatch(/\(se sigue\): uno$/);
    expect(r.stderr).not.toMatch(/\r/);
    expect(tramosSueltos(r.stderr, [actual])).toEqual([]);
  });
});

describe("desplegar-prod.sh · log enmascarado · sitios del despliegue", () => {
  it("S1 (l.572): «la app corre <otra imagen> y no la imagen enviada» enmascara los dos ids, también después del source del paso 0", async () => {
    const p = preparar({ FALSO_IMAGEN_CONTENEDOR: `sha256:${hex("f", 64)}` });
    const r = await correr(p.script, [ID], p.env);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    // Control: el paso 0 (que hace source de crear-roles-prod.sh y recarga produccion-comun.sh) corrió ANTES del fallo.
    const iPaso0 = r.stderr.indexOf("paso 0:");
    const iFallo = r.stderr.indexOf("no la imagen enviada");
    expect(iPaso0, r.stderr).toBeGreaterThanOrEqual(0);
    expect(iFallo, r.stderr).toBeGreaterThan(iPaso0);
    expect(linea(r.stderr, "no la imagen enviada")).toBe(`❌ [desplegar-prod] la app corre sha256:${HEX} y no la imagen enviada sha256:${HEX}`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
  });

  it("S2 (l.275): camino feliz: el ID de la imagen sale «hex» y el sha pasa; ni el id ni el digest aparecen en ninguna salida", async () => {
    const p = preparar();
    const r = await correr(p.script, [ID], p.env);
    expect(r.status, r.stderr).toBe(0);
    expect(linea(r.stderr, "imagen sha256:")).toBe(`[desplegar-prod] imagen sha256:${HEX} · sha ${p.repo.sha} · migrador y vigía del mismo sha`);
    expect(`${r.stdout}\n${r.stderr}`).not.toMatch(/d{12}/);
    expect(tramosSueltos(`${r.stdout}\n${r.stderr}`, [p.repo.sha])).toEqual([]);
    expect(r.stdout.trim().split("\n").at(-1)).toBe(`DEPLOY VERIFICADO ${p.repo.sha}`);
  });

  it("S3 (l.285): --sin-migrar con una imagen que no es la actual ni la anterior enmascara las dos del estado", async () => {
    const p = preparar();
    p.ponerEstado({ "imagen-actual": `sha256:${hex("a", 64)}`, "imagen-anterior": `sha256:${hex("b", 64)}` });
    const r = await correr(p.script, [ID, "--sin-migrar"], p.env);
    expect(r.status).not.toBe(0);
    expect(linea(r.stderr, "--sin-migrar es solo para volver")).toBe(`❌ [desplegar-prod] --sin-migrar es solo para volver a la imagen actual o a la anterior (sha256:${HEX} / sha256:${HEX})`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
  });

  // verificar_memswap se prueba aparte: en el despliegue completo, un Memory ≠ MemorySwap lo corta antes reaplicar_limites
  // (produccion-comun.sh, fuera de alcance de H-1), cuyos mensajes llevan el nombre del contenedor con su id.
  const CID = hex("9", 64);
  // INV_PROYECTO_ACTIVO = INV_PROYECTO_PRUEBA: raiz_cgroup acepta INV_CGROUP solo con el proyecto de prueba.
  const FIJAR_MEMSWAP = 'INV_PROYECTO_ACTIVO="$INV_PROYECTO_PRUEBA"; COMPOSE=(docker compose -p inv-008-prueba); verificar_memswap';
  const envMemswap = (extra: Record<string, string>) => {
    const base = carpetaTemporal("memswap-log");
    const cgroup = path.join(base, "cgroup");
    mkdirSync(cgroup, { recursive: true });
    return { cgroup, env: entorno(crearFalsos(base), { INV_CGROUP: cgroup, FALSO_CIDS_PS: `${CID}\\n`, ...extra }) };
  };

  it("S4 (l.359): memoria con swap: el id del contenedor (64 hex) sale «hex»", () => {
    const r = funcion(script, FIJAR_MEMSWAP, envMemswap({ FALSO_MEMSWAP: "402653184 805306368" }).env);
    expect(r.status).toBe(1);
    expect(r.stderr).toBe(`❌ [desplegar-prod] el contenedor ${HEX} tiene Memory=402653184 y MemorySwap=805306368: el tope de memoria no es real\n`);
  });

  it("S4b (l.363): memory.swap.max distinto de 0: el id del contenedor sale «hex»", () => {
    const largo = hex("c", 64);
    const { cgroup, env } = envMemswap({ FALSO_ID_LARGO: largo });
    mkdirSync(path.join(cgroup, "system.slice", `docker-${largo}.scope`), { recursive: true });
    writeFileSync(path.join(cgroup, "system.slice", `docker-${largo}.scope`, "memory.swap.max"), "max\n");
    const r = funcion(script, FIJAR_MEMSWAP, env);
    expect(r.status).toBe(1);
    expect(r.stderr).toBe(`❌ [desplegar-prod] el contenedor ${HEX} puede usar swap (memory.swap.max = max)\n`);
  });

  it("S5 (l.212): --cargar con un sha256 incorrecto enmascara el del .tar y el del Mac", async () => {
    const p = preparar();
    const { tar, sha } = crearTar(p.base, tresEtiquetas(p.repo.sha));
    const r = await correr(p.script, [ID, "--cargar", tar, hex("0", 64)], p.env);
    expect(r.status).not.toBe(0);
    expect(r.stderr).not.toContain(sha);
    expect(linea(r.stderr, "no coincide")).toBe(`❌ [desplegar-prod] el sha256 del .tar no coincide con el del Mac: ${HEX} ≠ ${HEX}. No se carga.`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
  });

  it("S6a (l.261): una imagen que no existe no imprime su id", async () => {
    const p = preparar({ FALSO_IMAGEN_FALTA: ID });
    const r = await correr(p.script, [ID], p.env);
    expect(r.status).not.toBe(0);
    expect(linea(r.stderr, "no existe la imagen")).toBe(`❌ [desplegar-prod] no existe la imagen sha256:${HEX} en este Docker`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
  });

  it("S6c (l.262): una imagen con un ID que no es de 64 hex no imprime la referencia con el id", async () => {
    const p = preparar({ FALSO_ID: "no-es-un-id" });
    const r = await correr(p.script, [ID], p.env);
    expect(r.status).not.toBe(0);
    expect(linea(r.stderr, "ID inesperado")).toBe(`❌ [desplegar-prod] la imagen sha256:${HEX} tiene un ID inesperado`);
    expect(tramosSueltos(r.stderr, [p.repo.sha])).toEqual([]);
  });

  it("S6d (l.271): una imagen que no es amd64 no imprime su id", async () => {
    const p = preparar({ FALSO_ARQ: "arm64" });
    const r = await correr(p.script, [ID], p.env);
    expect(r.status).not.toBe(0);
    expect(linea(r.stderr, "no es amd64")).toBe(`❌ [desplegar-prod] sha256:${HEX} no es amd64 (el VPS es x86_64)`);
    expect(tramosSueltos(r.stderr, [p.repo.sha])).toEqual([]);
  });

  it("S6e (l.270 y 273): el migrador o el vigía que faltan o son de otro sha se nombran con el sha enviado (S), que pasa intacto", async () => {
    const p = preparar();
    const falta = await correr(p.script, [ID], { ...p.env, FALSO_IMAGEN_FALTA: `inv-008-vigia:${p.repo.sha}` });
    expect(linea(falta.stderr, "falta la imagen")).toBe(`❌ [desplegar-prod] falta la imagen inv-008-vigia:${p.repo.sha} (se construyen y envían las tres juntas)`);
    const otro = await correr(p.script, [ID], { ...p.env, FALSO_SHA_MIGRADOR: hex("e", 40) });
    expect(linea(otro.stderr, "no es del mismo sha")).toBe(`❌ [desplegar-prod] inv-008-migrador:${p.repo.sha} no es del mismo sha que la app`);
  });

  it("S6b (l.1083): un argumento sobrante con un id sale «hex»; l.1082: una opción desconocida con 12 hex también", async () => {
    const p = preparar();
    const sobra = await correr(p.script, [ID, `sha256:${hex("e", 64)}`], p.env);
    expect(sobra.status).not.toBe(0);
    expect(linea(sobra.stderr, "sobra el argumento")).toBe(`❌ [desplegar-prod] sobra el argumento sha256:${HEX}`);
    const opcion = await correr(p.script, [`--${hex("c", 20)}`], p.env);
    expect(opcion.status).not.toBe(0);
    expect(linea(opcion.stderr, "opción desconocida")).toBe(`❌ [desplegar-prod] opción desconocida: --${HEX}`);
    expect(tramosSueltos(`${sobra.stderr}\n${opcion.stderr}`, [])).toEqual([]);
  });

  describe("el clon (l.250, 254, 256)", () => {
    it("S7 (l.256): el clon en un HEAD que no es S ni PROD: «el clon está en «hex», no en <S>»", async () => {
      const p = preparar();
      p.ponerEstado({ "sha-actual": "7".repeat(40) });
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "otro"]);
      const cabeza = git(p.repo.dir, ["rev-parse", "HEAD"]);
      const r = await correr(p.script, [ID], p.env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).not.toContain(cabeza);
      expect(linea(r.stderr, "el clon está en")).toContain(`el clon está en ${HEX}, no en ${p.repo.sha}: git -C `);
      expect(tramosSueltos(r.stderr, [p.repo.sha, "7".repeat(40)])).toEqual([]);
    });

    it("S7b (l.256): si el HEAD del clon es el sha que corre (PROD), pasa intacto", async () => {
      const p = preparar();
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "otro"]);
      const cabeza = git(p.repo.dir, ["rev-parse", "HEAD"]);
      p.ponerEstado({ "sha-actual": cabeza });
      const r = await correr(p.script, [ID], p.env);
      expect(r.status).not.toBe(0);
      expect(linea(r.stderr, "el clon está en")).toContain(`el clon está en ${cabeza}, no en ${p.repo.sha}: git -C `);
    });

    it("S7c (l.254): reversa con el clon en un HEAD que no es el sha que corre: cabeza «hex»; el que corre (PROD) y S intactos", async () => {
      const p = preparar();
      const corre = "7".repeat(40);
      p.ponerEstado({ "sha-actual": corre, "imagen-actual": ID });
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "otro"]);
      const cabeza = git(p.repo.dir, ["rev-parse", "HEAD"]);
      const r = await correr(p.script, [ID, "--sin-migrar"], p.env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).not.toContain(cabeza);
      expect(linea(r.stderr, "reversa: el clon está en")).toContain(`reversa: el clon está en ${HEX}; debe estar en el sha que corre (${corre}) o más adelante, con la imagen ${p.repo.sha} anterior a él.`);
    });

    it("S7d (l.250): reversa feliz con el clon más adelante que el sha que corre: cabeza «hex», PROD y S intactos", async () => {
      const p = preparar();
      const corre = p.repo.sha;
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "uno"]);
      const nuevo = git(p.repo.dir, ["rev-parse", "HEAD"]);
      git(p.repo.dir, ["commit", "-q", "--allow-empty", "-m", "dos"]);
      const cabeza = git(p.repo.dir, ["rev-parse", "HEAD"]);
      p.ponerEstado({ "sha-actual": nuevo, "imagen-actual": ID, "sha-anterior": corre });
      const r = await correr(p.script, [`inv-008-app:${corre}`, "--sin-migrar"], p.env);
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).not.toContain(cabeza);
      expect(linea(r.stderr, "reversa con el compose del clon")).toBe(`[desplegar-prod] reversa con el compose del clon (${HEX}, desde el sha que corre ${nuevo}): solo la imagen vuelve a ${corre}`);
    });
  });

  describe("la espera de la medición (l.519 y 522)", () => {
    const COMPOSE = "docker-compose.prod.yml";
    /** Un cambio del digest de la base (600 s): el motivo trae el digest de 64 hex de las dos versiones. */
    async function desplegarCambioDigest(p: Preparado, extra: Entorno = {}) {
      const corre = p.repo.sha;
      p.ponerEstado({ "sha-actual": corre, "imagen-actual": `sha256:${hex("a", 64)}` });
      const ruta = path.join(p.repo.dir008, COMPOSE);
      const texto = readFileSync(ruta, "utf8");
      expect(texto).toContain("postgres:16-alpine@sha256:1d5b");
      writeFileSync(ruta, texto.replace("postgres:16-alpine@sha256:1d5b", "postgres:16-alpine@sha256:9d5b"));
      git(p.repo.dir, ["add", "-A"]);
      git(p.repo.dir, ["commit", "-q", "-m", "cambio de digest"]);
      const nuevo = git(p.repo.dir, ["rev-parse", "HEAD"]);
      const r = await correr(p.script, [ID], { ...p.env, FALSO_SHA: nuevo, FALSO_SALUD: JSON.stringify({ estado: "ok", version: nuevo }), ...extra });
      return { r, nuevo, corre };
    }

    it("S8a (l.522): la línea de espera no trae el digest de 64 hex y conserva el sha que corre (PROD)", async () => {
      const p = preparar();
      delete p.env.INV_ESPERA_MEDICION_S;
      const { r, corre } = await desplegarCambioDigest(p);
      expect(r.status, r.stderr).toBe(0);
      const l = linea(r.stderr, "espera de la medición");
      expect(l).toMatch(/^\[desplegar-prod\] espera de la medición: 600 s · cambian servicios, límites o imágenes del compose respecto de /);
      expect(l).toContain(`respecto de ${corre}: `);
      expect(l).toContain(`sha256:${HEX}`);
      expect(l).not.toMatch(/[0-9a-f]{64}/);
      expect(tramosSueltos(l, [corre])).toEqual([]);
    });

    it("S8b (l.519): con INV_ESPERA_MEDICION_S explícito, el motivo también sale enmascarado", async () => {
      const p = preparar();
      const { r, corre } = await desplegarCambioDigest(p);
      expect(r.status, r.stderr).toBe(0);
      const l = linea(r.stderr, "INV_ESPERA_MEDICION_S explícito");
      expect(l).toContain("la comparación daba 600 s: ");
      expect(l).toContain(`respecto de ${corre}: `);
      expect(l).toContain(`sha256:${HEX}`);
      expect(tramosSueltos(l, [corre])).toEqual([]);
    });
  });

  it("S9 (l.804): /api/salud con otra versión y un campo de 64 hex: el cuerpo (hasta 200 bytes) sale enmascarado y la versión esperada intacta", async () => {
    const cuerpo = JSON.stringify({ estado: "ok", version: "local", detalle: hex("a", 64), nota: "ficticia" });
    const p = preparar({ FALSO_SALUD: cuerpo });
    const r = await correr(p.script, [ID], p.env);
    expect(r.status).not.toBe(0);
    expect(r.stdout).not.toMatch(/DEPLOY VERIFICADO/);
    const l = linea(r.stderr, "/api/salud por la entrada no dice ok");
    expect(l).toContain(`con la versión ${p.repo.sha}: {"estado":"ok","version":"local","detalle":"${HEX}","nota":"ficticia"}`);
    expect(tramosSueltos(r.stderr, [p.repo.sha]), r.stderr).toEqual([]);
  });
});

// ───────────────────────── candado estático ─────────────────────────
// Ninguna llamada a `informar` o `morir` de desplegar-prod.sh interpola una variable que puede traer un id, un sha256 o un
// error crudo sin pasar por informar_enmascarado / morir_enmascarado.
const PELIGROSAS = /\$\{?(?:ID|cid|imagen_actual|imagen|ref|real|esperado|cabeza|salud|err|porque|anterior|1)(?![A-Za-z0-9_])/;
const LLAMADA = /(?<![A-Za-z0-9_])(informar|morir)(_enmascarado)?(?![A-Za-z0-9_])/g;

/** Líneas (con su número) que llaman a informar/morir a secas e interpolan una variable peligrosa. */
function llamadasSinMascara(texto: string): Array<{ n: number; texto: string }> {
  const sinMascara: Array<{ n: number; texto: string }> = [];
  texto.split("\n").forEach((cruda, i) => {
    const t = cruda.trim();
    if (!t || t.startsWith("#")) return;
    // Cada llamada de la línea (una línea puede traer «… || morir "x"; informar_enmascarado "y"»): sus argumentos van
    // hasta la siguiente llamada.
    const llamadas = [...t.matchAll(LLAMADA)];
    llamadas.forEach((m, k) => {
      if (m[2]) return;
      const fin = llamadas[k + 1]?.index ?? t.length;
      if (PELIGROSAS.test(t.slice(m.index + m[0].length, fin))) sinMascara.push({ n: i + 1, texto: t });
    });
  });
  return sinMascara;
}

describe("desplegar-prod.sh · candado C1: nada peligroso va a informar/morir sin enmascarar", () => {
  it("C1: ninguna llamada a informar/morir interpola ID, cid, imagen, ref, real, esperado, cabeza, salud, err, porque, imagen_actual, anterior ni $1 sin enmascarar", () => {
    expect(llamadasSinMascara(readFileSync(script, "utf8"))).toEqual([]);
  });

  it("C1 (control positivo): detecta las líneas plantadas, también las de dos llamadas y las de ${var:-…}", () => {
    const plantadas = [
      'morir "la imagen $ID no sirve"',
      '[ -n "$x" ] || informar "corre ${imagen_actual:-ninguna}"',
      'cmd || morir "falló $1"',
      '  informar "ok" && morir "error: ${err%%$\'\\n\'*}"',
      'informar "salud: $(printf \'%s\' "$salud" | head -c 200)"',
    ];
    for (const t of plantadas) expect(llamadasSinMascara(t), t).toHaveLength(1);
  });

  it("C1 (control negativo): las enmascaradas, las de variables inocuas y los comentarios pasan", () => {
    const limpias = [
      'morir_enmascarado "la imagen $ID no sirve"',
      'informar_enmascarado "corre ${imagen_actual:-ninguna} y $cid"',
      'morir "el sha $sha no está en main"',
      'informar "disco: $((kb / 1024)) GB"',
      '# informar "no cuenta $ID"',
      'informar "docker load: $(enmascarar "$linea")"',
    ];
    for (const t of limpias) expect(llamadasSinMascara(t), t).toEqual([]);
  });
});
