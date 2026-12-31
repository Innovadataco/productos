/** El almacén del agente en memoria: turnos, renovación, identificación y retiro de su cliente. */
import type { AlmacenAgente, FilaConPermiso } from "@/conexion-x/almacen";
import { pasoDeRenovacion, quedaDudaEnX, trasIntento } from "@/conexion-x/renovacion";
import { esperaDeRetiro, vencida } from "@/conexion-x/transiciones";
import { exigirPermisos, type BaseMemoria } from "./base-memoria";
import type { FilaCompleta } from "./escenario";

const SIN_TURNO = { turnoId: null, turnoVenceEn: null } as const;

function ayudas(b: BaseMemoria, clienteId: string) {
  const filas = () => b.deCliente(clienteId);
  const despues = (ms: number) => new Date(b.ahora().getTime() + ms);
  const libre = (f: FilaCompleta) => f.turnoVenceEn === null || vencida(f.turnoVenceEn, b.ahora());
  const sinEspera = (f: FilaCompleta) => f.proximoEn === null || vencida(f.proximoEn, b.ahora());
  const vigente = () => filas().find((f) => f.estado === "vigente");
  const enTurno = (turnoId: string) => filas().find((f) => f.turnoId === turnoId);
  const paso = (f: FilaCompleta) =>
    pasoDeRenovacion({ envios: f.renovacionEnvios, turnoVenceEn: f.turnoVenceEn, proximoEn: f.proximoEn }, b.ahora());
  const tomar = (f: FilaCompleta, turnoId: string, cambios: Partial<FilaCompleta>) =>
    conPermiso(b.cambiar("agente", f, { ...cambios, turnoId, turnoVenceEn: despues(b.ajustes.turnoMs) }));
  const soltar = (f: FilaCompleta, cambios: Partial<FilaCompleta> = {}) =>
    void b.cambiar("agente", f, { ...cambios, ...SIN_TURNO });
  const cortar = (f: FilaCompleta) =>
    soltar(f, { estado: "por_retirar", motivo: f.motivo ?? "renovacion_incierta", revisarEnX: true });

  function conPermiso(f: FilaCompleta): FilaConPermiso {
    const { permisoSobre, llaveVersion, accesoVenceEn, permisos } = f;
    if (!permisoSobre || !llaveVersion || !accesoVenceEn || !permisos) throw new Error("fila sin permiso");
    const fija = b.cuentas.get(clienteId);
    return Object.freeze({
      id: f.id, estado: f.estado, motivo: f.motivo, permisoSobre, llaveVersion, accesoVenceEn, permisos,
      version: f.tokenVersion, cuenta: f.cuenta, esDuena: fija?.esDuena === true && fija.cuentaXId === f.cuenta?.id,
      enviosRenovacion: f.renovacionEnvios, intentos: f.intentos,
    });
  }
  return { filas, despues, libre, sinEspera, vigente, enTurno, paso, tomar, soltar, cortar, conPermiso };
}
type Ayudas = ReturnType<typeof ayudas>;

type Renovacion = Pick<AlmacenAgente, "vigente" | "tomarRenovacion" | "guardarRenovacion" | "terminarRenovacion">;

function renovacion(b: BaseMemoria, h: Ayudas): Renovacion {
  const enCurso = (turnoId: string) => {
    const f = h.enTurno(turnoId);
    return f && f.renovacionEnvios > 0 ? f : undefined;
  };
  return {
    vigente: async () => {
      const f = h.vigente();
      return f && h.paso(f) !== "cortar" ? h.conPermiso(f) : null;
    },
    tomarRenovacion: async (turnoId, version) => {
      const f = h.vigente();
      if (!f || f.tokenVersion !== version) return null;
      const paso = h.paso(f);
      if (paso === "cortar") h.cortar(f);
      if (paso !== "enviar") return null;
      return h.tomar(f, turnoId, { renovacionEnvios: f.renovacionEnvios + 1, proximoEn: null });
    },
    guardarRenovacion: async (turnoId, p) => {
      exigirPermisos(p);
      const f = enCurso(turnoId);
      if (!f || (f.estado !== "vigente" && f.estado !== "por_retirar")) return { estado: "turno_perdido" };
      const pudoSobrar = f.renovacionEnvios > 1;
      h.soltar(f, {
        permisoSobre: p.sobre, llaveVersion: p.llaveVersion, accesoVenceEn: p.accesoVenceEn, permisos: p.permisos,
        tokenVersion: f.tokenVersion + 1, renovacionEnvios: 0, permisoSobrante: f.permisoSobrante || pudoSobrar,
      });
      return { estado: f.estado, pudoSobrar };
    },
    terminarRenovacion: async (turnoId, d) => {
      const f = enCurso(turnoId);
      if (!f) return;
      const r = trasIntento(f.renovacionEnvios, d);
      if (r.accion === "cortar") return h.cortar(f);
      if (r.accion === "cerrar") {
        const motivo = f.estado === "vigente" ? r.motivo : (f.motivo ?? r.motivo);
        return b.cerrar("agente", f, motivo, f.revisarEnX || f.permisoSobrante || r.revisarEnX);
      }
      // Pedido el retiro, no hay nada que esperar: retirar no depende de renovar.
      const volverEn = d.clase === "sin_gasto" ? d.volverEn : undefined;
      const ms = r.espera === "reintento" ? b.ajustes.esperaReintentoMs : b.ajustes.esperaRenovacionMs;
      const proximoEn = f.estado === "vigente" ? (volverEn ?? h.despues(ms)) : null;
      h.soltar(f, { renovacionEnvios: r.envios, proximoEn });
    },
  };
}

