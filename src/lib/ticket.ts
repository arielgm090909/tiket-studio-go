import { TICKET_FIELDS, type Bet, type BetFields, type TicketField } from "./types";

export const MONEY_RE = /^\$?\s*\d{1,3}(,\d{3})*(\.\d+)?$|^\$?\s*\d+(\.\d+)?$/;
export const ODDS_RE = /^[+-]\d+$/;

export function parseMoney(value: string): number | null {
  const clean = String(value ?? "")
    .trim()
    .replace(/^\$/, "")
    .replace(/,/g, "")
    .replace(/\s/g, "");
  if (!/^\d+(\.\d+)?$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isFinite(n) ? n : null;
}

export function expectedPayout(stake: number, odds: number): number | null {
  if (!Number.isFinite(stake) || !Number.isFinite(odds) || odds === 0) return null;
  const profit = odds > 0 ? (stake * odds) / 100 : (stake * 100) / Math.abs(odds);
  return stake + profit;
}

/** Devuelve el texto tal cual, sin el '$' inicial, para dibujarlo sobre el fondo. */
export function displayMoney(value: string): string {
  return String(value ?? "").trim().replace(/^\$\s*/, "");
}

export function moneyForFilename(value: string): string {
  const clean = String(value ?? "")
    .trim()
    .replace(/^\$/, "")
    .replace(/,/g, "")
    .replace(/\s/g, "");
  return clean || "0";
}

export function sanitizeName(value: string): string {
  return String(value ?? "")
    .replace(/[\\/:*?"<>|]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

export function ticketFileName(n: number, bet: BetFields): string {
  const apuesta = sanitizeName(bet.apuesta) || "apuesta";
  const evento = sanitizeName(bet.evento) || "evento";
  const monto = moneyForFilename(bet.monto);
  return `${n} - ${apuesta} - ${evento} - ${monto}.png`;
}

export function hasWatermark(bet: BetFields): boolean {
  if (typeof bet.watermark === "boolean") return bet.watermark;
  const monto = parseMoney(bet.monto);
  return monto !== null && monto > 2000;
}

export function flagsFor(bet: BetFields): string[] {
  const flags: string[] = [];

  for (const field of TICKET_FIELDS) {
    const value = String(bet[field] ?? "").trim();
    if (!value || value.toUpperCase() === "N/A") {
      flags.push(`Sin dato: ${field}`);
    }
  }

  const oddsValue = String(bet.cuota ?? "").trim();
  const oddsOk = ODDS_RE.test(oddsValue);
  if (oddsValue && !oddsOk) flags.push("Cuota inválida");

  const apuestaValue = String(bet.apuesta ?? "").trim();
  const mercadoValue = String(bet.mercado ?? "").trim();
  const tieneLinea = /[+-]\d+(?:\.\d+)?$/.test(apuestaValue);
  if (
    apuestaValue &&
    /(SPREAD|RUN LINE|PUCK LINE|HANDICAP)/i.test(mercadoValue) &&
    !tieneLinea
  ) {
    flags.push("Posible spread faltante");
  }

  const montoOk = MONEY_RE.test(String(bet.monto ?? "").trim());
  if (String(bet.monto ?? "").trim() && !montoOk) flags.push("Monto inválido");

  const gananciaOk = MONEY_RE.test(String(bet.ganancia ?? "").trim());
  if (String(bet.ganancia ?? "").trim() && !gananciaOk) flags.push("Ganancia inválida");

  if (oddsOk && montoOk && gananciaOk) {
    const stake = parseMoney(bet.monto);
    const payout = parseMoney(bet.ganancia);
    const odds = Number(oddsValue);
    const expected = stake === null ? null : expectedPayout(stake, odds);
    if (payout !== null && expected !== null && Math.abs(expected - payout) > 0.02) {
      flags.push("Payout no coincide");
    }
  }

  return [...new Set(flags)];
}

export function isValidBetFields(bet: BetFields): boolean {
  return flagsFor(bet).length === 0;
}

export function betKey(bet: BetFields): string {
  return TICKET_FIELDS.map((f) => String(bet[f] ?? "").trim()).join("\u0001");
}

export function dedupeBets<T extends BetFields>(bets: T[]): { unique: T[]; removed: number } {
  const seen = new Set<string>();
  const unique: T[] = [];
  let removed = 0;
  for (const bet of bets) {
    const key = betKey(bet);
    if (seen.has(key)) {
      removed++;
      continue;
    }
    seen.add(key);
    unique.push(bet);
  }
  return { unique, removed };
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `bet_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

export function emptyBet(source = "manual"): Bet {
  return {
    id: newId(),
    source,
    apuesta: "",
    mercado: "",
    evento: "",
    cuota: "",
    monto: "",
    ganancia: "",
  };
}

export function normalizeBetFields(input: Partial<BetFields> | Record<string, unknown>): BetFields {
  const out = {} as BetFields;
  for (const field of TICKET_FIELDS) {
    const raw = (input as Record<string, unknown>)[field];
    out[field] = typeof raw === "string" ? raw.trim() : raw === null || raw === undefined ? "" : String(raw);
  }
  const watermark = (input as Record<string, unknown>).watermark;
  if (typeof watermark === "boolean") out.watermark = watermark;
  return out;
}

export function fieldLabel(field: TicketField): string {
  const labels: Record<TicketField, string> = {
    apuesta: "Apuesta",
    mercado: "Mercado",
    evento: "Evento",
    cuota: "Cuota",
    monto: "Monto",
    ganancia: "Ganancia",
  };
  return labels[field];
}
