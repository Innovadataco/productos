// INV-SPEC-26: el mantenimiento automático de git (gc --auto / maintenance run --auto) cambia el árbol de un clon de
// prueba mientras corre otra prueba (crea y borra .git/objects/maintenance.lock, empaqueta objetos) y tumba las
// pruebas que comparan la foto del árbol del clon, que incluye .git. Esto lo demuestra sin depender del reloj:
// umbral al mínimo y objetos sueltos de sobra, de modo que el mantenimiento SIEMPRE tiene algo que hacer.
//   - Control: un clon «a la antigua» (config por omisión) cambia de foto.
//   - Candado: el clon de clonGitLimpio (falsos.ts) no cambia, con la misma provocación.
//   - Config: clonGitLimpio fija las dos claves y git() las antepone a cada llamada.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { carpetaTemporal, clonGitLimpio, crearRepo, git } from "./falsos";

const BASE_GIT = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
const IDENTIDAD = ["-c", "user.name=prueba", "-c", "user.email=prueba@ejemplo.invalid", "-c", "commit.gpgsign=false"];

/** La misma foto que toma esperados-diarios-mac.test.ts: todo el árbol, también .git. */
const arbol = (dir: string) => readdirSync(dir, { recursive: true }).map(String).sort();

/** git directo, SIN las claves de mantenimiento de falsos.ts: lo que haría un clon «a la antigua». */
function gitBruto(dir: string, args: string[], env: Record<string, string> = {}) {
  const r = spawnSync("git", [...IDENTIDAD, ...args], { cwd: dir, env: { ...process.env, ...BASE_GIT, ...env }, encoding: "utf8", input: "" });
  if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/** Valor efectivo de una clave de config en ese directorio (vacío si no está), sin lanzar. */
function valor(dir: string, clave: string, env: Record<string, string> = {}): string {
  const r = spawnSync("git", ["config", "--get", clave], { cwd: dir, env: { ...process.env, ...BASE_GIT, ...env }, encoding: "utf8" });
  return r.stdout.trim();
}

/** Corre `fn` con variables añadidas al entorno del proceso (git() las hereda) y las deja como estaban. */
function conEntorno<T>(extra: Record<string, string>, fn: () => T): T {
  const previo = Object.fromEntries(Object.keys(extra).map((k) => [k, process.env[k]]));
  Object.assign(process.env, extra);
  try {
    return fn();
  } finally {
    for (const [k, v] of Object.entries(previo)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const carpetas: string[] = [];
function carpeta(prefijo: string): string {
  const c = carpetaTemporal(prefijo);
  carpetas.push(c);
  return c;
}
afterEach(() => {
  for (const c of carpetas.splice(0)) rmSync(c, { recursive: true, force: true });
});

function conArchivos(prefijo: string): string {
  const dir = carpeta(prefijo);
  mkdirSync(path.join(dir, "scripts"));
  writeFileSync(path.join(dir, "scripts", "uno.sh"), "#!/bin/bash\necho ficticio\n");
  writeFileSync(path.join(dir, "nota.ficticio.txt"), "contenido ficticio\n");
  return dir;
}

/** Clon «a la antigua»: init + add + commit con la config por omisión (sin claves de mantenimiento). */
function clonAntiguo(): string {
  const dir = conArchivos("mant-antiguo");
  gitBruto(dir, ["init", "-q", "-b", "main"]);
  gitBruto(dir, ["add", "-A"]);
  gitBruto(dir, ["commit", "-q", "-m", "clon de prueba"]);
  return dir;
}

/** Clon que arma la ayuda real de las pruebas. */
function clonCorregido(): string {
  const dir = conArchivos("mant-clon-limpio");
  clonGitLimpio(dir);
  return dir;
}

/**
 * Objetos sueltos de sobra: dos blobs sueltos cuyo sha empieza por 17. git mira solo la carpeta objects/17 y
 * exige más de (gc.auto + 255) / 256 objetos en ella, así que con gc.auto=1 dos bastan; los contenidos salen de un
 * contador, no del azar ni del reloj. El sha se calcula aquí y solo se escribe lo que cae en 17.
 */
function sembrarObjetosSueltos(dir: string): void {
  let n = 0;
  for (let hallados = 0; hallados < 2; n++) {
    const contenido = `relleno ficticio ${n}`;
    const sha = createHash("sha1").update(`blob ${Buffer.byteLength(contenido)}\0${contenido}`).digest("hex");
    if (!sha.startsWith("17")) continue;
    const r = spawnSync("git", ["hash-object", "-w", "--stdin"], { cwd: dir, env: { ...process.env, ...BASE_GIT }, input: contenido, encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    hallados++;
  }
}

/** Configuración «de la máquina» que fuerza el umbral al mínimo y deja el mantenimiento síncrono. El repo manda sobre ella. */
function entornoProvocador(): Record<string, string> {
  const archivo = path.join(carpeta("mant-global"), "gitconfig");
  writeFileSync(archivo, "[gc]\n\tauto = 1\n\tautoDetach = false\n[maintenance]\n\tautoDetach = false\n");
  return { GIT_CONFIG_GLOBAL: archivo };
}

const hayPaquetes = (dir: string) => readdirSync(path.join(dir, ".git", "objects", "pack")).some((n) => n.endsWith(".pack"));

/*
 * Las dos formas en que el mantenimiento llega a un clon de prueba. `git gc --auto` lo frena gc.auto=0; el que
 * disparan por su cuenta los comandos que escriben (un commit) lo frena maintenance.auto=false: en los git nuevos la
 * tarea por omisión ya no mira gc.auto, así que las dos claves hacen falta. No se prueba `git maintenance run --auto`
 * invocado a mano: es una orden explícita y ninguna clave del repo la apaga, y las pruebas no la usan.
 */
const COMMIT_QUE_DISPARA = ["commit", "-q", "--allow-empty", "-m", "otro"];

/**
 * Lo que se mide de un commit es la CAUSA, no el efecto: si lanza `git maintenance run`, que toma
 * objects/maintenance.lock apenas arranca aunque luego no haga nada (eso es lo que mostró la foto del CI). Que cree o
 * no paquetes depende de la versión de git (2.54 empaqueta con la tarea por omisión, 2.56 no con las mismas
 * condiciones), así que no se afirma. Cada llamada usa su propio archivo de traza (GIT_TRACE añade, no sobrescribe).
 */
function nuevaTraza(): string {
  return path.join(carpeta("mant-traza"), "traza.txt");
}
const textoTraza = (traza: string) => (existsSync(traza) ? readFileSync(traza, "utf8") : "");
const lanzoMantenimiento = (traza: string) => textoTraza(traza).includes("maintenance run");

/** Para el mensaje de fallo: qué lanzó el commit (líneas con git y maintenance/gc/repack), sin hora ni rutas, recortadas. */
function resumenTraza(traza: string): string {
  const lineas = textoTraza(traza)
    .split("\n")
    .filter((l) => /\bgit\b/.test(l) && /maintenance|\bgc\b|repack/.test(l))
    .map((l) => l.replace(/^\S+\s+\S+:\d+\s+/, "").replace(/\/[^\s]*/g, "<ruta>").slice(0, 160));
  return lineas.length ? `el commit lanzó:\n${lineas.slice(0, 12).join("\n")}` : "la traza no tiene líneas de git con maintenance/gc/repack";
}

describe("falsos.ts · el mantenimiento automático de git cambia el árbol de un clon «a la antigua» (el defecto)", () => {
  it("git gc --auto con el umbral forzado: la foto del árbol cambia (control)", () => {
    const dir = clonAntiguo();
    sembrarObjetosSueltos(dir);
    const antes = arbol(dir);
    gitBruto(dir, ["gc", "--auto"], entornoProvocador());
    expect(arbol(dir)).not.toEqual(antes);
    expect(hayPaquetes(dir)).toBe(true);
  });

  it("un commit lanza `git maintenance run` por su cuenta (control: la causa, que se ve en la traza)", () => {
    const dir = clonAntiguo();
    const traza = nuevaTraza();
    gitBruto(dir, COMMIT_QUE_DISPARA, { ...entornoProvocador(), GIT_TRACE: traza });
    expect(lanzoMantenimiento(traza), `el commit no lanzó «maintenance run»; ${resumenTraza(traza)}`).toBe(true);
  });
});

describe("falsos.ts · clonGitLimpio: con la misma provocación el árbol no cambia", () => {
  it("git gc --auto con el umbral forzado por la config de la máquina: las dos fotos, .git incluido, son iguales", () => {
    const dir = clonCorregido();
    sembrarObjetosSueltos(dir);
    const antes = arbol(dir);
    gitBruto(dir, ["gc", "--auto"], entornoProvocador());
    expect(arbol(dir)).toEqual(antes);
    expect(hayPaquetes(dir)).toBe(false);
    expect(existsSync(path.join(dir, ".git", "objects", "maintenance.lock"))).toBe(false);
  });

  it("un commit no lanza `git maintenance run` (ni toma maintenance.lock ni empaqueta nada) en el clon", () => {
    const dir = clonCorregido();
    sembrarObjetosSueltos(dir);
    const traza = nuevaTraza();
    gitBruto(dir, COMMIT_QUE_DISPARA, { ...entornoProvocador(), GIT_TRACE: traza });
    expect(existsSync(traza), "GIT_TRACE no escribió nada: la prueba no mediría nada").toBe(true);
    expect(lanzoMantenimiento(traza), resumenTraza(traza)).toBe(false);
    expect(hayPaquetes(dir)).toBe(false);
    expect(existsSync(path.join(dir, ".git", "objects", "maintenance.lock"))).toBe(false);
  });
});

describe("falsos.ts · la configuración que fija el montaje", () => {
  it("clonGitLimpio deja maintenance.auto=false y gc.auto=0 en la config del propio clon", () => {
    const dir = clonCorregido();
    const config = path.join(dir, ".git", "config");
    const enArchivo = (clave: string) => spawnSync("git", ["config", "--file", config, "--get-all", clave], { encoding: "utf8" }).stdout.trim();
    expect(enArchivo("maintenance.auto")).toBe("false");
    expect(enArchivo("gc.auto")).toBe("0");
  });

  it("crearRepo (el repo temporal de desplegar-*, limites, construir-imagen…) nace con las mismas dos claves y con un solo commit", () => {
    const repo = crearRepo([], { "nota.ficticio.txt": "contenido ficticio\n" });
    carpetas.push(repo.dir);
    expect(valor(repo.dir, "maintenance.auto")).toBe("false");
    expect(valor(repo.dir, "gc.auto")).toBe("0");
    expect(gitBruto(repo.dir, ["rev-list", "--count", "HEAD"])).toBe("1");
  });

  it("clonGitLimpio sigue dejando un clon limpio con un solo commit", () => {
    const dir = clonCorregido();
    expect(gitBruto(dir, ["status", "--porcelain"])).toBe("");
    expect(gitBruto(dir, ["rev-list", "--count", "HEAD"])).toBe("1");
  });

  it("git() antepone maintenance.auto=false y gc.auto=0 a cada llamada, también contra una config de entorno que quiera reactivarlos", () => {
    const dir = clonAntiguo(); // sin claves en su config: lo que se prueba son los -c de git()
    const entorno = { GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "gc.auto", GIT_CONFIG_VALUE_0: "1", GIT_CONFIG_KEY_1: "maintenance.auto", GIT_CONFIG_VALUE_1: "true" };
    // El entorno pisa la config del repo, pero no la línea de órdenes: los -c de git() ganan.
    conEntorno(entorno, () => {
      expect(git(dir, ["config", "--get", "gc.auto"])).toBe("0");
      expect(git(dir, ["config", "--get", "maintenance.auto"])).toBe("false");
    });
  });

  it("git() no dispara el mantenimiento al escribir, aunque el entorno fuerce el umbral al mínimo", () => {
    const dir = clonAntiguo();
    sembrarObjetosSueltos(dir);
    const entorno = { GIT_CONFIG_COUNT: "3", GIT_CONFIG_KEY_0: "gc.auto", GIT_CONFIG_VALUE_0: "1", GIT_CONFIG_KEY_1: "gc.autoDetach", GIT_CONFIG_VALUE_1: "false", GIT_CONFIG_KEY_2: "maintenance.autoDetach", GIT_CONFIG_VALUE_2: "false" };
    const traza = nuevaTraza();
    conEntorno({ ...entorno, GIT_TRACE: traza }, () => git(dir, COMMIT_QUE_DISPARA));
    expect(existsSync(traza), "GIT_TRACE no escribió nada: la prueba no mediría nada").toBe(true);
    expect(lanzoMantenimiento(traza), resumenTraza(traza)).toBe(false);
    expect(hayPaquetes(dir)).toBe(false);
  });

  it("límite conocido: la config de entorno (GIT_CONFIG_COUNT) sí pisa la del clon para un git sin -c; lo fijado es la config del clon", () => {
    const dir = clonCorregido();
    const entorno = { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "gc.auto", GIT_CONFIG_VALUE_0: "1" };
    expect(valor(dir, "gc.auto")).toBe("0");
    expect(valor(dir, "gc.auto", entorno)).toBe("1");
  });
});
