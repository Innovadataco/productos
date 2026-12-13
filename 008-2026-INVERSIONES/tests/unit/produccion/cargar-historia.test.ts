// La lista blanca de `inv-cargar` (docker/migrador/cargar.sh) para la historia de la BVC (E2b-Y): `importar-historia`
// (historia.csv, tope = el del CSV de cierres) e `importar-catalogo` (catalogo.txt, tope propio y chico). Los dos llevan
// el archivo con --archivo <temporal> y, solo si vino, --aplicar (sin él, el CLI hace el ensayo); ninguno lleva --email
// ni otra opción. El tsx del /app es el falso versionado (falsos-cargar/tsx). Datos inventados.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { MAX_BYTES_CSV } from "@/precios/csv-cierres";
import { MAX_BYTES_CATALOGO } from "@/precios/historia/catalogo";
import { appCargarFalsa, carpetaTemporal, ruta008, type Entorno } from "./falsos";

vi.setConfig({ testTimeout: 60_000 });

const CARGAR = ruta008("docker/migrador/cargar.sh");
const BLOQUE = 4096;
const CORREO = "dueno@ejemplo.ficticio";
const HISTORIA = Buffer.from("nemotecnico,fecha,cierre,volumen\nFICTA,2024-03-11,1000.5,10\n", "utf8");
const CATALOGO = Buffer.from("# catálogo ficticio\nFICTA\nFICTB\n", "utf8");

type Salida = { status: number | null; stdout: string; stderr: string };

