"use client";

/** Arriendos de equipos de una cotización (compactadora, andamios…): se usa en el cotizador y en la ficha del proyecto. */
import { useEffect, useId, useState } from "react";
import { BTN_PRIMARIO, BTN_SECUNDARIO } from "@/components/ui/ControlesLista";

export interface TipoArriendo { id: number; nombre: string; precio_dia: number; activo: boolean }
/** Una línea mientras se edita (los números como texto, así «10» no queda «010»). */
export interface LineaArriendo { tipo_id: number; cantidad: string; dias: string; precio: string }

const clp = (n: number) => `$${Math.round(n).toLocaleString("es-CL")}`;
const entero = (v: string) => Math.floor(Number(v) || 0);

/** Tipos de arriendo guardados (activos e inactivos: una cotización antigua puede nombrar uno inactivo). */
export function useTiposArriendo() {
  const [tipos, setTipos] = useState<TipoArriendo[]>([]);
  useEffect(() => {
    fetch("/api/arriendos/").then((r) => (r.ok ? r.json() : [])).then(setTipos).catch(() => {});
  }, []);
  return [tipos, setTipos] as const;
}

/** Lo que se envía al servidor: solo las líneas completas, con el valor por día que se ve en pantalla. */
export const arriendosParaEnviar = (lineas: LineaArriendo[]) =>
  lineas.filter((l) => entero(l.cantidad) >= 1 && entero(l.dias) >= 1 && l.precio.trim() !== "" && Number(l.precio) >= 0)
    .map((l) => ({ tipo_id: l.tipo_id, cantidad: entero(l.cantidad), dias: entero(l.dias), precio_dia: Number(l.precio) }));

/** Líneas guardadas de una cotización -> líneas editables. */
export const lineasDesde = (guardadas: { tipo_id: number; cantidad: number; dias: number; precio_dia: number }[] = []): LineaArriendo[] =>
  guardadas.map((a) => ({ tipo_id: a.tipo_id, cantidad: String(a.cantidad), dias: String(a.dias), precio: String(Number(a.precio_dia)) }));

