"use client";

/** Paso 1 del cotizador: nombre, RUN, teléfono del cliente y dirección del terreno. */
import ErrorCampo from "@/components/ui/ErrorCampo";
import { formatearRut, formatearTelefono } from "@/lib/validar";
import { inputCls, labelCls } from "./comun";

export type CampoCliente = "nombre" | "rut" | "telefono" | "direccion";

interface Props {
  datos: { cliente_nombre: string; cliente_rut: string; cliente_telefono: string; direccion_terreno: string };
  errores: Record<string, string>;
  setCampo: (name: string, value: string) => void;
  /** Valida un dato al salir del campo. */
  validar: (clave: CampoCliente, id: string) => void;
}

export default function PasoCliente({ datos, errores, setCampo, validar }: Props) {
  /** Atributos de accesibilidad del campo según tenga error. */
  const aria = (id: string) => ({ "aria-invalid": errores[id] ? true : undefined, "aria-describedby": errores[id] ? `${id}-error` : undefined });
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="cliente_nombre" className={labelCls}>Nombre del cliente</label>
          <input id="cliente_nombre" name="cliente_nombre" value={datos.cliente_nombre} onChange={(e) => setCampo("cliente_nombre", e.target.value)}
            placeholder="Ej.: Carolina Rojas" className={inputCls} required minLength={3} maxLength={80}
            onBlur={() => validar("nombre", "cliente_nombre")} {...aria("cliente_nombre")} />
          <ErrorCampo id="cliente_nombre" texto={errores.cliente_nombre} />
        </div>
        <div>
          <label htmlFor="cliente_rut" className={labelCls}>RUN del cliente</label>
          <input id="cliente_rut" name="cliente_rut" value={datos.cliente_rut}
            onChange={(e) => setCampo("cliente_rut", formatearRut(e.target.value))}
            placeholder="12.345.678-5" maxLength={12} className={inputCls} autoComplete="off"
            onBlur={() => validar("rut", "cliente_rut")} {...aria("cliente_rut")} />
          <ErrorCampo id="cliente_rut" texto={errores.cliente_rut} />
        </div>
        <div>
          <label htmlFor="cliente_telefono" className={labelCls}>Teléfono o WhatsApp</label>
          <input id="cliente_telefono" name="cliente_telefono" type="tel" value={datos.cliente_telefono}
            onChange={(e) => setCampo("cliente_telefono", formatearTelefono(e.target.value))}
            placeholder="+56 9 8765 4321" maxLength={16} className={inputCls}
            onBlur={() => validar("telefono", "cliente_telefono")} {...aria("cliente_telefono")} />
          <ErrorCampo id="cliente_telefono" texto={errores.cliente_telefono} />
        </div>
      </div>
      <div>
        <label htmlFor="direccion_terreno" className={labelCls}>Dirección del terreno</label>
        <input id="direccion_terreno" name="direccion_terreno" value={datos.direccion_terreno} onChange={(e) => setCampo("direccion_terreno", e.target.value)}
          placeholder="Ej.: Parcela 14, Camino Los Boldos, Limache" className={inputCls} required minLength={5} maxLength={150}
          onBlur={() => validar("direccion", "direccion_terreno")} {...aria("direccion_terreno")} />
        <ErrorCampo id="direccion_terreno" texto={errores.direccion_terreno} />
      </div>
    </>
  );
}
