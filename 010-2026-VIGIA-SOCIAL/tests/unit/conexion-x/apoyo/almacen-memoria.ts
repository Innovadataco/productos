/** El escenario en memoria que pide la batería: dos clientes inventados sobre la misma «base». */
import { crearAlmacenAgenteMemoria } from "./almacen-agente-memoria";
import { crearAlmacenWebMemoria } from "./almacen-web-memoria";
import { crearBase } from "./base-memoria";
import { uuid, type EscenarioDeConexion, type FabricaAlmacenDeConexion } from "./escenario";

export function crearEscenarioMemoria(o: Parameters<FabricaAlmacenDeConexion>[0]): EscenarioDeConexion {
  const b = crearBase(o.ahora, o.ajustes);
  const cliente = (n: number) => ({ id: uuid(500 + n), usuarios: [uuid(600 + n), uuid(700 + n)] as const });
  return {
    clientes: [cliente(1), cliente(2)],
    web: (clienteId, usuarioId) => crearAlmacenWebMemoria(b, clienteId, usuarioId),
    agente: (clienteId) => crearAlmacenAgenteMemoria(b, clienteId),
    volcar: async (clienteId) => b.deCliente(clienteId),
    cuentaFija: async (clienteId) => b.cuentas.get(clienteId)?.cuentaXId ?? null,
    fijarCuenta: async (clienteId, cuentaXId) => void b.cuentas.set(clienteId, { cuentaXId, esDuena: false }),
    marcarDuena: async (clienteId) => {
      const cuenta = b.cuentas.get(clienteId);
      if (cuenta) b.cuentas.set(clienteId, { ...cuenta, esDuena: true });
    },
  };
}
