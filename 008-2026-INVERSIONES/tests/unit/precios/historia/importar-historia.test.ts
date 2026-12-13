// `importarHistoria` (E2b-Y, plan §2c): el CSV de la historia (validado entero antes) entra por `guardarHistoria`.
// A diferencia de `importarPrecios`, toma las ACCION activas SIN exigir lotes; comprueba el símbolo con `simboloDe`;
// ensayo por omisión y `--aplicar`; un segundo ensayo después de aplicar debe dar NUEVO = 0. Base falsa; FICT inventadas.
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { correr, entornoMinimo } from "../../../ayudas/cli";
import { ErrorArgumentosCarga } from "@/cli/opciones";
import { leerCsvCierres } from "@/precios/csv-cierres";
import { importarHistoria, leerArgumentosArchivo, reporteImportacionHistoria, type ResultadoImportacionHistoria } from "@/precios/historia/importar-historia";
import { baseFalsa, resumenFilas, filaFalsa, type OpcionesBaseFalsa } from "../base-falsa";

const AHORA = new Date("2024-06-01T15:00:00Z");
function csv(filas: readonly string[]) {
  const r = leerCsvCierres(new TextEncoder().encode(`nemotecnico,fecha,cierre,volumen\n${filas.join("\n")}\n`));
  if (!r.ok) throw new Error(JSON.stringify(r));
  return r;
}
const FILAS = ["FICTA,2024-03-11,1000.5,10", "FICTA,2024-03-12,1001,", "FICTB,2024-03-11,20,5"];
const ESPECIES = [{ id: "e1", nemotecnico: "FICTA", conLotes: false }, { id: "e2", nemotecnico: "FICTB", conLotes: false }];
const preparar = (o: OpcionesBaseFalsa = {}) => {
  const b = baseFalsa({ especies: ESPECIES, ...o });
  return { ...b, updateMany: vi.spyOn(b.db.precioCierre, "updateMany") };
};

describe("importarHistoria", () => {
  it("toma las acciones activas SIN lotes y, con aplicar, inserta cada barra como NUEVO (fuente yahoo, NO_VERIFICADO)", async () => {
    const b = preparar();
    const r = await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: true });
    expect(r).toMatchObject({ filas: 3, especiesCsv: 2, sinEspecie: [], aplicado: true });
    expect(r.guardado.clasificaciones).toEqual({ IGUAL: 0, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 3 });
    expect(resumenFilas(b.filas)).toEqual([
      ["e1", "2024-03-11", "1000.5", "yahoo", true, "NO_VERIFICADO", null, null, null],
      ["e1", "2024-03-12", "1001", "yahoo", true, "NO_VERIFICADO", null, null, null],
      ["e2", "2024-03-11", "20", "yahoo", true, "NO_VERIFICADO", null, null, null],
    ]);
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("el ensayo cuenta lo mismo y no escribe; y un segundo ensayo después de aplicar da NUEVO = 0", async () => {
    const b = preparar();
    const ensayo = await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: false });
    expect(ensayo).toMatchObject({ aplicado: false });
    expect(ensayo.guardado.clasificaciones.NUEVO).toBe(3);
    expect(b.filas).toEqual([]);
    expect(b.llamadas.crear).toBe(0);
    await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: true });
    const segundo = await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: false });
    expect(segundo.guardado.clasificaciones).toEqual({ IGUAL: 3, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 0 });
  });

  it("un nemotécnico sin acción activa (no existe, inactiva o no es ACCION) no escribe nada y se informa por su primera línea", async () => {
    const b = preparar({ especies: [{ id: "e1", nemotecnico: "FICTA", conLotes: false }, { id: "e2", nemotecnico: "FICTB", activo: false }, { id: "e3", nemotecnico: "FICTC", tipo: "FIC" }] });
    const r = await importarHistoria(b.db, csv([...FILAS, "FICTC,2024-03-11,5,1", "FICTD,2024-03-11,7,1"]), { ahora: AHORA, aplicar: true });
    expect(r.sinEspecie).toEqual([{ linea: 4, codigo: "ESPECIE_NO_REGISTRADA" }, { linea: 5, codigo: "ESPECIE_NO_REGISTRADA" }, { linea: 6, codigo: "ESPECIE_NO_REGISTRADA" }]);
    expect(b.filas.map((f) => f.instrumentoId)).toEqual(["e1", "e1"]);
  });

  it("si la especie tiene otro símbolo de Yahoo vigente, sus cierres no se escriben (SIMBOLO_DISTINTO) y las demás siguen", async () => {
    const b = preparar({ especies: [{ id: "e1", nemotecnico: "FICTA", conLotes: false, simbolo: "FICTA2.CL" }, { id: "e2", nemotecnico: "FICTB", conLotes: false }] });
    const r = await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: true });
    expect(r.guardado.fallidas).toEqual([{ instrumentoId: "e1", codigo: "SIMBOLO_DISTINTO", barrasGuardadas: 0, barrasFallidas: 0 }]);
    expect(b.filas.map((f) => f.instrumentoId)).toEqual(["e2"]);
  });

  it("respeta lo que ya hay: un cierre existente distinto se cuenta DIFIERE y queda como estaba", async () => {
    const b = preparar({ previas: [filaFalsa("p1", "e1", "2024-03-11", "999")] });
    const r = await importarHistoria(b.db, csv(FILAS), { ahora: AHORA, aplicar: true });
    expect(r.guardado.clasificaciones).toMatchObject({ DIFIERE: 1, NUEVO: 2 });
    expect(b.filas[0]!.precio.toString()).toBe("999");
    expect(b.updateMany).not.toHaveBeenCalled();
  });

  it("el rango del CSV decide los años del calendario: una barra de un año sin calendario es SIN_CALENDARIO y no se guarda", async () => {
    const b = preparar();
    const r = await importarHistoria(b.db, csv(["FICTA,2023-03-13,10,1"]), { ahora: AHORA, aplicar: true });
    expect(r.guardado.omitidas.SIN_CALENDARIO).toBe(1);
    expect(b.filas).toEqual([]);
  });
});

