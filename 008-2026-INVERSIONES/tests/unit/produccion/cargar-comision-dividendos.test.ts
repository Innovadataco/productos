// La comisión de dividendos de Trii por la vía B (produccion.md §11), en inv-cargar (docker/migrador/cargar.sh) y en
// scripts/cargar-prod.sh (INV-SPEC-28, F3). Dos comandos sobre el mismo CLI:
// - `registrar-comision-dividendos` (el CSV del dueño con el neto real): `--email` obligatoria y `--aplicar` opcional, cada una
//   una vez; sin --aplicar, el CLI hace el ensayo. El CSV queda en el temporal comision-dividendos.csv (el CLI exige .csv) y el
//   argv sale en orden fijo: --archivo <temporal> --email <correo> [--aplicar].
// - `deshacer-comision-dividendos` (sin archivo): `--email` y `--carga <id>` obligatorias y `--aplicar` opcional; el contenedor
//   arma --deshacer --carga <id> --email <correo> [--aplicar] (el dueño no escribe --deshacer).
// El código del CLI (0 a 3) pasa tal cual; si inv-cargar se niega, 64 sin correr el CLI, sin temporales y sin repetir valores.
// El tope del sobre es el del CLI (una sola fuente). Correo, carga y cifras inventados (no redondos; 2027).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { leerArgumentosComision } from "@/dividendos/comision/argumentos";
import { MAX_BYTES_COMISION } from "@/dividendos/comision/csv";
import { appCargarFalsa, carpetaTemporal, correr, crearFalsos, entorno, envProduccionFicticio, idArchivo, ruta008, TSX_CARGAR_FALSO, type Entorno } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const CARGAR = ruta008("docker/migrador/cargar.sh");
const CARGAR_PROD = ruta008("scripts/cargar-prod.sh");
const ARMAR_SOBRE = ruta008("scripts/armar-sobre.sh");
const COMANDO = "registrar-comision-dividendos";
const COMANDO_DESHACER = "deshacer-comision-dividendos";
const CLI = "scripts/registrar-comision-dividendos.ts";
const BLOQUE = 4096;
const CORREO = "dueno-comision@ejemplo.ficticio";
const CARGA = "cm0cargaficticia00000001x";
const CSV = Buffer.from("fecha,nemotecnico,neto,fuente\n2027-03-17,FICA,9761.7193,APP_TRII\n", "utf8");
const DATOS = [CORREO, CARGA, "9761.7193", "2027-03-17", "FICA"];
const BASE = ["--email", CORREO];

type Salida = { status: number | null; stdout: string; stderr: string; salidaBinaria: Buffer };

function ejecutar(programa: string, args: string[], env: Entorno, entrada: Buffer): Promise<Salida> {
  return new Promise((ok) => {
    const hijo = spawn(programa, args, { env: env as NodeJS.ProcessEnv });
    const partes: Buffer[] = [];
    let stderr = "";
    const reloj = setTimeout(() => hijo.kill("SIGKILL"), 30_000);
    hijo.stdout.on("data", (c: Buffer) => partes.push(c));
    hijo.stderr.on("data", (c: Buffer) => (stderr += c));
    hijo.stdin.on("error", () => undefined);
    hijo.stdin.end(entrada);
    hijo.on("close", (status: number | null) => {
      clearTimeout(reloj);
      const salidaBinaria = Buffer.concat(partes);
      ok({ status, stdout: salidaBinaria.toString("utf8"), stderr, salidaBinaria });
    });
  });
}

/** Un /app falso propio de la prueba, con el tsx versionado (falsos-cargar/tsx), que registra su argv, el cwd, los permisos y el sha del temporal. */
function preparar() {
  const dir = carpetaTemporal("cargar-comision-dividendos");
  const app = appCargarFalsa(dir);
  const tmp = path.join(dir, "tmp");
  mkdirSync(tmp);
  const registro = path.join(dir, "tsx.txt");
  const swap = path.join(dir, "memory.swap.max");
  writeFileSync(swap, "0\n");
  const env: Entorno = { PATH: process.env.PATH, INV_CARGAR_APP: app, INV_CARGAR_TMP: tmp, INV_CARGAR_SWAP: swap, FALSO_TSX_REGISTRO: registro };
  const llamadas = () => (existsSync(registro) ? readFileSync(registro, "utf8").trim().split("\n").map((l) => l.split("\t")) : []);
  const argv = () => llamadas().find((l) => l[0] === "argv")?.slice(1) ?? null;
  const carga = (comando: string, sobreDe: Buffer, extra: Entorno = {}) => ejecutar("sh", [CARGAR, comando], { ...env, ...extra }, sobreDe);
  return { app, tmp, llamadas, argv, carga };
}

