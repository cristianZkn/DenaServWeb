"use client";

import Icono from "@/components/ui/Icono";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import Aviso, { useAviso } from "@/components/ui/Aviso";
import { useDialogo } from "@/components/ui/ConfirmDialog";
import EncabezadoPagina from "@/components/ui/EncabezadoPagina";
import ErrorCampo, { useErrores } from "@/components/ui/ErrorCampo";
import Insignia from "@/components/ui/Insignia";
import Paginador from "@/components/ui/Paginador";
import TablaResponsiva from "@/components/ui/TablaResponsiva";
import { FilasCargando } from "@/components/ui/Cargando";
import { BTN_PELIGRO, BTN_PRIMARIO, BTN_SECUNDARIO, CampoBusqueda, ErrorLista, FiltroSegmentado, ZonaLista } from "@/components/ui/ControlesLista";
import { usePaginacionUrl } from "@/hooks/usePaginacionUrl";
import { useParamsUrl } from "@/hooks/useParamsUrl";
import { usePermiso } from "@/lib/rol";
import { errorCorreo, errorRut, errorTelefono, formatearRut, formatearTelefono } from "@/lib/validar";

interface Proveedor {
  id: number;
  rut_empresa: string;
  razon_social: string;
  contacto_nombre: string | null;
  telefono: string | null;
  email: string | null;
  activo: boolean;
}

const VACIO = { id: 0, rut_empresa: "", razon_social: "", contacto_nombre: "", telefono: "", email: "", activo: true };
type Filtro = "TODOS" | "ACTIVOS" | "INACTIVOS";

export default function ProveedoresPage() {
  return <Suspense fallback={<FilasCargando />}><Proveedores /></Suspense>;
}

