import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Download,
  Eye,
  EyeOff,
  FileArchive,
  FileImage,
  HardDriveUpload,
  ImagePlus,
  KeyRound,
  Loader2,
  Lock,
  LockKeyhole,
  RefreshCw,
  Settings2,
  Sparkles,
  Ticket,
  UploadCloud,
  X,
} from "lucide-react";
import JSZip from "jszip";
import BetTable from "./bet-table";
import DriveModal from "./drive-modal";
import PreviewGrid from "./preview-grid";
import { Badge, Button, IconButton, Panel, SectionHeading, Spinner } from "./ui";
import { cn } from "../lib/cn";
import {
  betKey,
  emptyBet,
  fieldLabel,
  flagsFor,
  hasWatermark,
  newId,
  ticketFileName,
} from "../lib/ticket";
import {
  TICKET_FIELDS,
  type Bet,
  type BetFields,
  type ExtractedResult,
  type PreviewItem,
  type TicketField,
} from "../lib/types";

type StudioConfig = {
  nextNumber: number;
  model: string;
  keyConfigured: boolean;
};

type BusyKind = "upload" | "zip" | "files";
type Busy = { kind: BusyKind; label: string } | null;
type ToastTone = "green" | "red" | "amber" | "blue";
type Toast = { tone: ToastTone; text: string } | null;
type ModalState = {
  dataUrl: string;
  filename: string;
  watermark: boolean;
  loading: boolean;
} | null;

const toastToneClasses: Record<ToastTone, string> = {
  green: "border-emerald-400/30 bg-emerald-950/90 text-emerald-100",
  red: "border-red-400/30 bg-red-950/90 text-red-100",
  amber: "border-amber-400/30 bg-amber-950/90 text-amber-100",
  blue: "border-sky-400/30 bg-sky-950/90 text-sky-100",
};

function decorate(fields: BetFields, source: string, thumbnail?: string): Bet {
  return {
    id: newId(),
    source,
    thumbnail,
    ...fields,
    flags: flagsFor(fields),
  };
}

async function readError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string };
    return data.error || `Error ${response.status}`;
  } catch {
    return `Error ${response.status}`;
  }
}

function onlyFields(bet: Bet): BetFields {
  return {
    apuesta: bet.apuesta,
    mercado: bet.mercado,
    evento: bet.evento,
    cuota: bet.cuota,
    monto: bet.monto,
    ganancia: bet.ganancia,
    ...(typeof bet.watermark === "boolean" ? { watermark: bet.watermark } : {}),
  };
}

async function fetchTicketPng(bet: BetFields): Promise<string> {
  const response = await fetch("/api/preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ bet, full: true }),
  });
  if (!response.ok) throw new Error(await readError(response));
  const data = (await response.json()) as { dataUrl?: string };
  if (!data.dataUrl) throw new Error("El servidor no devolvió el ticket.");
  return data.dataUrl;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function saveDataUrl(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  link.click();
}

/** Espera por defecto entre la generación de una vista previa y la siguiente. */
const DEFAULT_PREVIEW_DELAY_MINUTES = 3;
const SETTINGS_PASSWORD = "Ariel199509";
const SETTINGS_STORAGE_KEY = "ticket-studio.settings.v1";

type StudioSettings = {
  previewDelayMinutes: number;
  ticketCreationEnabled: boolean;
};

const DEFAULT_SETTINGS: StudioSettings = {
  previewDelayMinutes: DEFAULT_PREVIEW_DELAY_MINUTES,
  ticketCreationEnabled: true,
};

function clampDelay(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PREVIEW_DELAY_MINUTES;
  return Math.min(Math.max(Math.round(value), 0), 120);
}

let settingsCache: StudioSettings = DEFAULT_SETTINGS;
let settingsCacheRaw: string | null = null;
const settingsListeners = new Set<() => void>();

/** Lee los ajustes guardados en el navegador (con caché estable para useSyncExternalStore). */
function getSettingsSnapshot(): StudioSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
  } catch {
    return settingsCache;
  }
  if (raw === settingsCacheRaw) return settingsCache;
  settingsCacheRaw = raw;
  if (!raw) {
    settingsCache = DEFAULT_SETTINGS;
    return settingsCache;
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StudioSettings>;
    settingsCache = {
      previewDelayMinutes:
        typeof parsed.previewDelayMinutes === "number"
          ? clampDelay(parsed.previewDelayMinutes)
          : DEFAULT_SETTINGS.previewDelayMinutes,
      ticketCreationEnabled:
        typeof parsed.ticketCreationEnabled === "boolean"
          ? parsed.ticketCreationEnabled
          : DEFAULT_SETTINGS.ticketCreationEnabled,
    };
  } catch {
    settingsCache = DEFAULT_SETTINGS;
  }
  return settingsCache;
}

function getServerSettingsSnapshot(): StudioSettings {
  return DEFAULT_SETTINGS;
}

