// La huella `series` del servicio inv-008-precios (src/servicio-precios/huella-series.ts): hasta de cada serie y desde
// cuándo cuenta como atrasada, para el vigía (que no lee la base). Texto clave=valor exacto, escrito de forma atómica en
// el directorio de estado; reloj y estadoSerie falsos; sin ningún valor de las series (solo fechas); con la base caída
// no se reescribe. Fechas de 2027 (el 2027-03-15 es lunes); cifras inventadas.
import { existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ARCHIVO_SERIES, calcularHuellaSeries, type LectorEstadoSerie } from "../../../src/servicio-precios/huella-series";
import { leerClaveValor } from "../../../src/servicio-precios/estado";

const dia = (iso: string) => new Date(`${iso}T00:00:00Z`);
/** Epoch (s) de las 00:00 de Colombia de un día. */
const cot = (iso: string): number => new Date(`${iso}T00:00:00-05:00`).getTime() / 1000;
const carpeta = (): string => mkdtempSync(path.join(tmpdir(), "inv-008-huella-series-"));
const AHORA = new Date("2027-03-15T18:05:00-05:00");
const HOY = dia("2027-03-15");

/** Una base falsa de estadoSerie: el hasta (AAAA-MM-DD, o null sin datos) de cada serie; anota las llamadas. */
function lector(hastas: Readonly<Record<string, string | null>>, falla: string | null = null) {
  const llamadas: Array<readonly [string, string]> = [];
  const estadoSerie: LectorEstadoSerie = async (codigo, hoy) => {
    llamadas.push([codigo, hoy.toISOString().slice(0, 10)]);
    if (codigo === falla) throw Object.assign(new Error("postgresql://u:clave-ficticia-4613@inv-008-db/x"), { name: "PrismaClientInitializationError" });
    const hasta = hastas[codigo] ?? null;
    return { ultimo: hasta === null ? null : { hasta: dia(hasta), valor: "4613.27" } };
  };
  return { estadoSerie, llamadas };
}

const CON_DATOS = { TRM: "2027-03-16", TPM: "2027-03-12", IBR_3M_EA: "2027-03-11", IPC_INDICE: "2027-01-31" } as const;

describe("calcularHuellaSeries · el archivo", () => {
  it("se llama «series» y está documentado en estado.ts", () => {
    expect(ARCHIVO_SERIES).toBe("series");
    expect(readFileSync(path.join(__dirname, "..", "..", "..", "src", "servicio-precios", "estado.ts"), "utf8")).toMatch(/^ \*   series\b/m);
  });

  it("escribe el formato clave=valor EXACTO: formato, calculado y, por serie, hasta y atrasada_desde (epoch de las 00:00 COT)", async () => {
    const dir = carpeta();
    const r = await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS).estadoSerie, ahora: AHORA });
    expect(r.ok).toBe(true);
    expect(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8")).toBe(
      [
        "formato=1",
        `calculado=${Math.floor(AHORA.getTime() / 1000)}`,
        "trm_hasta=2027-03-16",
        `trm_atrasada_desde=${cot("2027-03-19")}`,
        "tpm_hasta=2027-03-12",
        `tpm_atrasada_desde=${cot("2027-03-19")}`,
        "ibr_hasta=2027-03-11",
        `ibr_atrasada_desde=${cot("2027-03-18")}`,
        "ipc_hasta=2027-01-31",
        `ipc_atrasada_desde=${cot("2027-03-12")}`,
        "",
      ].join("\n"),
    );
  });

  it("el vigía puede leerla: clave=valor, ASCII imprimible, con formato=1 primero", async () => {
    const dir = carpeta();
    await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS).estadoSerie, ahora: AHORA });
    const texto = readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8");
    expect(texto.split("\n")[0]).toBe("formato=1");
    expect(texto).toMatch(/^[\x20-\x7e\n]*$/);
    expect(leerClaveValor(texto)).toMatchObject({ formato: "1", trm_hasta: "2027-03-16", ipc_atrasada_desde: String(cot("2027-03-12")) });
    expect(statSync(path.join(dir, ARCHIVO_SERIES)).mode & 0o777).toBe(0o600);
  });

  it("devuelve los mismos campos que escribió (sin «formato», que pone el escritor)", async () => {
    const r = await calcularHuellaSeries({ dir: carpeta(), estadoSerie: lector(CON_DATOS).estadoSerie, ahora: AHORA });
    if (!r.ok) throw new Error("debía escribir");
    expect(Object.keys(r.campos)).toEqual([
      "calculado", "trm_hasta", "trm_atrasada_desde", "tpm_hasta", "tpm_atrasada_desde", "ibr_hasta", "ibr_atrasada_desde", "ipc_hasta", "ipc_atrasada_desde",
    ]);
  });
});

