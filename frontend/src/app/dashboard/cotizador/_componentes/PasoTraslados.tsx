"use client";

/** Paso 4 del cotizador: distancia, precio del combustible y los días de cada traslado (maestros, materiales, flete y cemento). */
import ErrorCampo from "@/components/ui/ErrorCampo";
import { BTN_SECUNDARIO } from "@/components/ui/ControlesLista";
import type { useCombustibles } from "./hooks";
import { NumberField } from "./Piezas";
import { clp, COMBUSTIBLES, inputCls, KM_CEMENTO, labelCls, notaCls, num, TRASLADOS, type DatosTraslado } from "./comun";

interface Props {
  distancia: string;
  setCampo: (name: string, value: string) => void;
  errores: Record<string, string>;
  exigir: (id: string, valor: string) => void;
  traslados: Record<string, DatosTraslado>;
  setTraslado: (tipo: string, campo: keyof DatosTraslado, valor: string) => void;
  combustibles: ReturnType<typeof useCombustibles>;
  /** Días de fabricación del radier que se suman a los maestros (0 si el terreno ya tiene radier o base). */
  diasExtraMaestros: number;
  precioCamion: number;
  setPrecioCamion: (n: number) => void;
  fleteVigente: number;
  cemento: { tarifa: number; propio: string | null; setPropio: (v: string) => void; precio: number };
  /** Total de traslados calculado por el servidor (null mientras no hay). */
  total: number | null;
}

