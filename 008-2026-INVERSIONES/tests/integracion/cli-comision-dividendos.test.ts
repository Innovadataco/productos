// scripts/registrar-comision-dividendos.ts como proceso contra la base de PRUEBAS (INV-SPEC-28, F3): salidas 0 (ensayo,
// aplicado, sin cambios, deshecho), 1 (sin claves de cifrado), 2 (uso, archivo inexistente o que no es regular) y 3 (CSV
// inválido, dueño no autorizado o carga inexistente), y que la consola NUNCA lleve el correo, los valores, las fechas, la
// especie ni la URL de la base. En producción (NODE_ENV=production, la vía B) los fallos terminan pidiendo parar la carga.
// El hijo recibe un entorno mínimo. El CSV se escribe en una carpeta temporal propia; datos inventados.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POR_CLI_MS, comprobar as comprobarSalida, correr as correrCli, entornoMinimo, type Salida } from "../ayudas/cli";

const db = new PrismaClient();
const URL_BASE = process.env.DATABASE_URL ?? "";
const corrida = String(Date.now()).slice(-6);
const email = `dueno-cli-comision-${corrida}@ejemplo.invalid`;
const NEMO = `CLI${corrida}`;
const NETO = "9761.7193";
const MONTO = "10000.4";
// El CLI corre con el reloj real: la fecha va en el pasado.
const FECHA = "2022-08-18";
const FECHA_2 = "2022-08-19"; // un segundo dividendo, sin real cargado (para el ensayo de la vía B)
const SCRIPT = "registrar-comision-dividendos.ts";
const PARE = "Vía B: pare la carga y avise al CEO de 008";
const NUNCA = [email, NEMO, NETO, "9761", MONTO, "238", FECHA, FECHA_2, URL_BASE, "postgresql://"];

const claves = (): Record<string, string> =>
  Object.fromEntries(Object.entries(process.env).filter(([k, v]) => k.startsWith("CIFRADO_CLAVE_") && v !== undefined)) as Record<string, string>;
const correr = (args: readonly string[], extra: Record<string, string> = {}): Salida =>
  correrCli(SCRIPT, args, entornoMinimo({ DATABASE_URL: URL_BASE, ...claves(), ...extra }));
const comprobar = (s: Salida, codigo: number, esperado: string) => comprobarSalida(s, codigo, esperado, NUNCA);

let carpeta = "";
let dividendoId = "";
const archivo = (nombre: string, filas: readonly string[]): string => {
  const ruta = join(carpeta, nombre);
  writeFileSync(ruta, `fecha,nemotecnico,neto,fuente\n${filas.join("\n")}\n`);
  return ruta;
};
const CSV = [`${FECHA},${NEMO},${NETO},APP_TRII`];
const ajustes = () => db.ajusteCaja.count({ where: { categoria: "COMISION_DIVIDENDO_TRII", referenciaEvidencia: `dividendo:${dividendoId}` } });
const base = (ruta: string) => ["--archivo", ruta, "--email", email];