describe("calcularHuellaSeries · sin datos", () => {
  it("una serie sin datos: «<s>_hasta=» vacío y «<s>_atrasada_desde=0»; las demás siguen", async () => {
    const dir = carpeta();
    await calcularHuellaSeries({ dir, estadoSerie: lector({ ...CON_DATOS, TPM: null }).estadoSerie, ahora: AHORA });
    const huella = leerClaveValor(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8"));
    expect(huella).toMatchObject({ tpm_hasta: "", tpm_atrasada_desde: "0", trm_hasta: "2027-03-16" });
    expect(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8")).toContain("\ntpm_hasta=\ntpm_atrasada_desde=0\n");
  });

  it("ninguna serie con datos: las cuatro vacías y en 0", async () => {
    const dir = carpeta();
    await calcularHuellaSeries({ dir, estadoSerie: lector({}).estadoSerie, ahora: AHORA });
    expect(leerClaveValor(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8"))).toEqual({
      formato: "1", calculado: String(Math.floor(AHORA.getTime() / 1000)),
      trm_hasta: "", trm_atrasada_desde: "0", tpm_hasta: "", tpm_atrasada_desde: "0", ibr_hasta: "", ibr_atrasada_desde: "0", ipc_hasta: "", ipc_atrasada_desde: "0",
    });
  });
});

describe("calcularHuellaSeries · el reloj", () => {
  it("lee cada serie con el hoy de Colombia del reloj inyectado (y la TRM con el adelanto del catálogo: la de mañana ya publicada cuenta)", async () => {
    const l = lector(CON_DATOS);
    // 02:00 UTC del 16 = 21:00 del 15 en Colombia.
    await calcularHuellaSeries({ dir: carpeta(), estadoSerie: l.estadoSerie, ahora: new Date("2027-03-16T02:00:00Z") });
    expect(l.llamadas).toEqual([["TRM", "2027-03-16"], ["TPM", "2027-03-15"], ["IBR_3M_EA", "2027-03-15"], ["IPC_INDICE", "2027-03-15"]]);
  });

  it("un hoy dado explícitamente manda sobre el del reloj", async () => {
    const l = lector(CON_DATOS);
    await calcularHuellaSeries({ dir: carpeta(), estadoSerie: l.estadoSerie, ahora: AHORA, hoy: dia("2027-03-20") });
    expect(l.llamadas[1]).toEqual(["TPM", "2027-03-20"]);
  });

  it("«calculado» es el instante del reloj en segundos enteros", async () => {
    const dir = carpeta();
    await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS).estadoSerie, ahora: new Date("2027-03-15T18:05:00.987-05:00") });
    expect(leerClaveValor(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8")).calculado).toBe(String(Math.floor(new Date("2027-03-15T18:05:00-05:00").getTime() / 1000)));
  });
});

describe("calcularHuellaSeries · sin valores", () => {
  it("nunca escribe un valor de las series: solo fechas y epochs", async () => {
    const dir = carpeta();
    await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS).estadoSerie, ahora: AHORA });
    const texto = readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8");
    expect(texto).not.toContain("4613");
    for (const clave of Object.keys(leerClaveValor(texto))) expect(clave).toMatch(/^(formato|calculado|(trm|tpm|ibr|ipc)_(hasta|atrasada_desde))$/);
  });
});

describe("calcularHuellaSeries · con la base caída", () => {
  it("si la lectura de una serie falla: ok false con BASE_ERROR y el nombre del error, y NO reescribe la huella anterior", async () => {
    const dir = carpeta();
    const anterior = "formato=1\ncalculado=1\ntrm_hasta=2027-03-01\n";
    writeFileSync(path.join(dir, ARCHIVO_SERIES), anterior);
    const r = await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS, "IBR_3M_EA").estadoSerie, ahora: AHORA });
    expect(r).toEqual({ ok: false, codigo: "BASE_ERROR", detalle: "PrismaClientInitializationError" });
    expect(JSON.stringify(r)).not.toContain("clave-ficticia-4613");
    expect(readFileSync(path.join(dir, ARCHIVO_SERIES), "utf8")).toBe(anterior);
    expect(readdirSync(dir)).toEqual([ARCHIVO_SERIES]);
  });

  it("si nunca hubo huella y la base falla, tampoco se crea", async () => {
    const dir = carpeta();
    const r = await calcularHuellaSeries({ dir, estadoSerie: lector(CON_DATOS, "TRM").estadoSerie, ahora: AHORA });
    expect(r.ok).toBe(false);
    expect(existsSync(path.join(dir, ARCHIVO_SERIES))).toBe(false);
  });

  it("si no se puede escribir en el directorio: ok false con HUELLA_ERROR y el código del sistema, sin lanzar", async () => {
    const r = await calcularHuellaSeries({ dir: path.join(carpeta(), "no-existe"), estadoSerie: lector(CON_DATOS).estadoSerie, ahora: AHORA });
    expect(r).toEqual({ ok: false, codigo: "HUELLA_ERROR", detalle: "ENOENT" });
  });
});
