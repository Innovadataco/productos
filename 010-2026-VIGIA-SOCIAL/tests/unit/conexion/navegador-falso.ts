/** Una ventana y un documento de prueba que cuentan sus oyentes. */
type Oyente = (evento: never) => void;

export function crearOyentes() {
  const todos = new Map<string, Set<Oyente>>();
  return {
    addEventListener: (tipo: string, avisar: Oyente) => void (todos.get(tipo) ?? todos.set(tipo, new Set()).get(tipo)!).add(avisar),
    removeEventListener: (tipo: string, avisar: Oyente) => void todos.get(tipo)?.delete(avisar),
    emitir: (tipo: string, evento: object = {}) => todos.get(tipo)?.forEach((avisar) => (avisar as (evento: object) => void)(evento)),
    cuantos: () => [...todos.values()].reduce((suma, uno) => suma + uno.size, 0),
  };
}