function subscribeSettings(onChange: () => void): () => void {
  settingsListeners.add(onChange);
  return () => {
    settingsListeners.delete(onChange);
  };
}

function updateStoredSettings(patch: Partial<StudioSettings>): void {
  const next: StudioSettings = { ...getSettingsSnapshot(), ...patch };
  settingsCache = next;
  try {
    const raw = JSON.stringify(next);
    settingsCacheRaw = raw;
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, raw);
  } catch {
    // Si el almacenamiento no está disponible, los ajustes duran la sesión.
  }
  settingsListeners.forEach((listener) => listener());
}

function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

async function waitWithCountdown(
  ms: number,
  onTick: (remainingSeconds: number) => void,
): Promise<void> {
  const end = Date.now() + ms;
  for (;;) {
    const remaining = end - Date.now();
    if (remaining <= 0) break;
    onTick(Math.ceil(remaining / 1000));
    await new Promise((resolve) => setTimeout(resolve, Math.min(1000, remaining)));
  }
  onTick(0);
}

export default function TicketStudio() {
  const [rows, setRows] = useState<Bet[]>([]);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [previewMap, setPreviewMap] = useState<Record<string, PreviewItem>>({});
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewStatus, setPreviewStatus] = useState<string | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [config, setConfig] = useState<StudioConfig | null>(null);
  const startNumber = 1;
  const [busy, setBusy] = useState<Busy>(null);
  const [toast, setToast] = useState<Toast>(null);
  const [dragging, setDragging] = useState(false);
  const [duplicates, setDuplicates] = useState(0);
  const settings = useSyncExternalStore(
    subscribeSettings,
    getSettingsSnapshot,
    getServerSettingsSnapshot,
  );
  const { previewDelayMinutes, ticketCreationEnabled } = settings;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsUnlocked, setSettingsUnlocked] = useState(false);
  const [passwordInput, setPasswordInput] = useState("");
  const [passwordError, setPasswordError] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [driveOpen, setDriveOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRunRef = useRef(0);
  const rowsRef = useRef<Bet[]>(rows);
  const excludedRef = useRef<Set<string>>(excluded);
  const previewMapRef = useRef<Record<string, PreviewItem>>(previewMap);

  useEffect(() => {
    rowsRef.current = rows;
    excludedRef.current = excluded;
    previewMapRef.current = previewMap;
  }, [rows, excluded, previewMap]);

  const notify = useCallback((tone: ToastTone, text: string) => {
    setToast({ tone, text });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 6000);
  }, []);

  const loadConfig = useCallback(async () => {
    try {
      const response = await fetch("/api/config");
      if (!response.ok) return;
      const data = (await response.json()) as StudioConfig;
      setConfig(data);
    } catch {
      // La app sigue funcionando aunque falle la lectura de configuración.
    }
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/config")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: StudioConfig | null) => {
        if (!alive || !data) return;
        setConfig(data);
      })
      .catch(() => {
        // La app sigue funcionando aunque falle la lectura de configuración.
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setModal(null);
      setSettingsOpen(false);
      setSettingsUnlocked(false);
      setPasswordInput("");
      setPasswordError(false);
      setShowPassword(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const selectedRows = useMemo(() => rows.filter((row) => !excluded.has(row.id)), [rows, excluded]);
  const readyCount = useMemo(() => rows.filter((row) => (row.flags ?? []).length === 0).length, [rows]);
  const warningCount = rows.length - readyCount;
  const selectedWarningCount = selectedRows.filter((row) => (row.flags ?? []).length > 0).length;

  const numbersById = useMemo(() => {
    const map: Record<string, number> = {};
    selectedRows.forEach((row, index) => {
      map[row.id] = startNumber + index;
    });
    return map;
  }, [selectedRows, startNumber]);
  const totalDuplicates = duplicates;

  const sortedPreviewItems = useMemo(
    () =>
      rows
        .filter((row) => !excluded.has(row.id))
        .map((row) => previewMap[row.id])
        .filter((item): item is PreviewItem => Boolean(item)),
    [rows, excluded, previewMap],
  );

  const requestPreviews = useCallback(
    async (list: Bet[], options: { reset?: boolean } = {}) => {
      const runId = ++previewRunRef.current;
      const reset = options.reset ?? true;
      if (reset) setPreviewMap({});
      if (!ticketCreationEnabled) {
        setPreviewLoading(false);
        setPreviewStatus(null);
        return;
      }
      if (list.length === 0) {
        setPreviewLoading(false);
        setPreviewStatus(null);
        return;
      }

      const delayMs = clampDelay(previewDelayMinutes) * 60 * 1000;
      setPreviewLoading(true);
      setPreviewStatus(`Generando vista previa 1/${list.length}…`);

      let failed = 0;
      for (let index = 0; index < list.length; index++) {
        if (previewRunRef.current !== runId) return;

        if (index > 0 && delayMs > 0) {
          await waitWithCountdown(delayMs, (seconds) => {
            if (previewRunRef.current !== runId) return;
            setPreviewStatus(
              `${index}/${list.length} listas · siguiente en ${formatCountdown(seconds)}`,
            );
          });
          if (previewRunRef.current !== runId) return;
        }

        const current = rowsRef.current.find((row) => row.id === list[index].id);
        if (!current || excludedRef.current.has(current.id)) continue;
        // Si la fila aún no está en rowsRef (se acaba de agregar), usa la copia en cola.

        setPreviewStatus(`Generando vista previa ${index + 1}/${list.length}…`);
        try {
          const response = await fetch("/api/preview", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bets: [current] }),
          });
          if (!response.ok) throw new Error(await readError(response));
          const data = (await response.json()) as { previews?: PreviewItem[] };
          const item = data.previews?.[0];
          if (item && previewRunRef.current === runId) {
            const ordered = rowsRef.current.filter((row) => !excludedRef.current.has(row.id));
            const position = ordered.findIndex((row) => row.id === current.id);
            const filename = ticketFileName(startNumber + Math.max(position, 0), current);
            setPreviewMap((prev) => ({
              ...prev,
              [current.id]: { ...item, id: current.id, filename },
            }));
          }
        } catch {
          failed++;
        }

        if (previewRunRef.current !== runId) return;
        setPreviewStatus(
          index + 1 < list.length && delayMs > 0
            ? `${index + 1}/${list.length} listas · siguiente en ${formatCountdown(Math.round(delayMs / 1000))}`
            : `${index + 1}/${list.length} listas`,
        );
      }

      if (previewRunRef.current !== runId) return;
      setPreviewLoading(false);
      setPreviewStatus(null);
      if (failed > 0) {
        notify(
          "red",
          `${failed} vista${failed === 1 ? "" : "s"} previa${failed === 1 ? "" : "s"} no se pudo generar.`,
        );
      }
    },
    [notify, previewDelayMinutes, startNumber, ticketCreationEnabled],
  );

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
    setSettingsUnlocked(false);
    setPasswordInput("");
    setPasswordError(false);
    setShowPassword(false);
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setSettingsUnlocked(false);
    setPasswordInput("");
    setPasswordError(false);
    setShowPassword(false);
  }, []);

  const submitPassword = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (passwordInput === SETTINGS_PASSWORD) {
        setSettingsUnlocked(true);
        setPasswordError(false);
        setPasswordInput("");
      } else {
        setPasswordError(true);
      }
    },
    [passwordInput],
  );

  const addIncoming = useCallback(
    (incoming: Bet[]): Bet[] => {
      const seen = new Set(rows.map((row) => betKey(row)));
      const unique: Bet[] = [];
      let removed = 0;
      for (const bet of incoming) {
        const key = betKey(bet);
        if (seen.has(key)) {
          removed++;
          continue;
        }
        seen.add(key);
        unique.push(bet);
      }
      if (removed > 0) setDuplicates((value) => value + removed);
      setRows((prev) => [...prev, ...unique]);
      rowsRef.current = [...rowsRef.current, ...unique];
      setExcluded((prev) => {
        const next = new Set(prev);
        for (const bet of unique) next.delete(bet.id);
        return next;
      });
      return unique;
    },
    [rows],
  );

  const handleResults = useCallback(
    (results: ExtractedResult[], thumbsByIndex?: Record<number, string>, label = "imagen") => {
      const newRows: Bet[] = [];
      let failed = 0;
      let withBets = 0;
      for (const result of results) {
        if (result.error) failed++;
        const thumb = result.thumbnail ?? thumbsByIndex?.[result.index];
        for (const fields of result.bets) {
          newRows.push(decorate(fields, result.source, thumb));
          withBets++;
        }
      }

      const unique = addIncoming(newRows);
      const pendingPreviews = [...rows, ...unique].filter((bet) => !previewMapRef.current[bet.id]);
      void requestPreviews(pendingPreviews, { reset: false });

      if (withBets === 0) {
        const firstError = results.find((item) => item.error)?.error;
        notify("red", firstError ? `No se pudo extraer: ${firstError}` : "No se encontraron apuestas en las imágenes.");
        return;
      }

      if (failed > 0) {
        notify("amber", `${withBets} apuesta${withBets === 1 ? "" : "s"} de ${label}s. ${failed} imagen${failed === 1 ? "" : "es"} fallaron.`);
      } else {
        notify("green", `${withBets} apuesta${withBets === 1 ? "" : "s"} extraída${withBets === 1 ? "" : "s"} de ${label}s.`);
      }
    },
    [addIncoming, notify, requestPreviews, rows],
  );

  const handleFiles = useCallback(
    async (fileList: File[]) => {
      const files = fileList.filter((file) => file.type.startsWith("image/")).slice(0, 40);
      if (files.length === 0) {
        notify("amber", "Selecciona imágenes JPG, PNG o WEBP.");
        return;
      }
      if (busy) return;

      const objectUrls: Record<number, string> = {};
      const form = new FormData();
      files.forEach((file, index) => {
        form.append("images", file, file.name || `captura-${index + 1}.jpg`);
        objectUrls[index] = URL.createObjectURL(file);
      });

      setBusy({ kind: "upload", label: `Gemini está leyendo ${files.length} captura${files.length === 1 ? "" : "s"}…` });
      try {
        const response = await fetch("/api/extract", { method: "POST", body: form });
        if (!response.ok) throw new Error(await readError(response));
        const data = (await response.json()) as { results: ExtractedResult[] };
        handleResults(data.results, objectUrls, "captura");
      } catch (error) {
        notify("red", error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(null);
      }
    },
    [busy, handleResults, notify],
  );

  const onPaste = useCallback(
    (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []);
      if (files.some((file) => file.type.startsWith("image/"))) {
        event.preventDefault();
        void handleFiles(files);
      }
    },
    [handleFiles],
  );

  useEffect(() => {
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [onPaste]);

  const updateField = useCallback((id: string, field: TicketField, value: string) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next = { ...row, [field]: value };
        return { ...next, flags: flagsFor(next) };
      }),
    );
    setPreviewMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const refreshPreviewFor = useCallback(async (bet: Bet) => {
    if (!ticketCreationEnabled) return;
    try {
      const response = await fetch("/api/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bets: [bet] }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as { previews?: PreviewItem[] };
      const item = data.previews?.[0];
      if (!item) return;
      const ordered = rowsRef.current.filter((row) => !excludedRef.current.has(row.id));
      const position = ordered.findIndex((row) => row.id === bet.id);
      const filename =
        position >= 0 ? ticketFileName(startNumber + position, ordered[position]) : item.filename;
      setPreviewMap((prev) => ({ ...prev, [bet.id]: { ...item, id: bet.id, filename } }));
    } catch {
      // La vista previa se puede regenerar con el botón Actualizar.
    }
  }, [startNumber, ticketCreationEnabled]);

  const toggleWatermark = useCallback(
    (id: string) => {
      const row = rows.find((candidate) => candidate.id === id);
      if (!row) return;
      const updated: Bet = { ...row, watermark: !hasWatermark(row) };
      setRows((prev) => prev.map((candidate) => (candidate.id === id ? updated : candidate)));
      void refreshPreviewFor(updated);
    },
    [refreshPreviewFor, rows],
  );

  const deleteRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((row) => row.id !== id));
    setPreviewMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  const toggleRow = useCallback((id: string) => {
    setExcluded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setExcluded((prev) => {
      const allSelected = rows.every((row) => !prev.has(row.id));
      if (allSelected) return new Set(rows.map((row) => row.id));
      return new Set();
    });
  }, [rows]);

  const addManual = useCallback(() => {
    const bet = emptyBet("manual");
    bet.flags = flagsFor(bet);
    setRows((prev) => [...prev, bet]);
  }, []);

  const clearAll = useCallback(() => {
    if (rows.length === 0) return;
    if (!window.confirm("¿Vaciar la tabla y las vistas previas?")) return;
    previewRunRef.current++;
    setRows([]);
    rowsRef.current = [];
    setExcluded(new Set());
    setPreviewMap({});
    setPreviewLoading(false);
    setPreviewStatus(null);
    setDuplicates(0);
  }, [rows.length]);

  const copyTable = useCallback(async () => {
    if (rows.length === 0) return;
    const header = TICKET_FIELDS.map(fieldLabel).join("\t");
    const body = rows.map((row) => TICKET_FIELDS.map((field) => row[field]).join("\t")).join("\n");
    try {
      await navigator.clipboard.writeText(`${header}\n${body}`);
      notify("green", "Tabla copiada al portapapeles.");
    } catch {
      notify("red", "No se pudo copiar la tabla.");
    }
  }, [notify, rows]);

  const openPreview = useCallback(
    async (item: PreviewItem) => {
      if (!ticketCreationEnabled) {
        notify("amber", "La creación de tickets está desactivada en Ajustes.");
        return;
      }
      const row = rows.find((candidate) => candidate.id === item.id);
      setModal({ dataUrl: item.dataUrl, filename: item.filename, watermark: item.watermark, loading: Boolean(row) });
      if (!row) return;
      try {
        const response = await fetch("/api/preview", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ bet: row, full: true }),
        });
        if (!response.ok) throw new Error(await readError(response));
        const data = (await response.json()) as { dataUrl: string; watermark: boolean };
        setModal({ dataUrl: data.dataUrl, filename: item.filename, watermark: data.watermark, loading: false });
      } catch {
        setModal((prev) => (prev ? { ...prev, loading: false } : prev));
      }
    },
    [notify, rows, ticketCreationEnabled],
  );

  const downloadModal = useCallback(() => {
    if (!modal) return;
    const link = document.createElement("a");
    link.href = modal.dataUrl;
    link.download = modal.filename;
    link.click();
  }, [modal]);

  const downloadTickets = useCallback(
    async (mode: "zip" | "files") => {
      if (busy) return;
      if (!ticketCreationEnabled) {
        notify("amber", "La creación de tickets está desactivada en Ajustes.");
        return;
      }
      const entries = selectedRows.map((row, index) => ({
        fields: onlyFields(row),
        filename: ticketFileName(startNumber + index, row),
      }));
      if (entries.length === 0) {
        notify("amber", "Selecciona al menos una apuesta.");
        return;
      }
      if (selectedWarningCount > 0) {
        const proceed = window.confirm(
          `Hay ${selectedWarningCount} fila${selectedWarningCount === 1 ? "" : "s"} con alertas. ¿Generar de todos modos?`,
        );
        if (!proceed) return;
      }

      setBusy({
        kind: mode,
        label:
          mode === "zip"
            ? `Generando ${entries.length} tickets…`
            : `Preparando ${entries.length} tickets…`,
      });

      try {
        if (mode === "zip") {
          const zip = new JSZip();
          let done = 0;
          for (const entry of entries) {
            const dataUrl = await fetchTicketPng(entry.fields);
            const base64 = dataUrl.split(",")[1] ?? "";
            zip.file(entry.filename, base64, { base64: true });
            done++;
            setBusy({ kind: "zip", label: `Generando ${done}/${entries.length} tickets…` });
          }
          const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
          const stamp = new Date().toISOString().slice(0, 10);
          saveBlob(blob, `tickets-${stamp}.zip`);
          notify("green", `${entries.length} tickets descargados en un ZIP.`);
        } else {
          let done = 0;
          for (const entry of entries) {
            const dataUrl = await fetchTicketPng(entry.fields);
            saveDataUrl(dataUrl, entry.filename);
            done++;
            setBusy({ kind: "files", label: `Descargando ${done}/${entries.length} tickets…` });
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
          notify("green", `${entries.length} tickets descargados como imágenes.`);
        }
      } catch (error) {
        notify("red", error instanceof Error ? error.message : String(error));
      } finally {
        setBusy(null);
      }
    },
    [busy, notify, selectedRows, selectedWarningCount, startNumber, ticketCreationEnabled],
  );

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#060a09]/80 backdrop-blur-xl">
        <div className="mx-auto flex h-[64px] max-w-[1500px] items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="relative flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-gradient-to-br from-emerald-300 to-emerald-600 text-emerald-950 shadow-[0_8px_24px_rgba(61,220,132,0.25)]">
              <Ticket className="size-5" strokeWidth={2.4} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold tracking-[-0.02em] text-white">Ticket Studio</p>
              <p className="truncate text-[10.5px] text-zinc-500">Gemini + render web, sin Photoshop</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="green" className="hidden sm:inline-flex">
              <span className="size-1.5 rounded-full bg-emerald-400" /> Web
            </Badge>
            {config && !config.keyConfigured ? (
              <Badge tone="amber" className="hidden sm:inline-flex">
                <KeyRound className="size-3" /> Falta API key
              </Badge>
            ) : null}
            {config ? (
              <Badge tone="neutral" className="hidden md:inline-flex font-mono">
                {config.model}
              </Badge>
            ) : null}
            <IconButton label="Recargar configuración" onClick={() => void loadConfig()}>
              <RefreshCw className={cn("size-4", !config && "animate-spin")} />
            </IconButton>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] px-4 pb-16 pt-6 sm:px-6">
        <section className="relative overflow-hidden rounded-3xl border border-white/[0.08] bg-gradient-to-br from-emerald-500/[0.09] via-[#0b1310] to-[#080d0b] p-5 sm:p-7">
          <div className="grid-glow pointer-events-none absolute inset-0 opacity-70" />
          <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
            <div className="max-w-2xl">
              <Badge tone="green">
                <Sparkles className="size-3" /> Flujo completo
              </Badge>
              <h1 className="mt-3 text-balance text-2xl font-semibold leading-tight tracking-[-0.03em] text-white sm:text-[32px]">
                De captura a ticket, sin abrir Photoshop.
              </h1>
              <p className="mt-2 max-w-xl text-[13px] leading-relaxed text-zinc-400">
                Sube o pega tus capturas. Gemini extrae los 6 campos, tú los revisas y la app genera los PNG
                con el fondo, las fuentes y la marca de agua reales.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 xl:w-[520px]">
              <StatCard label="Apuestas" value={rows.length} icon={<Ticket className="size-3.5" />} />
              <StatCard label="Listas" value={readyCount} tone="green" icon={<CheckCircle2 className="size-3.5" />} />
              <StatCard label="Alertas" value={warningCount} tone="amber" icon={<AlertTriangle className="size-3.5" />} />
              <StatCard label="Seleccionadas" value={selectedRows.length} tone="blue" icon={<CheckCircle2 className="size-3.5" />} />
            </div>
          </div>
        </section>

        <div className="mt-5 grid items-start gap-5 xl:grid-cols-[368px_minmax(0,1fr)]">
          <aside className="space-y-4">
            <Panel className="p-4">
              <SectionHeading
                icon={<UploadCloud className="size-4" />}
                title="Capturas"
                hint="Arrastra, pega o elige hasta 40 imágenes"
              />
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  void handleFiles(Array.from(event.dataTransfer.files));
                }}
                className={cn(
                  "mt-3 cursor-pointer rounded-xl border border-dashed px-4 py-7 text-center transition-all",
                  dragging
                    ? "border-emerald-400/70 bg-emerald-400/[0.08]"
                    : "border-white/15 bg-white/[0.02] hover:border-emerald-400/40 hover:bg-emerald-400/[0.035]",
                )}
              >
                <span className="mx-auto flex size-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-emerald-300">
                  <ImagePlus className="size-5" />
                </span>
                <p className="mt-3 text-[13px] font-medium text-zinc-200">Suelta las capturas aquí</p>
                <p className="mt-1 flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
                  <ClipboardPaste className="size-3" /> o pega con Ctrl+V
                </p>
                <p className="mt-1 text-[10.5px] text-zinc-600">JPG · PNG · WEBP</p>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(event) => {
                  void handleFiles(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
              <Button
                variant="primary"
                className="mt-3 w-full"
                loading={busy?.kind === "upload"}
                disabled={Boolean(busy)}
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadCloud className="size-4" /> Elegir archivos
              </Button>
              <p className="mt-2 text-center text-[10.5px] leading-relaxed text-zinc-600">
                Se procesan 3 a la vez para cuidar el límite de Gemini.
              </p>
            </Panel>

            <Panel className="p-4">
              <SectionHeading
                icon={<Download className="size-4" />}
                title="Descargar tickets"
                hint="PNG de 1206 × 1146"
              />
              <div className="mt-3 grid gap-2">
                <Button
                  variant="primary"
                  loading={busy?.kind === "zip"}
                  disabled={Boolean(busy) || selectedRows.length === 0 || !ticketCreationEnabled}
                  onClick={() => void downloadTickets("zip")}
                >
                  <FileArchive className="size-4" /> Descargar ZIP
                </Button>
                <Button
                  variant="secondary"
                  loading={busy?.kind === "files"}
                  disabled={Boolean(busy) || selectedRows.length === 0 || !ticketCreationEnabled}
                  onClick={() => void downloadTickets("files")}
                >
                  <FileImage className="size-4" /> Descargar imágenes
                </Button>
                <Button
                  variant="secondary"
                  disabled={Boolean(busy) || selectedRows.length === 0 || !ticketCreationEnabled}
                  onClick={() => {
                    if (!ticketCreationEnabled) {
                      notify("amber", "La creación de tickets está desactivada en Ajustes.");
                      return;
                    }
                    setDriveOpen(true);
                  }}
                >
                  <HardDriveUpload className="size-4 text-emerald-300" /> Guardar en Google Drive
                </Button>
              </div>
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-[10.5px] leading-relaxed text-zinc-500">
                <Download className="mt-0.5 size-3 shrink-0 text-zinc-500" />
                <span>
                  {selectedRows.length} seleccionada{selectedRows.length === 1 ? "" : "s"} ·{" "}
                  {totalDuplicates > 0 ? `${totalDuplicates} duplicado${totalDuplicates === 1 ? "" : "s"} omitido${totalDuplicates === 1 ? "" : "s"} · ` : ""}
                  nombre <span className="font-mono">N - apuesta - evento - monto.png</span>
                </span>
              </div>
              {warningCount > 0 ? (
                <p className="mt-2 flex items-start gap-1.5 text-[11px] leading-snug text-amber-300">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  {warningCount} fila{warningCount === 1 ? "" : "s"} con alertas. Revisa cuota, monto y payout antes de generar.
                </p>
              ) : null}
            </Panel>

            <Panel className="p-2">
              <button
                type="button"
                onClick={openSettings}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/40"
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-emerald-300">
                    <Settings2 className="size-4" />
                  </span>
                  <span className="block text-[13.5px] font-semibold text-zinc-100">Ajustes</span>
                </span>
                <LockKeyhole className="size-4 shrink-0 text-zinc-500" />
              </button>
            </Panel>
          </aside>

          <div className="min-w-0 space-y-5">
            <BetTable
              rows={rows}
              selected={new Set(rows.filter((row) => !excluded.has(row.id)).map((row) => row.id))}
              numbers={numbersById}
              onToggle={toggleRow}
              onToggleAll={toggleAll}
              onUpdate={updateField}
              onDelete={deleteRow}
              onToggleWatermark={toggleWatermark}
              onPreview={(bet) => {
                if (!ticketCreationEnabled) {
                  notify("amber", "La creación de tickets está desactivada en Ajustes.");
                  return;
                }
                const item = previewMap[bet.id];
                if (item) void openPreview(item);
                else {
                  const rowIndex = rows.findIndex((row) => row.id === bet.id);
                  const fallback: PreviewItem = {
                    id: bet.id,
                    dataUrl: "",
                    filename: ticketFileName(startNumber + Math.max(rowIndex, 0), bet),
                    watermark: hasWatermark(bet),
                    width: 1206,
                    height: 1146,
                  };
                  void openPreviewDirect(bet, fallback, setModal, notify);
                }
              }}
              onAdd={addManual}
              onClear={clearAll}
              onCopy={() => void copyTable()}
            />

            <PreviewGrid
              items={sortedPreviewItems}
              loading={previewLoading}
              status={previewStatus}
              disabled={!ticketCreationEnabled}
              onOpen={(item) => void openPreview(item)}
              onRefresh={() => void requestPreviews(selectedRows)}
            />
          </div>
        </div>
      </main>

      {busy ? (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-emerald-400/20 bg-[#07110d]/95 px-4 py-3 backdrop-blur-xl">
          <div className="mx-auto flex max-w-[1500px] items-center justify-center gap-3 text-[12px] text-emerald-200">
            <Loader2 className="size-4 animate-spin" />
            {busy.label}
          </div>
        </div>
      ) : null}

      {toast ? (
        <div
          className={cn(
            "animate-toast fixed bottom-5 right-5 z-50 flex max-w-sm items-start gap-2.5 rounded-xl border px-3.5 py-3 text-[12px] shadow-2xl backdrop-blur-xl",
            toastToneClasses[toast.tone],
          )}
        >
          {toast.tone === "red" ? (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          ) : toast.tone === "amber" ? (
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          ) : (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          )}
          <span className="leading-relaxed">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="ml-1 rounded p-0.5 text-current/70 transition-colors hover:bg-white/10 hover:text-current"
            aria-label="Cerrar aviso"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      {settingsOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
          onClick={closeSettings}
        >
          <div
            className="animate-fade-up w-full max-w-md overflow-hidden rounded-2xl border border-white/10 bg-[#0a100e] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-emerald-300">
                  {settingsUnlocked ? <Settings2 className="size-4" /> : <Lock className="size-4" />}
                </span>
                <div className="min-w-0">
                  <p className="text-[13px] font-semibold text-zinc-100">Ajustes</p>
                  <p className="truncate text-[10.5px] text-zinc-500">
                    {settingsUnlocked ? "Retraso y creación de tickets" : "Acceso protegido con contraseña"}
                  </p>
                </div>
              </div>
              <IconButton label="Cerrar ajustes" onClick={closeSettings}>
                <X className="size-4" />
              </IconButton>
            </div>

            {!settingsUnlocked ? (
              <form onSubmit={submitPassword} className="space-y-3 p-4">
                <label className="block">
                  <span className="mb-1 block text-[11px] text-zinc-400">Contraseña</span>
                  <div className="relative">
                    <input
                      autoFocus
                      type={showPassword ? "text" : "password"}
                      value={passwordInput}
                      onChange={(event) => {
                        setPasswordInput(event.target.value);
                        if (passwordError) setPasswordError(false);
                      }}
                      placeholder="••••••••"
                      autoComplete="off"
                      className={cn(
                        "h-10 w-full rounded-xl border bg-black/30 px-3 pr-10 text-[13px] text-zinc-100 outline-none transition-colors focus:border-emerald-400/45",
                        passwordError ? "border-red-400/50" : "border-white/10",
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((value) => !value)}
                      aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                      className="absolute right-1.5 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-200"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </label>
                {passwordError ? (
                  <p className="text-[11.5px] text-red-300">Contraseña incorrecta.</p>
                ) : null}
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="ghost" onClick={closeSettings}>
                    Cancelar
                  </Button>
                  <Button type="submit" variant="primary" disabled={passwordInput.length === 0}>
                    <Lock className="size-4" /> Acceder
                  </Button>
                </div>
              </form>
            ) : (
              <div className="space-y-4 p-4">
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[12.5px] font-medium text-zinc-200">Retraso entre vistas previas</p>
                        <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                          Minutos entre una imagen y la siguiente. 0 = sin retraso.
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={120}
                          step={1}
                          value={previewDelayMinutes}
                          onChange={(event) => {
                            const value = Number(event.target.value);
                            updateStoredSettings({ previewDelayMinutes: clampDelay(value) });
                          }}
                          aria-label="Minutos de retraso entre vistas previas"
                          className="h-9 w-16 rounded-lg border border-white/10 bg-black/30 px-2 text-center font-mono text-[13px] text-zinc-100 outline-none focus:border-emerald-400/45"
                        />
                        <span className="text-[11px] text-zinc-500">min</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-medium text-zinc-200">Creación de tickets</p>
                      <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                        {ticketCreationEnabled
                          ? "Activada: se generan vistas previas y descargas."
                          : "Desactivada: no se generan vistas previas ni descargas."}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={ticketCreationEnabled}
                      aria-label="Activar o desactivar creación de tickets"
                      onClick={() => {
                        const next = !ticketCreationEnabled;
                        if (!next) {
                          previewRunRef.current++;
                          setPreviewLoading(false);
                          setPreviewStatus(null);
                          setModal(null);
                        }
                        updateStoredSettings({ ticketCreationEnabled: next });
                      }}
                      className={cn(
                        "relative h-6 w-11 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50",
                        ticketCreationEnabled
                          ? "border-emerald-400/40 bg-emerald-400/80"
                          : "border-white/15 bg-white/10",
                      )}
                    >
                      <span
                        className={cn(
                          "absolute top-1/2 size-4 -translate-y-1/2 rounded-full bg-white shadow transition-all",
                          ticketCreationEnabled ? "left-[22px]" : "left-1",
                        )}
                      />
                    </button>
                  </div>
                </div>

                <div className="space-y-2 rounded-xl border border-white/[0.06] bg-black/20 p-3 text-[11px]">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-zinc-500">Modelo</span>
                    <span className="truncate font-mono text-[10.5px] text-zinc-300">{config?.model ?? "—"}</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-zinc-500">API key</span>
                    <span className={cn("inline-flex items-center gap-1.5", config?.keyConfigured ? "text-emerald-300" : "text-red-300")}>
                      <KeyRound className="size-3" />
                      {config?.keyConfigured ? "Configurada" : "No configurada"}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-zinc-500">Render</span>
                    <span className="text-zinc-300">resvg · 1206×1146</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-zinc-500">Fuentes</span>
                    <span className="text-zinc-300">4 TTF locales</span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-zinc-500">Marca de agua</span>
                    <span className="text-zinc-300">Auto &gt; $2,000 · editable</span>
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button variant="primary" onClick={closeSettings}>
                    Listo
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}

      {modal ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
          onClick={() => setModal(null)}
        >
          <div
            className="animate-fade-up flex max-h-[94vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0a100e] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-medium text-zinc-200">{modal.filename}</p>
                <div className="mt-1 flex items-center gap-2">
                  <Badge tone="neutral">1206 × 1146</Badge>
                  {modal.watermark ? (
                    <Badge tone="blue">Marca de agua</Badge>
                  ) : (
                    <Badge tone="green">Sin marca de agua</Badge>
                  )}
                  {modal.loading ? (
                    <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-500">
                      <Spinner className="size-3" /> Renderizando…
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <Button size="sm" variant="secondary" onClick={downloadModal} disabled={modal.loading}>
                  <Download className="size-3.5" /> PNG
                </Button>
                <IconButton label="Cerrar" onClick={() => setModal(null)}>
                  <X className="size-4" />
                </IconButton>
              </div>
            </div>
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-[#060a09] p-3 sm:p-5">
              {modal.dataUrl ? (
                <img
                  src={modal.dataUrl}
                  alt={modal.filename}
                  className="ticket-frame max-h-[76vh] w-auto max-w-full rounded-lg object-contain"
                />
              ) : (
                <div className="flex items-center gap-2 py-20 text-sm text-zinc-500">
                  <Loader2 className="size-4 animate-spin" /> Preparando vista previa…
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <DriveModal
        open={driveOpen}
        entries={selectedRows.map((row, index) => ({
          fields: onlyFields(row),
          filename: ticketFileName(startNumber + index, row),
        }))}
        startNumber={startNumber}
        warningCount={selectedWarningCount}
        onClose={() => setDriveOpen(false)}
        onNotify={notify}
      />
    </div>
  );
}

async function openPreviewDirect(
  bet: Bet,
  fallback: PreviewItem,
  setModal: (value: ModalState) => void,
  notify: (tone: ToastTone, text: string) => void,
) {
  setModal({ dataUrl: fallback.dataUrl, filename: fallback.filename, watermark: fallback.watermark, loading: true });
  try {
    const response = await fetch("/api/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bet, full: true }),
    });
    if (!response.ok) throw new Error(await readError(response));
    const data = (await response.json()) as { dataUrl: string; watermark: boolean };
    setModal({ dataUrl: data.dataUrl, filename: fallback.filename, watermark: data.watermark, loading: false });
  } catch (error) {
    setModal(null);
    notify("red", error instanceof Error ? error.message : String(error));
  }
}

function StatCard({
  label,
  value,
  icon,
  tone = "neutral",
}: {
  label: string;
  value: number;
  icon: ReactNode;
  tone?: "neutral" | "green" | "amber" | "blue";
}) {
  const tones = {
    neutral: "text-zinc-300",
    green: "text-emerald-300",
    amber: "text-amber-300",
    blue: "text-sky-300",
  } as const;
  return (
    <div className="rounded-xl border border-white/[0.08] bg-black/20 px-3 py-2.5 backdrop-blur">
      <div className={cn("flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em]", tones[tone])}>
        {icon}
        {label}
      </div>
      <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-white">{value}</p>
    </div>
  );
}


