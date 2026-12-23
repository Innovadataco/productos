// INV-SPEC-18 F3c (ROJO) · `recalcular-esperados` por la vía B: en inv-cargar (docker/migrador/cargar.sh) y en scripts/cargar-prod.sh. Responde a A1 (code-review) y M2 (security-review):
// en producción el recálculo de los esperados no podía correr, porque sus lectores importan «server-only» y cargar.sh lanzaba `tsx` a secas.
// - `importar-decretos` y `recalcular-esperados` corren con `tsx --conditions=react-server` (como `exportar-hechos-ia`); ningún otro comando de carga la lleva.
// - `recalcular-esperados`: sin archivo (ni --bytes ni --sha256), `--email` OBLIGATORIO (una vez, como los demás comandos del dueño) y `--aplicar` opcional (una vez). Sin --aplicar es
//   ensayo: el CLI no recibe --aplicar y no escribe. DECISIÓN que esta prueba fija (a confirmar): inv-cargar valida y CONSUME --email; el CLI (scripts/recalcular-esperados.ts, estricto:
//   solo [--aplicar]) nunca lo recibe, porque lo rechazaría con 2. El argv sale en orden fijo: [--conditions=react-server, scripts/recalcular-esperados.ts, (--aplicar)].
// - Se niega con 64 sin correr el CLI, sin temporales y sin repetir ningún valor del sobre. Los mensajes de la cabecera y de las opciones de cargar.sh nombran el comando.
// - La llave restringida de la carga diaria (D-040: `restrict,command="/usr/bin/timeout -k 30 <N> …/cargar-prod.sh importar-series"`, INV-SPEC-24) sigue forzada a importar-series: lo que pida el cliente se descarta y un sobre de
//   recalcular-esperados o de importar-decretos que llegue por ese comando se niega. Esta parte NO cambia (controles en verde).
// Datos inventados.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { leerArgumentosRecalculo, salidaExito, salidaFallo } from "@/esperados/argumentos";
import { ErrorEsperados } from "@/esperados/errores";
import { huellaDeRecalculo } from "@/esperados/huella";
import type { ConteosPlan } from "@/esperados/planificar";
import { ENCABEZADO_DECRETOS } from "@/datos-oficiales/decretos/csv";
import { FLUJO_OK, correr as correrPuente, preparar as prepararPuente, salidas, sobre as sobreDelPuente, ssh as sshDelPuente, textoLog as logDelPuente } from "./esperados-diarios-apoyo";
import { appCargarFalsa, carpetaTemporal, correr, crearFalsos, entorno, envProduccionFicticio, leer008, ruta008, type Entorno } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const CARGAR = ruta008("docker/migrador/cargar.sh");
const CARGAR_PROD = ruta008("scripts/cargar-prod.sh");
const COMANDO = "recalcular-esperados";
const CLI = "scripts/recalcular-esperados.ts";
const CONDICION = "--conditions=react-server";
const BLOQUE = 4096;
const CORREO = "dueno-esperados@ejemplo.ficticio";
const OTRO = "otro-dueno@ejemplo.ficticio";
const DECRETOS = Buffer.from(`${ENCABEZADO_DECRETOS.join(",")}\nFICTA,ORDINARIO,2027-03-17,1,413.27,COP,DINERO,2027-04-19,2027-04-23,sfc:ficticio-4613,NO,\n`, "utf8");

type Salida = { status: number | null; stdout: string; stderr: string };

function ejecutar(programa: string, args: string[], env: Entorno, entrada: Buffer): Promise<Salida> {
  return new Promise((ok) => {
    const hijo = spawn(programa, args, { env: env as NodeJS.ProcessEnv });
    let [stdout, stderr] = ["", ""];
    const reloj = setTimeout(() => hijo.kill("SIGKILL"), 30_000);
    hijo.stdout.on("data", (c: Buffer) => (stdout += c));
    hijo.stderr.on("data", (c: Buffer) => (stderr += c));
    hijo.stdin.on("error", () => undefined);
    hijo.stdin.end(entrada);
    hijo.on("close", (status: number | null) => {
      clearTimeout(reloj);
      ok({ status, stdout, stderr });
    });
  });
}

