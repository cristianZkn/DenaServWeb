"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Aviso, { useAviso } from "@/components/Aviso";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import { FilasCargando } from "@/components/Cargando";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ControlesLista";

/** Un permiso del Operador tal como lo entrega GET /api/permisos/operador/. */
interface Permiso {
  clave: string;
  grupo: string;
  texto: string;
  ayuda: string;
  permitido: boolean;
}

const JSON_HDR = { "Content-Type": "application/json" };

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
        descripcion="Elija qué puede hacer el rol Operador. El Administrador siempre puede todo, y la gestión de usuarios, la auditoría y esta página son solo suyas." />

      {cargando ? (
        <FilasCargando filas={6} columnas={2} />
      ) : permisos.length === 0 ? (
        <button type="button" onClick={cargar} className={BTN_PRIMARIO}>Reintentar</button>
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
            {grupos.map((g) => (
              <section key={g} aria-labelledby={`grupo-${g}`} className="superficie">
                <h2 id={`grupo-${g}`} className="border-b border-borde pb-2 text-xl text-slate-900">{g}</h2>
                <ul className="divide-y divide-slate-200">
                  {permisos.filter((p) => p.grupo === g).map((p) => {
                    const valor = borrador[p.clave] ?? p.permitido;
                    const id = `perm-${p.clave}`;
                    return (
                      <li key={p.clave} className="flex items-start gap-3 py-4">
                        <input id={id} type="checkbox" role="switch" aria-describedby={`${id}-ayuda`}
                          checked={valor}
                          onChange={(e) => setBorrador((b) => ({ ...b, [p.clave]: e.target.checked }))}
                          className="!w-5 !min-h-0 mt-1 shrink-0 cursor-pointer" />
                        <div className="min-w-0">
                          <label htmlFor={id} className="cursor-pointer font-semibold text-slate-900">{p.texto}</label>
                          <p id={`${id}-ayuda`} className="text-sm text-slate-600">{p.ayuda}</p>
                          {p.clave in cambios && <p className="mt-1 text-xs font-semibold text-amber-800">Sin guardar</p>}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={guardar} disabled={!hayCambios || guardando} className={BTN_PRIMARIO}>
              {guardando ? "Guardando…" : "Guardar cambios"}
            </button>
            {hayCambios && <button type="button" onClick={() => setBorrador({})} className={BTN_SECUNDARIO}>Descartar</button>}
          </div>
        </>
      )}

      {/* junto al botón de guardar: es donde está la vista al terminar de elegir */}
      <Aviso texto={exito.texto} />
      {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 font-semibold text-red-800">{error}</p>}
    </div>
  );
}
