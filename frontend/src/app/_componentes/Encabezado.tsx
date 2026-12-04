/** Título de sección de la portada: antetítulo, título y bajada; `claro` para fondos oscuros. */
export default function Encabezado({ sobre, titulo, texto, claro }: { sobre: string; titulo: string; texto?: string; claro?: boolean }) {
  return (
    <div className="text-center max-w-2xl mx-auto">
      <p className={`text-sm font-bold uppercase tracking-widest ${claro ? "text-amber-300" : "text-amber-600"}`}>{sobre}</p>
      <h2 className={`mt-2 text-3xl sm:text-4xl font-black leading-tight ${claro ? "text-white" : "text-blue-900"}`}>{titulo}</h2>
      {texto && <p className={`mt-4 text-lg ${claro ? "text-blue-100" : "text-slate-600"}`}>{texto}</p>}
    </div>
  );
}
