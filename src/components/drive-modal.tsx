import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import JSZip from "jszip";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderPlus,
  Globe,
  HardDriveUpload,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  X,
} from "lucide-react";
import {
  DriveAuthError,
  initDriveAuth,
  makeFolderPublic,
  resolveOrCreateFolder,
  signInGoogleDrive,
  signOutGoogleDrive,
  uploadPngToDrive,
} from "../lib/google-drive";
import { cn } from "../lib/cn";
import type { BetFields } from "../lib/types";
import { Badge, Button, IconButton } from "./ui";

type DriveTicketEntry = {
  fields: BetFields;
  filename: string;
};

type UploadResult = {
  folderName: string;
  folderUrl: string;
  isPublic: boolean;
  publicWarning?: string;
  uploadedCount: number;
  failed: Array<{ filename: string; error: string }>;
};

function GoogleMark() {
  return (
    <svg
      version="1.1"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 48 48"
      className="size-[18px] shrink-0"
      aria-hidden="true"
    >
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

function GoogleSignInButton({
  label,
  loading,
  onClick,
}: {
  label: string;
  loading: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className="inline-flex h-11 w-full items-center justify-center gap-3 rounded-xl border border-zinc-300/90 bg-white px-4 text-sm font-medium text-zinc-900 shadow-sm transition-all hover:bg-zinc-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading ? <Loader2 className="size-4 animate-spin text-zinc-600" /> : <GoogleMark />}
      <span>{label}</span>
    </button>
  );
}

async function readApiError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // Fallback below.
  }
  return `Error ${response.status} al generar tickets.`;
}