export default function PasoTraslados({
  distancia, setCampo, errores, exigir, traslados, setTraslado, combustibles, diasExtraMaestros,
  precioCamion, setPrecioCamion, fleteVigente, cemento, total,
}: Props) {
  const km = num(distancia);
  const { lista, precioDe } = combustibles;
  const marco = "space-y-3 border-t border-slate-200 pt-4";
  const titulo = (t: string, d: string) => (
    <>
      <legend className="float-left mb-3 w-full text-base font-semibold text-slate-900">{t}</legend>
      <p className="clear-both text-sm text-slate-600">{d}</p>
    </>
  );

  return (
    <>
      <p className="text-slate-700">
        La distancia es la misma para todos los traslados, pero cada uno puede usar un combustible distinto y trabajar una cantidad
        de días distinta. El traslado de flete no usa combustible: cuesta {clp(precioCamion)} por día × la cantidad de días. El costo diario es la distancia ÷ 10 (1 litro rinde 10 km) por el precio del litro.
      </p>

      <div className="grid gap-5 sm:grid-cols-2">
        <NumberField label="Distancia total (ida y vuelta)" name="distancia_flete_km" value={distancia}
          onChange={setCampo} suffix="km" required max={3000} error={errores.distancia_flete_km}
          onBlur={() => exigir("distancia_flete_km", distancia)} help="Kilómetros que se recorren en total cada día." />
      </div>

      {/* Precios de hoy según la CNE (o los manuales de Tarifas) */}
      <div className="space-y-2 border-t border-slate-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base text-slate-900">Precio del combustible hoy</h3>
          <button type="button" onClick={() => combustibles.cargar(true)} disabled={combustibles.actualizando} className={BTN_SECUNDARIO}>
            {combustibles.actualizando ? "Consultando…" : "Actualizar precios"}
          </button>
        </div>
        {combustibles.error ? (
          <p role="alert" className="border-l-2 border-red-600 pl-3 text-sm font-semibold text-red-800">{combustibles.error}</p>
        ) : lista.length === 0 ? (
          <p className="text-sm text-slate-600">Consultando el precio a la CNE…</p>
        ) : (
          <>
            <ul className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
              {lista.map((c) => (
                <li key={c.tipo}>
                  <div className="text-sm text-slate-600">{c.nombre}</div>
                  <div className="text-lg font-semibold tabular-nums">{clp(c.precio)}<span className="text-sm font-normal text-slate-600"> /L</span></div>
                  {c.manual && <div className="text-xs font-semibold text-amber-800">Precio manual</div>}
                </li>
              ))}
            </ul>
            <p className="text-sm text-slate-600">
              Promedio de {lista.find((c) => !c.manual)?.zona || "la zona"} según Bencina en Línea (CNE), consultado el {new Date(lista[0].actualizado_en).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "short" })}.
              Los precios manuales se cambian en la sección Tarifas.
            </p>
          </>
        )}
      </div>

      <div className="space-y-6">
        {TRASLADOS.map((x) => {
          const e = traslados[x.tipo];

          // Camión de cemento: valor por camión según la distancia (editable solo para esta cotización)
          if (x.cemento) {
            const nCamiones = Math.floor(num(e.dias));
            return (
              <fieldset key={x.tipo} className={marco}>
                {titulo(x.titulo, x.descripcion)}
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberField label="Cantidad de camiones" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                    step="1" suffix="camiones" max={100} />
                  <NumberField label="Valor por camión" name="precio-cemento" value={cemento.propio ?? String(cemento.tarifa)}
                    onChange={(_, v) => cemento.setPropio(v)} step="1000" suffix="$/camión"
                    help={`Según la distancia (${km.toLocaleString("es-CL")} km): ${clp(cemento.tarifa)} (${km <= KM_CEMENTO ? "hasta" : "más de"} ${KM_CEMENTO} km). Cámbielo solo si en esta obra se cobra distinto.`} />
                </div>
                {nCamiones > 0 && (
                  <p className={notaCls}>
                    {clp(cemento.precio)} por camión × {nCamiones} {nCamiones === 1 ? "camión" : "camiones"} = <strong>{clp(cemento.precio * nCamiones)}</strong>
                  </p>
                )}
              </fieldset>
            );
          }

          // Flete: tarifa fija por día, sin combustible
          if (x.camion) {
            const diasCamion = Math.floor(num(e.dias));
            return (
              <fieldset key={x.tipo} className={marco}>
                {titulo(x.titulo, x.descripcion)}
                <div className="grid gap-4 sm:grid-cols-2">
                  <NumberField label="Días de traslado" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                    step="1" suffix="días" max={365} />
                  <NumberField label="Valor del flete por día" name="precio-camion" value={String(precioCamion)} onChange={(_, v) => setPrecioCamion(num(v))}
                    step="1000" suffix="$/día" help={`Valor vigente: ${clp(fleteVigente)}. Cámbielo solo si en esta obra se cobra distinto.`} />
                </div>
                {e.dias !== "" && (
                  <p className={notaCls}>
                    {clp(precioCamion)} por día × {diasCamion} {diasCamion === 1 ? "día" : "días"} = <strong>{clp(precioCamion * diasCamion)}</strong>
                  </p>
                )}
              </fieldset>
            );
          }

          // Maestros y materiales: combustible y días (obligatorios)
          const precio = precioDe(e.combustible);
          const extra = x.tipo === "MAESTROS" ? diasExtraMaestros : 0;
          const diasTotal = num(e.dias) + extra;
          const litrosDia = km / 10;
          const costoDia = litrosDia * precio;
          return (
            <fieldset key={x.tipo} className={marco}>
              {titulo(x.titulo, x.descripcion)}
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor={`comb-${x.tipo}`} className={labelCls}>Combustible *</label>
                  <select id={`comb-${x.tipo}`} required value={e.combustible} onChange={(ev) => setTraslado(x.tipo, "combustible", ev.target.value)}
                    onBlur={() => exigir(`comb-${x.tipo}`, e.combustible)} className={inputCls}
                    aria-invalid={errores[`comb-${x.tipo}`] ? true : undefined} aria-describedby={errores[`comb-${x.tipo}`] ? `comb-${x.tipo}-error` : undefined}>
                    <option value="" disabled>Elija una opción…</option>
                    {COMBUSTIBLES.map((c) => <option key={c.v} value={c.v}>{c.t}{precioDe(c.v) ? ` · ${clp(precioDe(c.v))}/L` : ""}</option>)}
                  </select>
                  <ErrorCampo id={`comb-${x.tipo}`} texto={errores[`comb-${x.tipo}`]} />
                </div>
                <NumberField label="Días de traslado *" name={`dias-${x.tipo}`} value={e.dias} onChange={(_, v) => setTraslado(x.tipo, "dias", v)}
                  step="1" suffix="días" required max={365} error={errores[`dias-${x.tipo}`]} onBlur={() => exigir(`dias-${x.tipo}`, e.dias)} />
              </div>
              {extra > 0 && (
                <p className="border-l-2 border-ambar pl-3 text-sm text-slate-700">
                  Como el terreno no tiene radier ni base, se suman <strong>{extra} días</strong> de fabricación al traslado de maestros.
                </p>
              )}
              {km > 0 && precio > 0 && e.dias !== "" && (
                <p className={notaCls}>
                  {km.toLocaleString("es-CL")} km ÷ 10 = {litrosDia.toLocaleString("es-CL")} L por día × {clp(precio)} = {clp(costoDia)} por día
                  {" "}× {diasTotal} {diasTotal === 1 ? "día" : "días"}{extra > 0 ? ` (${num(e.dias)} + ${extra} de fabricación del radier)` : ""} = <strong>{clp(costoDia * diasTotal)}</strong>
                </p>
              )}
            </fieldset>
          );
        })}
      </div>

      <p className="flex justify-between border-t border-slate-200 pt-3 font-semibold">
        <span>Total de traslados</span>
        <span className="tabular-nums">{total !== null ? clp(total) : "—"}</span>
      </p>
    </>
  );
}
