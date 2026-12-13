/**
 * scripts/ia-medir-simulacion.sh (frente D4), SIN red. El ejecutor es FIJO (`node_modules/.bin/tsx scripts/ia-evaluar.ts`) y la
 * lista de temporales también: ninguna variable los cambia. Para probarlo, la prueba monta una COPIA del script en un árbol propio
 * bajo `$HOME` (fuera de los temporales, creado y borrado por la prueba) con un `tsx` doble en su `node_modules/.bin`.
 * Se NIEGA a correr, antes de tocar nada: sin el destino leído de un archivo 0600 (ni enlace, ni dentro del repo), sin la marca del
 * aviso a PI (propia, fuera del repo, con fecha y hora de 24 h como máximo), dentro del CI, y con la salida dentro del repo (también
 * el del worktree y el de su checkout principal) o en un temporal. Nunca imprime el destino.
 */
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { IDS_SIMULACION } from "@/ia/evaluacion/inventados/simulacion.ficticio";

const RAIZ = path.join(__dirname, "..", "..", "..", "..");
const SCRIPT_REAL = path.join(RAIZ, "scripts", "ia-medir-simulacion.sh");
const DESTINO = "ficticio-destino-secreto-4613";
const MODELO = "ficticio-a:7b";
const HORA_MS = 3_600_000;

const creados: string[] = [];
afterAll(() => {
  for (const dir of creados) rmSync(dir, { recursive: true, force: true });
});

function archivo(dir: string, nombre: string, contenido: string, modo: number): string {
  const ruta = path.join(dir, nombre);
  writeFileSync(ruta, contenido);
  chmodSync(ruta, modo);
  return ruta;
}

