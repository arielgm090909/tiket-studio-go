
import {
  AlertTriangle,
  Check,
  CheckSquare2,
  Copy,
  Eye,
  ImageIcon,
  Minus,
  Plus,
  Square,
  Trash2,
} from "lucide-react";
import { Badge, Button, IconButton, Panel, SectionHeading } from "./ui";
import { cn } from "../lib/cn";
import { hasWatermark } from "../lib/ticket";
import { TICKET_FIELDS, type Bet, type TicketField } from "../lib/types";

const cellClass = "border-b border-white/[0.055] px-1.5 py-1.5 align-middle";
const headClass = "border-b border-white/10 px-1.5 py-2 text-left text-[10.5px] font-semibold uppercase tracking-[0.08em] text-zinc-500";

export default function BetTable({
  rows,
  selected,
  numbers,
  onToggle,
  onToggleAll,
  onUpdate,
  onDelete,
  onPreview,
  onToggleWatermark,
  onAdd,
  onClear,
  onCopy,
}: {
  rows: Bet[];
  selected: Set<string>;
  numbers: Record<string, number>;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onUpdate: (id: string, field: TicketField, value: string) => void;
  onDelete: (id: string) => void;
  onPreview: (bet: Bet) => void;
  onToggleWatermark: (id: string) => void;
  onAdd: () => void;
  onClear: () => void;
  onCopy: () => void;
}) {
  const allSelected = rows.length > 0 && rows.every((row) => selected.has(row.id));

  return (
    <Panel className="overflow-hidden">
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <SectionHeading
          icon={<CheckSquare2 className="size-4" />}
          title="Revisión de apuestas"
          hint={`${rows.length} fila${rows.length === 1 ? "" : "s"} · edita cualquier campo antes de generar`}
        />
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={onCopy} disabled={rows.length === 0}>
            <Copy className="size-3.5" /> Copiar tabla
          </Button>
          <Button size="sm" variant="secondary" onClick={onAdd}>
            <Plus className="size-3.5" /> Agregar fila
          </Button>
          <Button size="sm" variant="danger" onClick={onClear} disabled={rows.length === 0}>
            <Trash2 className="size-3.5" /> Limpiar
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[1140px] table-fixed text-[12.5px]">
          <thead>
            <tr className="bg-black/20">
              <th className={cn(headClass, "w-[34px] text-center")}>
                <button
                  type="button"
                  onClick={onToggleAll}
                  aria-label={allSelected ? "Deseleccionar todo" : "Seleccionar todo"}
                  className="inline-flex size-6 items-center justify-center rounded-md text-zinc-400 transition-colors hover:bg-white/[0.07] hover:text-emerald-300"
                >
                  {allSelected ? <CheckSquare2 className="size-4 text-emerald-400" /> : <Square className="size-4" />}
                </button>
              </th>
              <th className={cn(headClass, "w-[52px]")}>Captura</th>
              <th className={cn(headClass, "w-[44px] text-center")}>#</th>
              <th className={cn(headClass, "w-[168px]")}>Apuesta</th>
              <th className={cn(headClass, "w-[168px]")}>Mercado</th>
              <th className={cn(headClass, "w-[168px]")}>Evento</th>
              <th className={cn(headClass, "w-[72px]")}>Cuota</th>
              <th className={cn(headClass, "w-[96px]")}>Monto</th>
              <th className={cn(headClass, "w-[104px]")}>Ganancia</th>
              <th className={cn(headClass, "w-[58px] text-center")}>Marca</th>
              <th className={cn(headClass, "w-[122px]")}>Estado</th>
              <th className={cn(headClass, "w-[68px] text-center")}>Acción</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={12} className="px-6 py-14 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <span className="flex size-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.03] text-zinc-500">
                      <ImageIcon className="size-5" />
                    </span>
                    <p className="text-sm font-medium text-zinc-300">Todavía no hay apuestas</p>
                    <p className="text-xs leading-relaxed text-zinc-500">
                      Sube o pega capturas con Ctrl+V. Gemini extraerá los 6 campos y podrás revisarlos aquí.
                    </p>
                  </div>
                </td>
              </tr>
            ) : (
              rows.map((row) => {
                const isSelected = selected.has(row.id);
                const flags = row.flags ?? [];
                return (
                  <tr
                    key={row.id}
                    className={cn(
                      "group transition-colors",
                      isSelected ? "bg-emerald-400/[0.025]" : "bg-transparent",
                      "hover:bg-white/[0.025]",
                    )}
                  >
                    <td className={cn(cellClass, "text-center")}>
                      <button
                        type="button"
                        onClick={() => onToggle(row.id)}
                        aria-label={isSelected ? "Deseleccionar fila" : "Seleccionar fila"}
                        className={cn(
                          "inline-flex size-[18px] items-center justify-center rounded-[5px] border transition-all",
                          isSelected
                            ? "border-emerald-400 bg-emerald-400 text-emerald-950"
                            : "border-white/20 bg-white/[0.03] text-transparent hover:border-emerald-400/60",
                        )}
                      >
                        <Check className="size-3" strokeWidth={3} />
                      </button>
                    </td>
                    <td className={cn(cellClass, "text-center")}>
                      {row.thumbnail ? (
                        <img
                          src={row.thumbnail}
                          alt={row.source}
                          title={row.source}
                          className="mx-auto h-10 w-8 rounded-md border border-white/10 object-cover"
                        />
                      ) : (
                        <span
                          title={row.source}
                          className="mx-auto flex h-10 w-8 items-center justify-center rounded-md border border-white/10 bg-white/[0.03] text-zinc-600"
                        >
                          <ImageIcon className="size-3.5" />
                        </span>
                      )}
                    </td>
                    <td className={cn(cellClass, "text-center font-mono text-[11px] text-zinc-500")}>
                      {numbers[row.id] ?? "—"}
                    </td>
                    {TICKET_FIELDS.map((field) => (
                      <td key={field} className={cellClass}>
                        <input
                          value={row[field]}
                          onChange={(event) => onUpdate(row.id, field, event.target.value)}
                          title={row[field]}
                          spellCheck={false}
                          className={cn(
                            "table-input",
                            (field === "cuota" || field === "monto" || field === "ganancia") &&
                              "font-mono tabular-nums",
                            field === "evento" && "text-zinc-300",
                          )}
                        />
                      </td>
                    ))}
                    <td className={cn(cellClass, "text-center")}>
                      <input
                        type="checkbox"
                        checked={hasWatermark(row)}
                        onChange={() => onToggleWatermark(row.id)}
                        title={hasWatermark(row) ? "Quitar marca de agua" : "Poner marca de agua"}
                        aria-label={`Marca de agua para ${row.apuesta || "la fila"}`}
                        className="size-4 cursor-pointer accent-emerald-500"
                      />
                    </td>
                    <td className={cellClass}>
                      {flags.length === 0 ? (
                        <Badge tone="green">
                          <Check className="size-3" /> Lista
                        </Badge>
                      ) : (
                        <span title={flags.join(" · ")}>
                          <Badge tone="amber">
                            <AlertTriangle className="size-3" />
                            {flags.length === 1 ? flags[0] : `${flags.length} alertas`}
                          </Badge>
                        </span>
                      )}
                    </td>
                    <td className={cn(cellClass, "text-center")}>
                      <div className="flex items-center justify-center gap-0.5">
                        <IconButton label="Ver ticket" onClick={() => onPreview(row)}>
                          <Eye className="size-3.5" />
                        </IconButton>
                        <IconButton
                          label="Eliminar fila"
                          onClick={() => onDelete(row.id)}
                          className="hover:bg-red-500/10 hover:text-red-300"
                        >
                          <Trash2 className="size-3.5" />
                        </IconButton>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {rows.length > 0 ? (
        <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-4 py-2.5 text-[11px] text-zinc-500">
          <span>
            {selected.size} de {rows.length} seleccionadas para generar
          </span>
          <span className="hidden items-center gap-1 sm:flex">
            <Minus className="size-3" /> Los campos se guardan tal cual, con comas y puntos.
          </span>
        </div>
      ) : null}
    </Panel>
  );
}
