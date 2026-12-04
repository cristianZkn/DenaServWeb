"use client";

/** Paso 5 del cotizador: elegir materiales del catálogo, sus cantidades y si los instalan nuestros trabajadores. */
import { useState } from "react";
import { BTN_PRIMARIO } from "@/components/ui/ControlesLista";
import SelectorMaterial, { unidadDe } from "@/components/proyecto/SelectorMaterial";
import { clp, ETIQUETA_CATEGORIA, inputCls, labelCls, num, type CatalogoItem, type MaterialLista, type Presupuesto } from "./comun";

interface Props {
  catalogo: CatalogoItem[];
  materiales: MaterialLista[];
  setMateriales: React.Dispatch<React.SetStateAction<MaterialLista[]>>;
  presupuesto: Presupuesto | null;
}

export default function PasoMateriales({ catalogo, materiales, setMateriales, presupuesto }: Props) {
  const [elegidoId, setElegidoId] = useState("");
  const [cantidad, setCantidad] = useState("");
  const elegido = catalogo.find((c) => String(c.id) === elegidoId);
  const tarifaCatalogo = (id: number) => Number(catalogo.find((c) => c.id === id)?.mano_obra_m2 ?? 0);

  const agregar = () => {
    const id = Number(elegidoId);
    if (!id || num(cantidad) <= 0) return;
    // Si el material ya está en la lista, se suma la cantidad en lugar de duplicar la fila.
    setMateriales((prev) =>
      prev.some((m) => m.catalogo_id === id)
        ? prev.map((m) => (m.catalogo_id === id ? { ...m, cantidad: String(num(m.cantidad) + num(cantidad)) } : m))
        : [...prev, { catalogo_id: id, cantidad, instala: tarifaCatalogo(id) > 0, tarifa: String(tarifaCatalogo(id)) }]
    );
    setElegidoId("");
    setCantidad("");
  };

  return (
    <>
      <p className="text-slate-700">
        Agregue todos los materiales de la obra: base, revestimiento, madera, cemento, arena, entre otros. Cada uno se
        valoriza al precio con descuento del proveedor.
      </p>
      <SelectorMaterial
        catalogo={catalogo}
        etiquetasCategoria={ETIQUETA_CATEGORIA}
        seleccionado={elegidoId}
        enLista={materiales.map((m) => m.catalogo_id)}
        onSeleccionar={setElegidoId}
      />
      <div className="grid items-end gap-3 sm:grid-cols-[1fr_8rem_auto]">
        <p className="text-slate-700 sm:flex sm:min-h-11 sm:items-center">
          {elegido ? (
            <span>
              <strong>{elegido.nombre}</strong> · {elegido.proveedor?.razon_social ?? "Sin proveedor"} · {clp(elegido.precio_neto)} por {unidadDe(elegido)}
            </span>
          ) : (
            <span className="text-slate-600">Elija un material de la lista para agregarlo.</span>
          )}
        </p>
        <div>
          <label htmlFor="cantidad_material" className={labelCls}>Cantidad{elegido ? ` (${unidadDe(elegido)})` : ""}</label>
          <input id="cantidad_material" type="number" inputMode="decimal" min="0" step="any" value={cantidad} placeholder="Ej.: 10"
            onFocus={(e) => e.target.select()} onChange={(e) => setCantidad(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); agregar(); } }} className={inputCls} />
        </div>
        <button type="button" onClick={agregar} disabled={!elegidoId || num(cantidad) <= 0} className={BTN_PRIMARIO}>
          Agregar a la lista
        </button>
      </div>
      {catalogo.length === 0 && (
        <p className="text-sm text-slate-600">No existen materiales registrados. Agréguelos en «Materiales y precios».</p>
      )}

      {materiales.length > 0 && (
        <ul className="divide-y divide-slate-200 border-y border-slate-200">
          {materiales.map((m) => {
            const item = catalogo.find((c) => c.id === m.catalogo_id);
            const nombre = item?.nombre ?? `Material ${m.catalogo_id}`;
            const proveedor = item?.proveedor?.razon_social;
            const linea = presupuesto?.materialesLinea.find((a) => a.id === m.catalogo_id);
            const conTarifa = Number(item?.mano_obra_m2 ?? 0) > 0;
            const cambiar = (cambios: Partial<MaterialLista>) => setMateriales((prev) => prev.map((x) => (x.catalogo_id === m.catalogo_id ? { ...x, ...cambios } : x)));
            return (
              <li key={m.catalogo_id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="basis-full sm:flex-1 sm:basis-0 sm:min-w-[10rem]">
                  <div className="font-semibold text-slate-900">{nombre}</div>
                  <div className="text-sm text-slate-600">{linea ? `${proveedor ? `${proveedor} · ` : ""}${clp(linea.precioNeto)} por unidad${item?.descuento_pct ? ` (con ${item.descuento_pct} % de descuento)` : ""}` : "Calculando…"}</div>
                </div>
                <input type="number" inputMode="decimal" min="0" step="any" value={m.cantidad} aria-label={`Cantidad de ${nombre}`}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => cambiar({ cantidad: e.target.value })}
                  className="!w-24 min-h-11 px-2 text-base border border-slate-300 rounded-md" />
                <span className="ml-auto text-right font-semibold tabular-nums sm:ml-0 sm:w-28">{linea ? clp(linea.subtotal) : "—"}</span>
                <button type="button" onClick={() => setMateriales((prev) => prev.filter((x) => x.catalogo_id !== m.catalogo_id))}
                  aria-label={`Quitar ${nombre} de la lista`}
                  className="btn btn-peligro">Quitar</button>
                {conTarifa && (
                  <div className="flex basis-full flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-slate-300 pl-3 text-sm">
                    <label className="flex min-h-11 cursor-pointer items-center gap-2 font-semibold text-slate-700">
                      <input type="checkbox" className="!w-5 !min-h-0 h-5" checked={m.instala} onChange={(e) => cambiar({ instala: e.target.checked })} />
                      Lo instalan nuestros trabajadores
                    </label>
                    {m.instala ? (
                      <label className="flex items-center gap-2 text-slate-700">
                        Tarifa $ por m² y por trabajador
                        <input type="number" inputMode="numeric" min="0" step="100" value={m.tarifa}
                          onFocus={(e) => e.target.select()} onChange={(e) => cambiar({ tarifa: e.target.value })} className="!w-28 min-h-11 px-2 border border-slate-300 rounded-md" />
                        <span className="text-xs text-slate-600">(catálogo: {clp(Number(item?.mano_obra_m2 ?? 0))})</span>
                      </label>
                    ) : (
                      <span className="text-slate-600">Esta vez no se cobra mano de obra por instalarlo.</span>
                    )}
                  </div>
                )}
              </li>
            );
          })}
          <li className="flex justify-between py-3 font-semibold">
            <span>Total de materiales</span>
            <span className="tabular-nums">{presupuesto ? clp(presupuesto.materiales) : "—"}</span>
          </li>
        </ul>
      )}
    </>
  );
}
