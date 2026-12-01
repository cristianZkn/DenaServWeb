"use client";

import Icono from "@/components/Icono";
import EncabezadoPagina from "@/components/EncabezadoPagina";
import Insignia from "@/components/Insignia";
import { useDialogo } from "@/components/ConfirmDialog";
import CatalogoAdmin from "@/components/CatalogoAdmin";
import { useEsAdmin } from "@/lib/rol";
import { useCierreConEsc } from "@/lib/useCierreConEsc";
import SelectorFotos from "@/components/SelectorFotos";
import { ETIQUETAS } from "@/lib/empresa";

import { useCallback, useEffect, useState } from "react";

const JSON_HDR = { "Content-Type": "application/json" };

interface Proyecto {
  id: number;
  titulo: string;
  descripcion: string | null;
  ubicacion_comuna: string | null;
  publicado: boolean;
  etiqueta?: string;
  imagenes: string[];
}
const MAX_IMAGENES = 10;

type Pestana = "obras" | "catalogo";

export default function PortafolioAdminPage() {
  const [pestana, setPestana] = useState<Pestana>("obras");
  const admin = useEsAdmin(); // el Operador solo oculta o publica
  const [proyectos, setProyectos] = useState<Proyecto[]>([]);
  const [nCasas, setNCasas] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");
  const [editando, setEditando] = useState<Proyecto | "nuevo" | null>(null);
  const { preguntar, dialogo } = useDialogo();

  const cargar = useCallback(async () => {
    try {
      const r = await fetch("/api/portafolio/admin");
      if (r.ok) setProyectos(await r.json());
      else setError("No se pudo cargar el portafolio.");
    } catch {
      setError("No hay conexión con el servidor.");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const cambiarPestana = (p: Pestana) => { setAviso(""); setError(""); setPestana(p); };

  const alternarPublicado = async (p: Proyecto) => {
    const r = await fetch(`/api/portafolio/${p.id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify({ publicado: !p.publicado }) });
    if (r.ok) {
      setAviso(p.publicado ? "El proyecto se ocultó de la página pública." : "El proyecto ya se ve en la página pública.");
      cargar();
    } else setError("No se pudo cambiar la visibilidad.");
  };

  const eliminar = async (p: Proyecto) => {
    if (!(await preguntar({ titulo: "¿Seguro que desea eliminar este proyecto?", mensaje: `«${p.titulo}» y sus fotos se eliminarán de forma definitiva.`, peligro: true }))) return;
    const r = await fetch(`/api/portafolio/${p.id}`, { method: "DELETE" });
    if (r.ok) {
      setAviso("Proyecto eliminado.");
      cargar();
    } else setError("No se pudo eliminar el proyecto.");
  };

  const visibles = proyectos.filter((p) => p.publicado).length;
  const pestanas: { clave: Pestana; texto: string; n: number }[] = [
    { clave: "obras", texto: "Obras terminadas", n: proyectos.length },
    { clave: "catalogo", texto: "Catálogo de casas", n: nCasas },
  ];

  const btnBase = "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md px-4 font-semibold cursor-pointer whitespace-nowrap";

  return (
    <div className="space-y-6">
      {dialogo}

      <EncabezadoPagina
        icono="carpeta"
        titulo="Portafolio y catálogo"
        descripcion="Lo que se muestra en la página pública: obras terminadas y casas prediseñadas."
        resumen={[
          { texto: "Obras publicadas", valor: `${visibles} de ${proyectos.length}` },
          { texto: "Casas en el catálogo", valor: nCasas },
          { texto: "Fotos en obras", valor: proyectos.reduce((t, p) => t + p.imagenes.length, 0) },
        ]}
        acciones={
          <a href="/" target="_blank" rel="noopener noreferrer" className={`${btnBase} border border-slate-300 bg-white text-slate-800 hover:bg-slate-100`}>
            Ver página pública<Icono nombre="externo" className="h-4 w-4" /><span className="sr-only"> (se abre en otra pestaña)</span>
          </a>
        }
      />

      {/* Pestañas */}
      <div className="flex gap-1 border-b border-slate-300" role="tablist" aria-label="Secciones del portafolio">
        {pestanas.map((p) => (
          <button key={p.clave} type="button" role="tab" aria-selected={pestana === p.clave} onClick={() => cambiarPestana(p.clave)}
            className={`relative !min-h-11 px-4 text-base font-semibold cursor-pointer after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:bg-ambar after:origin-center after:transition-transform after:duration-300 ${
              pestana === p.clave ? "text-blue-900 after:scale-x-100" : "text-slate-600 hover:text-blue-800 after:scale-x-0"}`}>
            {p.texto} <span className="ml-1 text-sm font-normal tabular-nums text-slate-600">({p.n})</span>
          </button>
        ))}
      </div>

      {aviso && <div role="status" className="border-l-2 border-blue-700 pl-3 font-semibold text-blue-900">{aviso}</div>}
      {error && <div role="alert" className="border-l-2 border-red-600 pl-3 font-semibold text-red-800">{error}</div>}

      {/* La pestaña del catálogo se mantiene montada para conservar su cantidad en la etiqueta */}
      <div hidden={pestana !== "catalogo"}>
        <CatalogoAdmin onCantidad={setNCasas} onAviso={setAviso} onError={setError} />
      </div>

      {pestana === "obras" && (
        <div className="space-y-5 animate-entrar">
          <div className="flex flex-wrap items-center gap-3">
            <p className="mr-auto max-w-2xl text-slate-700">Obras finalizadas que se exhiben en la sección «Obras» de la página pública.</p>
            {admin && proyectos.length > 0 && (
              <button type="button" onClick={() => { setAviso(""); setError(""); setEditando("nuevo"); }} className={`${btnBase} bg-blue-900 text-white hover:bg-blue-800`}>
                <Icono nombre="mas" className="h-4 w-4" />Agregar obra terminada
              </button>
            )}
          </div>

          {cargando ? (
            <div role="status" aria-busy="true" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <span className="sr-only">Cargando portafolio…</span>
              {Array.from({ length: 6 }, (_, i) => (
                <div key={i} aria-hidden className="overflow-hidden rounded-[10px] border border-slate-200 bg-papel">
                  <span className="esqueleto block aspect-[4/3] w-full !rounded-none" style={{ animationDelay: `${i * 0.08}s` }} />
                  <div className="space-y-2 p-4">
                    <span className="esqueleto block h-5 w-3/4" />
                    <span className="esqueleto block h-4 w-1/3" />
                    <span className="esqueleto block h-11 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : proyectos.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-[10px] border border-dashed border-slate-400 px-6 py-12 text-center">
              <Icono nombre="obra" className="h-10 w-10 text-slate-500" />
              <h2 className="text-lg text-slate-900">Aún no hay obras en el portafolio</h2>
              <p className="max-w-md text-slate-700">Muestre a sus clientes lo que ya construyó: agregue la primera obra terminada con sus fotos y aparecerá en la página pública.</p>
              {admin ? (
                <button type="button" onClick={() => { setAviso(""); setError(""); setEditando("nuevo"); }} className={`${btnBase} bg-blue-900 text-white hover:bg-blue-800`}>
                  <Icono nombre="mas" className="h-4 w-4" />Agregar la primera obra
                </button>
              ) : (
                <p className="text-sm text-slate-600">Pida a un administrador que agregue la primera.</p>
              )}
            </div>
          ) : (
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {proyectos.map((p) => (
                <li key={p.id}>
                  <article className="flex h-full flex-col overflow-hidden rounded-[10px] border border-slate-300 bg-papel">
                    <div className="relative aspect-[4/3] overflow-hidden bg-slate-200">
                      {p.imagenes[0] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={p.imagenes[0]} alt={`Foto de ${p.titulo}`} loading="lazy" decoding="async" className={`absolute inset-0 h-full w-full object-cover ${p.publicado ? "" : "grayscale opacity-80"}`} />
                      ) : (
                        <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-600">Sin fotos</div>
                      )}
                      {p.etiqueta && ETIQUETAS[p.etiqueta] && (
                        <span className={`absolute left-2 top-2 rounded-full px-2.5 py-0.5 text-xs font-bold shadow ${ETIQUETAS[p.etiqueta].clase}`}>{ETIQUETAS[p.etiqueta].texto}</span>
                      )}
                      <span className="absolute right-2 top-2 rounded bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">{p.imagenes.length} {p.imagenes.length === 1 ? "foto" : "fotos"}</span>
                    </div>
                    <div className="flex flex-1 flex-col gap-2 p-4">
                      <h2 className="text-lg leading-tight text-slate-900">{p.titulo}</h2>
                      {p.ubicacion_comuna && <p className="flex items-center gap-1 text-sm text-slate-600"><Icono nombre="pin" className="h-4 w-4" />{p.ubicacion_comuna}</p>}
                      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 pt-3">
                        <button type="button" aria-pressed={p.publicado} onClick={() => alternarPublicado(p)}
                          className="inline-flex min-h-11 items-center gap-2 rounded-md pr-2 font-semibold text-slate-800 cursor-pointer">
                          <span aria-hidden className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${p.publicado ? "bg-blue-800" : "bg-slate-400"}`}>
                            <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${p.publicado ? "left-[1.125rem]" : "left-0.5"}`} />
                          </span>
                          Visible en la web
                        </button>
                        <Insignia tono={p.publicado ? "verde" : "gris"}>
                          <Icono nombre={p.publicado ? "check" : "cerrar"} className="h-3.5 w-3.5" />{p.publicado ? "Publicada" : "Oculta"}
                        </Insignia>
                        {admin && (
                          <span className="ml-auto flex gap-1">
                            <button type="button" onClick={() => { setAviso(""); setError(""); setEditando(p); }} aria-label={`Editar ${p.titulo}`}
                              className="inline-flex min-h-11 items-center rounded-md px-3 font-semibold text-blue-800 hover:bg-blue-50 cursor-pointer">Editar</button>
                            <button type="button" onClick={() => eliminar(p)} aria-label={`Eliminar ${p.titulo}`}
                              className="inline-flex min-h-11 items-center rounded-md px-3 font-semibold text-red-700 hover:bg-red-50 cursor-pointer">Eliminar</button>
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editando && (
        <FormularioProyecto
          proyecto={editando === "nuevo" ? null : editando}
          onCerrar={() => setEditando(null)}
          onGuardado={(msg) => { setEditando(null); setAviso(msg); cargar(); }}
        />
      )}
    </div>
  );
}

function FormularioProyecto({ proyecto, onCerrar, onGuardado }: {
  proyecto: Proyecto | null; onCerrar: () => void; onGuardado: (msg: string) => void;
}) {
  useCierreConEsc(onCerrar);
  const [titulo, setTitulo] = useState(proyecto?.titulo ?? "");
  const [descripcion, setDescripcion] = useState(proyecto?.descripcion ?? "");
  const [comuna, setComuna] = useState(proyecto?.ubicacion_comuna ?? "");
  const [publicado, setPublicado] = useState(proyecto?.publicado ?? true);
  const [vineta, setVineta] = useState(proyecto?.etiqueta ?? "");
  const [existentes, setExistentes] = useState<string[]>(proyecto?.imagenes ?? []);
  const [quitar, setQuitar] = useState<number[]>([]);
  const [quitarPortada, setQuitarPortada] = useState(false); // foto externa de obras antiguas (no está en la base de datos)
  const [nuevas, setNuevas] = useState<string[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const quitarExistente = (url: string) => {
    if (url.startsWith("/api/portafolio/imagenes/")) setQuitar((p) => [...p, Number(url.split("/").filter(Boolean).pop())]);
    else setQuitarPortada(true);
    setExistentes((p) => p.filter((u) => u !== url));
  };

  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (titulo.trim().length < 3) return setError("El título debe tener al menos 3 letras.");
    setGuardando(true);
    try {
      const base = { titulo: titulo.trim(), descripcion: descripcion.trim() || null, ubicacion_comuna: comuna.trim() || null, publicado, etiqueta: vineta };
      // Las fotos suben de a pocas por vez: así ninguna solicitud supera el límite de tamaño del servidor.
      const r = proyecto
        ? await fetch(`/api/portafolio/${proyecto.id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify({ ...base, quitar_imagenes: quitar, quitar_portada: quitarPortada }) })
        : await fetch("/api/portafolio", { method: "POST", headers: JSON_HDR, body: JSON.stringify(base) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) return setError(data.message || "No se pudo guardar el proyecto.");
      const id = data.id as number;
      for (let i = 0; i < nuevas.length; i += 2) {
        const rf = await fetch(`/api/portafolio/${id}`, { method: "PATCH", headers: JSON_HDR, body: JSON.stringify({ agregar_imagenes: nuevas.slice(i, i + 2) }) });
        if (!rf.ok) {
          const d = await rf.json().catch(() => ({}));
          return setError(`La obra se guardó, pero una foto falló: ${d.message || "intente subirla de nuevo editando la obra."}`);
        }
      }
      onGuardado(proyecto ? "Cambios guardados." : "Obra agregada al portafolio.");
    } catch {
      setError("No hay conexión con el servidor.");
    } finally {
      setGuardando(false);
    }
  };

  const etiqueta = "block text-sm font-semibold text-slate-800 mb-1";
  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" role="dialog" aria-modal="true" aria-labelledby="pf-titulo">
      <form onSubmit={guardar} className="bg-papel rounded-[10px] shadow-2xl w-full max-w-xl p-4 sm:p-6 space-y-4 max-h-[92dvh] overflow-y-auto">
        <h2 id="pf-titulo" className="text-xl text-slate-900 border-b border-slate-300 pb-2">{proyecto ? "Editar obra" : "Agregar obra terminada"}</h2>
        {error && <div role="alert" className="border-l-2 border-red-600 pl-3 text-red-800 font-semibold">{error}</div>}

        <div>
          <label className={etiqueta} htmlFor="pf-t">Título *</label>
          <input id="pf-t" autoFocus required minLength={3} value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={150} placeholder="Ej: Casa de 54 m² en Limache" />
        </div>
        <div>
          <label className={etiqueta} htmlFor="pf-c">Comuna</label>
          <input id="pf-c" value={comuna} onChange={(e) => setComuna(e.target.value)} maxLength={100} placeholder="Ej: Casablanca" />
        </div>
        <div>
          <label className={etiqueta} htmlFor="pf-v">Viñeta sobre las fotos</label>
          <select id="pf-v" value={vineta} onChange={(e) => setVineta(e.target.value)}>
            <option value="">Sin viñeta</option>
            {Object.entries(ETIQUETAS).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
          </select>
          <p className="text-sm text-slate-600 mt-1">Se muestra en una esquina de la foto en la página pública.</p>
        </div>
        <div>
          <label className={etiqueta} htmlFor="pf-d">Descripción</label>
          <textarea id="pf-d" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} maxLength={2000} rows={4}
            className="w-full px-3 py-2 text-base border border-slate-300 rounded-md" placeholder="Cuente en pocas líneas qué se construyó y con qué materiales." />
        </div>

        <SelectorFotos existentes={existentes} nuevas={nuevas} max={MAX_IMAGENES} onError={setError}
          onAgregar={(u) => setNuevas((p) => [...p, ...u])} onQuitarNueva={(i) => setNuevas((p) => p.filter((_, k) => k !== i))} onQuitarExistente={quitarExistente} />

        <label className="flex min-h-11 items-center gap-3 cursor-pointer">
          <input type="checkbox" className="!w-5 !min-h-0 h-5" checked={publicado} onChange={(e) => setPublicado(e.target.checked)} />
          <span>Mostrar esta obra en la página pública</span>
        </label>

        <div className="flex justify-end gap-2 pt-3 border-t border-slate-300">
          <button type="button" onClick={onCerrar} className="px-5 min-h-11 bg-white border border-slate-300 hover:bg-slate-100 font-semibold rounded-md cursor-pointer">Cancelar</button>
          <button type="submit" disabled={guardando} className="px-6 min-h-11 bg-blue-900 hover:bg-blue-800 text-white font-semibold rounded-md disabled:opacity-60 cursor-pointer">
            {guardando ? "Guardando…" : "Guardar obra"}
          </button>
        </div>
      </form>
    </div>
  );
}
