import { getApps, initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User,
} from "firebase/auth";
import firebaseConfig from "../../firebase-applet-config.json";

export const DRIVE_SCOPES = ["https://www.googleapis.com/auth/drive.file"] as const;

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);
const auth = getAuth(app);

let isSigningIn = false;
// Token cached strictly in memory (never localStorage or sessionStorage).
let cachedAccessToken: string | null = null;

function createProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  for (const scope of DRIVE_SCOPES) {
    provider.addScope(scope);
  }
  provider.setCustomParameters({ prompt: "consent select_account" });
  return provider;
}

export class DriveAuthError extends Error {
  constructor(
    message = "Tu sesión no tiene permisos suficientes para Google Drive. Vuelve a iniciar sesión y marca el permiso de Google Drive.",
  ) {
    super(message);
    this.name = "DriveAuthError";
  }
}

export function initDriveAuth(
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthCleared?: (user: User | null) => void,
) {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user && cachedAccessToken) {
      onAuthSuccess?.(user, cachedAccessToken);
      return;
    }
    if (!isSigningIn) {
      cachedAccessToken = null;
      onAuthCleared?.(user);
    }
  });
}

async function verifyDriveScope(accessToken: string): Promise<boolean> {
  try {
    const res = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
    );
    if (!res.ok) return true;
    const data = (await res.json()) as { scope?: string };
    const scopes = (data.scope ?? "").split(/\s+/).filter(Boolean);
    return (
      scopes.includes("https://www.googleapis.com/auth/drive.file") ||
      scopes.includes("https://www.googleapis.com/auth/drive")
    );
  } catch {
    return true;
  }
}

export async function signInGoogleDrive(): Promise<{ user: User; accessToken: string }> {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, createProvider());
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("No se pudo obtener el permiso de acceso de Google Drive.");
    }
    const hasScope = await verifyDriveScope(credential.accessToken);
    if (!hasScope) {
      cachedAccessToken = null;
      throw new DriveAuthError(
        "No se otorgó permiso para Google Drive. Vuelve a pulsar «Sign in with Google» y asegúrate de marcar la casilla de Google Drive.",
      );
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
}

export function getCachedDriveToken(): string | null {
  return cachedAccessToken;
}

export function clearCachedDriveToken(): void {
  cachedAccessToken = null;
}

export async function signOutGoogleDrive(): Promise<void> {
  await auth.signOut();
  cachedAccessToken = null;
}

export function extractFolderIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const folderUrlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderUrlMatch?.[1]) return folderUrlMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  return null;
}

export type DriveFolder = {
  id: string;
  name: string;
  webViewLink: string;
};

async function readDriveErrorDetails(response: Response): Promise<{ message: string; reason: string }> {
  try {
    const json = (await response.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string }> };
    };
    const message = json?.error?.message ?? `Error ${response.status} en Google Drive`;
    const reason = json?.error?.errors?.[0]?.reason ?? "";
    return { message, reason };
  } catch {
    return { message: `Error ${response.status} en Google Drive`, reason: "" };
  }
}

function isScopeOrAuthError(status: number, message: string, reason: string): boolean {
  if (status === 401) return true;
  if (status === 403) {
    return /insufficient authentication scopes|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions/i.test(
      `${message} ${reason}`,
    );
  }
  return false;
}

async function assertDriveOk(response: Response, fallbackMessage?: string): Promise<void> {
  if (response.ok) return;
  const { message, reason } = await readDriveErrorDetails(response);
  if (isScopeOrAuthError(response.status, message, reason)) {
    clearCachedDriveToken();
    throw new DriveAuthError(
      "Tu sesión no tiene permisos para crear carpetas y subir archivos en Google Drive. Vuelve a iniciar sesión y marca la casilla de Google Drive.",
    );
  }
  throw new Error(fallbackMessage || message);
}

function escapeDriveQueryValue(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("'", "\\'");
}

