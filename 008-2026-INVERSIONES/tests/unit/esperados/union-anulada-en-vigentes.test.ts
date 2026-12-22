// INV-SPEC-18 · F4 · un decreto con `anulada: true` DENTRO de `vigentes` (la lista de los no anulados) no es un decreto vigente: no se une y no se pinta. Si además
// no está en `anulados`, el código es DECRETO_NO_VIGENTE (no se sabe que es un anulado vigente: solo que no es un vigente); si sí está en `anulados`, DECRETO_ANULADO.
// Lo ejercen los mutantes de union-mutada.test.ts («el decreto anulado cuenta como vigente»). Solo datos ficticios.
import { describe, expect, it } from "vitest";
import { cargarUnion, decretoBase, decretos, esperadoDe, HOY } from "./apoyo-union";

const unir = async (vigentes: Parameters<typeof decretos>[0], anulados: Parameters<typeof decretos>[1]) => {
  const d = decretoBase();
  return (await cargarUnion()).unirConDecreto([esperadoDe(d)], decretos(vigentes, anulados), HOY);
};

describe("un decreto anulado dentro de vigentes no se une", () => {
  it("anulada=true solo en vigentes: no se pinta y se descarta como DECRETO_NO_VIGENTE", async () => {
    const r = await unir([decretoBase({ anulada: true })], []);
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["DECRETO_NO_VIGENTE"]);
    expect(r.porRevisar).toBe(0);
  });

  it("el mismo decreto anulado en vigentes Y en anulados: se descarta como DECRETO_ANULADO y no se pinta", async () => {
    const anulado = decretoBase({ anulada: true });
    const r = await unir([anulado], [anulado]);
    expect(r.unidos).toEqual([]);
    expect(r.descartados).toEqual(["DECRETO_ANULADO"]);
  });

  it("con el decreto sin anular (control) el mismo esperado sí se une", async () => {
    const r = await unir([decretoBase()], []);
    expect(r.unidos).toHaveLength(1);
    expect(r.descartados).toEqual([]);
  });

  it("entre varios decretos, solo el anulado deja de unirse: los demás siguen unidos", async () => {
    const bueno = decretoBase({ id: "fict-decreto-2", cuota: 2 });
    const malo = decretoBase({ anulada: true });
    const m = await cargarUnion();
    const r = m.unirConDecreto([esperadoDe(malo), esperadoDe(bueno)], decretos([malo, bueno]), HOY);
    expect(r.unidos.map((u) => u.decreto.id)).toEqual(["fict-decreto-2"]);
    expect(r.descartados).toEqual(["DECRETO_NO_VIGENTE"]);
  });
});
