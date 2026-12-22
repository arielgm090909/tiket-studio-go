export const TICKET_FIELDS = [
  "apuesta",
  "mercado",
  "evento",
  "cuota",
  "monto",
  "ganancia",
] as const;

export type TicketField = (typeof TICKET_FIELDS)[number];

export type BetFields = Record<TicketField, string> & {
  /** Override manual: true = con marca, false = sin marca. Si falta, se usa monto > 2000. */
  watermark?: boolean;
};

export type Bet = BetFields & {
  id: string;
  source: string;
  thumbnail?: string;
  flags?: string[];
};

export type ExtractedResult = {
  index: number;
  source: string;
  thumbnail?: string;
  bets: BetFields[];
  error?: string;
};

export type PreviewItem = {
  id: string;
  dataUrl: string;
  filename: string;
  watermark: boolean;
  width: number;
  height: number;
};
