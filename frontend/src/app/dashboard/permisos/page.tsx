"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Aviso, { useAviso } from "@/components/Aviso";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import { FilasCargando } from "@/components/Cargando";
import { BTN_PRIMARIO } from "@/components/ControlesLista";
import Icono, { type NombreIcono } from "@/components/Icono";

/** Un permiso del Operador tal como lo entrega GET /api/permisos/operador/. */
interface Permiso {
  clave: string;
  grupo: string;
  texto: string;
  ayuda: string;
  permitido: boolean;
}

const JSON_HDR = { "Content-Type": "application/json" };
// Ícono de cada grupo; uno nuevo en el backend usa el escudo.
const ICONO_GRUPO: Record<string, NombreIcono> = { Proyectos: "carpeta", Precios: "dolar", "Sitio público": "casa", Reportes: "documento" };

/**
 * Permisos del rol Operador (solo Admin: el menú no la muestra y el servidor responde 403).
 * Los interruptores cambian un borrador local; nada se aplica hasta «Guardar cambios».
 */
export default function PermisosPage() {
  const [permisos, setPermisos] = useState<Permiso[]>([]);
  const [borrador, setBorrador] = useState<Record<string, boolean>>({}); // clave -> valor elegido y aún no guardado
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const exito = useAviso();

  const cargar = useCallback(async () => {
    setCargando(true);
    setError("");
    try {
      const res = await fetch("/api/permisos/operador/");
      if (!res.ok) throw new Error();
      setPermisos(await res.json());
      setBorrador({});
    } catch {
      setError("No se pudieron cargar los permisos.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(cargar);
  }, [cargar]);

  // Solo cuentan como cambios los que difieren de lo guardado (activar y volver a desactivar no es un cambio).
  const cambios = useMemo(
    () => Object.fromEntries(Object.entries(borrador).filter(([clave, v]) => permisos.find((p) => p.clave === clave)?.permitido !== v)),
    [borrador, permisos],
  );
  const hayCambios = Object.keys(cambios).length > 0;
  const grupos = [...new Set(permisos.map((p) => p.grupo))];
  const valorDe = (p: Permiso) => borrador[p.clave] ?? p.permitido;
  const activos = permisos.filter(valorDe).length;
  const nCambios = Object.keys(cambios).length;

  const guardar = async () => {
    setGuardando(true);
    setError("");
    try {
      const res = await fetch("/api/permisos/operador/", { method: "PUT", headers: JSON_HDR, body: JSON.stringify(cambios) });
      const data = await res.json().catch(() => null);
      if (!res.ok) return setError(data?.message || "No se pudieron guardar los permisos.");
      setPermisos(data);
      setBorrador({});
      exito.mostrar("Permisos guardados. Rigen desde la próxima acción del Operador.");
    } catch {
      setError("No hay conexión con el servidor: los permisos no se guardaron.");
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="space-y-6">
      <EncabezadoPagina icono="escudo" titulo="Permisos del Operador"
        descripcion="Qué puede hacer el rol Operador. El Admin siempre tiene acceso completo; Usuarios, Auditoría y Permisos son solo suyos." />

      {cargando ? (
        <FilasCargando filas={6} columnas={2} />
      ) : permisos.length === 0 ? (
        <button type="button" onClick={cargar} className={BTN_PRIMARIO}>Reintentar</button>
      ) : (
        <>
          {/* Resumen: cuántos permisos tiene hoy el Operador (incluye lo elegido sin guardar) */}
          <section aria-label="Resumen de permisos" className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-lg bg-gradient-to-br from-blue-800 to-blue-950 px-5 py-4 text-white shadow-sm">
            <div className="flex items-center gap-3">
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/10 text-ambar"><Icono nombre="escudo" className="h-6 w-6" /></span>
              <div>
                <p className="text-sm text-blue-100">Permisos activos</p>
                <p className="text-2xl font-extrabold leading-7" style={{ fontVariantNumeric: "tabular-nums" }}>{activos} <span className="text-base font-semibold text-blue-200">de {permisos.length}</span></p>
              </div>
            </div>
            <div className="min-w-48 flex-1" aria-hidden>
              <div className="h-2 overflow-hidden rounded-full bg-white/15">
                <div className="h-full rounded-full bg-ambar transition-[width] duration-300" style={{ width: `${(activos / permisos.length) * 100}%` }} />
              </div>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            {grupos.map((g) => {
              const delGrupo = permisos.filter((p) => p.grupo === g);
              return (
                <section key={g} aria-labelledby={`grupo-${g}`} className="superficie !p-0 overflow-hidden">
                  <header className="flex items-center gap-3 border-b border-borde bg-tabla-cabecera px-4 py-3 md:px-5">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-md bg-blue-900 text-white"><Icono nombre={ICONO_GRUPO[g] ?? "escudo"} className="h-5 w-5" /></span>
                    <h2 id={`grupo-${g}`} className="flex-1 text-lg font-bold text-slate-900">{g}</h2>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700 ring-1 ring-borde" style={{ fontVariantNumeric: "tabular-nums" }}>
                      {delGrupo.filter(valorDe).length}/{delGrupo.length} activos
                    </span>
                  </header>
                  <ul className="space-y-2 p-3 md:p-4">
                    {delGrupo.map((p) => {
                      const valor = valorDe(p);
                      const id = `perm-${p.clave}`;
                      const cambiado = p.clave in cambios;
                      return (
                        <li key={p.clave}>
                          {/* Toda la fila es el label: un clic en cualquier parte cambia el interruptor */}
                          <label htmlFor={id}
                            className={`group flex cursor-pointer items-start gap-3 rounded-md border px-3 py-3 transition-colors ${valor ? "border-blue-200 bg-blue-50 hover:border-blue-300" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"} ${cambiado ? "!border-ambar" : ""}`}>
                            <div className="min-w-0 flex-1">
                              <span id={`${id}-texto`} className="font-semibold text-slate-900">{p.texto}</span>
                              <span id={`${id}-ayuda`} className="block text-sm text-slate-600">{p.ayuda}</span>
                              {cambiado && <span className="mt-1.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">Sin guardar</span>}
                            </div>
                            <input id={id} type="checkbox" role="switch" aria-labelledby={`${id}-texto`} aria-describedby={`${id}-ayuda`} checked={valor}
                              onChange={(e) => setBorrador((b) => ({ ...b, [p.clave]: e.target.checked }))} className="peer sr-only" />
                            {/* Interruptor visual; el foco del teclado lo marca con el anillo ámbar */}
                            <span aria-hidden className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-ambar peer-focus-visible:ring-offset-2 ${valor ? "bg-blue-600" : "bg-slate-500 group-hover:bg-slate-600"}`}>
                              <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${valor ? "translate-x-[1.375rem]" : "translate-x-0.5"}`} />
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>

          {/* Barra fija abajo mientras haya cambios: guardar queda a la vista sin bajar hasta el final */}
          {hayCambios && (
            <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-lg bg-blue-950 px-4 py-3 text-white shadow-lg">
              <p className="flex-1 text-sm font-semibold">{nCambios} {nCambios === 1 ? "cambio sin guardar" : "cambios sin guardar"}</p>
              <button type="button" onClick={() => setBorrador({})} className="btn border-white/30 bg-transparent text-white hover:bg-white/10">Descartar</button>
              <button type="button" onClick={guardar} disabled={guardando} className="btn bg-white text-blue-950 hover:bg-blue-50">
                {guardando ? "Guardando…" : "Guardar cambios"}
              </button>
            </div>
          )}
        </>
      )}

      {/* junto al botón de guardar: es donde está la vista al terminar de elegir */}
      <Aviso texto={exito.texto} />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800">{error}</p>}
    </div>
  );
}
