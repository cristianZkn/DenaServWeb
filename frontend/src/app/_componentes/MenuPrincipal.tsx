"use client";

/** Menú fijo de la portada: transparente arriba y sólido al bajar, marca la sección visible y muestra una barra de lectura. */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Icono from "@/components/ui/Icono";

const SECCIONES = [
  { id: "inicio", texto: "Inicio" },
  { id: "nosotros", texto: "Nosotros" },
  { id: "proyectos", texto: "Obras" },
  { id: "servicios", texto: "Servicios" },
  { id: "catalogo", texto: "Catálogo" },
  { id: "proceso", texto: "Cómo trabajamos" },
  { id: "contacto", texto: "Contacto" },
];
const IDS = SECCIONES.map((s) => s.id);

/** Un solo oyente de scroll, agrupado por fotograma: marca la sección actual y el menú sólido, y mueve la barra de lectura
 *  tocando el DOM directamente (así la página no se vuelve a dibujar en cada evento de scroll). */
function useScrollPagina(barra: React.RefObject<HTMLSpanElement | null>) {
  const [activa, setActiva] = useState(IDS[0]);
  const [bajo, setBajo] = useState(false);
  useEffect(() => {
    let pendiente = false;
    const medir = () => {
      pendiente = false;
      const y = window.scrollY;
      const linea = window.innerHeight * 0.35;
      let actual = IDS[0];
      for (const id of IDS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= linea) actual = id;
      }
      setActiva(actual);
      setBajo(y > 24);
      const total = document.documentElement.scrollHeight - window.innerHeight;
      if (barra.current) barra.current.style.transform = `scaleX(${total > 0 ? Math.min(1, y / total) : 0})`;
    };
    const onScroll = () => {
      if (!pendiente) { pendiente = true; requestAnimationFrame(medir); }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [barra]);
  return { activa, bajo };
}

export default function MenuPrincipal() {
  const [menu, setMenu] = useState(false);
  const barraRef = useRef<HTMLSpanElement>(null);
  const { activa, bajo } = useScrollPagina(barraRef);

  const enlace = (s: { id: string; texto: string }) => (
    <a key={s.id} href={`#${s.id}`} onClick={() => setMenu(false)} aria-current={activa === s.id ? "true" : undefined}
      className={`relative whitespace-nowrap px-3 py-2 text-sm font-semibold transition-colors after:absolute after:left-3 after:right-3 after:-bottom-0.5 after:h-0.5 after:rounded-full after:bg-amber-400 after:origin-left after:transition-transform after:duration-300 ${activa === s.id ? "text-white after:scale-x-100" : "text-blue-200 hover:text-white after:scale-x-0 hover:after:scale-x-50"}`}>
      {s.texto}
    </a>
  );

  return (
    <nav className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${bajo || menu ? "bg-blue-950/95 backdrop-blur shadow-lg shadow-black/20" : "bg-transparent"}`}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <a href="#inicio" className="font-black text-xl tracking-tighter text-white">DENASERV<span className="text-amber-400">.</span></a>
        <div className="hidden lg:flex items-center gap-1">{SECCIONES.map(enlace)}</div>
        <div className="flex items-center gap-2">
          <Link href="/login" className="hidden sm:inline-block text-sm font-bold bg-white/10 hover:bg-white/20 border border-white/25 text-white px-4 py-2 rounded-full whitespace-nowrap transition">
            Acceso de la empresa
          </Link>
          <button type="button" onClick={() => setMenu((m) => !m)} aria-label="Abrir menú" aria-expanded={menu}
            className="lg:hidden !min-h-0 h-10 w-10 rounded-lg border border-white/25 text-white cursor-pointer">{menu ? <Icono nombre="cerrar" className="h-5 w-5 mx-auto" /> : <Icono nombre="menu" className="h-5 w-5 mx-auto" />}</button>
        </div>
      </div>
      {menu && (
        <div className="lg:hidden px-4 pb-4 flex flex-col animate-entrar">
          {SECCIONES.map(enlace)}
          <Link href="/login" className="mt-2 text-center text-sm font-bold bg-white/10 border border-white/25 text-white px-4 py-2.5 rounded-lg">Acceso de la empresa</Link>
        </div>
      )}
      <span ref={barraRef} aria-hidden className="absolute bottom-0 left-0 h-0.5 w-full origin-left scale-x-0 bg-gradient-to-r from-amber-400 to-blue-300" />
    </nav>
  );
}