export default function Arriendos({ tipos, setTipos, lineas, onCambiar }: {
  tipos: TipoArriendo[];
  setTipos: (t: TipoArriendo[]) => void;
  lineas: LineaArriendo[];
  onCambiar: (l: LineaArriendo[]) => void;
}) {
  const uid = useId();
  const [elegido, setElegido] = useState("");
  const [nuevo, setNuevo] = useState({ nombre: "", precio: "" });
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState("");

  const tipoDe = (id: number) => tipos.find((t) => t.id === id);
  const disponibles = tipos.filter((t) => t.activo && !lineas.some((l) => l.tipo_id === t.id));
  const cambiar = (i: number, campo: keyof LineaArriendo, valor: string) => onCambiar(lineas.map((l, j) => (j === i ? { ...l, [campo]: valor } : l)));
  const agregar = (t: TipoArriendo) => onCambiar([...lineas, { tipo_id: t.id, cantidad: "1", dias: "1", precio: String(Number(t.precio_dia)) }]);
  const total = arriendosParaEnviar(lineas).reduce((s, a) => s + a.cantidad * a.dias * a.precio_dia, 0);

  const crear = async () => {
    const precio = Number(nuevo.precio);
    if (nuevo.nombre.trim().length < 2) return setError("Escriba el nombre del arriendo.");
    if (nuevo.precio.trim() === "" || !Number.isFinite(precio) || precio < 0) return setError("Escriba el valor por día (0 o más).");
    setCreando(true);
    setError("");
    try {
      const r = await fetch("/api/arriendos/", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nuevo.nombre, precio_dia: precio }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) return setError(d.message || "No se pudo crear el arriendo.");
      setTipos([...tipos, d].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")));
      agregar(d);
      setNuevo({ nombre: "", precio: "" });
    } catch {
      setError("Sin conexión con el servidor. Intente nuevamente.");
    } finally {
      setCreando(false);
    }
  };

  return (
    <div className="space-y-4">
      <p className="text-slate-700">
        Equipos que se arriendan para la obra. Cada arriendo cuesta: cantidad × días × valor por día. El valor por día viene de
        Tarifas y se puede cambiar solo para este proyecto.
      </p>

      {lineas.length > 0 && (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {lineas.map((l, i) => {
            const t = tipoDe(l.tipo_id);
            const sub = entero(l.cantidad) * entero(l.dias) * (Number(l.precio) || 0);
            const id = `${uid}-${l.tipo_id}`;
            return (
              <li key={l.tipo_id} className="space-y-2 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold text-slate-900">{t?.nombre ?? "Arriendo"}</span>
                  <span className="font-semibold tabular-nums">{clp(sub)}</span>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  {([["cantidad", "Cantidad", "1"], ["dias", "Días", "1"], ["precio", "$ por día", "1000"]] as const).map(([campo, etiqueta, paso]) => (
                    <div key={campo} className={campo === "precio" ? "w-32" : "w-20"}>
                      <label htmlFor={`${id}-${campo}`} className="mb-1 block text-sm font-semibold text-slate-800">{etiqueta}</label>
                      <input id={`${id}-${campo}`} type="number" inputMode="numeric" min={campo === "precio" ? 0 : 1} step={paso} value={l[campo]}
                        onFocus={(e) => e.target.select()} onWheel={(e) => (e.target as HTMLInputElement).blur()}
                        onChange={(e) => cambiar(i, campo, e.target.value)} className="tabular-nums" />
                    </div>
                  ))}
                  <button type="button" onClick={() => onCambiar(lineas.filter((_, j) => j !== i))} className={BTN_SECUNDARIO}
                    aria-label={`Quitar ${t?.nombre ?? "arriendo"}`}>Quitar</button>
                </div>
                {t && Number(l.precio) !== Number(t.precio_dia) && (
                  <p className="text-sm text-slate-600">Valor en Tarifas: {clp(t.precio_dia)} por día. Este proyecto usa otro valor.</p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <label htmlFor={`${uid}-tipo`} className="mb-1 block text-sm font-semibold text-slate-800">Agregar arriendo</label>
          <select id={`${uid}-tipo`} value={elegido} onChange={(e) => setElegido(e.target.value)}>
            <option value="">{disponibles.length ? "Elija un equipo…" : "No quedan arriendos por agregar"}</option>
            {disponibles.map((t) => <option key={t.id} value={t.id}>{t.nombre} · {clp(t.precio_dia)} por día</option>)}
          </select>
        </div>
        <button type="button" disabled={!elegido} className={BTN_SECUNDARIO}
          onClick={() => { const t = tipoDe(Number(elegido)); if (t) agregar(t); setElegido(""); }}>Agregar</button>
      </div>

      <details className="border-t border-slate-200 pt-3">
        <summary className="cursor-pointer text-sm font-semibold text-slate-700">¿No está en la lista? Crear un arriendo nuevo</summary>
        <p className="mt-2 text-sm text-slate-600">Queda guardado en Tarifas y disponible para las próximas cotizaciones.</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <div className="min-w-48 flex-1">
            <label htmlFor={`${uid}-nombre`} className="mb-1 block text-sm font-semibold text-slate-800">Nombre</label>
            <input id={`${uid}-nombre`} maxLength={80} placeholder="Ej.: Carretilla de cemento" value={nuevo.nombre}
              onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          </div>
          <div className="w-32">
            <label htmlFor={`${uid}-precio`} className="mb-1 block text-sm font-semibold text-slate-800">$ por día</label>
            <input id={`${uid}-precio`} type="number" inputMode="numeric" min="0" step="1000" value={nuevo.precio}
              onWheel={(e) => (e.target as HTMLInputElement).blur()} onChange={(e) => setNuevo({ ...nuevo, precio: e.target.value })} className="tabular-nums" />
          </div>
          <button type="button" onClick={crear} disabled={creando} className={BTN_PRIMARIO}>{creando ? "Creando…" : "Crear y agregar"}</button>
        </div>
        {error && <p role="alert" className="mt-2 text-sm font-semibold text-red-800">{error}</p>}
      </details>

      <p className="flex justify-between border-t border-slate-200 pt-3 font-semibold">
        <span>Total de arriendos</span>
        <span className="tabular-nums">{clp(total)}</span>
      </p>
    </div>
  );
}
