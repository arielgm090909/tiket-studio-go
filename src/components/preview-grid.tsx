import { Droplets, Eye, RefreshCw, Ticket } from "lucide-react";
import { Badge, Button, Panel, SectionHeading, Spinner } from "./ui";
import type { PreviewItem } from "../lib/types";

export default function PreviewGrid({
  items,
  loading,
  status,
  disabled = false,
  onOpen,
  onRefresh,
}: {
  items: PreviewItem[];
  loading: boolean;
  status?: string | null;
  disabled?: boolean;
  onOpen: (item: PreviewItem) => void;
  onRefresh: () => void;
}) {
  return (
    <Panel className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <SectionHeading
          icon={<Ticket className="size-4" />}
          title="Vista previa de tickets"
          hint={
            items.length > 0
              ? `${items.length} ticket${items.length === 1 ? "" : "s"} · clic para ampliar`
              : "Se generan con el fondo, las fuentes y la marca de agua reales"
          }
        />
        <Button size="sm" variant="secondary" onClick={onRefresh} disabled={loading || disabled}>
          {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
          Actualizar
        </Button>
      </div>

      {status ? (
        <div className="flex items-center gap-2 border-t border-white/[0.06] bg-emerald-400/[0.04] px-4 py-2 text-[11.5px] text-emerald-200/90">
          <Spinner className="size-3.5 shrink-0" />
          <span className="tabular-nums">{status}</span>
        </div>
      ) : null}

      {items.length === 0 ? (
        <div className="border-t border-white/[0.06] px-6 py-12 text-center">
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-zinc-500">
              <Ticket className="size-5" />
            </span>
            <p className="text-sm font-medium text-zinc-300">
              {disabled ? "Creación de tickets desactivada" : "Sin vistas previas"}
            </p>
            <p className="text-xs leading-relaxed text-zinc-500">
              {disabled
                ? "Actívala en Ajustes para volver a generar vistas previas y descargar tickets."
                : "Agrega apuestas y pulsa “Actualizar” para ver exactamente cómo quedará cada PNG antes de descargarlo."}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-3 border-t border-white/[0.06] p-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onOpen(item)}
              className="group overflow-hidden rounded-xl border border-white/10 bg-black/25 text-left transition-all hover:-translate-y-0.5 hover:border-emerald-400/35 hover:shadow-[0_14px_35px_rgba(0,0,0,0.35)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/40"
            >
              <div className="relative aspect-[1206/1146] w-full overflow-hidden bg-[#0a120f]">
                <img
                  src={item.dataUrl}
                  alt={item.filename}
                  loading="lazy"
                  className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[11px] font-medium text-white backdrop-blur">
                    <Eye className="size-3.5" /> Ampliar
                  </span>
                </span>
                {item.watermark ? (
                  <span className="absolute right-2 top-2">
                    <Badge tone="blue">
                      <Droplets className="size-3" /> Marca de agua
                    </Badge>
                  </span>
                ) : null}
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/[0.07] px-2.5 py-2">
                <p className="line-clamp-2 text-[10.5px] leading-snug text-zinc-400" title={item.filename}>
                  {item.filename}
                </p>
              </div>
            </button>
          ))}
        </div>
      )}
    </Panel>
  );
}
