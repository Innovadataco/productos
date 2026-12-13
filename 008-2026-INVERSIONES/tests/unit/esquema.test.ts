// Candado del esquema (INV-SPEC-5): reglas del modelo de datos que no deben aflojarse.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const esquema = readFileSync(fileURLToPath(new URL("../../prisma/schema.prisma", import.meta.url)), "utf8");
// Sin comentarios, para que una palabra en un comentario no engañe a las reglas.
const codigo = esquema.replace(/\/\/.*$/gm, "");

function campos(modelo: string): Map<string, string> {
  const bloque = new RegExp(`model ${modelo} \\{([\\s\\S]*?)\\n\\}`).exec(codigo);
  if (!bloque?.[1]) throw new Error(`No existe el modelo ${modelo}`);
  const mapa = new Map<string, string>();
  for (const linea of bloque[1].split("\n")) {
    const m = /^\s+(\w+)\s+(\S+)(.*)$/.exec(linea);
    if (m?.[1] && m[2] && !m[1].startsWith("@@")) mapa.set(m[1], `${m[2]}${m[3] ?? ""}`);
  }
  return mapa;
}

describe("candado del esquema", () => {
  it("no usa Float en ningún campo (el dinero va en Decimal)", () => {
    expect(codigo).not.toMatch(/\sFloat\??(\s|$)/m);
  });

  it.each([
    ["MovimientoCaja", "monto"],
    ["Orden", "precioUnitario"],
    ["Orden", "totalInvertido"],
    ["Orden", "comision"],
    ["Orden", "totalEstimado"],
    ["Dividendo", "montoNeto"],
    ["Dividendo", "montoBruto"],
    ["Dividendo", "retencion"],
    ["AjusteCaja", "monto"],
    ["Lote", "costoUnitario"],
    ["Lote", "costoTotal"],
    ["Lote", "comision"],
    ["AsignacionVenta", "costoBase"],
    ["MovimientoFondo", "unidades"],
    ["ValorUnidadFondo", "valorUnidad"],
    ["PrecioCierre", "precio"],
    ["Certificacion", "saldoEfectivo"],
    ["DividendoDecretado", "valorPorAccion"],
    ["ValorSerieOficial", "valor"],
    ["RendimientoFondo", "valor"],
  ])("%s.%s es Decimal con precisión explícita", (modelo, campo) => {
    expect(campos(modelo).get(campo)).toMatch(/^Decimal\??\s+.*@db\.Decimal\(\d+, \d+\)/);
  });

  it.each([
    ["Orden", "cantidadCompletada"],
    ["Lote", "cantidad"],
    ["AsignacionVenta", "cantidad"],
    ["CertificacionPosicion", "cantidad"],
  ])("%s.%s (acciones) es BigInt", (modelo, campo) => {
    expect(campos(modelo).get(campo)).toMatch(/^BigInt\b/);
  });

  it("la moneda admite COP y USD (USD solo en los decretos de dividendo; las demás tablas la rechazan con un CHECK)", () => {
    expect(/enum Moneda \{\s*COP\s+USD\s*\}/.test(codigo)).toBe(true);
  });

  it("los hechos importados apuntan a su fila de origen (trazabilidad)", () => {
    for (const modelo of ["MovimientoCaja", "Orden", "Dividendo", "FilaLoteAv", "DividendoDecretado", "RendimientoFondo"]) {
      expect(campos(modelo).get("filaFuenteId"), modelo).toMatch(/^String\s+@unique/);
    }
  });

  it("no guarda el archivo original de las cargas (decisión del CEO)", () => {
    const carga = campos("CargaArchivo");
    for (const [nombre, tipo] of carga) {
      expect(`${nombre} ${tipo}`, nombre).not.toMatch(/Bytes|contenido|archivoOriginal/i);
    }
  });
});

// D-038 R1: simulacion_guardada (auditoría de cada «Simular» del dueño). Solo inserción; el número y la hora los pone la base.
describe("candado del esquema: simulacion_guardada (D-038)", () => {
  const c = campos("SimulacionGuardada");

  it("se llama simulacion_guardada en la base", () => {
    expect(/model SimulacionGuardada \{[\s\S]*?@@map\("simulacion_guardada"\)[\s\S]*?\n\}/.test(codigo)).toBe(true);
  });

  it("el número es BigInt único con secuencia de la base (SIM-000123)", () => {
    expect(c.get("numero")).toMatch(/^BigInt\s+@unique\s+@default\(autoincrement\(\)\)/);
  });

  it("la hora (creadaEn) la pone la base con clock_timestamp()", () => {
    expect(c.get("creadaEn")).toMatch(/^DateTime\s+@default\(dbgenerated\("clock_timestamp\(\)"\)\)\s+@db\.Timestamptz\(6\)/);
  });

  it.each(["precioLimite", "saldo", "precioUsado"])("%s es Decimal(20, 6) y no Float", (campo) => {
    expect(c.get(campo)).toMatch(/^Decimal\??\s+@db\.Decimal\(20, 6\)/);
  });

  it("la cantidad es BigInt; semilla y trayectorias, Int", () => {
    expect(c.get("cantidad")).toMatch(/^BigInt\b/);
    expect(c.get("semilla")).toMatch(/^Int\b/);
    expect(c.get("trayectorias")).toMatch(/^Int\b/);
  });

  it("las cuatro partes del contenido son Json (en claro, legibles con SELECT)", () => {
    for (const campo of ["entradas", "precio", "versiones", "resultado"]) expect(c.get(campo), campo).toMatch(/^Json\b/);
  });

  it("solo el usuario tiene llave, con RESTRICT; el instrumento va sin llave (no se depura, pero tampoco bloquea borrados)", () => {
    expect(c.get("usuario")).toMatch(/@relation\(fields: \[usuarioId\], references: \[id\], onDelete: Restrict, onUpdate: Restrict\)/);
    expect(c.has("instrumento")).toBe(false);
    expect(c.get("instrumentoId")).toMatch(/^String\b/);
    const bloque = /model SimulacionGuardada \{([\s\S]*?)\n\}/.exec(codigo)![1]!;
    expect(bloque).not.toMatch(/Precio(Cierre|Intradia|Negocio)|CorreccionPrecio/);
    expect((bloque.match(/@relation/g) ?? []).length).toBe(1);
  });

  it("Usuario suma el campo inverso de las simulaciones", () => {
    expect(campos("Usuario").get("simulaciones")).toMatch(/^SimulacionGuardada\[\]/);
  });

  it("indexa por (usuarioId, creadaEn): el guardián exige un índice que empiece por la llave", () => {
    expect(/@@index\(\[usuarioId, creadaEn\]\)/.test(codigo.replace(/model (?!SimulacionGuardada)[\s\S]*?\n\}/g, ""))).toBe(true);
  });
});
