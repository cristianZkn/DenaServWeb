"use client";

/** Portafolio público: obras entregadas, filtro por tipo, «ver más» y visor de fotos. */
import { useEffect, useMemo, useState } from "react";
import { TarjetaObra, VisorObra, type Obra } from "@/components/publico/GaleriaObra";
import Reveal from "@/components/publico/Reveal";
import { ETIQUETAS } from "@/lib/empresa";
import Encabezado from "./Encabezado";

export default function Obras() {
  const [proyectos, setProyectos] = useState<Obra[]>([]);
  const [loading, setLoading] = useState(true);
  const [visor, setVisor] = useState<Obra | null>(null);
  const [filtro, setFiltro] = useState("TODAS");
  const [verTodas, setVerTodas] = useState(false);

  useEffect(() => {
    fetch("/api/portafolio/")
      .then((res) => res.json())
      .then((data) => setProyectos(Array.isArray(data) ? data : []))
      .catch((err) => console.error("Error al cargar portafolio:", err))
      .finally(() => setLoading(false));
  }, []);

  const etiquetasPresentes = useMemo(() => Object.keys(ETIQUETAS).filter((e) => proyectos.some((p) => p.etiqueta === e)), [proyectos]);
  const filtradas = proyectos.filter((p) => filtro === "TODAS" || p.etiqueta === filtro);
  const mostradas = verTodas ? filtradas : filtradas.slice(0, 6);

  return (
    <>
      {visor && <VisorObra obra={visor} onCerrar={() => setVisor(null)} />}
      <section id="proyectos" className="scroll-mt-16 bg-blue-950 relative overflow-hidden">
        <div aria-hidden className="absolute inset-0 bg-[radial-gradient(48rem_24rem_at_15%_0%,rgba(70,149,141,0.35),transparent_70%),radial-gradient(36rem_22rem_at_90%_100%,rgba(217,154,43,0.18),transparent_70%)]" />
        <div className="relative max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <Encabezado claro sobre="Portafolio" titulo="Nuestras obras" texto="Obras reales, entregadas a familias de la zona. Toque una para ver todas sus fotos y detalles." />

          {etiquetasPresentes.length > 0 && (
            <div className="mt-8 flex flex-wrap justify-center gap-2" role="group" aria-label="Filtrar obras">
              {["TODAS", ...etiquetasPresentes].map((e) => (
                <button key={e} type="button" onClick={() => { setFiltro(e); setVerTodas(false); }} aria-pressed={filtro === e}
                  className={`!min-h-0 px-4 py-1.5 rounded-full text-sm font-bold border transition cursor-pointer ${filtro === e ? "bg-amber-400 border-amber-400 text-blue-950" : "border-white/25 text-blue-100 hover:bg-white/10"}`}>
                  {e === "TODAS" ? "Todas" : ETIQUETAS[e].texto}
                </button>
              ))}
            </div>
          )}

          <div className="mt-10">
            {loading ? (
              <div className="text-center text-xl font-bold text-blue-200 py-20">Cargando obras...</div>
            ) : proyectos.length === 0 ? (
              <div className="text-center text-xl text-blue-200 py-20">Pronto publicaremos aquí nuestras obras terminadas.</div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
                  {mostradas.map((p, i) => <Reveal key={p.id} delay={(i % 3) * 120} className="h-full"><TarjetaObra obra={p} onAbrir={() => setVisor(p)} /></Reveal>)}
                </div>
                {filtradas.length > 6 && (
                  <div className="mt-10 text-center">
                    <button type="button" onClick={() => setVerTodas((v) => !v)}
                      className="rounded-full border border-white/30 hover:bg-white/10 text-white font-bold px-7 py-3 transition cursor-pointer">
                      {verTodas ? "Ver menos obras" : `Ver las ${filtradas.length} obras`}
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