const dos = (n: number): string => String(n).padStart(2, "0");
/** «AAAA-MM-DD HH:MM» en hora local, como lo escribe a mano quien avisa a PI. */
const fechaLocal = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`;
};
const hace = (horas: number): string => `${fechaLocal(Date.now() - horas * HORA_MS)}\n`;

interface Montaje {
  readonly base: string;
  readonly script: string;
  readonly afuera: string;
  readonly destino: string;
  readonly aviso: string;
  /** La carpeta compartida con la lista de modelos de PI (con su archivo). */
  readonly compartida: string;
  readonly salida: string;
  readonly registro: string;
}

/** El `tsx` doble: registra lo que recibe (sin el destino) y termina con el código dado. */
function tsxDoble(raiz008: string, registro: string, codigoCorrer: number): void {
  const bin = path.join(raiz008, "node_modules", ".bin");
  mkdirSync(bin, { recursive: true });
  archivo(bin, "tsx", [
    "#!/usr/bin/env bash",
    `vars="$(env | cut -d= -f1 | grep -Ev '^(_|SHLVL|PWD|OLDPWD)$' | sort | tr '\\n' ',')"`,
    `printf '%s|destino=%s|node=%s%s%s|vars=%s|%s\\n' "$2" "$([ "\${INV_IA_LOCAL_DESTINO:-}" = "${DESTINO}" ] && echo igual || echo ausente)" "\${NODE_OPTIONS:-}" "\${NODE_EXTRA_CA_CERTS:-}" "\${NODE_TLS_REJECT_UNAUTHORIZED:-}" "$vars" "$*" >> "${registro}"`,
    `[ "$2" = correr ] && exit ${codigoCorrer}`,
    "exit 0",
  ].join("\n"), 0o700);
}

/** Un árbol propio bajo $HOME: `repo/008-2026-INVERSIONES/…` con la copia del script y `afuera/` con el destino, el aviso y la salida. */
function montaje(codigoCorrer = 0, aviso: string = hace(1)): Montaje {
  const base = mkdtempSync(path.join(homedir(), ".ficticio-d4-"));
  creados.push(base);
  const raiz008 = path.join(base, "repo", "008-2026-INVERSIONES");
  mkdirSync(path.join(raiz008, "scripts"), { recursive: true });
  const script = path.join(raiz008, "scripts", "ia-medir-simulacion.sh");
  copyFileSync(SCRIPT_REAL, script);
  chmodSync(script, 0o755);
  const afuera = path.join(base, "afuera");
  mkdirSync(afuera);
  const registro = path.join(afuera, "registro.txt");
  tsxDoble(raiz008, registro, codigoCorrer);
  const compartida = path.join(afuera, "compartida");
  mkdirSync(compartida);
  archivo(compartida, "modelos-ia-local-permitidos.json", "{}\n", 0o644);
  return {
    base, script, afuera, registro, compartida,
    destino: archivo(afuera, "destino.txt", `${DESTINO}\n`, 0o600),
    aviso: archivo(afuera, "aviso-pi.txt", aviso, 0o600),
    salida: path.join(afuera, "salida"),
  };
}

const argumentos = (m: Montaje, extra: readonly string[] = []): string[] =>
  ["--modelo", MODELO, "--salida", m.salida, "--destino-archivo", m.destino, "--aviso-pi", m.aviso, "--dir-compartida", m.compartida, ...extra];

function correr(script: string, args: readonly string[], env: Readonly<Record<string, string>> = {}) {
  const r = spawnSync("/bin/bash", [script, ...args], { cwd: RAIZ, encoding: "utf8", timeout: 30_000, env: { PATH: process.env.PATH ?? "", HOME: homedir(), NODE_ENV: "test", ...env } });
  return { codigo: r.status, texto: `${r.stdout}${r.stderr}` };
}
const registro = (m: Montaje): string[] => (existsSync(m.registro) ? readFileSync(m.registro, "utf8").trim().split("\n") : []);

function negada(r: { codigo: number | null; texto: string }, codigo: string, m: Montaje): void {
  expect(r.codigo, r.texto).toBe(2);
  expect(r.texto).toContain(`NEGADO: ${codigo}`);
  expect(r.texto).not.toContain(DESTINO);
  expect(registro(m), "se negó antes de llamar al ejecutor").toEqual([]);
  expect(existsSync(m.salida), "se negó antes de crear la salida").toBe(false);
}

describe("ia-medir-simulacion.sh · se niega (bash 3.2 de macOS)", { timeout: 120_000 }, () => {
  it("sin el archivo del destino: ni la variable de entorno lo reemplaza", () => {
    const m = montaje();
    const sin = ["--modelo", MODELO, "--salida", m.salida, "--aviso-pi", m.aviso, "--dir-compartida", m.compartida];
    negada(correr(m.script, sin, { INV_IA_LOCAL_DESTINO: DESTINO }), "FALTA_DESTINO_ARCHIVO", m);
  });

  it("con el archivo del destino legible por otros (0644), del grupo (0640) o de otros (0604)", () => {
    for (const modo of [0o644, 0o640, 0o604]) {
      const m = montaje();
      chmodSync(m.destino, modo);
      negada(correr(m.script, argumentos(m)), "DESTINO_ARCHIVO_ABIERTO", m);
    }
  });

  it("con el archivo del destino vacío, ausente o un enlace simbólico", () => {
    const m = montaje();
    writeFileSync(m.destino, "\n");
    negada(correr(m.script, argumentos(m)), "DESTINO_VACIO", m);
    const n = montaje();
    negada(correr(n.script, argumentos(n).map((a) => (a === n.destino ? path.join(n.afuera, "no-existe") : a))), "DESTINO_ARCHIVO_AUSENTE", n);
    const o = montaje();
    const enlace = path.join(o.afuera, "enlace.txt");
    symlinkSync(o.destino, enlace);
    negada(correr(o.script, argumentos(o).map((a) => (a === o.destino ? enlace : a))), "DESTINO_ENLACE", o);
  });

  it("sin la marca del aviso a PI, ausente, vacía o sin fecha y hora", () => {
    const sin = montaje();
    negada(correr(sin.script, ["--modelo", MODELO, "--salida", sin.salida, "--destino-archivo", sin.destino, "--dir-compartida", sin.compartida]), "FALTA_AVISO_PI", sin);
    const ausente = montaje();
    negada(correr(ausente.script, argumentos(ausente).map((a) => (a === ausente.aviso ? path.join(ausente.afuera, "no-existe") : a))), "AVISO_PI_AUSENTE", ausente);
    for (const contenido of ["", "avisado\n", "2027-03-17\n", "hora 09:30\n"]) {
      const m = montaje(0, contenido);
      negada(correr(m.script, argumentos(m)), "AVISO_PI_INVALIDO", m);
    }
  });

  it("con un aviso de más de 24 horas (vencido) o con fecha en el futuro (inválido)", () => {
    const viejo = montaje(0, hace(25));
    negada(correr(viejo.script, argumentos(viejo)), "AVISO_PI_VENCIDO", viejo);
    const futuro = montaje(0, hace(-3));
    negada(correr(futuro.script, argumentos(futuro)), "AVISO_PI_INVALIDO", futuro);
  });

  it("un aviso de 23 horas todavía vale", () => {
    const m = montaje(0, hace(23));
    expect(correr(m.script, argumentos(m)).codigo).toBe(0);
  });

  it("dentro del CI, por cualquiera de sus variables", () => {
    for (const variable of ["CI", "GITHUB_ACTIONS", "GITLAB_CI", "BUILDKITE", "JENKINS_URL", "TF_BUILD"]) {
      const m = montaje();
      negada(correr(m.script, argumentos(m), { [variable]: "true" }), "CI_DETECTADO", m);
    }
  });

  it("con la salida relativa, sin salida, sin modelo, con un modelo mal formado, con una opción desconocida o repetida", () => {
    const m = montaje();
    const con = (extra: readonly string[]) => correr(m.script, extra);
    const base = ["--destino-archivo", m.destino, "--aviso-pi", m.aviso, "--dir-compartida", m.compartida];
    expect(con(["--modelo", MODELO, "--salida", "relativa/r", ...base]).texto).toContain("NEGADO: SALIDA_RELATIVA");
    expect(con(["--modelo", MODELO, ...base]).texto).toContain("NEGADO: FALTA_SALIDA");
    expect(con(["--salida", m.salida, ...base]).texto).toContain("NEGADO: FALTA_MODELO");
    expect(con(["--modelo", "a b;rm", "--salida", m.salida, ...base]).texto).toContain("NEGADO: MODELO_INVALIDO");
    expect(con([...argumentos(m), "--otra", "x"]).texto).toContain("NEGADO: OPCION_DESCONOCIDA");
    expect(con([...argumentos(m), "--modelo", "otro:1b"]).texto).toContain("NEGADO: OPCION_REPETIDA");
    expect(con([...argumentos(m), "--pausa-s", "5", "--pausa-s", "6"]).texto).toContain("NEGADO: OPCION_REPETIDA");
    expect(registro(m)).toEqual([]);
  });

  it("una salida que ya existe: no la pisa", () => {
    const m = montaje();
    mkdirSync(m.salida);
    const r = correr(m.script, argumentos(m));
    expect(r.texto).toContain("NEGADO: SALIDA_EXISTE");
    expect(registro(m)).toEqual([]);
  });

  it("sin --dir-compartida, o con una que no existe, no es carpeta, es un enlace, no trae la lista o la lista es un enlace", () => {
    const sin = montaje();
    negada(correr(sin.script, argumentos(sin).slice(0, -2)), "DIR_COMPARTIDA_FALTA", sin);
    const con = (m: Montaje, ruta: string) => correr(m.script, argumentos(m).map((a) => (a === m.compartida ? ruta : a)));
    const ausente = montaje();
    negada(con(ausente, path.join(ausente.afuera, "no-existe")), "DIR_COMPARTIDA_AUSENTE", ausente);
    const archivoSuelto = montaje();
    negada(con(archivoSuelto, archivoSuelto.destino), "DIR_COMPARTIDA_NO_ES_CARPETA", archivoSuelto);
    const enlace = montaje();
    const ruta = path.join(enlace.afuera, "enlace-compartida");
    symlinkSync(enlace.compartida, ruta);
    negada(con(enlace, ruta), "DIR_COMPARTIDA_ENLACE", enlace);
    const vacia = montaje();
    const otra = path.join(vacia.afuera, "otra");
    mkdirSync(otra);
    negada(con(vacia, otra), "DIR_COMPARTIDA_SIN_LISTA", vacia);
    const listaEnlace = montaje();
    const real = path.join(listaEnlace.afuera, "real.json");
    writeFileSync(real, "{}\n");
    const dir2 = path.join(listaEnlace.afuera, "dir2");
    mkdirSync(dir2);
    symlinkSync(real, path.join(dir2, "modelos-ia-local-permitidos.json"));
    negada(con(listaEnlace, dir2), "DIR_COMPARTIDA_LISTA_ENLACE", listaEnlace);
    for (const m of [ausente, archivoSuelto, enlace]) expect(registro(m)).toEqual([]);
  });

  it("una pausa que no es un entero de 0 a 60", () => {
    for (const pausa of ["61", "-1", "abc", "1.5", ""]) {
      const m = montaje();
      negada(correr(m.script, argumentos(m, ["--pausa-s", pausa])), "PAUSA_INVALIDA", m);
    }
  });
});

describe("ia-medir-simulacion.sh · el repo, el worktree y los temporales", { timeout: 120_000 }, () => {
  it("con la carpeta de salida dentro del repo (el script real, el del worktree)", () => {
    const m = montaje();
    const dentro = path.join(RAIZ, "salida-ficticia-d4");
    const r = correr(SCRIPT_REAL, argumentos(m).map((a) => (a === m.salida ? dentro : a)));
    expect(r.codigo, r.texto).toBe(2);
    expect(r.texto).toContain("NEGADO: SALIDA_EN_EL_REPO");
    expect(existsSync(dentro)).toBe(false);
  });

  it("también por un enlace simbólico a una carpeta del repo", () => {
    const m = montaje();
    const enlace = path.join(m.afuera, "enlace");
    symlinkSync(RAIZ, enlace);
    const r = correr(SCRIPT_REAL, argumentos(m).map((a) => (a === m.salida ? path.join(enlace, "salida-ficticia-d4") : a)));
    expect(r.texto).toContain("NEGADO: SALIDA_EN_EL_REPO");
    expect(existsSync(path.join(RAIZ, "salida-ficticia-d4"))).toBe(false);
  });

  it("con un worktree: el checkout principal también es el repo (salida, destino y aviso)", () => {
    const base = mkdtempSync(path.join(homedir(), ".ficticio-d4-wt-"));
    creados.push(base);
    const principal = path.join(base, "principal");
    mkdirSync(principal);
    const git = (...args: string[]) => spawnSync("git", ["-C", principal, "-c", "user.name=ficticio", "-c", "user.email=ficticio@example.invalid", ...args], { encoding: "utf8" });
    expect(git("init", "-q").status).toBe(0);
    expect(git("commit", "-q", "--allow-empty", "-m", "ficticio").status).toBe(0);
    const arbol = path.join(base, "arbol");
    expect(git("worktree", "add", "-q", arbol, "-b", "ficticia").status).toBe(0);
    const raiz008 = path.join(arbol, "008-2026-INVERSIONES");
    mkdirSync(path.join(raiz008, "scripts"), { recursive: true });
    const script = path.join(raiz008, "scripts", "ia-medir-simulacion.sh");
    copyFileSync(SCRIPT_REAL, script);
    const m = montaje();
    const enPrincipal = (nombre: string, contenido: string): string => archivo(principal, nombre, contenido, 0o600);
    const salida = path.join(principal, "salida-ficticia");
    const r = correr(script, argumentos(m).map((a) => (a === m.salida ? salida : a)));
    expect(r.texto).toContain("NEGADO: SALIDA_EN_EL_REPO");
    const d = correr(script, argumentos(m).map((a) => (a === m.destino ? enPrincipal("destino.tmp", `${DESTINO}\n`) : a)));
    expect(d.texto).toContain("NEGADO: DESTINO_EN_EL_REPO");
    expect(d.texto).not.toContain(DESTINO);
    const a = correr(script, argumentos(m).map((x) => (x === m.aviso ? enPrincipal("aviso.tmp", hace(1)) : x)));
    expect(a.texto).toContain("NEGADO: AVISO_PI_EN_EL_REPO");
    const comp = path.join(principal, "compartida");
    mkdirSync(comp);
    writeFileSync(path.join(comp, "modelos-ia-local-permitidos.json"), "{}\n");
    const c = correr(script, argumentos(m).map((x) => (x === m.compartida ? comp : x)));
    expect(c.texto).toContain("NEGADO: DIR_COMPARTIDA_EN_EL_REPO");
    expect(c.texto).not.toContain(comp);
    expect(existsSync(salida)).toBe(false);
  });

  it("con la carpeta de salida en un temporal; ninguna variable anula la lista", () => {
    const m = montaje();
    const enTemporal = path.join(mkdtempSync(path.join(tmpdir(), "d-medir-")), "salida");
    const entorno = { INV_IA_MEDIR_TEMPORALES: "/ficticio-sin-temporales", INV_IA_MEDIR_EJECUTOR: "/usr/bin/false" };
    for (const env of [{} as Record<string, string>, entorno, { TMPDIR: path.dirname(path.dirname(enTemporal)) }]) {
      const r = correr(m.script, argumentos(m).map((a) => (a === m.salida ? enTemporal : a)), env);
      expect(r.codigo, r.texto).toBe(2);
      expect(r.texto).toContain("NEGADO: SALIDA_EN_TEMPORAL");
    }
    expect(registro(m)).toEqual([]);
    expect(existsSync(enTemporal)).toBe(false);
  });
});

describe("ia-medir-simulacion.sh · corre (con el tsx doble, sin red)", { timeout: 120_000 }, () => {
  it("dos pasadas con solo los casos SIM y la pausa de 15 s, y después el informe con la lista y 10 pares; el destino llega solo a la corrida", () => {
    const m = montaje();
    const r = correr(m.script, argumentos(m), { INV_IA_MEDIR_EJECUTOR: "/usr/bin/false", NODE_OPTIONS: "--require=/x.js", NODE_EXTRA_CA_CERTS: "/x.pem", NODE_TLS_REJECT_UNAUTHORIZED: "0", ANTHROPIC_API_KEY: "ficticia", HTTPS_PROXY: "http://ficticio.invalid", TMPDIR: "/ficticio" });
    expect(r.codigo, r.texto).toBe(0);
    const [correrLinea, informeLinea, ...resto] = registro(m);
    expect(resto).toEqual([]);
    expect(correrLinea).toBe(`correr|destino=igual|node=|vars=HOME,INV_IA_DIR_COMPARTIDA,INV_IA_LOCAL_DESTINO,PATH,|scripts/ia-evaluar.ts correr --modelo ${MODELO} --salida ${m.salida} --pasadas 2 --casos ${IDS_SIMULACION.join(",")} --pausa-s 15`);
    expect(informeLinea).toBe(`informe|destino=ausente|node=|vars=HOME,PATH,|scripts/ia-evaluar.ts informe --salida ${m.salida} --fuentes ${MODELO},lista --pares 10`);
    expect(r.texto).not.toContain(DESTINO);
    expect(r.texto).not.toContain(m.compartida);
    expect(readFileSync(m.registro, "utf8")).not.toContain(m.compartida);
  });

  it("la pausa se puede cambiar hasta 60 s; avisa que a Jelk solo se le entrega pares-a-ciegas.md", () => {
    const m = montaje();
    const r = correr(m.script, argumentos(m, ["--pausa-s", "60"]));
    expect(r.codigo, r.texto).toBe(0);
    expect(registro(m)[0]).toMatch(/--pausa-s 60$/);
    expect(r.texto).toContain("solo pares-a-ciegas.md");
    expect(r.texto).toContain("clave/");
  });

  it("si la corrida no termina (sin modelo o cortada), no hace el informe y devuelve su código", () => {
    const m = montaje(3);
    const r = correr(m.script, argumentos(m));
    expect(r.codigo, r.texto).toBe(3);
    expect(registro(m)).toHaveLength(1);
    expect(r.texto).not.toContain(DESTINO);
  });

  it("sin el ejecutor en node_modules: se niega (EJECUTOR_AUSENTE) y no cae en otro", () => {
    const m = montaje();
    rmSync(path.join(path.dirname(path.dirname(m.script)), "node_modules"), { recursive: true });
    negada(correr(m.script, argumentos(m)), "EJECUTOR_AUSENTE", m);
  });
});

describe("ia-medir-simulacion.sh · el texto del script", () => {
  const texto = readFileSync(SCRIPT_REAL, "utf8");

  it("usa los mismos ids que los casos del arnés (si cambian los casos, cambia el script)", () => {
    expect(texto).toContain(IDS_SIMULACION.join(","));
  });

  it("el ejecutor y los temporales son fijos: ninguna variable los cambia, y no usa npm", () => {
    expect(texto).not.toMatch(/INV_IA_MEDIR_EJECUTOR|INV_IA_MEDIR_TEMPORALES/);
    expect(texto).toContain("node_modules/.bin/tsx");
    expect(texto).not.toMatch(/\bnpm\b\s+(?:run|exec)|\bnpx\b/);
  });

  it("no activa la traza, no imprime el destino y no lleva una IPv4", () => {
    expect(texto).not.toMatch(/\bset\s+-[a-zA-Z]*x|xtrace/);
    expect(texto).not.toMatch(/(?:echo|printf)[^\n]*\$\{?(?:INV_IA_LOCAL_DESTINO|destino)\b/);
    expect(texto).not.toMatch(/(?<![\d.])\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}(?![\d.])/);
  });

  it("descarta las variables de Node que cambian a quién le habla y cuenta el peor caso de la pausa", () => {
    expect(texto).toMatch(/unset[^\n]*NODE_OPTIONS[^\n]*NODE_EXTRA_CA_CERTS[^\n]*NODE_TLS_REJECT_UNAUTHORIZED/);
    expect(texto).toMatch(/peor caso/i);
  });

  it("el control positivo del candado: una línea que imprime el destino se detecta", () => {
    expect('echo "$INV_IA_LOCAL_DESTINO"').toMatch(/(?:echo|printf)[^\n]*\$\{?(?:INV_IA_LOCAL_DESTINO|destino)\b/);
  });
});
