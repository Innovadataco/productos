// registrar (D1): qué hace con cada código de RECHAZO del camino único. Cada uno tiene su respuesta (CONFLICTO_CONCURRENTE y
// CADENA_ROTA, 409; ANULACION_SIN_DECRETO, el campo de la anulación de su cuota); un código nuevo que nadie mapeó NO cae en silencio
// en el campo de la anulación: falla fuerte. Camino único simulado. Datos inventados.
import type { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Llavero } from "@/cifrado/llavero";
import type { PedidoDecreto } from "@/datos-oficiales/decretos/formulario";

const guardarDecretos = vi.hoisted(() => vi.fn());
vi.mock("@/datos-oficiales/decretos/guardar", async (original) => ({ ...(await original<typeof import("@/datos-oficiales/decretos/guardar")>()), guardarDecretos }));

import { registrarDecreto } from "@/datos-oficiales/decretos/registrar";

const LLAVERO: Llavero = { activa: "v1", claves: new Map([["v1", randomBytes(32)]]) };
const db = { instrumento: { findMany: async () => [{ id: "i-a", nemotecnico: "FICTICIAA", simboloTrii: null }] } } as unknown as PrismaClient;
const CUOTA = { cuota: 1, valorPorAccion: "44", fechaEx: "2027-03-15", fechaPago: "2027-03-29", versionBase: 0, anulada: false, nota: null };
const PEDIDO: PedidoDecreto = { especie: "FICTICIAA", tipo: "ORDINARIO", fechaAnuncio: "2027-01-12", moneda: "COP", referencia: "sfc:ficticio-reg", nota: null, cuotas: [CUOTA, { ...CUOTA, cuota: 2 }] };
const registrar = () => registrarDecreto(db, PEDIDO, { autorId: "u-1", llavero: LLAVERO, ahora: new Date("2027-06-01T12:00:00Z") });
const rechazo = (codigo: string, linea = 3) => guardarDecretos.mockResolvedValue({ estado: "RECHAZADO", hallazgos: [{ linea, columna: null, codigo }] });

beforeEach(() => guardarDecretos.mockReset());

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
});