/** Un /app falso propio de la prueba, con el tsx versionado (falsos-cargar/tsx), que registra su argv. */
function preparar() {
  const dir = carpetaTemporal("cargar-recalcular-esperados");
  const app = appCargarFalsa(dir);
  const tmp = path.join(dir, "tmp");
  mkdirSync(tmp);
  const registro = path.join(dir, "tsx.txt");
  const swap = path.join(dir, "memory.swap.max");
  writeFileSync(swap, "0\n");
  const env: Entorno = { PATH: process.env.PATH, INV_CARGAR_APP: app, INV_CARGAR_TMP: tmp, INV_CARGAR_SWAP: swap, FALSO_TSX_REGISTRO: registro };
  const llamadas = () => (existsSync(registro) ? readFileSync(registro, "utf8").trim().split("\n").map((l) => l.split("\t")) : []);
  const argv = () => llamadas().find((l) => l[0] === "argv")?.slice(1) ?? null;
  const carga = (comando: string, entrada: Buffer, extra: Entorno = {}) => ejecutar("sh", [CARGAR, comando], { ...env, ...extra }, entrada);
  return { tmp, llamadas, argv, carga };
}

function sobre(lineas: readonly string[], cuerpo?: Buffer): Buffer {
  const cabecera = Buffer.from(`${lineas.map((l) => `${l}\n`).join("")}\n`, "utf8");
  return Buffer.concat([cabecera, Buffer.alloc(Math.max(0, BLOQUE - cabecera.length), "\n"), cuerpo ?? Buffer.alloc(0)]);
}
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const conCuerpo = (args: readonly string[], cuerpo: Buffer) => sobre([...args, "--bytes", String(cuerpo.length), "--sha256", sha(cuerpo)], cuerpo);

/** La negativa: 64, sin CLI, sin temporales, sin «comando no permitido» y sin repetir valores del sobre. Devuelve el mensaje. */
async function seNiega(comando: string, entrada: Buffer, datos: readonly string[] = [CORREO, OTRO]): Promise<string> {
  const p = preparar();
  const r = await p.carga(comando, entrada);
  expect(r.status, r.stderr).toBe(64);
  expect(r.stderr).not.toContain("comando no permitido");
  expect(p.llamadas()).toEqual([]);
  expect(readdirSync(p.tmp)).toEqual([]);
  for (const dato of datos) expect(r.stdout + r.stderr, dato).not.toContain(dato);
  return r.stderr;
}

describe("inv-cargar · recalcular-esperados: con la condición react-server, --email consumido y --aplicar opcional", () => {
  for (const [nombre, cabecera, esperado] of [
    ["ensayo (sin --aplicar): el CLI no recibe --aplicar y por tanto no escribe", ["--email", CORREO], [CONDICION, CLI]],
    ["con --aplicar", ["--email", CORREO, "--aplicar"], [CONDICION, CLI, "--aplicar"]],
    ["en otro orden (el argv sale en orden fijo)", ["--aplicar", "--email", CORREO], [CONDICION, CLI, "--aplicar"]],
  ] as const) {
    it(nombre, async () => {
      const p = preparar();
      const r = await p.carga(COMANDO, sobre(cabecera));
      expect(r.status, r.stderr).toBe(0);
      expect(p.argv()).toEqual(esperado);
      expect(p.argv()!.join(" ")).not.toContain(CORREO);
      expect(p.llamadas().filter((l) => l[0] === "archivo")).toEqual([]);
      expect(readdirSync(p.tmp)).toEqual([]);
    });
  }

  for (const aplicar of [false, true]) {
    it(`el argv es el que acepta el lector de argumentos real del CLI (leerArgumentosRecalculo, aplicar: ${aplicar})`, async () => {
      const p = preparar();
      expect((await p.carga(COMANDO, sobre(aplicar ? ["--email", CORREO, "--aplicar"] : ["--email", CORREO]))).status).toBe(0);
      const argv = p.argv()!;
      expect(argv.slice(0, 2)).toEqual([CONDICION, CLI]);
      expect(leerArgumentosRecalculo(argv.slice(2))).toEqual({ ok: true, aplicar });
    });
  }

  for (const rc of ["1", "2"]) {
    it(`devuelve el código del CLI (${rc}) tal cual`, async () => {
      const p = preparar();
      expect((await p.carga(COMANDO, sobre(["--email", CORREO, "--aplicar"]), { FALSO_TSX_RC: rc })).status).toBe(Number(rc));
      expect(readdirSync(p.tmp)).toEqual([]);
    });
  }

  it("no escribe nada por su cuenta: el tmpfs queda vacío y la entrada del CLI es /dev/null (stdin de 0 bytes)", async () => {
    const p = preparar();
    expect((await p.carga(COMANDO, sobre(["--email", CORREO]))).status).toBe(0);
    expect(p.llamadas().find((l) => l[0] === "stdin")).toEqual(["stdin", "0"]);
    expect(readdirSync(p.tmp)).toEqual([]);
  });
});