beforeAll(async () => {
  const nombre = (await db.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`)[0]?.db ?? "";
  if (!nombre.endsWith("_test")) throw new Error(`Se negó a correr sobre «${nombre}»`);
  const dueno = await db.usuario.create({ data: { email, rol: "DUENO" } });
  const instrumento = await db.instrumento.create({ data: { tipo: "ACCION", nemotecnico: NEMO, nombre: "Especie ficticia del CLI de comisión" } });
  const carga = await db.cargaArchivo.create({ data: { tipoFuente: "TRII_DIVIDENDOS", nombreArchivo: "ficticio.csv", sha256: "c".repeat(64), estado: "CARGADO", cargadoPorId: dueno.id } });
  const crear = async (fecha: string, n: number) => {
    const fila = await db.filaFuente.create({ data: { tipoFuente: "TRII_DIVIDENDOS", claveNatural: `cli-comision-${corrida}-${n}`, ocurrencia: 1, primeraCargaId: carga.id, primeraFilaNo: n, crudo: { ficticio: true } } });
    return (await db.dividendo.create({ data: { filaFuenteId: fila.id, fechaPago: new Date(`${fecha}T00:00:00Z`), instrumentoId: instrumento.id, montoNeto: new Prisma.Decimal(MONTO) } })).id;
  };
  dividendoId = await crear(FECHA, 1);
  await crear(FECHA_2, 2);
  carpeta = mkdtempSync(join(tmpdir(), "comision-cli-"));
});

afterAll(async () => {
  rmSync(carpeta, { recursive: true, force: true });
  await db.$disconnect();
});

describe("registrar-comision-dividendos como proceso", { timeout: 14 * POR_CLI_MS }, () => {
  it("uso (2): sin argumentos, deshacer sin carga, archivo inexistente o que no es un archivo regular; no toca la base", async () => {
    comprobar(correr([]), 2, "argumentos · FALTA_ARCHIVO");
    comprobar(correr(["--deshacer", "--email", email]), 2, "argumentos · FALTA_CARGA");
    comprobar(correr(base(join(carpeta, "no-existe.csv"))), 2, "ARCHIVO_ILEGIBLE");
    mkdirSync(join(carpeta, "carpeta.csv"));
    comprobar(correr(base(join(carpeta, "carpeta.csv"))), 2, "ARCHIVO_NO_REGULAR");
    expect(await ajustes()).toBe(0);
  });

  it("rechazado (3): CSV inválido o un correo que no es de un dueño, con la línea y el código; no escribe nada", async () => {
    comprobar(correr([...base(archivo("invalido.csv", [`${FECHA},${NEMO},-${NETO},APP_TRII`])), "--aplicar"]), 3, "línea 2 · neto · VALOR_NO_POSITIVO");
    comprobar(correr(["--archivo", archivo("otro.csv", CSV), "--email", `otro-${corrida}@ejemplo.invalid`, "--aplicar"]), 3, "todo el archivo · USUARIO_NO_AUTORIZADO");
    comprobar(correr(["--deshacer", "--carga", "noexiste0000000000000000", "--email", email, "--aplicar"]), 3, "todo el archivo · CARGA_NO_ENCONTRADA");
    expect(await ajustes()).toBe(0);
  });

  it("sin claves de cifrado (1): ErrorCifrado con su código, sin tocar la base", async () => {
    const s = correrCli(SCRIPT, [...base(archivo("sin-claves.csv", CSV)), "--aplicar"], entornoMinimo({ DATABASE_URL: URL_BASE }));
    comprobar(s, 1, "ErrorCifrado CLAVE_ACTIVA_AUSENTE");
    expect(await ajustes()).toBe(0);
  });

  it("ensayo (0, no escribe), --aplicar (0, aplicado), otra vez (0, sin cambios), deshacer en ensayo y aplicado (0) y repetido (0, ya deshecho)", async () => {
    // El nombre del archivo lo elige el dueño: no se guarda (la carga dice «comision-dividendos.csv»).
    const ruta = archivo(`neto-real-${corrida}.csv`, CSV);
    comprobar(correr(base(ruta)), 0, "listo para --aplicar; no se escribió nada");
    expect(await ajustes()).toBe(0);
    const aplicado = correr([...base(ruta), "--aplicar"]);
    comprobar(aplicado, 0, "Resultado: aplicado · carga");
    expect(await ajustes()).toBe(1);
    const cargaId = /carga (c[a-z0-9]{24})/.exec(aplicado.texto)?.[1];
    expect(cargaId).toBeDefined();
    expect((await db.cargaArchivo.findUniqueOrThrow({ where: { id: cargaId! } })).nombreArchivo).toBe("comision-dividendos.csv");
    comprobar(correr([...base(ruta), "--aplicar"]), 0, "ya estaba todo registrado; no se escribió nada");
    expect(await ajustes()).toBe(1);

    comprobar(correr(["--deshacer", "--carga", cargaId!, "--email", email]), 0, "listo para --aplicar; no se escribió nada");
    expect(await ajustes()).toBe(1);
    comprobar(correr(["--deshacer", "--carga", cargaId!, "--email", email, "--aplicar"]), 0, "Resultado: deshecho");
    expect(await ajustes()).toBe(2);
    comprobar(correr(["--deshacer", "--carga", cargaId!, "--email", email, "--aplicar"]), 0, "ya estaba deshecho; no se escribió nada");
    expect(await ajustes()).toBe(2);
    // Y el mismo archivo se puede aplicar otra vez.
    comprobar(correr([...base(ruta), "--aplicar"]), 0, "Resultado: aplicado · carga");
    expect(await ajustes()).toBe(3);
  });

  it("en producción (vía B): un rechazo termina pidiendo parar la carga; el ensayo no, y dice repetir con --aplicar; nunca `npx tsx`", () => {
    const prod = { NODE_ENV: "production" };
    const rechazo = correr(base(archivo("prod-invalido.csv", [`${FECHA},${NEMO},0,APP_TRII`])), prod);
    comprobar(rechazo, 3, PARE);
    const uso = correr(["--email", email], prod);
    comprobar(uso, 2, PARE);
    expect(uso.texto).not.toContain("npx tsx");
    const ensayo = correr(base(archivo("prod.csv", [`${FECHA_2},${NEMO},9000,APP_TRII`])), prod);
    comprobar(ensayo, 0, "vía B con --aplicar");
    expect(ensayo.texto).not.toContain(PARE);
  });
});