function ejecutar(args: string[], env: Entorno, entrada: Buffer): Promise<Salida> {
  return new Promise((ok) => {
    const hijo = spawn("sh", [CARGAR, ...args], { env: env as NodeJS.ProcessEnv });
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

function preparar() {
  const dir = carpetaTemporal("cargar-historia");
  const app = appCargarFalsa(dir);
  const tmp = path.join(dir, "tmp");
  mkdirSync(tmp);
  const registro = path.join(dir, "tsx.txt");
  const swap = path.join(dir, "memory.swap.max");
  writeFileSync(swap, "0\n");
  const env: Entorno = { PATH: process.env.PATH, INV_CARGAR_APP: app, INV_CARGAR_TMP: tmp, INV_CARGAR_SWAP: swap, FALSO_TSX_REGISTRO: registro };
  const llamadas = () => (existsSync(registro) ? readFileSync(registro, "utf8").trim().split("\n").map((l) => l.split("\t")) : []);
  const argv = () => llamadas().find((l) => l[0] === "argv")?.slice(1) ?? null;
  return { tmp, llamadas, argv, carga: (comando: string, sobre: Buffer) => ejecutar([comando], env, sobre) };
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
function sobre(lineas: readonly string[], cuerpo?: Buffer, largo = BLOQUE): Buffer {
  const cabecera = Buffer.from(`${lineas.map((l) => `${l}\n`).join("")}\n`, "utf8");
  return Buffer.concat([cabecera, Buffer.alloc(Math.max(0, largo - cabecera.length), "\n"), cuerpo ?? Buffer.alloc(0)]);
}
const conCuerpo = (args: string[], cuerpo: Buffer) => sobre([...args, "--bytes", String(cuerpo.length), "--sha256", sha(cuerpo)], cuerpo);

const COMANDOS = [
  { comando: "importar-historia", cli: "scripts/importar-historia.ts", archivo: "historia.csv", cuerpo: HISTORIA, tope: MAX_BYTES_CSV },
  { comando: "importar-catalogo", cli: "scripts/importar-catalogo.ts", archivo: "catalogo.txt", cuerpo: CATALOGO, tope: MAX_BYTES_CATALOGO },
] as const;

for (const c of COMANDOS) {
  describe(`inv-cargar · ${c.comando}`, () => {
    it(`sin opciones (ensayo): corre ${c.cli} con --archivo <temporal ${c.archivo}> y nada más, sin pedir --email`, async () => {
      const p = preparar();
      const r = await p.carga(c.comando, conCuerpo([], c.cuerpo));
      expect(r.status, r.stderr).toBe(0);
      const argv = p.argv()!;
      expect(argv.slice(0, 2)).toEqual([c.cli, "--archivo"]);
      expect(argv[2]).toMatch(new RegExp(`/inv-carga\\.[A-Za-z0-9]+/${c.archivo.replace(".", "\\.")}$`));
      expect(argv).toHaveLength(3);
      const ll = p.llamadas();
      expect(ll.find((l) => l[0] === "archivo")!.slice(1)).toEqual(["-rw-------", "drwx------"]);
      expect(ll.find((l) => l[0] === "sha")![1]).toBe(sha(c.cuerpo));
      expect(readdirSync(p.tmp)).toEqual([]);
    });

    it("con --aplicar: el CLI recibe --aplicar al final", async () => {
      const p = preparar();
      const r = await p.carga(c.comando, conCuerpo(["--aplicar"], c.cuerpo));
      expect(r.status, r.stderr).toBe(0);
      const argv = p.argv()!;
      expect(argv.slice(0, 2)).toEqual([c.cli, "--archivo"]);
      expect(argv.slice(3)).toEqual(["--aplicar"]);
      expect(argv).toHaveLength(4);
    });

    const rechazos: [string, () => Buffer][] = [
      ["--email (no lleva correo)", () => conCuerpo(["--email", CORREO], c.cuerpo)],
      ["--archivo (lo pone el contenedor)", () => conCuerpo(["--archivo", "/proc/1/environ"], c.cuerpo)],
      ["una posicional (una ruta del contenedor)", () => conCuerpo(["/proc/1/environ"], c.cuerpo)],
      ["--aplicar repetido", () => conCuerpo(["--aplicar", "--aplicar"], c.cuerpo)],
      ["--fecha-corte (no es de este comando)", () => conCuerpo(["--fecha-corte", "2024-03-12"], c.cuerpo)],
      ["--crear-dueno", () => conCuerpo(["--crear-dueno"], c.cuerpo)],
      ["--base (el ensayo y --aplicar los decide el CLI, no el sobre)", () => conCuerpo(["--base", "inversiones"], c.cuerpo)],
      ["sin --bytes ni --sha256", () => sobre([], c.cuerpo)],
      ["un cuerpo truncado", () => sobre(["--bytes", String(c.cuerpo.length), "--sha256", sha(c.cuerpo)], c.cuerpo.subarray(0, 10))],
      ["un sha256 que no cuadra", () => sobre(["--bytes", String(c.cuerpo.length), "--sha256", "0".repeat(64)], c.cuerpo)],
      [`un cuerpo de más de ${c.tope} bytes (sin leer el cuerpo)`, () => sobre(["--bytes", String(c.tope + 1), "--sha256", sha(c.cuerpo)])],
      ["un archivo vacío", () => sobre(["--bytes", "0", "--sha256", sha(Buffer.alloc(0))])],
    ];
    it("una opción ajena: el mensaje propio dice que solo admite --aplicar, con 64, sin correr el CLI y sin repetir valores", async () => {
      const p = preparar();
      const r = await p.carga(c.comando, conCuerpo(["--base", "inversiones-ficticia"], c.cuerpo));
      expect(r.status).toBe(64);
      expect(r.stderr).toContain(`opción no permitida para ${c.comando} (solo se admite --aplicar; sin él, el CLI hace el ensayo)`);
      expect(r.stderr).not.toContain("importar-plan");
      expect(r.stdout + r.stderr).not.toContain("inversiones-ficticia");
      expect(p.llamadas()).toEqual([]);
      expect(readdirSync(p.tmp)).toEqual([]);
    });

    for (const [nombre, armar] of rechazos) {
      it(`se niega con 64 y no corre el CLI: ${nombre}`, async () => {
        const p = preparar();
        const r = await p.carga(c.comando, armar());
        expect(r.status).toBe(64);
        expect(r.stderr).not.toContain("comando no permitido"); // el comando existe en la lista blanca; lo que se niega es el sobre
        expect(p.llamadas()).toEqual([]);
        expect(readdirSync(p.tmp)).toEqual([]);
        expect(r.stdout + r.stderr).not.toContain(CORREO);
      });
    }
  });
}

describe("inv-cargar · los topes de la historia", () => {
  const texto = readFileSync(CARGAR, "utf8");
  const tope = (nombre: string) => Number(new RegExp(`^${nombre}=(\\d+)$`, "m").exec(texto)?.[1]);

  it("importar-historia usa TOPE_PRECIOS (el del CSV de cierres) e importar-catalogo uno propio igual a MAX_BYTES_CATALOGO", () => {
    expect(tope("TOPE_PRECIOS")).toBe(MAX_BYTES_CSV);
    expect(tope("TOPE_CATALOGO")).toBe(MAX_BYTES_CATALOGO);
    expect(texto).toMatch(/importar-historia\)\s*cli=scripts\/importar-historia\.ts\s+archivo=historia\.csv\s+tope=\$TOPE_PRECIOS/);
    expect(texto).toMatch(/importar-catalogo\)\s*cli=scripts\/importar-catalogo\.ts\s+archivo=catalogo\.txt\s+tope=\$TOPE_CATALOGO/);
  });

  it("los demás comandos de precios siguen sin --aplicar: importar-precios lo rechaza como antes", async () => {
    const p = preparar();
    const r = await p.carga("importar-precios", conCuerpo(["--aplicar"], HISTORIA));
    expect(r.status).toBe(64);
    expect(p.llamadas()).toEqual([]);
  });
});