describe("inv-cargar · importar-decretos corre con la condición react-server (A1) y los demás comandos con archivo, no", () => {
  it("importar-decretos --aplicar: tsx --conditions=react-server scripts/importar-decretos.ts --archivo <temporal> --email … --aplicar", async () => {
    const p = preparar();
    const r = await p.carga("importar-decretos", conCuerpo(["--email", CORREO, "--aplicar"], DECRETOS));
    expect(r.status, r.stderr).toBe(0);
    const argv = p.argv()!;
    expect(argv.slice(0, 3)).toEqual([CONDICION, "scripts/importar-decretos.ts", "--archivo"]);
    expect(argv.slice(4)).toEqual(["--email", CORREO, "--aplicar"]);
  });

  it("importar-decretos en ensayo (sin --aplicar) también lleva la condición", async () => {
    const p = preparar();
    expect((await p.carga("importar-decretos", conCuerpo(["--email", CORREO], DECRETOS))).status).toBe(0);
    expect(p.argv()![0]).toBe(CONDICION);
  });

  it("CONTROL (verde): importar-series, importar-trii y construir-lotes siguen SIN la condición", async () => {
    const serie = Buffer.from("serie,desde,hasta,valor,fuente\nTRM,2027-02-03,2027-02-05,4719.38,sfc:32sa-8pi3\n", "utf8");
    const trii = Buffer.from("Fecha,Especie,Cantidad\n2026-01-02,FICTICIA,10\n", "utf8");
    for (const [comando, entrada, primero] of [
      ["importar-series", conCuerpo([], serie), "scripts/importar-series.ts"],
      ["importar-trii", conCuerpo(["--email", CORREO], trii), "scripts/importar-trii.ts"],
      ["construir-lotes", sobre(["--ensayo"]), "scripts/construir-lotes.ts"],
    ] as const) {
      const p = preparar();
      expect((await p.carga(comando, entrada)).status, comando).toBe(0);
      expect(p.argv()![0], comando).toBe(primero);
    }
  });

  it("solo importar-decretos, recalcular-esperados y exportar-hechos-ia llevan `condiciones=` en la lista blanca de cargar.sh (y con --conditions=react-server)", () => {
    const contenedor = leer008("docker/migrador/cargar.sh");
    const lineas = contenedor.slice(contenedor.indexOf('case "$comando" in')).split("\n").filter((l) => /^ {2}[a-z-]+\) cli=/.test(l));
    const conCondicion = lineas.filter((l) => l.includes("condiciones=")).map((l) => /^ {2}([a-z-]+)\)/.exec(l)![1]);
    expect(conCondicion.sort()).toEqual(["exportar-hechos-ia", "importar-decretos", "recalcular-esperados"]);
    for (const l of lineas.filter((x) => x.includes("condiciones="))) expect(l).toMatch(/ condiciones=--conditions=react-server ;;$/);
    expect(lineas.find((l) => l.startsWith(`  ${COMANDO})`))).toBe(`  ${COMANDO}) cli=${CLI} condiciones=${CONDICION} ;;`);
  });
});

