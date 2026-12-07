"use client";

import Icono from "@/components/ui/Icono";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Archivo } from "next/font/google";
import { PermisosContext, RolContext, type Permiso, type Rol } from "@/lib/rol";
import { useCierreConEsc } from "@/hooks/useCierreConEsc";
import Migas from "@/components/ui/Migas";
import { useDialogo } from "@/components/ui/ConfirmDialog";

// Fuente solo del panel (el sitio público conserva la suya), ancho normal.
const archivo = Archivo({ subsets: ["latin"], weight: ["400", "500", "600", "700"], display: "swap", variable: "--font-archivo" });

const ico = (d: string) => (
  <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);

const NAV = [
  { href: "/dashboard", label: "Inicio", icono: ico("M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9z") },
  { href: "/dashboard/proyectos", label: "Proyectos", icono: ico("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z") },
  { href: "/dashboard/catalogos", label: "Materiales y precios", icono: ico("M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8") },
  { href: "/dashboard/proveedores", label: "Proveedores", icono: ico("M3 21V8l6-4 6 4v13M15 21V12h6v9M7 12h2M7 16h2") },
  { href: "/dashboard/portafolio", label: "Portafolio", icono: ico("M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 16l5-5 4 4 3-3 6 6M9 9.5h.01") },
  { href: "/dashboard/reportes", label: "Reportes", icono: ico("M7 3h8l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 12h6M9 16h6M9 8h3") },
  { href: "/dashboard/tarifas", label: "Tarifas", icono: ico("M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6") },
  { href: "/dashboard/usuarios", label: "Usuarios", soloAdmin: true, icono: ico("M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM21 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8") },
  { href: "/dashboard/permisos", label: "Permisos", soloAdmin: true, icono: ico("M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3zM9 12l2 2 4-4") },
  { href: "/dashboard/auditoria", label: "Auditoría", soloAdmin: true, icono: ico("M7 3h8l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 12h6M9 16h6") },
];

const INFERIOR = [
  { href: "/dashboard", label: "Inicio", icono: ico("M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-9z") },
  { href: "/dashboard/proyectos", label: "Proyectos", icono: ico("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z") },
  { href: "/dashboard/cotizador", label: "Cotizar", icono: ico("M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01") },
  { href: "/dashboard/reportes", label: "Reportes", icono: ico("M7 3h8l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM9 12h6M9 16h6M9 8h3") },
];

