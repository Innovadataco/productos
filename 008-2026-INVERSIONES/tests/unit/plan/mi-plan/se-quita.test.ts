// «Mi plan» · «Se quita:» · la lista de las condicionales y prohibiciones que un guardado elimina la calcula UNA función pura
// (`reglasQueSeQuitan`) que usan la pantalla y el servidor. Prueba de integración con la base falsa: lo que dice la lista es
// exactamente lo que el servidor deja de escribir. Datos inventados (FICT*), 2027.
import { describe, expect, it } from "vitest";
import { esCondicionalDeNivel, esProhibicionLibre, huella } from "@/plan/mi-plan/conflictos";
import { reglasQueSeQuitan, deSerie, aSerie } from "@/plan/mi-plan/se-quita";
import type { DatosRegla } from "@/plan/validar";
import { HOY, dia, fila, guardar, porEspecie, regla } from "./base-falsa";

const noVender = regla({ accion: "NO_VENDER", detalle: "Mi plan: no vender." });
const noVenderPropio = regla({ accion: "NO_VENDER", detalle: "No vendo hasta el dividendo (ficticia)", plazoHasta: dia("2027-09-30") });
const ventaSobre = regla({ accion: "VENDER", condicion: "CIERRE_SOBRE", nivel: "1200", cantidad: 50n, detalle: "Si cierra sobre el nivel, vender 50 (ficticia)" });
const compraBajo = regla({ accion: "COMPRAR", condicion: "CIERRE_BAJO", nivel: "480", cantidad: 10n, detalle: "Comprar 10 si cierra bajo (ficticia)" });
const nota = regla({ accion: "NO_ACTUAR", condicion: "LIBRE", detalle: "revisar en junio" });
const otraEspecie = regla({ accion: "NO_COMPRAR", detalle: "Mi plan: no comprar." }, "FICT-B");
const soloSiSobre = (nivel: string) => fila({ vender: "SOLO_SI", soloSi: { tipo: "PRECIO", sentido: "SOBRE", nivel, cantidad: "50" } });

const CASOS: ReadonlyArray<readonly [string, DatosRegla[], ReturnType<typeof fila>, string[]]> = [
  ["«Vender: No» quita la condicional de venta que existía", [ventaSobre], fila({ vender: "NO" }), [ventaSobre.detalle]],
  ["«Comprar: No» quita la condicional de compra", [compraBajo], fila({ comprar: "NO" }), [compraBajo.detalle]],
  ["un «solo si» de otro nivel quita la condicional vieja (C9)", [ventaSobre], soloSiSobre("1500"), [ventaSobre.detalle]],
  ["el mismo «solo si» no quita nada", [ventaSobre], soloSiSobre("1200"), []],
  ["pasar a «Vender: Sí» levanta la prohibición: la quita", [noVenderPropio, otraEspecie], fila(), [noVenderPropio.detalle]],
  ["la prohibición que la fila escribe igual (aunque cambie su texto) no se quita", [noVenderPropio, otraEspecie], fila({ vender: "NO", hasta: "2027-09-30" }), []],
  ["una nota o un texto «solo si» que cambia no cuenta: no es condicional ni prohibición", [nota, otraEspecie], fila(), []],
  ["una condicional de compra con Vender «No» queda: no es del lado que la fila prohíbe", [compraBajo, noVender], fila({ vender: "NO" }), []],
];

describe("reglasQueSeQuitan", () => {
  it.each(CASOS)("%s", (_t, reglas, f, esperado) => {
    expect(reglasQueSeQuitan("FICT-A", reglas, HOY, f).map((r) => r.detalle)).toEqual(esperado);
  });

  it("una especie de solo lectura no quita nada (Guardar todo la deja intacta)", () => {
    expect(reglasQueSeQuitan("FICT-A", [noVender, regla({ accion: "NO_COMPRAR", detalle: "otra" }), ventaSobre], HOY, fila({ vender: "NO" }))).toEqual([]);
  });

  it("una fila «por definir» no quita nada (no se puede guardar)", () => {
    expect(reglasQueSeQuitan("FICT-A", [ventaSobre], HOY, fila({ comprar: null }))).toEqual([]);
  });

  it("la regla viaja a la pantalla y vuelve igual (nivel, cantidad, plazo)", () => {
    const rs = [ventaSobre, noVenderPropio, compraBajo];
    expect(rs.map((r) => deSerie(JSON.parse(JSON.stringify(aSerie(r)))))).toEqual(rs);
  });

  it.each(CASOS)("%s · lo que dice la pantalla = lo que el servidor deja de escribir", async (_t, reglas, f) => {
    const dicho = reglasQueSeQuitan("FICT-A", reglas, HOY, f).map(huella).sort();
    const g = await guardar([...reglas, ...(reglas.some((r) => r.instrumentoId === "FICT-B") ? [] : [otraEspecie])], porEspecie(f));
    if (!g.ok) throw new Error(`rechazó: ${g.codigo}`);
    const huellasGuardadas = new Set(g.reglas.map(huella));
    const borrado = reglas.filter((r) => r.instrumentoId === "FICT-A" && !huellasGuardadas.has(huella(r)) && (esProhibicionLibre(r) || esCondicionalDeNivel(r)));
    expect(borrado.map(huella).sort()).toEqual(dicho);
  });
});
