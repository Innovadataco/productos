// Las especies del simulador traen su último cierre guardado (el que ya trae el tablero: sin fuente nueva), ya como texto de la ficha y con la fecha en palabras,
// para prellenar «Precio por acción» cuando no hay precio de trii ni de Yahoo. Datos inventados.
import { Prisma } from "@prisma/client";
import { describe, expect, it } from "vitest";
import { especiesSimulables } from "@/app/operar/serializar-simulacion";

const posicion = (cierre: { precio: string; fecha?: Date } | null) => ({
  instrumentoId: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: 5n,
  cierre: cierre === null ? null : { precio: new Prisma.Decimal(cierre.precio), ...(cierre.fecha === undefined ? {} : { fecha: cierre.fecha }) },
});

describe("especiesSimulables · el último cierre", () => {
  it("con cierre: su precio con el formato de la ficha y su fecha en palabras", () => {
    const [e] = especiesSimulables([posicion({ precio: "2345.5", fecha: new Date("2027-03-12T00:00:00Z") })] as never);
    expect(e).toMatchObject({ id: "id-ficticia-a", nemotecnico: "FICTICIA-A", cantidad: "5", cierre: { precio: "2.345,50", fecha: "12-mar-2027" } });
  });
  it("sin fecha, la fecha es null; sin cierre, no hay cierre", () => {
    expect(especiesSimulables([posicion({ precio: "11.71" })] as never)[0]!.cierre).toEqual({ precio: "11,71", fecha: null });
    expect(especiesSimulables([posicion(null)] as never)[0]!.cierre ?? null).toBeNull();
  });
  it("un cierre que el pedido rechazaría (sobre un millón o en cero) no se ofrece", () => {
    expect(especiesSimulables([posicion({ precio: "1000001" })] as never)[0]!.cierre ?? null).toBeNull();
    expect(especiesSimulables([posicion({ precio: "0" })] as never)[0]!.cierre ?? null).toBeNull();
  });
});