function barrido(b: BaseMemoria, clienteId: string, h: Ayudas): Pick<AlmacenAgente, "apartarVencidas"> {
  const agotada = (f: FilaCompleta) =>
    f.estado === "identificando" && f.intentos >= b.ajustes.intentosIdentificar && h.libre(f);
  const borrarIntentos = () => {
    for (const i of [...b.intentos.values()]) {
      if (i.clienteId === clienteId && vencida(i.venceEn, b.ahora())) b.intentos.delete(i.id);
    }
  };
  return {
    apartarVencidas: async () => {
      borrarIntentos();
      const porPlazo = b.apartar("agente", clienteId);
      const sinIntentos = h.filas().filter(agotada);
      sinIntentos.forEach((f) => h.soltar(f, { estado: "por_retirar", motivo: "no_se_supo_la_cuenta" }));
      const muertas = h.filas().filter((f) => f.estado === "vigente" && h.paso(f) === "cortar");
      muertas.forEach(h.cortar);
      return porPlazo + sinIntentos.length + muertas.length;
    },
  };
}

type Identificacion = Pick<AlmacenAgente, "tomarIdentificacion" | "guardarCuenta" | "terminarIdentificacion">;

function identificacion(b: BaseMemoria, clienteId: string, h: Ayudas): Identificacion {
  const retirar = (f: FilaCompleta, motivo: NonNullable<FilaCompleta["motivo"]>) =>
    h.soltar(f, { estado: "por_retirar", motivo });
  return {
    tomarIdentificacion: async (turnoId) => {
      b.apartar("agente", clienteId);
      const f = h.filas().find((x) => x.estado === "identificando" && h.libre(x) && h.sinEspera(x));
      if (!f || f.intentos >= b.ajustes.intentosIdentificar) return null;
      return h.tomar(f, turnoId, { intentos: f.intentos + 1 });
    },
    guardarCuenta: async (turnoId, cuenta) => {
      if (!/^[0-9]{1,19}$/.test(cuenta.id)) throw new Error("check: cuenta_x_id");
      b.apartar("agente", clienteId);
      const f = h.enTurno(turnoId);
      if (!f || f.estado !== "identificando") {
        if (f?.estado === "por_retirar" && f.renovacionEnvios === 0) h.soltar(f);
        return "turno_perdido";
      }
      const fija = b.cuentas.get(clienteId);
      if (fija && fija.cuentaXId !== cuenta.id) {
        retirar(f, "cuenta_distinta");
        return "cuenta_distinta";
      }
      h.soltar(f, { estado: "por_confirmar", cuenta, proximoEn: null, venceEn: h.despues(b.ajustes.confirmarMs) });
      return "por_confirmar";
    },
    terminarIdentificacion: async (turnoId, fallo) => {
      const f = h.enTurno(turnoId);
      // Con envíos sin resolver el turno es de una renovación, no de esto.
      if (!f || f.renovacionEnvios > 0) return;
      if (f.estado === "por_retirar") return h.soltar(f);
      if (f.estado !== "identificando") return;
      if (fallo !== "reintentar") return retirar(f, fallo);
      if (f.intentos < b.ajustes.intentosIdentificar) {
        return h.soltar(f, { proximoEn: h.despues(b.ajustes.esperaIdentificacionMs) });
      }
      retirar(f, "no_se_supo_la_cuenta");
    },
  };
}

function retiro(b: BaseMemoria, h: Ayudas): Pick<AlmacenAgente, "tomarRetiro" | "terminarRetiro"> {
  return {
    tomarRetiro: async (turnoId) => {
      const f = h.filas().find((x) => x.estado === "por_retirar" && h.libre(x) && h.sinEspera(x));
      if (!f) return null;
      const intentos = f.intentos + 1;
      return h.tomar(f, turnoId, { intentos, proximoEn: h.despues(esperaDeRetiro(intentos, b.ajustes)) });
    },
    terminarRetiro: async (turnoId, hecho) => {
      const f = h.enTurno(turnoId);
      if (!f || f.estado !== "por_retirar" || !f.motivo || !f.retiroPedidoEn) return;
      const duda = quedaDudaEnX({ ...f, envios: f.renovacionEnvios });
      if (hecho) return b.cerrar("agente", f, f.motivo, duda);
      const abandono = b.ahora().getTime() - f.retiroPedidoEn.getTime() >= b.ajustes.abandonoRetiroMs;
      if (abandono) return b.cerrar("agente", f, f.motivo, true);
      h.soltar(f);
    },
  };
}

export function crearAlmacenAgenteMemoria(b: BaseMemoria, clienteId: string): AlmacenAgente {
  const h = ayudas(b, clienteId);
  return { ...renovacion(b, h), ...barrido(b, clienteId, h), ...identificacion(b, clienteId, h), ...retiro(b, h) };
}
