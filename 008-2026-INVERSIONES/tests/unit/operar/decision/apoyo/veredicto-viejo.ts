/**
 * V1 · los tokens SUELTOS, en mayúsculas, del veredicto viejo (`textos-veredicto.ts`: SÍ, NO, ESPERAR, SIN VEREDICTO y la plantilla «ESPERAR hasta…»). En JS `\b` no sirve con «Í» (no es `\w`):
 * se usan bordes Unicode y se distingue mayúsculas (sin la bandera `i`). Sin excepciones: si un texto legítimo trajera uno, se reporta y no se afloja la regex.
 */
export const TOKEN_VEREDICTO_VIEJO = /(?<![\p{L}\p{N}])(SÍ|SI|NO|ESPERAR|SIN VEREDICTO)(?![\p{L}\p{N}])/u;

/**
 * El texto de TODO el elemento (plegados cerrados incluidos), con un espacio en cada límite de elemento. `textContent` pega los nodos («…detalleSÍESPERAR…») y el borde Unicode ya no ve
 * un «SÍ» pintado aparte en su propio <p>: con el espacio, un token suelto de verdad queda suelto.
 */
export function textoConBordes(el: Node): string {
  return [...el.childNodes].map((n) => (n.nodeType === 1 ? ` ${textoConBordes(n)} ` : (n.textContent ?? ""))).join("");
}

/** Los tokens del veredicto viejo que trae el texto (vacío si no trae ninguno). */
export function tokensDelVeredictoViejo(texto: string): string[] {
  const g = new RegExp(TOKEN_VEREDICTO_VIEJO.source, "gu");
  return [...texto.matchAll(g)].map((x) => x[1]!);
}

/** El control positivo de la regex (cada prueba lo corre: si la regex dejara de atrapar, la ausencia no probaría nada). */
export function controlPositivoDelToken(expect: (v: unknown) => { toBe(x: unknown): void; toEqual(x: unknown): void }): void {
  for (const t of ["Veredicto: SÍ", "Veredicto: NO", "ESPERAR hasta que el precio llegue a $ 1", "SIN VEREDICTO", "dice SI y sigue", "(NO)"]) expect(TOKEN_VEREDICTO_VIEJO.test(t)).toBe(true);
  for (const t of ["SIM-000001", "NOTA", "sin dato", "Sí, no", "SINO", "NORTE", "ESPERARÁ", "FICTICIA-A", "TRII"]) expect(TOKEN_VEREDICTO_VIEJO.test(t)).toBe(false);
  expect(tokensDelVeredictoViejo("a SÍ b NO c ESPERAR d")).toEqual(["SÍ", "NO", "ESPERAR"]);
  // un token pintado aparte en su propio elemento, pegado a otro texto, se ve con los bordes de elemento (con `textContent` no)
  const caja = document.createElement("div");
  caja.innerHTML = "<details><summary>Ver detalle</summary><p>SÍ</p><p>ESPERAR hasta que el precio llegue a $ 1</p></details><p>SIM-000001</p>";
  expect(tokensDelVeredictoViejo(caja.textContent ?? "")).toEqual([]);
  expect(tokensDelVeredictoViejo(textoConBordes(caja))).toEqual(["SÍ", "ESPERAR"]);
}