export default function DriveModal({
  open,
  entries,
  startNumber,
  warningCount,
  onClose,
  onNotify,
}: {
  open: boolean;
  entries: DriveTicketEntry[];
  startNumber: number;
  warningCount: number;
  onClose: () => void;
  onNotify: (tone: "green" | "red" | "amber" | "blue", text: string) => void;
}) {
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [folderName, setFolderName] = useState("Ticket Studio");
  const [folderLink, setFolderLink] = useState("");
  const [makePublic, setMakePublic] = useState(true);

  const [confirming, setConfirming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progressLabel, setProgressLabel] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const unsubscribe = initDriveAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setIsCheckingAuth(false);
      },
      () => {
        setUser(null);
        setToken(null);
        setIsCheckingAuth(false);
      },
    );
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!open) {
      setConfirming(false);
      setUploadError(null);
      setAuthError(null);
      setResult(null);
      setCopied(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !uploading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, uploading, onClose]);

  if (!open) return null;

  const needsAuth = !user || !token;

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    setUploadError(null);
    try {
      const signedIn = await signInGoogleDrive();
      setUser(signedIn.user);
      setToken(signedIn.accessToken);
    } catch (error) {
      if (error instanceof DriveAuthError) {
        setUser(null);
        setToken(null);
        setAuthError(error.message);
      } else {
        setAuthError("No se completó el inicio de sesión. Permite ventanas emergentes e inténtalo de nuevo.");
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutGoogleDrive();
    setUser(null);
    setToken(null);
    setConfirming(false);
    setResult(null);
    setUploadError(null);
  };

  const handleUploadConfirmed = async () => {
    if (!token || entries.length === 0) return;
    setUploading(true);
    setUploadError(null);
    setResult(null);

    try {
      setProgressLabel(`Preparando ${entries.length} ticket${entries.length === 1 ? "" : "s"} PNG…`);
      const ticketsRes = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bets: entries.map((entry) => entry.fields),
          startNumber,
        }),
      });
      if (!ticketsRes.ok) {
        throw new Error(await readApiError(ticketsRes));
      }

      const zipBlob = await ticketsRes.blob();
      const zip = await JSZip.loadAsync(zipBlob);
      const files: Array<{ filename: string; blob: Blob }> = [];
      for (const [name, zipEntry] of Object.entries(zip.files)) {
        if (zipEntry.dir) continue;
        const blob = await zipEntry.async("blob");
        files.push({ filename: name, blob });
      }
      if (files.length === 0) {
        throw new Error("No se generaron imágenes para subir.");
      }

      setProgressLabel("Preparando carpeta en Google Drive…");
      const folder = await resolveOrCreateFolder(token, folderName, folderLink);

      let isPublic = false;
      let publicWarning: string | undefined;
      if (makePublic) {
        setProgressLabel("Configurando permiso público de lectura…");
        const perm = await makeFolderPublic(token, folder.id);
        if (perm.ok) {
          isPublic = true;
        } else {
          publicWarning = `La carpeta se creó, pero no se pudo hacer pública: ${perm.error ?? "permiso denegado"}`;
        }
      }

      let uploadedCount = 0;
      const failed: Array<{ filename: string; error: string }> = [];

      for (let i = 0; i < files.length; i++) {
        const item = files[i];
        setProgressLabel(`Subiendo ${i + 1} de ${files.length}…`);
        try {
          await uploadPngToDrive(token, folder.id, item.filename, item.blob);
          uploadedCount++;
        } catch (err) {
          if (err instanceof DriveAuthError) throw err;
          failed.push({
            filename: item.filename,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      }

      const finalResult: UploadResult = {
        folderName: folder.name,
        folderUrl: folder.webViewLink,
        isPublic,
        publicWarning,
        uploadedCount,
        failed,
      };
      setResult(finalResult);
      setConfirming(false);

      if (failed.length === 0 && uploadedCount > 0) {
        onNotify(
          "green",
          `${uploadedCount} ticket${uploadedCount === 1 ? "" : "s"} guardado${uploadedCount === 1 ? "" : "s"} en Google Drive (${folder.name}).`,
        );
      } else if (uploadedCount > 0) {
        onNotify("amber", `Se subieron ${uploadedCount} tickets; ${failed.length} fallaron.`);
      } else {
        onNotify("red", "No se pudo subir ningún ticket a Google Drive.");
      }
    } catch (error) {
      if (error instanceof DriveAuthError) {
        setUser(null);
        setToken(null);
        setConfirming(false);
        setAuthError(error.message);
      } else {
        setUploadError(error instanceof Error ? error.message : String(error));
        setConfirming(false);
      }
    } finally {
      setUploading(false);
      setProgressLabel(null);
    }
  };

  const handleCopyLink = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      onNotify("green", "Enlace de la carpeta copiado.");
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotify("red", "No se pudo copiar el enlace.");
    }
  };

  const targetLabel = folderLink.trim() ? "la carpeta indicada" : `“${folderName.trim() || "Ticket Studio"}”`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md sm:p-6"
      onClick={() => {
        if (!uploading) onClose();
      }}
    >
      <div
        className="animate-fade-up w-full max-w-lg overflow-hidden rounded-2xl border border-white/10 bg-[#0a100e] shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-emerald-300">
              <HardDriveUpload className="size-4" />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold text-zinc-100">Guardar en Google Drive</p>
              <p className="truncate text-[11px] text-zinc-500">
                {entries.length} ticket{entries.length === 1 ? "" : "s"} seleccionado{entries.length === 1 ? "" : "s"} · PNG 1206 × 1146
              </p>
            </div>
          </div>
          <IconButton label="Cerrar" onClick={onClose} disabled={uploading}>
            <X className="size-4" />
          </IconButton>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {isCheckingAuth ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
              <Loader2 className="size-4 animate-spin text-emerald-300" />
              Comprobando sesión de Google…
            </div>
          ) : needsAuth ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-[12px] leading-relaxed text-zinc-300">
                <p>
                  Inicia sesión con tu cuenta de Google —o elige cualquier otra cuenta— para crear una carpeta en
                  Google Drive y subir tus tickets PNG generados.
                </p>
                <p className="mt-2 text-[11px] text-zinc-500">
                  La app solo accede a los archivos y carpetas que crea para ti, nunca a tus demás documentos.
                </p>
              </div>
              {authError ? (
                <p className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2.5 text-[11.5px] text-red-200">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>{authError}</span>
                </p>
              ) : null}
              <GoogleSignInButton
                label="Sign in with Google"
                loading={isSigningIn}
                onClick={() => void handleSignIn()}
              />
            </div>
          ) : result ? (
            <div className="space-y-4">
              <div
                className={cn(
                  "rounded-xl border p-4",
                  result.failed.length === 0
                    ? "border-emerald-400/25 bg-emerald-400/[0.06]"
                    : "border-amber-400/25 bg-amber-400/[0.06]",
                )}
              >
                <div className="flex items-start gap-2.5">
                  <CheckCircle2
                    className={cn(
                      "mt-0.5 size-5 shrink-0",
                      result.failed.length === 0 ? "text-emerald-300" : "text-amber-300",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-white">
                      {result.uploadedCount} ticket{result.uploadedCount === 1 ? "" : "s"} guardado{result.uploadedCount === 1 ? "" : "s"} en “{result.folderName}”
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {result.isPublic ? (
                        <Badge tone="green">
                          <Globe className="size-3" /> Carpeta pública (lectura con enlace)
                        </Badge>
                      ) : (
                        <Badge tone="neutral">
                          <Lock className="size-3" /> Carpeta privada
                        </Badge>
                      )}
                    </div>
                    {result.publicWarning ? (
                      <p className="mt-2 text-[11px] text-amber-200">{result.publicWarning}</p>
                    ) : null}
                  </div>
                </div>
              </div>

              {result.failed.length > 0 ? (
                <div className="rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-[11px] text-red-200">
                  <p className="font-medium">No se pudieron subir {result.failed.length} archivo(s):</p>
                  <ul className="mt-1.5 space-y-1">
                    {result.failed.slice(0, 5).map((item) => (
                      <li key={item.filename} className="truncate">
                        {item.filename}: {item.error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div className="flex flex-col gap-2 sm:flex-row">
                <a
                  href={result.folderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-sm font-medium text-emerald-950 transition-all hover:bg-emerald-300"
                >
                  <ExternalLink className="size-4" /> Abrir carpeta
                </a>
                <Button variant="secondary" onClick={() => void handleCopyLink(result.folderUrl)}>
                  {copied ? <Check className="size-4 text-emerald-300" /> : <Copy className="size-4" />}
                  {copied ? "Copiado" : "Copiar enlace"}
                </Button>
              </div>

              <div className="flex justify-end">
                <Button variant="ghost" size="sm" onClick={onClose}>
                  Cerrar
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.025] px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-[12px] font-medium text-zinc-100">
                    {user.displayName || "Cuenta de Google"}
                  </p>
                  <p className="truncate text-[11px] text-zinc-400">{user.email}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={uploading || isSigningIn}
                    onClick={() => void handleSignIn()}
                    title="Cambiar a otra cuenta de Google"
                  >
                    <RefreshCw className="size-3.5" /> Cambiar
                  </Button>
                  <IconButton
                    label="Cerrar sesión de Google"
                    onClick={() => void handleSignOut()}
                    disabled={uploading}
                  >
                    <LogOut className="size-3.5" />
                  </IconButton>
                </div>
              </div>

              <div className="space-y-3">
                <label className="block">
                  <span className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-medium text-zinc-200">
                    <FolderPlus className="size-3.5 text-emerald-300" /> Nombre de la carpeta
                  </span>
                  <input
                    type="text"
                    value={folderName}
                    onChange={(event) => {
                      setFolderName(event.target.value);
                      setConfirming(false);
                    }}
                    disabled={uploading || Boolean(folderLink.trim())}
                    placeholder="Ticket Studio"
                    className="h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 text-[13px] text-zinc-100 outline-none focus:border-emerald-400/45 disabled:opacity-50"
                  />
                </label>

                <label className="block">
                  <span className="mb-1.5 block text-[11.5px] font-medium text-zinc-300">
                    Enlace o ID de carpeta existente <span className="text-zinc-500">(opcional)</span>
                  </span>
                  <input
                    type="text"
                    value={folderLink}
                    onChange={(event) => {
                      setFolderLink(event.target.value);
                      setConfirming(false);
                    }}
                    disabled={uploading}
                    placeholder="https://drive.google.com/drive/folders/..."
                    className="h-10 w-full rounded-xl border border-white/10 bg-black/30 px-3 font-mono text-[11.5px] text-zinc-200 outline-none focus:border-emerald-400/45"
                  />
                  <span className="mt-1 block text-[10.5px] leading-relaxed text-zinc-500">
                    Si lo dejas vacío, se crea o reutiliza la carpeta en la cuenta conectada. Para carpetas existentes,
                    deben haber sido creadas con esta app.
                  </span>
                </label>

                <div className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-200">
                      <Globe className="size-3.5 text-emerald-300" /> Hacer carpeta pública
                    </p>
                    <p className="mt-0.5 text-[10.5px] leading-relaxed text-zinc-500">
                      Cualquier persona con el enlace podrá ver y descargar los tickets de esa carpeta.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={makePublic}
                    aria-label="Hacer carpeta pública"
                    disabled={uploading}
                    onClick={() => {
                      setMakePublic((prev) => !prev);
                      setConfirming(false);
                    }}
                    className={cn(
                      "relative h-6 w-11 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400/50 disabled:opacity-50",
                      makePublic
                        ? "border-emerald-400/40 bg-emerald-400/80"
                        : "border-white/15 bg-white/10",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-1/2 size-4 -translate-y-1/2 rounded-full bg-white shadow transition-all",
                        makePublic ? "left-[22px]" : "left-1",
                      )}
                    />
                  </button>
                </div>
              </div>

              {warningCount > 0 ? (
                <p className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-3 py-2 text-[11px] text-amber-200">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  Hay {warningCount} fila{warningCount === 1 ? "" : "s"} con alertas. Puedes revisarlas antes de subir.
                </p>
              ) : null}

              {uploadError ? (
                <p className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2.5 text-[11.5px] text-red-200">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>{uploadError}</span>
                </p>
              ) : null}

              {confirming ? (
                <div className="rounded-xl border border-emerald-400/30 bg-emerald-400/[0.06] p-3 text-[11.5px] leading-relaxed text-emerald-100">
                  <p className="font-medium">Confirmar subida a Google Drive</p>
                  <p className="mt-1 text-emerald-100/85">
                    Se subirán <strong>{entries.length}</strong> ticket{entries.length === 1 ? "" : "s"} PNG en{" "}
                    <strong>{targetLabel}</strong> dentro de <strong>{user.email}</strong>
                    {makePublic ? " y la carpeta se compartirá como pública (solo lectura)." : " como carpeta privada."}
                  </p>
                </div>
              ) : null}

              {progressLabel ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.05] px-3 py-2.5 text-[12px] text-emerald-200">
                  <Loader2 className="size-4 animate-spin shrink-0" />
                  <span>{progressLabel}</span>
                </div>
              ) : null}

              <div className="flex items-center justify-end gap-2">
                <Button variant="secondary" onClick={confirming ? () => setConfirming(false) : onClose} disabled={uploading}>
                  Cancelar
                </Button>
                {confirming ? (
                  <Button
                    variant="primary"
                    loading={uploading}
                    disabled={entries.length === 0 || uploading}
                    onClick={() => void handleUploadConfirmed()}
                  >
                    <HardDriveUpload className="size-4" /> Confirmar y subir
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    disabled={entries.length === 0 || uploading}
                    onClick={() => setConfirming(true)}
                  >
                    <HardDriveUpload className="size-4" /> Guardar {entries.length} ticket{entries.length === 1 ? "" : "s"}
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