/** Sobre armado a mano: cabecera de 4096 bytes (los argumentos, una línea vacía y relleno) y el cuerpo. */
function sobre(lineas: readonly string[], cuerpo?: Buffer): Buffer {
  const cabecera = Buffer.from(`${lineas.map((l) => `${l}\n`).join("")}\n`, "utf8");
  return Buffer.concat([cabecera, Buffer.alloc(Math.max(0, BLOQUE - cabecera.length), "\n"), cuerpo ?? Buffer.alloc(0)]);
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const conCuerpo = (args: readonly string[], cuerpo: Buffer = CSV) => sobre([...args, "--bytes", String(cuerpo.length), "--sha256", sha(cuerpo)], cuerpo);

/** armar-sobre.sh real, con una cabecera y un archivo del «Mac». */
async function armar(lineasCabecera: string, archivo: Buffer): Promise<Buffer> {
  const dir = carpetaTemporal("sobre-comision-dividendos");
  const cabecera = path.join(dir, "cabecera.txt");
  writeFileSync(cabecera, lineasCabecera, { mode: 0o600 });
  writeFileSync(path.join(dir, "neto-real.csv"), archivo);
  const r = await ejecutar("bash", [ARMAR_SOBRE, cabecera, path.join(dir, "neto-real.csv")], { PATH: process.env.PATH }, Buffer.alloc(0));
  expect(r.status, r.stderr).toBe(0);
  return r.salidaBinaria;
}

/** La negativa: 64, sin CLI, sin temporales, sin «comando no permitido» y sin repetir valores del sobre. */
async function seNiega(entrada: Buffer, datos: readonly string[] = DATOS, comando = COMANDO): Promise<string> {
  const p = preparar();
  const r = await p.carga(comando, entrada);
  expect(r.status, r.stderr).toBe(64);
  expect(r.stderr).not.toContain("comando no permitido");
  expect(p.llamadas()).toEqual([]);
  expect(readdirSync(p.tmp)).toEqual([]);
  for (const dato of datos) expect(r.stdout + r.stderr).not.toContain(dato);
  return r.stderr;
}

/** Un sobre SIN archivo (deshacer): la cabecera de 4096 bytes y nada más. */
const sinArchivo = (args: readonly string[]): Buffer => sobre(args);
const DESHACER = ["--email", CORREO, "--carga", CARGA];

describe("inv-cargar · registrar-comision-dividendos: el CSV en comision-dividendos.csv, --email y, si viene, --aplicar (orden fijo)", () => {
  for (const [nombre, cabecera, aplicar] of [
    ["ensayo (sin --aplicar)", BASE, false],
    ["con --aplicar", [...BASE, "--aplicar"], true],
    ["en otro orden (el argv sale en orden fijo)", ["--aplicar", "--email", CORREO], true],
  ] as const) {
    it(nombre, async () => {
      const p = preparar();
      const r = await p.carga(COMANDO, conCuerpo(cabecera));
      expect(r.status, r.stderr).toBe(0);
      const argv = p.argv()!;
      expect(argv.slice(0, 2)).toEqual([CLI, "--archivo"]);
      expect(argv[2]).toMatch(/\/inv-carga\.[A-Za-z0-9]+\/comision-dividendos\.csv$/);
      expect(argv.slice(3)).toEqual(aplicar ? [...BASE, "--aplicar"] : BASE);
      expect(p.llamadas().find((l) => l[0] === "archivo")!.slice(1)).toEqual(["-rw-------", "drwx------"]);
      expect(p.llamadas().find((l) => l[0] === "sha")![1]).toBe(sha(CSV));
      expect(readdirSync(p.tmp)).toEqual([]);
    });
  }

  for (const aplicar of [false, true]) {
    it(`el argv es el que acepta el lector de argumentos real del CLI (leerArgumentosComision, aplicar: ${aplicar})`, async () => {
      const p = preparar();
      expect((await p.carga(COMANDO, conCuerpo(aplicar ? [...BASE, "--aplicar"] : BASE))).status).toBe(0);
      const argv = p.argv()!;
      expect(leerArgumentosComision(argv.slice(1))).toEqual({ ok: true, operacion: "REGISTRAR", archivo: argv[2], email: CORREO, aplicar });
    });
  }

  it("con el sobre de armar-sobre.sh (cabecera con --email) entra entero", async () => {
    const p = preparar();
    const r = await p.carga(COMANDO, await armar(`--email\n${CORREO}\n`, CSV));
    expect(r.status, r.stderr).toBe(0);
    expect(p.argv()!.slice(3)).toEqual(BASE);
    expect(p.llamadas().find((l) => l[0] === "sha")![1]).toBe(sha(CSV));
  });

  it(`un CSV de exactamente ${MAX_BYTES_COMISION} bytes pasa (el tope es del CLI)`, async () => {
    const p = preparar();
    const grande = Buffer.alloc(MAX_BYTES_COMISION, "\n");
    const r = await p.carga(COMANDO, conCuerpo(BASE, grande));
    expect(r.status, r.stderr).toBe(0);
    expect(p.llamadas().find((l) => l[0] === "sha")![1]).toBe(sha(grande));
  });

  for (const rc of ["1", "2", "3"]) {
    it(`devuelve el código del CLI (${rc}) tal cual y borra el temporal igual`, async () => {
      const p = preparar();
      expect((await p.carga(COMANDO, conCuerpo([...BASE, "--aplicar"]), { FALSO_TSX_RC: rc })).status).toBe(Number(rc));
      expect(readdirSync(p.tmp)).toEqual([]);
    });
  }
});

describe("inv-cargar · registrar-comision-dividendos se niega con 64 sin correr el CLI ni repetir valores", () => {
  const OTRO = "otro-dueno@ejemplo.ficticio";
  const casos: Array<[string, () => Buffer]> = [
    ["sin argumentos", () => conCuerpo([])],
    ["sin --email", () => conCuerpo(["--aplicar"])],
    ["--email sin valor (al final)", () => conCuerpo(["--email"])],
    ["--email seguido de una opción", () => conCuerpo(["--email", "--aplicar"])],
    ["un correo sin arroba", () => conCuerpo(["--email", "dueno-sin-arroba.ficticio"])],
    ["--email repetido", () => conCuerpo([...BASE, "--email", OTRO])],
    ["--aplicar repetido", () => conCuerpo([...BASE, "--aplicar", "--aplicar"])],
    ["--archivo (lo pone el contenedor)", () => conCuerpo([...BASE, "--archivo", "/proc/1/environ"])],
    ["--deshacer (es otro comando)", () => conCuerpo([...BASE, "--deshacer"])],
    ["--carga (es del comando de deshacer)", () => conCuerpo([...BASE, "--carga", CARGA])],
    ["--fondo (no es de este comando)", () => conCuerpo([...BASE, "--fondo", "4613927"])],
    ["una posicional (una ruta del contenedor)", () => conCuerpo([...BASE, "/proc/1/environ"])],
    ["«--» (fin de opciones)", () => conCuerpo([...BASE, "--"])],
    ["--email=valor en un solo argumento", () => conCuerpo([`--email=${CORREO}`])],
    ["una opción ajena (--fecha-corte)", () => conCuerpo([...BASE, "--fecha-corte", "2027-03-17"])],
    ["--crear-dueno", () => conCuerpo([...BASE, "--crear-dueno"])],
    ["sin --bytes ni --sha256", () => sobre(BASE, CSV)],
    ["un archivo vacío", () => sobre([...BASE, "--bytes", "0", "--sha256", sha(Buffer.alloc(0))])],
    ["un cuerpo truncado (corte de SSH)", () => sobre([...BASE, "--bytes", String(CSV.length), "--sha256", sha(CSV)], CSV.subarray(0, 29))],
    ["un sha256 que no cuadra", () => sobre([...BASE, "--bytes", String(CSV.length), "--sha256", sha(Buffer.from("otro ficticio"))], CSV)],
    [`más de ${MAX_BYTES_COMISION} bytes (sin leer el cuerpo)`, () => sobre([...BASE, "--bytes", String(MAX_BYTES_COMISION + 1), "--sha256", sha(CSV)])],
  ];
  for (const [nombre, entrada] of casos) {
    it(nombre, async () => {
      await seNiega(entrada(), [...DATOS, OTRO, "dueno-sin-arroba.ficticio", "4613927"]);
    });
  }

  it("sin --email: dice que falta el correo; una opción ajena: dice qué admite", async () => {
    expect(await seNiega(conCuerpo(["--aplicar"]))).toContain("falta --email");
    expect(await seNiega(conCuerpo([...BASE, "--fecha-corte", "2027-03-17"]))).toContain("en registrar-comision-dividendos, --email y --aplicar");
  });

  it("los demás comandos con archivo no ganan --carga ni --deshacer por esto", async () => {
    const DECRETOS = Buffer.from("especie,tipo\n", "utf8");
    expect(await seNiega(conCuerpo(["--email", CORREO, "--carga", CARGA], DECRETOS), [CORREO, CARGA], "importar-decretos")).toContain("opción no permitida para importar-decretos");
    expect(await seNiega(conCuerpo(["--email", CORREO, "--aplicar"], DECRETOS), [CORREO], "importar-trii")).toContain("--aplicar no es una opción de importar-trii");
  });
});

describe("inv-cargar · deshacer-comision-dividendos (sin archivo): --email, --carga y, si viene, --aplicar; el contenedor arma --deshacer", () => {
  for (const [nombre, cabecera, aplicar] of [
    ["ensayo (sin --aplicar)", DESHACER, false],
    ["con --aplicar", [...DESHACER, "--aplicar"], true],
    ["en otro orden", ["--aplicar", "--carga", CARGA, "--email", CORREO], true],
  ] as const) {
    it(nombre, async () => {
      const p = preparar();
      const r = await p.carga(COMANDO_DESHACER, sinArchivo(cabecera));
      expect(r.status, r.stderr).toBe(0);
      const argv = p.argv()!;
      expect(argv).toEqual([CLI, "--deshacer", "--carga", CARGA, "--email", CORREO, ...(aplicar ? ["--aplicar"] : [])]);
      expect(leerArgumentosComision(argv.slice(1))).toEqual({ ok: true, operacion: "DESHACER", cargaId: CARGA, email: CORREO, aplicar });
      expect(p.llamadas().find((l) => l[0] === "archivo")).toBeUndefined();
      expect(readdirSync(p.tmp)).toEqual([]);
    });
  }

  for (const rc of ["1", "3"]) {
    it(`devuelve el código del CLI (${rc}) tal cual`, async () => {
      const p = preparar();
      expect((await p.carga(COMANDO_DESHACER, sinArchivo([...DESHACER, "--aplicar"]), { FALSO_TSX_RC: rc })).status).toBe(Number(rc));
    });
  }

  const OTRO = "otro-dueno@ejemplo.ficticio";
  const casos: Array<[string, () => Buffer]> = [
    ["sin argumentos", () => sinArchivo([])],
    ["sin --email", () => sinArchivo(["--carga", CARGA])],
    ["sin --carga", () => sinArchivo(["--email", CORREO, "--aplicar"])],
    ["--carga sin valor (al final)", () => sinArchivo(["--email", CORREO, "--carga"])],
    ["--carga seguida de una opción", () => sinArchivo(["--email", CORREO, "--carga", "--aplicar"])],
    ["una carga con mayúsculas", () => sinArchivo(["--email", CORREO, "--carga", "CM0CARGAFICTICIA00000001X"])],
    ["una carga demasiado corta", () => sinArchivo(["--email", CORREO, "--carga", "corta"])],
    ["una carga de 41 caracteres", () => sinArchivo(["--email", CORREO, "--carga", "a".repeat(41)])],
    ["una carga con guion o comillas", () => sinArchivo(["--email", CORREO, "--carga", "cm0carga-ficticia'; drop"])],
    ["--carga repetida", () => sinArchivo([...DESHACER, "--carga", CARGA])],
    ["--email repetido", () => sinArchivo([...DESHACER, "--email", OTRO])],
    ["--aplicar repetido", () => sinArchivo([...DESHACER, "--aplicar", "--aplicar"])],
    ["--deshacer (lo pone el contenedor)", () => sinArchivo([...DESHACER, "--deshacer"])],
    ["--archivo", () => sinArchivo([...DESHACER, "--archivo", "/proc/1/environ"])],
    ["--fondo", () => sinArchivo([...DESHACER, "--fondo", "4613927"])],
    ["una posicional", () => sinArchivo([...DESHACER, "/proc/1/environ"])],
    ["«--»", () => sinArchivo([...DESHACER, "--"])],
    ["--carga=valor en un solo argumento", () => sinArchivo(["--email", CORREO, `--carga=${CARGA}`])],
    ["--bytes y --sha256 (no lleva archivo)", () => sobre([...DESHACER, "--bytes", "5", "--sha256", sha(CSV)], Buffer.from("hola\n"))],
  ];
  for (const [nombre, entrada] of casos) {
    it(`se niega con 64 sin correr el CLI: ${nombre}`, async () => {
      await seNiega(entrada(), [...DATOS, OTRO, "4613927", "CM0CARGAFICTICIA00000001X"], COMANDO_DESHACER);
    });
  }

  it("sin --carga: dice que falta; una opción ajena: dice qué admite", async () => {
    expect(await seNiega(sinArchivo(["--email", CORREO]), DATOS, COMANDO_DESHACER)).toContain("falta --carga");
    expect(await seNiega(sinArchivo([...DESHACER, "--fondo", "4613927"]), DATOS, COMANDO_DESHACER)).toContain("se admiten --email, --carga y --aplicar");
  });
});

describe("inv-cargar · el tope del sobre es el del CLI (una sola fuente: la constante del CLI)", () => {
  const contenedor = readFileSync(CARGAR, "utf8");

  it("TOPE_COMISION_DIVIDENDOS = MAX_BYTES_COMISION (src/dividendos/comision/csv.ts), con su línea de comando y su temporal", () => {
    expect(Number(/^TOPE_COMISION_DIVIDENDOS=(\d+)$/m.exec(contenedor)?.[1])).toBe(MAX_BYTES_COMISION);
    expect(contenedor).toMatch(
      /^ {2}registrar-comision-dividendos\) cli=scripts\/registrar-comision-dividendos\.ts archivo=comision-dividendos\.csv tope=\$TOPE_COMISION_DIVIDENDOS ;;$/m,
    );
    expect(contenedor).toMatch(/^ {2}deshacer-comision-dividendos\) cli=scripts\/registrar-comision-dividendos\.ts ;;$/m);
  });
});

