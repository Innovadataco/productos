// registrar (D1): qué hace con cada código de RECHAZO del camino único. Cada uno tiene su respuesta (CONFLICTO_CONCURRENTE y
// CADENA_ROTA, 409; ANULACION_SIN_DECRETO, el campo de la anulación de su cuota); un código nuevo que nadie mapeó NO cae en silencio
// en el campo de la anulación: falla fuerte. D-042: REFERENCIA_FUERA_DEL_EMISOR y EMISOR_SIN_DOMINIO señalan el campo `referencia` (una sola vez, aunque
// el rechazo venga de varias cuotas) y nunca repiten el dominio. Camino único simulado. Datos inventados.
import type { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import type { PedidoDecreto } from "@/datos-oficiales/decretos/formulario";
import type { CodigoDecretos } from "@/datos-oficiales/decretos/guardar";

const guardarDecretos = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/guardar", async (original) => ({ ...(await original<typeof import("@/datos-oficiales/decretos/guardar")>()), guardarDecretos }));

import { recalcularTrasDecreto } from "@/datos-oficiales/decretos/recalcular-tras";
import { registrarDecreto } from "@/datos-oficiales/decretos/registrar";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const db = { instrumento: { findMany: async () => [{ id: "i-a", nemotecnico: "FICTICIAA", simboloTrii: null }] } } as unknown as PrismaClient;
const CUOTA = { cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null };
const PEDIDO: PedidoDecreto = { especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-reg", nota: null, cuotas: [CUOTA, { ...CUOTA, cuota: 2 }] };
const registrar = () => registrarDecreto(db, PEDIDO, { autorId: "u-1", llavero: LLAVERO, ahora: new Date("2027-06-01T12:00:00Z") });
const rechazo = (codigo: string, linea = 3) => guardarDecretos.mockResolvedValue({ estado: "RECHAZADO", hallazgos: [{ linea, columna: null, codigo }] });

beforeEach(() => guardarDecretos.mockReset());

describe("registrarDecreto · el recálculo de la ruta web", () => {
  it("le pasa a guardarDecretos el recalculador REAL (recalcularTrasDecreto): sin él la web guardaría decretos sin recalcular los esperados", async () => {
    rechazo("CLAVE_OCUPADA");
    await registrar();
    expect(guardarDecretos.mock.calls[0]![1].recalcular).toBe(recalcularTrasDecreto);
  });
});

describe("registrarDecreto · los rechazos del camino único", () => {
  it("CONFLICTO_CONCURRENTE, CADENA_ROTA y CLAVE_OCUPADA son un CONFLICTO (409)", async () => {
    for (const codigo of ["CONFLICTO_CONCURRENTE", "CADENA_ROTA", "CLAVE_OCUPADA"]) {
      rechazo(codigo);
      expect(await registrar(), codigo).toEqual({ estado: "CONFLICTO", codigo });
    }
  });

  it("ANULACION_SIN_DECRETO señala la anulación de SU cuota (la de la línea 3 es la cuota 2)", async () => {
    rechazo("ANULACION_SIN_DECRETO", 3);
    expect(await registrar()).toEqual({ estado: "INVALIDO", campos: [{ campo: "cuota2.anulada", codigo: "ANULACION_SIN_DECRETO" }] });
  });

  it("un código de rechazo que nadie mapeó falla fuerte: no se disfraza de anulación", async () => {
    rechazo("CODIGO_NUEVO_SIN_MAPA");
    await expect(registrar()).rejects.toThrow(/CODIGO_NUEVO_SIN_MAPA/);
  });

  // INV-SPEC-17 / D-042
  it("los códigos nuevos son códigos del camino único (CodigoDecretos): el compilador obliga al `switch` de campoDelRechazo a mapearlos", () => {
    const nuevos: readonly CodigoDecretos[] = ["REFERENCIA_FUERA_DEL_EMISOR", "EMISOR_SIN_DOMINIO"];
    expect(nuevos).toHaveLength(2);
  });

  it.each(["REFERENCIA_FUERA_DEL_EMISOR", "EMISOR_SIN_DOMINIO"])("%s es INVALIDO en el campo `referencia` (no un conflicto 409, no la anulación)", async (codigo) => {
    rechazo(codigo, 2);
    expect(await registrar()).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo }] });
  });

  it("si el rechazo viene de las dos cuotas (la referencia es una sola por decreto), el campo sale UNA vez", async () => {
    guardarDecretos.mockResolvedValue({ estado: "RECHAZADO", hallazgos: [{ linea: 2, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }, { linea: 3, columna: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
    expect(await registrar()).toEqual({ estado: "INVALIDO", campos: [{ campo: "referencia", codigo: "REFERENCIA_FUERA_DEL_EMISOR" }] });
  });

  it("lo que sale no repite el dominio ni la referencia del pedido", async () => {
    rechazo("REFERENCIA_FUERA_DEL_EMISOR", 2);
    const r = await registrar();
    expect(r.estado).toBe("INVALIDO");
    expect(JSON.stringify(r)).not.toMatch(/ficticio|https|\.test/);
  });
});