describe("reporteImportacionHistoria", () => {
  const limpio: ResultadoImportacionHistoria = {
    filas: 10, especiesCsv: 2, sinEspecie: [], aplicado: true,
    guardado: { especies: 2, clasificaciones: { IGUAL: 0, DIFIERE: 0, OTRA_FUENTE: 0, RETIRADO: 0, NUEVO: 10 }, omitidas: { HORARIO: 0, NO_HABIL: 0, SIN_NEGOCIACION: 0, SIN_CALENDARIO: 0 }, fallidas: [] },
  };
  const conClases = (c: Partial<ResultadoImportacionHistoria["guardado"]["clasificaciones"]>): ResultadoImportacionHistoria => ({ ...limpio, guardado: { ...limpio.guardado, clasificaciones: { ...limpio.guardado.clasificaciones, ...c } } });

  it("todo NUEVO: salida 0, el modo y las cinco clasificaciones por su nombre", () => {
    const r = reporteImportacionHistoria(limpio);
    expect(r.codigoSalida).toBe(0);
    const t = r.lineas.join("\n");
    expect(t).toMatch(/APLICAR/);
    for (const clase of ["IGUAL", "DIFIERE", "OTRA_FUENTE", "RETIRADO", "NUEVO"]) expect(t).toContain(clase);
    expect(t).not.toMatch(/FICT/);
  });

  it("el ensayo lo dice y sugiere repetir con --aplicar", () => {
    const r = reporteImportacionHistoria({ ...limpio, aplicado: false });
    expect(r.lineas.join("\n")).toMatch(/ENSAYO/);
    expect(r.lineas.join("\n")).toContain("--aplicar");
  });

  it("DIFIERE se informa y sale con 3 (D7: decide el Líder)", () => {
    const r = reporteImportacionHistoria(conClases({ DIFIERE: 2, NUEVO: 8 }));
    expect(r.codigoSalida).toBe(3);
    expect(r.lineas.join("\n")).toContain("DIFIERE");
  });

  it("una especie fuera del CSV, un fallo o barras sin calendario también salen con 3", () => {
    expect(reporteImportacionHistoria({ ...limpio, sinEspecie: [{ linea: 2, codigo: "ESPECIE_NO_REGISTRADA" }] }).codigoSalida).toBe(3);
    expect(reporteImportacionHistoria({ ...limpio, guardado: { ...limpio.guardado, fallidas: [{ instrumentoId: "e1", codigo: "SIMBOLO_DISTINTO", barrasGuardadas: 0, barrasFallidas: 0 }] } }).codigoSalida).toBe(3);
    expect(reporteImportacionHistoria({ ...limpio, guardado: { ...limpio.guardado, omitidas: { ...limpio.guardado.omitidas, SIN_CALENDARIO: 4 } } }).codigoSalida).toBe(3);
  });
});