describe("inv-cargar · recalcular-esperados se niega con 64 sin correr el CLI ni repetir valores", () => {
  const casos: Array<[string, () => Buffer]> = [
    ["sin argumentos (falta --email)", () => sobre([])],
    ["solo --aplicar (falta --email)", () => sobre(["--aplicar"])],
    ["--email sin valor (al final)", () => sobre(["--aplicar", "--email"])],
    ["--email seguido de una opción", () => sobre(["--email", "--aplicar"])],
    ["un correo sin arroba", () => sobre(["--email", "dueno-sin-arroba.ficticio"])],
    ["un correo con dos arrobas", () => sobre(["--email", "dueno@@ejemplo.ficticio"])],
    ["un correo con un espacio", () => sobre(["--email", "dueno esperados@ejemplo.ficticio"])],
    ["--email repetido", () => sobre(["--email", CORREO, "--email", OTRO])],
    ["--aplicar repetido", () => sobre(["--email", CORREO, "--aplicar", "--aplicar"])],
    ["--aplicar=1", () => sobre(["--email", CORREO, "--aplicar=1"])],
    ["--email=valor en un solo argumento", () => sobre([`--email=${CORREO}`])],
    ["--archivo (lo pone el contenedor y este comando no lleva archivo)", () => sobre(["--email", CORREO, "--archivo", "/proc/1/environ"])],
    ["una posicional (una ruta del contenedor)", () => sobre(["--email", CORREO, "/proc/1/environ"])],
    ["«--» (fin de opciones)", () => sobre(["--email", CORREO, "--"])],
    ["una opción ajena (--fondo)", () => sobre(["--email", CORREO, "--fondo", "4613927"])],
    ["una opción ajena (--fecha-corte)", () => sobre(["--email", CORREO, "--fecha-corte", "2027-03-17"])],
    ["una opción ajena (--especie): el CLI recalcula todas, no una", () => sobre(["--email", CORREO, "--especie", "FICTA"])],
    ["--crear-dueno", () => sobre(["--email", CORREO, "--crear-dueno"])],
    ["--ensayo (no existe: el ensayo es no pasar --aplicar)", () => sobre(["--email", CORREO, "--ensayo"])],
  ];
  for (const [nombre, entrada] of casos) {
    it(nombre, async () => {
      await seNiega(COMANDO, entrada(), [CORREO, OTRO, "dueno-sin-arroba.ficticio", "dueno esperados", "4613927", "FICTA", "2027-03-17"]);
    });
  }

  it("un archivo (--bytes y --sha256, aunque venga con el cuerpo): dice que no lleva archivo", async () => {
    expect(await seNiega(COMANDO, conCuerpo(["--email", CORREO], DECRETOS), [CORREO, "FICTA"])).toContain("no lleva archivo");
  });

  it("un archivo vacío declarado (--bytes 0): también se niega, con el mismo mensaje", async () => {
    expect(await seNiega(COMANDO, sobre(["--email", CORREO, "--bytes", "0", "--sha256", sha(Buffer.alloc(0))]))).toContain("no lleva archivo");
  });

  it("sin --email: dice que falta el correo (el comando es del dueño; --email NO está exento como el de importar-series)", async () => {
    expect(await seNiega(COMANDO, sobre(["--aplicar"]), [])).toContain("falta --email");
  });

  it("una opción ajena: el mensaje nombra recalcular-esperados y sus dos opciones, --email y --aplicar", async () => {
    const mensaje = await seNiega(COMANDO, sobre(["--email", CORREO, "--fondo", "4613927"]), [CORREO, "4613927"]);
    expect(mensaje).toContain("opción no permitida para recalcular-esperados");
    expect(mensaje).toContain("--email");
    expect(mensaje).toContain("--aplicar");
  });
});