function Proveedores() {
  const puedeEditar = usePermiso("editar_proveedores"); // sin el permiso el Operador solo consulta
  const { params, escribir } = useParamsUrl();
  const { pagina, porPagina, setPagina, setPorPagina } = usePaginacionUrl([10, 20, 50], 20);
  const busqueda = params.get("q") ?? "";
  const e = params.get("estado");
  const filtro: Filtro = e === "ACTIVOS" || e === "INACTIVOS" ? e : "TODOS";
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [listo, setListo] = useState(false);
  const [errorCarga, setErrorCarga] = useState("");
  const [formData, setFormData] = useState(VACIO);
  const [isEditing, setIsEditing] = useState(false);
  // El formulario se abre solo al agregar o editar: así la lista usa todo el ancho.
  const [formAbierto, setFormAbierto] = useState(false);
  const { preguntar, dialogo } = useDialogo();
  const avisar = (mensaje: string) => void preguntar({ titulo: "No se pudo completar la acción", mensaje, soloAviso: true });
  const exito = useAviso();
  const { errores, limpiar, fallar, props } = useErrores();

  const fetchProveedores = useCallback(async () => {
    setLoading(true);
    setErrorCarga("");
    try {
      const res = await fetch("/api/proveedores");
      if (res.ok) { setProveedores(await res.json()); setListo(true); }
      else setErrorCarga("No se pudo cargar la lista de proveedores.");
    } catch {
      setErrorCarga("No hay conexión con el servidor: no se pudo cargar la lista de proveedores.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(fetchProveedores);
  }, [fetchProveedores]);

  const set = (campo: keyof typeof VACIO, id: string, valor: string | boolean) => {
    setFormData((f) => ({ ...f, [campo]: valor }));
    limpiar(id);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const razon = formData.razon_social.trim();
    const nuevos: Record<string, string> = {};
    if (!formData.rut_empresa.trim()) nuevos["pv-rut"] = "Escriba el RUT de la empresa.";
    else if (errorRut(formData.rut_empresa, "RUT")) nuevos["pv-rut"] = errorRut(formData.rut_empresa, "RUT");
    if (razon.length < 2 || razon.length > 150) nuevos["pv-razon"] = "La razón social debe tener entre 2 y 150 caracteres.";
    if (formData.telefono.trim() && errorTelefono(formData.telefono)) nuevos["pv-tel"] = errorTelefono(formData.telefono);
    if (formData.email.trim() && errorCorreo(formData.email)) nuevos["pv-email"] = errorCorreo(formData.email);
    if (fallar(nuevos)) return;

    const payload = {
      rut_empresa: formData.rut_empresa,
      razon_social: razon,
      contacto_nombre: formData.contacto_nombre.trim() || null,
      telefono: formData.telefono || null,
      email: formData.email.trim() || null,
      activo: formData.activo,
    };

    try {
      const res = await fetch(isEditing ? `/api/proveedores/${formData.id}` : "/api/proveedores", {
        method: isEditing ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        exito.mostrar(isEditing ? "Proveedor actualizado correctamente." : "Proveedor registrado correctamente.");
        resetForm();
        fetchProveedores();
      } else {
        const err = await res.json().catch(() => ({}));
        const msg: string = err.message || "Error al procesar la solicitud.";
        if (/RUT/i.test(msg)) fallar({ "pv-rut": msg });  // p. ej. «Ya existe un proveedor con ese RUT.»
        else avisar(msg);
      }
    } catch {
      avisar("Error de conexión");
    }
  };

  // Al abrir el formulario (o pasar a editar otro proveedor) se lleva el foco al primer campo, ya montado.
  useEffect(() => {
    if (!formAbierto) return;
    const c = document.getElementById("pv-rut");
    c?.scrollIntoView({ behavior: "smooth", block: "center" });
    c?.focus({ preventScroll: true });
  }, [formAbierto, formData.id]);

  const handleEdit = (p: Proveedor) => {
    setFormData({ id: p.id, rut_empresa: p.rut_empresa, razon_social: p.razon_social, contacto_nombre: p.contacto_nombre || "",
      telefono: p.telefono || "", email: p.email || "", activo: p.activo });
    fallar({});
    setIsEditing(true);
    setFormAbierto(true);
  };

  const handleDelete = async (p: Proveedor) => {
    if (!(await preguntar({ titulo: `¿Seguro que desea eliminar a ${p.razon_social}?`, mensaje: "Esta acción no se puede deshacer.", peligro: true }))) return;
    try {
      const res = await fetch(`/api/proveedores/${p.id}`, { method: "DELETE" });
      if (res.ok) {
        exito.mostrar("Proveedor eliminado correctamente.");
        fetchProveedores();
      } else {
        avisar((await res.json().catch(() => ({}))).message || "No se pudo eliminar.");
      }
    } catch {
      avisar("Error al comunicarse con el backend.");
    }
  };

  const resetForm = () => {
    setFormData(VACIO);
    setIsEditing(false);
    setFormAbierto(false);
    fallar({});
  };

  const visibles = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return proveedores
      .filter((p) => filtro === "TODOS" || (filtro === "ACTIVOS" ? p.activo : !p.activo))
      .filter((p) => !q || `${p.razon_social} ${p.rut_empresa} ${p.contacto_nombre ?? ""} ${p.email ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => a.razon_social.localeCompare(b.razon_social, "es"));
  }, [proveedores, busqueda, filtro]);
  const pag = Math.min(pagina, Math.max(1, Math.ceil(visibles.length / porPagina)));
  const filas = visibles.slice((pag - 1) * porPagina, pag * porPagina);
  const nActivos = proveedores.filter((p) => p.activo).length;

  const lbl = "block font-semibold mb-1 text-slate-700";
  return (
    <div className="space-y-5">
      {dialogo}
      <EncabezadoPagina icono="edificio" titulo="Proveedores" descripcion="Empresas a las que se les compran los materiales. Cada material elige su proveedor y lleva su propio descuento."
        resumen={[{ texto: "Total", valor: proveedores.length }, { texto: "Activos", valor: nActivos }]}
        acciones={puedeEditar ? <button type="button" onClick={() => { resetForm(); setFormAbierto(true); }} className={BTN_PRIMARIO}><Icono nombre="mas" className="h-4 w-4" />Agregar proveedor</button> : undefined} />
      <Aviso texto={exito.texto} />

      <div className="space-y-6">
        {puedeEditar && formAbierto && <section aria-labelledby="pv-titulo" className="superficie">
          <h2 id="pv-titulo" className="mb-4 flex items-center gap-2 border-b border-slate-300 pb-2 text-lg text-slate-900">
            <Icono nombre={isEditing ? "lapiz" : "mas"} className="h-5 w-5 text-blue-600" />
            {isEditing ? "Editar proveedor" : "Registrar proveedor"}
          </h2>
          <form onSubmit={handleSubmit} noValidate className="grid gap-x-5 gap-y-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label className={lbl} htmlFor="pv-rut">RUT de la empresa *</label>
              <input {...props("pv-rut")} required value={formData.rut_empresa} onChange={(e) => set("rut_empresa", "pv-rut", formatearRut(e.target.value))}
                placeholder="Ej: 76.123.456-0" maxLength={12} inputMode="text" autoComplete="off" />
              <ErrorCampo id="pv-rut" texto={errores["pv-rut"]} />
            </div>
            <div>
              <label className={lbl} htmlFor="pv-razon">Razón social *</label>
              <input {...props("pv-razon")} required value={formData.razon_social} onChange={(e) => set("razon_social", "pv-razon", e.target.value)}
                placeholder="Ej: Maderas del Sur SpA" maxLength={150} />
              <ErrorCampo id="pv-razon" texto={errores["pv-razon"]} />
            </div>
            <div>
              <label className={lbl} htmlFor="pv-contacto">Contacto comercial</label>
              <input id="pv-contacto" value={formData.contacto_nombre} onChange={(e) => set("contacto_nombre", "pv-contacto", e.target.value)}
                placeholder="Ej: Pedro Valdivia" maxLength={100} />
            </div>
            <div>
              <label className={lbl} htmlFor="pv-tel">Teléfono</label>
              <input {...props("pv-tel")} type="tel" value={formData.telefono} onChange={(e) => set("telefono", "pv-tel", formatearTelefono(e.target.value))}
                placeholder="+56 9 1234 5678" maxLength={16} />
              <ErrorCampo id="pv-tel" texto={errores["pv-tel"]} />
            </div>
            <div>
              <label className={lbl} htmlFor="pv-email">Correo electrónico</label>
              <input {...props("pv-email")} type="text" inputMode="email" autoComplete="off" value={formData.email}
                onChange={(e) => set("email", "pv-email", e.target.value)} placeholder="contacto@proveedor.cl" maxLength={254} />
              <ErrorCampo id="pv-email" texto={errores["pv-email"]} />
            </div>
            <label className="flex min-h-11 items-center gap-2 self-end font-semibold text-slate-700 cursor-pointer">
              <input type="checkbox" className="!w-4 !min-h-0" checked={formData.activo} onChange={(e) => set("activo", "pv-activo", e.target.checked)} />
              Proveedor activo
            </label>
            <div className="flex justify-end gap-2 border-t border-slate-200 pt-4 sm:col-span-2 lg:col-span-3">
              <button type="button" onClick={resetForm} className={BTN_SECUNDARIO}>Cancelar</button>
              <button type="submit" className={BTN_PRIMARIO}>{isEditing ? "Guardar cambios" : "Crear proveedor"}</button>
            </div>
          </form>
        </section>}

        <section aria-label="Lista de proveedores" className="superficie borde-verde min-w-0 space-y-3">
          <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
            <CampoBusqueda etiqueta="Buscar proveedor" placeholder="Razón social, RUT o contacto" id="pv-buscar" />
            <FiltroSegmentado<Filtro> etiqueta="Estado" valor={filtro} onChange={(k) => escribir({ estado: k === "TODOS" ? null : k, pagina: null })}
              opciones={[{ k: "TODOS", t: "Todos" }, { k: "ACTIVOS", t: "Activos", n: nActivos }, { k: "INACTIVOS", t: "Inactivos", n: proveedores.length - nActivos }]} />
          </div>
          {errorCarga && <ErrorLista texto={errorCarga} onReintentar={fetchProveedores} />}
          {!listo && !errorCarga ? <FilasCargando columnas={3} /> : listo && (
            <ZonaLista recargando={loading}>
              <TablaResponsiva<Proveedor> leyenda="Proveedores" filas={filas} claveFila={(p) => p.id}
                vacio={<p className="py-8 text-center text-slate-600">{proveedores.length === 0 ? `Aún no hay proveedores.${puedeEditar ? " Agrégalo con «Agregar proveedor»." : ""}` : "Ningún proveedor coincide con la búsqueda."}</p>}
                columnas={[
                  { clave: "razon_social", titulo: "Razón social", principal: true, render: (p) => (
                    <span className="block"><span className="block">{p.razon_social}</span><span className="block font-mono text-sm font-normal text-slate-600">{p.rut_empresa}</span></span>
                  ) },
                  { clave: "contacto_nombre", titulo: "Contacto", render: (p) => (
                    <span className="block text-sm">
                      <span className="block text-slate-800">{p.contacto_nombre || "Sin contacto"}</span>
                      {p.telefono && <span className="block text-slate-600">{p.telefono}</span>}
                      {p.email && <span className="block break-all text-slate-600">{p.email}</span>}
                    </span>
                  ) },
                  { clave: "activo", titulo: "Estado", render: (p) => <Insignia tono={p.activo ? "verde" : "gris"}><Icono nombre={p.activo ? "check" : "cerrar"} className="h-3 w-3" />{p.activo ? "Activo" : "Inactivo"}</Insignia> },
                ]}
                accion={puedeEditar ? (p) => (
                  <div className="flex justify-end gap-2">
                    <button type="button" onClick={() => handleEdit(p)} className={BTN_SECUNDARIO} aria-label={`Editar ${p.razon_social}`}>Editar</button>
                    <button type="button" onClick={() => handleDelete(p)} className={BTN_PELIGRO} aria-label={`Eliminar ${p.razon_social}`}>Eliminar</button>
                  </div>
                ) : undefined} />
              {visibles.length > 0 && <Paginador total={visibles.length} pagina={pag} porPagina={porPagina} onPagina={setPagina} onPorPagina={setPorPagina} opciones={[10, 20, 50]} />}
            </ZonaLista>
          )}
        </section>
      </div>
    </div>
  );
}