describe("cargar-prod.sh · los dos comandos están en la lista cerrada y su sobre pasa intacto", () => {
  const SHA = "6".repeat(40);

  function preparado() {
    const base = carpetaTemporal("cargar-prod-comision");
    envProduccionFicticio(base);
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${SHA}\n`);
    const falsos = crearFalsos(base);
    const recibido = path.join(carpetaTemporal("cargar-comision-recibido"), "stdin.bin");
    const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RUN_STDIN: recibido, FALSO_RUN_TAGS: path.join(carpetaTemporal("cargar-comision-tags"), "runs.txt") });
    return { falsos, recibido, env };
  }

  for (const [comando, sobreDe] of [[COMANDO, () => conCuerpo([...BASE, "--aplicar"])], [COMANDO_DESHACER, () => sinArchivo([...DESHACER, "--aplicar"])]] as const) {
    it(`run --rm -T --no-deps inv-008-migrador /usr/local/bin/inv-cargar ${comando}, con el sobre por stdin y sin valores en la consola`, async () => {
      const { falsos, recibido, env } = preparado();
      const SOBRE = sobreDe().toString("latin1");
      const r = await correr(CARGAR_PROD, [comando], env, SOBRE);
      expect(r.status, r.stderr).toBe(0);
      const run = falsos.llamadas().filter((l) => l[0] === "docker");
      expect(run).toHaveLength(1);
      expect(run[0]!.slice(run[0]!.indexOf("run"))).toEqual(["run", "--rm", "-T", "--no-deps", "inv-008-migrador", "/usr/local/bin/inv-cargar", comando]);
      expect(sha(readFileSync(recibido))).toBe(sha(Buffer.from(SOBRE, "latin1")));
      for (const dato of DATOS) expect(r.stdout + r.stderr).not.toContain(dato);
    });
  }

  it("el uso de cargar-prod.sh nombra los dos comandos entre los permitidos", async () => {
    const { env } = preparado();
    const r = await correr(CARGAR_PROD, [], env, "");
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain(COMANDO);
    expect(r.stdout + r.stderr).toContain(COMANDO_DESHACER);
  });

  it("las listas del host y del contenedor traen los dos comandos, y la cabecera de cargar-prod.sh los lista", () => {
    const prod = readFileSync(CARGAR_PROD, "utf8");
    const delHost = [...prod.matchAll(/^COMANDOS_CARGA\+?=\(([^)]*)\)$/gm)].flatMap((m) => m[1]!.split(/\s+/));
    const contenedor = readFileSync(CARGAR, "utf8");
    const delContenedor = [...contenedor.slice(contenedor.indexOf('case "$comando" in')).matchAll(/^ {2}([a-z-]+)\) cli=/gm)].map((m) => m[1]!);
    for (const c of [COMANDO, COMANDO_DESHACER]) {
      expect(delHost, c).toContain(c);
      expect(delContenedor, c).toContain(c);
      expect(prod, c).toMatch(new RegExp(`^# {3}.*\\b${c}\\b`, "m"));
    }
  });
});