// «Proyecto» (detalle) cuenta como parte de «Proyectos».
const coincide = (href: string, pathname: string) =>
  href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href) || (href === "/dashboard/proyectos" && pathname.startsWith("/dashboard/proyecto/"));

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { preguntar, dialogo } = useDialogo();
  const pathname = usePathname();
  const [userEmail, setUserEmail] = useState<string>("");
  const [userNombre, setUserNombre] = useState<string>("");
  const [autorizado, setAutorizado] = useState(false);
  const [rol, setRol] = useState<Rol>("OPERADOR");
  const [permisos, setPermisos] = useState<Partial<Record<Permiso, boolean>>>({});
  const [abierto, setAbierto] = useState(false); // hoja «Más» en pantallas angostas

  useEffect(() => {
    // Guardia de sesión del panel: la sesión es una cookie httpOnly que solo ve el servidor, así que se le pregunta
    // al backend quién es el usuario. Además, si cualquier llamada responde 401 (sesión vencida) se vuelve al login.
    let activo = true;
    fetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((u) => {
        if (!activo) return;
        setUserEmail(u.email || "");
        setUserNombre(u.nombre_completo || u.email || "");
        setRol(u.rol === "ADMIN" ? "ADMIN" : "OPERADOR");
        setPermisos(u.permisos ?? {});
        setAutorizado(true);
      })
      .catch(() => router.replace("/login"));
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const res = await originalFetch(...args);
      const url = String(args[0] instanceof Request ? args[0].url : args[0]);
      if (res.status === 401 && url.includes("/api/") && !url.includes("/auth/")) window.location.href = "/login";
      return res;
    };
    return () => {
      activo = false;
      window.fetch = originalFetch;
    };
  }, [router]);

  // En pantallas anchas el menú se reduce a íconos al entrar al cotizador (necesita todo el ancho); se puede abrir con el botón de la base del menú.
  const [manual, setManual] = useState<boolean | null>(null); // null = automático
  useEffect(() => {
    setAbierto(false);
    setManual(null);
  }, [pathname]);

  const handleLogout = async () => {
    if (!(await preguntar({ titulo: "¿Está seguro de cerrar sesión?", mensaje: "Tendrá que volver a ingresar para usar el sistema.", textoConfirmar: "Cerrar sesión" }))) return;
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    router.push("/"); // al cerrar sesión se vuelve al portafolio público
  };

  const tituloSeccion = NAV.find((n) => coincide(n.href, pathname))?.label;
  useEffect(() => {
    // Next vuelve al título general al navegar: se fija un instante después. Así cada pantalla anuncia su nombre al lector de pantalla.
    const id = window.setTimeout(() => { document.title = `${tituloSeccion ?? "Panel"} | DenaServ`; }, 100);
    return () => window.clearTimeout(id);
  }, [tituloSeccion, pathname]);
  const menu = NAV.filter((n) => !n.soloAdmin || rol === "ADMIN");
  const sinPermiso = rol !== "ADMIN" && NAV.some((n) => n.soloAdmin && pathname.startsWith(n.href));
  const colapsado = manual ?? pathname.startsWith("/dashboard/cotizador");
  const seccion = menu.find((n) => coincide(n.href, pathname));

  // Regla de nivel del menú lateral: una línea ámbar que se desliza bajo la sección activa.
  const navRef = useRef<HTMLElement>(null);
  const enlaces = useRef(new Map<string, HTMLAnchorElement>());
  const [regla, setRegla] = useState<{ y: number; x: number; w: number } | null>(null);
  const hrefActivo = seccion?.href;
  useLayoutEffect(() => {
    const medir = () => {
      const el = hrefActivo ? enlaces.current.get(hrefActivo) : undefined;
      setRegla(el ? { y: el.offsetTop + el.offsetHeight - 2, x: el.offsetLeft, w: el.offsetWidth } : null);
    };
    medir();
    const nav = navRef.current;
    if (!nav) return;
    const ro = new ResizeObserver(medir); // el menú cambia de ancho al minimizarse
    ro.observe(nav);
    return () => ro.disconnect();
  }, [hrefActivo, autorizado, colapsado]);

  // Hoja «Más» (pantallas angostas): foco al primer enlace al abrir, vuelve al botón al cerrar, Esc y fondo la cierran.
  const masRef = useRef<HTMLButtonElement>(null);
  const hojaRef = useRef<HTMLDivElement>(null);
  const cerrarHoja = useCallback(() => { setAbierto(false); masRef.current?.focus(); }, []);
  useCierreConEsc(useCallback(() => { if (abierto) cerrarHoja(); }, [abierto, cerrarHoja]));
  useEffect(() => {
    if (!abierto) return;
    hojaRef.current?.querySelector<HTMLElement>("a, button")?.focus();
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; };
  }, [abierto]);
  const atraparTab = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab") return;
    const f = hojaRef.current?.querySelectorAll<HTMLElement>("a[href], button");
    if (!f?.length) return;
    const [primero, ultimo] = [f[0], f[f.length - 1]];
    if (e.shiftKey && document.activeElement === primero) { e.preventDefault(); ultimo.focus(); }
    else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primero.focus(); }
  };

  if (!autorizado) return null;
  if (sinPermiso) { router.replace("/dashboard"); return null; }

  const titulos = Object.fromEntries(NAV.map((n) => [n.href.split("/").pop() as string, n.label]));
  const enMas = !INFERIOR.some((n) => coincide(n.href, pathname));
  const filaMovil = "flex flex-col items-center justify-center gap-0.5 min-h-14 text-xs font-semibold";
  const marcaMovil = (
    <span aria-hidden className="absolute inset-x-3 top-0 h-0.5 bg-ambar">
      <span className="regla-burbuja absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ambar" />
    </span>
  );

  return (
    <div className={`${archivo.variable} panel-fuente min-h-screen`}>
      {/* Menú lateral (lg+): la sección actual lleva la regla de nivel ámbar, que se desliza al cambiar de sección */}
      <aside className={`hidden lg:flex fixed inset-y-0 left-0 z-50 ${colapsado ? "w-[4.5rem]" : "w-64"} bg-blue-900 text-white flex-col transition-[width] duration-300`}>
        <div className={`h-16 flex items-center px-5 border-b border-white/10 ${colapsado ? "justify-center px-0" : ""}`}>
          <Link href="/dashboard" className="text-xl font-extrabold tracking-tight" aria-label="DenaServ, inicio">
            {colapsado ? <span className="text-amber-400">D</span> : <>DENA<span className="text-amber-400">SERV</span></>}
          </Link>
        </div>

        <nav ref={navRef} aria-label="Secciones del panel" className="barra-verde relative flex-1 overflow-y-auto py-4 px-3 flex flex-col gap-1">
          {menu.map((n) => {
            const activo = seccion?.href === n.href;
            return (
              <Link
                key={n.href}
                href={n.href}
                ref={(el) => { if (el) enlaces.current.set(n.href, el); else enlaces.current.delete(n.href); }}
                aria-current={activo ? "page" : undefined}
                title={colapsado ? n.label : undefined}
                className={`flex items-center gap-3 rounded-md px-3.5 py-2.5 text-base font-medium transition-colors ${colapsado ? "justify-center px-0" : ""} ${activo ? "bg-white/10 text-white" : "text-blue-100/80 hover:bg-white/5 hover:text-white"}`}
              >
                {n.icono}
                <span className={colapsado ? "sr-only" : ""}>{n.label}</span>
              </Link>
            );
          })}
          {regla && (
            <span aria-hidden className="regla-activa pointer-events-none absolute left-0 top-0 h-0.5 bg-ambar" style={{ width: regla.w, transform: `translate(${regla.x}px, ${regla.y}px)` }}>
              <span className="regla-burbuja absolute left-3 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-ambar" />
            </span>
          )}
        </nav>

        <div className={`p-4 border-t border-white/10 space-y-3 ${colapsado ? "px-2" : ""}`}>
          <div className={colapsado ? "hidden" : "space-y-3"}>
            <Link href="/" target="_blank" className="block text-sm font-medium text-blue-100/80 hover:text-white transition-colors">Ver sitio público<Icono nombre="externo" className="inline h-3.5 w-3.5 ml-1 -mt-0.5" /></Link>
            {rol === "ADMIN" && <a href="/api/docs" target="_blank" rel="noreferrer" className="block text-sm font-medium text-blue-100/80 hover:text-white transition-colors">Documentación de la API<Icono nombre="externo" className="inline h-3.5 w-3.5 ml-1 -mt-0.5" /></a>}
            {userNombre && (
              <div className="min-w-0" title={userEmail}>
                <p className="text-sm font-semibold text-white truncate">{userNombre}</p>
                <p className="text-sm text-amber-300">{rol === "ADMIN" ? "Admin" : "Operador"}</p>
              </div>
            )}
          </div>
          <button onClick={handleLogout} title="Cerrar sesión" aria-label="Cerrar sesión"
            className={`btn w-full !border-white/25 text-white hover:bg-white/10 ${colapsado ? "!px-0" : ""}`}>
            <Icono nombre="salir" className="h-4 w-4" /><span className={colapsado ? "hidden" : ""}>Cerrar sesión</span>
          </button>
          <button type="button" onClick={() => setManual(!colapsado)} aria-label={colapsado ? "Expandir menú" : "Minimizar menú"} title={colapsado ? "Expandir menú" : "Minimizar menú"}
            className={`btn w-full text-blue-100/80 hover:bg-white/10 hover:text-white ${colapsado ? "!px-0" : ""}`}>
            <Icono nombre={colapsado ? "chevron-der" : "chevron-izq"} className="h-4 w-4" />{!colapsado && "Minimizar"}
          </button>
        </div>
      </aside>

      {dialogo}

      {/* Contenido: los bloques de cada sección aparecen con un breve escalonado (ver .panel-anim en globals.css) */}
      <main id="contenido" tabIndex={-1} className={`outline-none pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0 ${colapsado ? "lg:pl-[4.5rem]" : "lg:pl-64"} transition-[padding] duration-300`}>
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <Migas pathname={pathname} titulos={titulos} />
          <div key={pathname} className="panel-anim">
            <RolContext.Provider value={rol}>
              <PermisosContext.Provider value={permisos}>{children}</PermisosContext.Provider>
            </RolContext.Provider>
          </div>
        </div>
      </main>

      {/* Barra inferior (<lg): cuatro accesos y «Más» con el menú completo */}
      <nav data-barra-superior aria-label="Accesos rápidos" className="lg:hidden fixed inset-x-0 bottom-0 z-40 border-t border-borde bg-papel pb-[env(safe-area-inset-bottom)]">
        <ul className="grid grid-cols-5">
          {INFERIOR.map((n) => {
            const activo = coincide(n.href, pathname);
            return (
              <li key={n.href} className="relative">
                {activo && marcaMovil}
                <Link href={n.href} aria-current={activo ? "page" : undefined} className={`${filaMovil} ${activo ? "text-blue-900" : "text-slate-600"}`}>{n.icono}{n.label}</Link>
              </li>
            );
          })}
          <li className="relative">
            {enMas && marcaMovil}
            <button ref={masRef} type="button" onClick={() => setAbierto(true)} aria-haspopup="dialog" aria-expanded={abierto} className={`${filaMovil} w-full !min-h-14 ${enMas ? "text-blue-900" : "text-slate-600"}`}>
              <Icono nombre="menu" className="h-5 w-5" />Más
            </button>
          </li>
        </ul>
      </nav>

      {abierto && (
        <div data-barra-superior className="lg:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/50 animate-aparecer" onClick={cerrarHoja} aria-hidden />
          <div ref={hojaRef} role="dialog" aria-modal="true" aria-label="Menú del panel" onKeyDown={atraparTab}
            className="absolute inset-x-0 bottom-0 max-h-[85dvh] overflow-y-auto rounded-t-[10px] bg-papel pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between px-5 pt-4 pb-2">
              <p className="text-lg font-bold">Menú</p>
              <button type="button" onClick={cerrarHoja} aria-label="Cerrar menú" className="btn btn-icono btn-fantasma"><Icono nombre="cerrar" className="h-5 w-5" /></button>
            </div>
            <ul className="px-3">
              {menu.map((n) => (
                <li key={n.href}>
                  <Link href={n.href} aria-current={seccion?.href === n.href ? "page" : undefined}
                    className={`flex min-h-12 items-center gap-3 rounded-md px-3 text-base font-medium ${seccion?.href === n.href ? "bg-slate-100 text-blue-900 font-semibold" : "text-slate-800"}`}>
                    {n.icono}{n.label}
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-2 space-y-1 border-t border-slate-200 px-3 pt-3">
              <Link href="/" target="_blank" className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-slate-700">Ver sitio público<Icono nombre="externo" className="h-3.5 w-3.5" /></Link>
              {rol === "ADMIN" && <a href="/api/docs" target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-slate-700">Documentación de la API<Icono nombre="externo" className="h-3.5 w-3.5" /></a>}
              {userNombre && <p className="px-3 py-1 text-sm text-slate-600 truncate" title={userEmail}>{userNombre} · {rol === "ADMIN" ? "Admin" : "Operador"}</p>}
              <button type="button" onClick={handleLogout} className="btn btn-secundario w-full"><Icono nombre="salir" className="h-4 w-4" />Cerrar sesión</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