describe("cargar.sh · el texto nombra el comando nuevo (cabecera y mensaje de opciones)", () => {
  const texto = leer008("docker/migrador/cargar.sh");
  const cabecera = texto.slice(0, texto.indexOf("set -eu"));

  it("la cabecera (los comentarios del principio) nombra recalcular-esperados y que no lleva archivo", () => {
    expect(cabecera).toContain(COMANDO);
    const plano = cabecera.replace(/\n#\s?/g, " ");
    expect(plano).toMatch(/recalcular-esperados[^.]*(sin archivo|no lleva archivo)/);
  });

  it("la cabecera dice que importar-decretos y recalcular-esperados corren con la condición react-server (como exportar-hechos-ia)", () => {
    const plano = cabecera.replace(/\n#\s?/g, " ");
    expect(plano).toMatch(/react-server/);
    expect(plano).toMatch(/importar-decretos[^.]*react-server|react-server[^.]*importar-decretos/);
  });

  it("el mensaje de «opción no permitida para $comando (se admiten …)» nombra recalcular-esperados con sus opciones", () => {
    const mensajes = texto.split("\n").filter((l) => l.includes('falla "opción no permitida para $comando (se admiten'));
    expect(mensajes).toHaveLength(1);
    expect(mensajes[0]).toContain("recalcular-esperados");
    expect(mensajes[0]).toMatch(/recalcular-esperados, --email y --aplicar/);
    // lo que ya decía no se pierde
    expect(mensajes[0]).toContain("en importar-plan e importar-decretos, --aplicar");
  });

  it("la excepción del --email (los comandos con archivo que no lo piden) NO incluye recalcular-esperados", () => {
    const exentos = texto.split("\n").filter((l) => /case "\$comando" in importar-precios \|/.test(l));
    expect(exentos).toHaveLength(1);
    expect(exentos[0]).not.toContain(COMANDO);
  });
});

describe("cargar-prod.sh · recalcular-esperados está en la lista cerrada y su sobre pasa intacto", () => {
  it("las listas del host y del contenedor traen el comando; la cabecera de cargar-prod.sh lo nombra", () => {
    const prod = readFileSync(CARGAR_PROD, "utf8");
    const delHost = [...prod.matchAll(/^COMANDOS_CARGA\+?=\(([^)]*)\)$/gm)].flatMap((m) => m[1]!.split(/\s+/));
    const contenedor = readFileSync(CARGAR, "utf8");
    const delContenedor = [...contenedor.slice(contenedor.indexOf('case "$comando" in')).matchAll(/^ {2}([a-z-]+)\) cli=/gm)].map((m) => m[1]!);
    expect(delHost).toContain(COMANDO);
    expect(delContenedor).toContain(COMANDO);
    const cabecera = prod.slice(0, prod.indexOf("ulimit -c 0"));
    expect(cabecera).toContain(COMANDO);
  });

  it("run --rm -T --no-deps inv-008-migrador /usr/local/bin/inv-cargar recalcular-esperados, con el sobre por stdin intacto y sin valores en la consola", async () => {
    const base = carpetaTemporal("cargar-prod-recalcular-esperados");
    envProduccionFicticio(base);
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${"8".repeat(40)}\n`);
    const falsos = crearFalsos(base);
    const recibido = path.join(carpetaTemporal("cargar-recalcular-recibido"), "stdin.bin");
    const env = entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RUN_STDIN: recibido, FALSO_RUN_TAGS: path.join(carpetaTemporal("cargar-recalcular-tags"), "runs.txt") });
    const s = sobre(["--email", CORREO, "--aplicar"]).toString("latin1");
    const r = await correr(CARGAR_PROD, [COMANDO], env, s);
    expect(r.status, r.stderr).toBe(0);
    const run = falsos.llamadas().filter((l) => l[0] === "docker");
    expect(run).toHaveLength(1);
    expect(run[0]!.slice(run[0]!.indexOf("run"))).toEqual(["run", "--rm", "-T", "--no-deps", "inv-008-migrador", "/usr/local/bin/inv-cargar", COMANDO]);
    expect(sha(readFileSync(recibido))).toBe(sha(Buffer.from(s, "latin1")));
    expect(r.stdout + r.stderr).not.toContain(CORREO);
  });

  it("el uso de cargar-prod.sh lo nombra entre los comandos permitidos", async () => {
    const base = carpetaTemporal("cargar-prod-recalcular-uso");
    envProduccionFicticio(base);
    const falsos = crearFalsos(base);
    const r = await correr(CARGAR_PROD, [], entorno(falsos, { INV_PROYECTO: "inv-008-prueba", INV_BASE: base }), "");
    expect(r.status).toBe(1);
    expect(r.stdout + r.stderr).toContain(COMANDO);
  });
});

describe("la llave restringida de la carga diaria (D-040) sigue forzada a importar-series (los controles de comportamiento ya están verdes y no cambian; la forma de la línea documentada es INV-SPEC-24)", () => {
  it("un sobre de recalcular-esperados que llegue por importar-series (el comando que la llave fuerza) se niega con 64 sin correr el CLI", async () => {
    const p = preparar();
    const r = await p.carga("importar-series", sobre(["--email", CORREO, "--aplicar"]));
    expect(r.status, r.stderr).toBe(64);
    expect(p.llamadas()).toEqual([]);
    expect(r.stdout + r.stderr).not.toContain(CORREO);
  });

  it("un sobre de importar-decretos (--email, --aplicar y su CSV) que llegue por importar-series se niega con 64 sin correr el CLI", async () => {
    const p = preparar();
    const r = await p.carga("importar-series", conCuerpo(["--email", CORREO, "--aplicar"], DECRETOS));
    expect(r.status, r.stderr).toBe(64);
    expect(p.llamadas()).toEqual([]);
    expect(r.stderr).toContain("importar-series no lleva opciones");
  });

  it("con la llave (command= fuerza `cargar-prod.sh importar-series`; el comando que pide el cliente llega solo en SSH_ORIGINAL_COMMAND), el migrador corre importar-series y nada más", async () => {
    const base = carpetaTemporal("cargar-prod-llave-series");
    envProduccionFicticio(base);
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${"9".repeat(40)}\n`);
    const falsos = crearFalsos(base);
    const recibido = path.join(carpetaTemporal("cargar-llave-recibido"), "stdin.bin");
    const pedido = `${ruta008("scripts/cargar-prod.sh")} ${COMANDO}`;
    const env = entorno(falsos, {
      INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RUN_STDIN: recibido, FALSO_RUN_TAGS: path.join(carpetaTemporal("cargar-llave-tags"), "runs.txt"), SSH_ORIGINAL_COMMAND: pedido,
    });
    const serie = Buffer.from("serie,desde,hasta,valor,fuente\nTRM,2027-02-03,2027-02-05,4719.38,sfc:32sa-8pi3\n", "utf8");
    const r = await correr(CARGAR_PROD, ["importar-series"], env, conCuerpo([], serie).toString("latin1"));
    expect(r.status, r.stderr).toBe(0);
    const run = falsos.llamadas().filter((l) => l[0] === "docker");
    expect(run).toHaveLength(1);
    expect(run[0]!.slice(run[0]!.indexOf("run"))).toEqual(["run", "--rm", "-T", "--no-deps", "inv-008-migrador", "/usr/local/bin/inv-cargar", "importar-series"]);
    expect(run.flat().join(" ")).not.toContain(COMANDO);
  });

  it("cargar-prod.sh no lee SSH_ORIGINAL_COMMAND (lo que pide el cliente no cambia el comando)", () => {
    expect(readFileSync(CARGAR_PROD, "utf8")).not.toContain("SSH_ORIGINAL_COMMAND");
  });

  // INV-SPEC-24: la forma ÚNICA de la línea de la llave de las series: `timeout` envuelve el comando, sin sudo (las llaves van en root), sin from= y sin nombrar otro comando.
  // `<N>` es MARCADOR (lo fija el Líder; la cifra no va al repo). Una sola constante: ninguna regex de sufijo.
  const COMANDO_SERIES = "/usr/bin/timeout -k 30 <N> <raíz-del-vps>/repo/008-2026-INVERSIONES/scripts/cargar-prod.sh importar-series";
  const DOCS_SERIES = ["docs/despliegue/launchd/instalar-series-diarias.md", "docs/despliegue/produccion.md"];

  /** Las violaciones de la forma única en un documento de series (lista vacía = cumple). */
  const violaLlaveSeries = (texto: string): string[] => {
    const fallos: string[] = [];
    const comandos = [...texto.matchAll(/command="([^"]*)"/g)].map((m) => m[1]!).filter((c) => c.includes("cargar-prod.sh"));
    if (comandos.length === 0) fallos.push("ninguna línea command= nombra cargar-prod.sh");
    for (const c of comandos) if (c !== COMANDO_SERIES) fallos.push(`command= distinto de la forma única: ${c}`);
    if (/command="[^"]*sudo/.test(texto)) fallos.push("command= con sudo");
    if (/restrict,[^\n]*from=|command=[^\n]*from=|from="/.test(texto)) fallos.push("lleva from=");
    if (/command="[^"]*recalcular-esperados/.test(texto)) fallos.push("command= nombra recalcular-esperados");
    return fallos;
  };

  it("los documentos de instalación fijan la clave dedicada a EXACTAMENTE `timeout -k 30 <N> …/cargar-prod.sh importar-series` (sin sudo, sin from=) y ninguna línea command= nombra otro comando", () => {
    for (const doc of DOCS_SERIES) {
      const texto = leer008(doc);
      expect(texto, doc).toContain(`restrict,command="${COMANDO_SERIES}"`);
      expect(violaLlaveSeries(texto), doc).toEqual([]);
    }
  });

  it("control negativo de la regla de la llave de las series: cambiar el comando, quitar el `timeout` o meter `sudo -n` la hace fallar; la línea buena pasa", () => {
    const buena = `restrict,command="${COMANDO_SERIES}" <clave pública dedicada>`;
    expect(violaLlaveSeries(buena)).toEqual([]);
    expect(violaLlaveSeries(buena.replace('importar-series"', 'recalcular-esperados"')).length).toBeGreaterThan(0);
    expect(violaLlaveSeries(buena.replace("/usr/bin/timeout -k 30 <N> ", "")).length).toBeGreaterThan(0);
    expect(violaLlaveSeries(buena.replace('command="', 'command="sudo -n ')).length).toBeGreaterThan(0);
    expect(violaLlaveSeries(`${buena} from="${[8, 8, 4, 4].join(".")}"`).length).toBeGreaterThan(0);
    expect(violaLlaveSeries(buena.replace("<N>", "600")).length).toBeGreaterThan(0);
  });

  // La viñeta «Antes de instalar (condiciones)» de produccion.md §11 (series) también es texto de la llave: sin sudo y en root. Solo esa línea; la vía B manual (`sudo -n` si el usuario no es root) sigue permitida en otra parte.
  const VINETA = "- **Antes de instalar (condiciones):**";
  const violaVinetaSeries = (vineta: string): string[] => {
    const fallos: string[] = [];
    if (!vineta.includes("de root")) fallos.push("no dice «de root»");
    if (!vineta.includes("sin `sudo`")) fallos.push("no dice «sin `sudo`»");
    if (/sudoers|NOPASSWD|sudo -n|si hace falta `?sudo/.test(vineta)) fallos.push("menciona sudo, sudoers o NOPASSWD como opción");
    return fallos;
  };
  const vinetaReal = (): string => {
    const lineas = leer008("docs/despliegue/produccion.md").split("\n").filter((l) => l.startsWith(VINETA));
    expect(lineas, "debe haber exactamente una viñeta «Antes de instalar (condiciones)» en produccion.md").toHaveLength(1);
    return lineas[0]!;
  };

  it("la viñeta «Antes de instalar (condiciones)» de produccion.md dice «de root» y «sin `sudo`» y no menciona sudoers, NOPASSWD, `sudo -n` ni «si hace falta sudo»", () => {
    expect(violaVinetaSeries(vinetaReal())).toEqual([]);
  });

  it("control negativo de la viñeta: sin «, sin `sudo`» falla; con la variante vieja de sudoers NOPASSWD falla; con `sudo -n` falla; la real pasa", () => {
    const real = vinetaReal();
    const sinSudo = real.replace(", sin `sudo`", "");
    const variante = real.replace(", sin `sudo`", " (y, si hace falta `sudo`, una línea de sudoers `NOPASSWD` exacta solo para ese comando y argumento)");
    const conSudoN = real.replace("en `authorized_keys`", "en `authorized_keys` (con `sudo -n` delante)");
    for (const [nombre, mutante] of Object.entries({ sinSudo, variante, conSudoN })) {
      expect(mutante, `la mutación «${nombre}» no cambió la viñeta`).not.toBe(real);
      expect(violaVinetaSeries(mutante).length, nombre).toBeGreaterThan(0);
    }
    expect(violaVinetaSeries(real)).toEqual([]);
    // sin «de root» también falla
    expect(violaVinetaSeries(real.replace("de root", "del usuario")).length).toBeGreaterThan(0);
  });

  it("los mismos controles sobre el texto real de cada documento: el texto real cambia con cada mutación y la regla lo rechaza", () => {
    for (const doc of DOCS_SERIES) {
      const texto = leer008(doc);
      const mutantes = {
        otroComando: texto.replace('cargar-prod.sh importar-series"', 'cargar-prod.sh recalcular-esperados"'),
        sinTimeout: texto.replace("/usr/bin/timeout -k 30 <N> ", ""),
        conSudo: texto.replace('command="', 'command="sudo -n '),
      };
      for (const [nombre, mutante] of Object.entries(mutantes)) {
        expect(mutante, `${doc}: la mutación «${nombre}» no cambió el texto`).not.toBe(texto);
        expect(violaLlaveSeries(mutante).length, `${doc}: «${nombre}»`).toBeGreaterThan(0);
      }
      expect(violaLlaveSeries(texto), doc).toEqual([]);
    }
  });
});

// INV-SPEC-23 · el puente diario (scripts/esperados-diarios-mac.sh) contra la realidad de la vía B: los sobres que arma los entiende inv-cargar, la salida que espera es la que
// de verdad imprime el CLI (huella y éxito reales de src/esperados/) y la llave restringida de esperados fuerza `recalcular-esperados` y nada más.
describe("el puente diario de esperados · contratos con inv-cargar, con la salida real del CLI y con la llave restringida", () => {
  it("los sobres del seco, del aplicar y de la verificación los acepta inv-cargar: el CLI recibe [] / [--aplicar] / [] (solo el aplicar escribe)", async () => {
    const puente = prepararPuente({ env: FLUJO_OK });
    expect((await correrPuente(puente.env)).status, logDelPuente(puente)).toBe(0);
    expect(sshDelPuente(puente)).toHaveLength(3);
    for (const [n, esperado] of [
      [1, [CONDICION, CLI]],
      [2, [CONDICION, CLI, "--aplicar"]],
      [3, [CONDICION, CLI]],
    ] as const) {
      const p = preparar();
      const r = await p.carga(COMANDO, sobreDelPuente(puente, n));
      expect(r.status, `sobre ${n}: ${r.stderr}`).toBe(0);
      expect(p.argv(), `sobre ${n}`).toEqual(esperado);
      expect(p.argv()!.join(" ")).not.toContain("ejemplo.ficticio");
    }
  });

  const CONTEOS: ConteosPlan = { nuevos: 2, versiones: 5, anulados: 0, sinCambios: 40, provisionales: 3, revisar: 0, intactos: 1 };
  const salidaReal = (conteos: ConteosPlan, aplicar: boolean, escritas: number) =>
    salidaExito({ conteos, escritas, huella: huellaDeRecalculo("cli", conteos, "OK") }, aplicar).lineas.join("\n");

  it("la salida REAL del CLI (salidaExito y huellaDeRecalculo de src/esperados/) es un seco limpio y un aplicar válidos para el script (si la huella cambia de formato, esto se pone en rojo)", async () => {
    const quieto = { ...CONTEOS, nuevos: 0, versiones: 0, sinCambios: 47, provisionales: 0 };
    const p = prepararPuente({ env: salidas(salidaReal(CONTEOS, false, 0), salidaReal(CONTEOS, true, 7), salidaReal(quieto, false, 0)) });
    const r = await correrPuente(p.env);
    expect(r.status, r.stderr + logDelPuente(p)).toBe(0);
    expect(sshDelPuente(p)).toHaveLength(3);
    expect(logDelPuente(p)).toContain("INFO aplicado: escritas=7");
    expect(logDelPuente(p)).toContain("INFO idempotente: sin_cambios=47");
  });

  it("la huella REAL de un fallo (salidaFallo, con codigo=CONFLICTO_CONCURRENTE por stderr y rc 1) llega al log solo como el código", async () => {
    const stderr = salidaFallo(new ErrorEsperados("CONFLICTO_CONCURRENTE")).errores.join("\n");
    const p = prepararPuente({ env: { ...salidas(salidaReal(CONTEOS, false, 0), ""), FALSO_SSH_RC_2: "1", FALSO_SSH_ERR_2: stderr } });
    const r = await correrPuente(p.env);
    expect(r.status, logDelPuente(p)).toBe(3);
    expect(sshDelPuente(p)).toHaveLength(2);
    expect(logDelPuente(p)).toMatch(/FALLO aplicar: ssh\/cargar-prod rc=1: [^\n]* codigo=CONFLICTO_CONCURRENTE$/m);
    expect(logDelPuente(p)).not.toContain("No se pudo confirmar");
  });

  it("llave restringida de esperados: con SSH_ORIGINAL_COMMAND arbitrario (p. ej. importar-series) se corre `recalcular-esperados` y nada más (lo forzado manda; lo que pide el cliente se descarta)", async () => {
    const base = carpetaTemporal("cargar-prod-llave-esperados");
    envProduccionFicticio(base);
    mkdirSync(path.join(base, "estado"), { recursive: true });
    writeFileSync(path.join(base, "estado", "sha-actual"), `${"7".repeat(40)}\n`);
    for (const pedido of [`${ruta008("scripts/cargar-prod.sh")} importar-series`, "cargar-prod.sh importar-decretos", "rm -rf /"]) {
      const falsos = crearFalsos(base);
      const recibido = path.join(carpetaTemporal("cargar-llave-esperados-recibido"), "stdin.bin");
      const env = entorno(falsos, {
        INV_PROYECTO: "inv-008-prueba", INV_BASE: base, FALSO_RUN_STDIN: recibido, FALSO_RUN_TAGS: path.join(carpetaTemporal("cargar-llave-esperados-tags"), "runs.txt"), SSH_ORIGINAL_COMMAND: pedido,
      });
      const r = await correr(CARGAR_PROD, [COMANDO], env, sobre(["--email", CORREO]).toString("latin1"));
      expect(r.status, `${pedido}: ${r.stderr}`).toBe(0);
      const run = falsos.llamadas().filter((l) => l[0] === "docker");
      expect(run).toHaveLength(1);
      expect(run[0]!.slice(run[0]!.indexOf("run"))).toEqual(["run", "--rm", "-T", "--no-deps", "inv-008-migrador", "/usr/local/bin/inv-cargar", COMANDO]);
      expect(run.flat().join(" ")).not.toContain("importar-");
    }
  });

  for (const [nombre, entrada] of [
    ["una opción extra (--fondo)", () => sobre(["--email", CORREO, "--fondo", "4613927"])],
    ["--bytes (un archivo que este comando no lleva)", () => sobre(["--email", CORREO, "--bytes", "0", "--sha256", sha(Buffer.alloc(0))])],
    ["--aplicar repetido", () => sobre(["--email", CORREO, "--aplicar", "--aplicar"])],
  ] as const) {
    it(`llave restringida de esperados: un sobre con ${nombre} sale con 64 sin correr el CLI`, async () => {
      await seNiega(COMANDO, entrada(), [CORREO, "4613927"]);
    });
  }
});
