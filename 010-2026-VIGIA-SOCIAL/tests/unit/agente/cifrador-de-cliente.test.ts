/** Las 24 h de una llave que no abre cuentan solo mientras su versión (la de la columna) está comprobada. */
import { randomBytes } from "node:crypto";
import { describe, expect, test } from "vitest";
import { crearCifradorDeCliente } from "@/agente/cifrador-de-cliente";
import type { LlaveroVigente } from "@/agente/vigilante-de-clave";
import { generarLlaveCliente } from "@/cifrado/llave-cliente";

const HORA = 3_600_000;
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [A, B] = [uuid(1), uuid(2)];
const CLAVE = randomBytes(32);
const con = (tanda = 1): LlaveroVigente => ({
  activa: "v1", claves: new Map([["v1", CLAVE]]), tandas: new Map([["v1", tanda]]),
});
const SIN: LlaveroVigente = { activa: "v1", claves: new Map(), tandas: new Map() };
const llaveDe = (cliente: string) =>
  ({ version: 1, sobre: generarLlaveCliente(cliente, 1, con()).sobre as unknown, kidMaestra: "v1" });
/** Con forma de sobre y de otro cliente: no se autentica. */
const DANADA = { ...llaveDe(B), sobre: llaveDe(B).sobre };
const ILEGIBLE = { version: 1, sobre: { roto: true } as unknown, kidMaestra: "v1" };

function montar() {
  let llavero = con();
  let ahora = 0;
  const cifradorDe = crearCifradorDeCliente({
    llavero: () => llavero, ahora: () => new Date(ahora), avisar: () => {},
  });
  return {
    cifradorDe,
    usar: (otro: LlaveroVigente) => void (llavero = otro),
    correr: (ms: number) => void (ahora += ms),
  };
}

describe("las 24 h", () => {
  test("corren para el cliente con la llave dañada y no para el otro", () => {
    const m = montar();
    expect(m.cifradorDe(A, DANADA)).toBeNull();
    expect(m.cifradorDe(B, llaveDe(B))).not.toBeNull();
    m.correr(24 * HORA);
    expect(m.cifradorDe(A, DANADA)).not.toBeNull();
  });

  test.each([["dañada", DANADA], ["ilegible", ILEGIBLE]])(
    "con la versión sin comprobar no corren, aunque el sobre esté %s", (_, llave) => {
      const m = montar();
      m.usar(SIN);
      m.cifradorDe(A, llave);
      m.correr(48 * HORA);
      expect(m.cifradorDe(A, llave)).toBeNull();
    },
  );

  test("la versión sale de la columna, no del sobre", () => {
    const m = montar();
    const deOtraColumna = { ...ILEGIBLE, kidMaestra: "v2" };
    m.cifradorDe(A, deOtraColumna);
    m.correr(48 * HORA);
    expect(m.cifradorDe(A, deOtraColumna)).toBeNull();
  });

  test("si deja de estar comprobada se borra lo contado", () => {
    const m = montar();
    m.cifradorDe(A, DANADA);
    m.correr(23 * HORA);
    m.usar(SIN);
    expect(m.cifradorDe(A, DANADA)).toBeNull();
    m.usar(con(2));
    m.correr(2 * HORA);
    expect(m.cifradorDe(A, DANADA)).toBeNull();
  });

  test("al faltar la clave se olvida lo contado, no solo al cambiar de tanda", () => {
    const m = montar();
    m.cifradorDe(A, DANADA);
    m.usar(SIN);
    m.cifradorDe(A, DANADA);
    m.usar(con());
    m.correr(48 * HORA);
    expect(m.cifradorDe(A, DANADA)).toBeNull();
  });

  test("también si salió y volvió sin que a ese cliente le tocara ronda", () => {
    const m = montar();
    m.cifradorDe(A, DANADA);
    m.usar(con(2));
    m.correr(48 * HORA);
    expect(m.cifradorDe(A, DANADA)).toBeNull();
    m.correr(24 * HORA);
    expect(m.cifradorDe(A, DANADA)).not.toBeNull();
  });
});