export async function resolveOrCreateFolder(
  accessToken: string,
  folderName: string,
  optionalFolderInput = "",
): Promise<DriveFolder> {
  const headers = { Authorization: `Bearer ${accessToken}` };
  const explicitId = extractFolderIdFromInput(optionalFolderInput);

  if (optionalFolderInput.trim() && !explicitId) {
    throw new Error("El enlace o ID de la carpeta no es válido.");
  }

  if (explicitId) {
    const getRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(explicitId)}?fields=id,name,mimeType,webViewLink,trashed&supportsAllDrives=true`,
      { headers },
    );
    await assertDriveOk(
      getRes,
      "No se pudo acceder a esa carpeta. Con el permiso limitado de la app, deja este campo vacío para crear/usar una carpeta nueva en tu Drive.",
    );
    const existing = (await getRes.json()) as {
      id: string;
      name: string;
      mimeType: string;
      webViewLink?: string;
      trashed?: boolean;
    };
    if (existing.trashed) {
      throw new Error("La carpeta indicada está en la papelera.");
    }
    if (existing.mimeType !== "application/vnd.google-apps.folder") {
      throw new Error("El enlace indicado no corresponde a una carpeta de Google Drive.");
    }
    return {
      id: existing.id,
      name: existing.name,
      webViewLink: existing.webViewLink || `https://drive.google.com/drive/folders/${existing.id}`,
    };
  }

  const cleanName = folderName.trim() || "Ticket Studio";
  const query = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQueryValue(cleanName)}' and trashed = false`;
  const searchUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink)&pageSize=5`;

  const searchRes = await fetch(searchUrl, { headers });
  await assertDriveOk(searchRes);
  const data = (await searchRes.json()) as {
    files?: Array<{ id: string; name: string; webViewLink?: string }>;
  };
  const match = data.files?.[0];
  if (match) {
    return {
      id: match.id,
      name: match.name,
      webViewLink: match.webViewLink || `https://drive.google.com/drive/folders/${match.id}`,
    };
  }

  const createRes = await fetch(
    "https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink",
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: cleanName,
        mimeType: "application/vnd.google-apps.folder",
      }),
    },
  );
  await assertDriveOk(createRes);
  const created = (await createRes.json()) as { id: string; name: string; webViewLink?: string };
  return {
    id: created.id,
    name: created.name,
    webViewLink: created.webViewLink || `https://drive.google.com/drive/folders/${created.id}`,
  };
}

export async function makeFolderPublic(
  accessToken: string,
  folderId: string,
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}/permissions?fields=id&supportsAllDrives=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        role: "reader",
        type: "anyone",
      }),
    },
  );
  if (!res.ok) {
    const { message, reason } = await readDriveErrorDetails(res);
    if (isScopeOrAuthError(res.status, message, reason)) {
      clearCachedDriveToken();
      throw new DriveAuthError(
        "Tu sesión no tiene permisos para compartir la carpeta en Google Drive. Vuelve a iniciar sesión y marca la casilla de Google Drive.",
      );
    }
    return { ok: false, error: message };
  }
  return { ok: true };
}

export async function uploadPngToDrive(
  accessToken: string,
  folderId: string,
  filename: string,
  pngBlob: Blob,
): Promise<{ id: string; name: string; webViewLink?: string }> {
  const boundary = `ticket_studio_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metadata = JSON.stringify({
    name: filename,
    mimeType: "image/png",
    parents: [folderId],
  });
  const encoder = new TextEncoder();
  const preamble = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: image/png\r\n\r\n`,
  );
  const fileBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const closing = encoder.encode(`\r\n--${boundary}--`);

  const body = new Blob([preamble, fileBytes, closing], {
    type: `multipart/related; boundary=${boundary}`,
  });

  const res = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body,
    },
  );
  await assertDriveOk(res);
  return (await res.json()) as { id: string; name: string; webViewLink?: string };
}