describe("leerArgumentosArchivo (importar-historia e importar-catalogo)", () => {
  it("--archivo <ruta>: ensayo por omisión; con --aplicar, aplica (en cualquier orden)", () => {
    expect(leerArgumentosArchivo(["--archivo", "h.ficticio.csv"])).toEqual({ archivo: "h.ficticio.csv", aplicar: false });
    expect(leerArgumentosArchivo(["--archivo", "h.ficticio.csv", "--aplicar"])).toEqual({ archivo: "h.ficticio.csv", aplicar: true });
    expect(leerArgumentosArchivo(["--aplicar", "--archivo", "h.ficticio.csv"])).toEqual({ archivo: "h.ficticio.csv", aplicar: true });
  });

  for (const [nombre, argv] of [
    ["sin --archivo", []],
    ["solo --aplicar", ["--aplicar"]],
    ["--archivo sin valor", ["--archivo"]],
    ["el valor es otra opción", ["--archivo", "--aplicar"]],
    ["--archivo repetido", ["--archivo", "a.csv", "--archivo", "b.csv"]],
    ["--aplicar repetido", ["--archivo", "a.csv", "--aplicar", "--aplicar"]],
    ["una opción desconocida (--email)", ["--archivo", "a.csv", "--email", "x@ejemplo.ficticio"]],
    ["un argumento suelto", ["--archivo", "a.csv", "otro.csv"]],
    ["--opcion=valor", ["--archivo=a.csv"]],
  ] as const) {
    it(`${nombre} → ErrorArgumentosCarga, sin repetir lo escrito`, () => {
      try {
        leerArgumentosArchivo(argv);
        throw new Error("no lanzó");
      } catch (e) {
        expect(e).toBeInstanceOf(ErrorArgumentosCarga);
        expect((e as Error).message).not.toMatch(/ejemplo\.ficticio|a\.csv/);
      }
    });
  }
});

describe("scripts/importar-historia.ts como proceso (el CSV se valida antes de abrir la base)", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "inv-historia-ficticia-"));
  const env = entornoMinimo({ DATABASE_URL: "postgresql://nadie:nadie@127.0.0.1:9/inexistente" });

  it("sin argumentos: 2 y el uso", () => {
    const s = correr("importar-historia.ts", [], env);
    expect(s.codigo).toBe(2);
    expect(s.texto).toContain("Uso");
  });

  it("un archivo que no existe: 2 y no toca la base", () => {
    const s = correr("importar-historia.ts", ["--archivo", path.join(dir, "no-existe.ficticio.csv")], env);
    expect(s.codigo).toBe(2);
    expect(s.texto).toMatch(/ARCHIVO_/);
    expect(s.texto).not.toMatch(/ECONNREFUSED|Prisma/);
  });

  it("un CSV inválido: 1, con la línea y el código, sin repetir el contenido, y sin abrir la base", () => {
    const f = path.join(dir, "malo.ficticio.csv");
    writeFileSync(f, "nemotecnico,fecha,cierre,volumen\nFICTA,2024-13-45,1000,\n", { mode: 0o600 });
    const s = correr("importar-historia.ts", ["--archivo", f], env);
    expect(s.codigo).toBe(1);
    expect(s.texto).toContain("CSV_INVALIDO");
    expect(s.texto).toContain("FECHA_INVALIDA");
    expect(s.texto).not.toMatch(/FICTA|2024-13-45|ECONNREFUSED|Prisma/);
  });
});
