export type MandyToday = {
  pending_leads: number;
  overdue_followups: number;
  jobs_today: number;
  paid_awaiting_review: number;
  open_holes: number;
};

export type MandyNudge = {
  kind: string;
  title: string;
  body: string;
  action: string;
  href?: string;
};

export type MandyShare = {
  kind: "quote" | "invoice" | "draft";
  quoteId?: string;
  invoiceId?: string;
  customerId?: string | null;
  publicToken?: string | null;
  clientPath?: string | null;
  previewHref?: string | null;
  email?: string | null;
  phone?: string | null;
  recipient?: string | null;
  subject?: string | null;
  body?: string | null;
  pdfUrl?: string | null;
  emailReady: boolean;
  whatsappReady: boolean;
  emailSetupHint?: string | null;
  whatsappSetupHint?: string | null;
};

export type MandyCard = {
  kind: string;
  id?: string;
  title: string;
  subtitle?: string;
  meta?: string;
  amount?: string;
  status?: string;
  href?: string;
  badge?: string;
  date?: string;
  lines?: string[];
  share?: MandyShare;
  previewUrl?: string;
  designJobId?: string;
  designStatus?: string;
  pdfPath?: string;
  pngPath?: string;
};

export type MandyPending = {
  token: string;
  tool: string;
  summary: string;
  args: Record<string, unknown>;
};

export type MandyAttachmentCard = {
  id: string;
  path: string;
  name: string;
  mime: string;
  kind: "image" | "pdf";
  previewPath?: string;
  pagePaths?: string[];
  pdfText?: string;
};

export type MandyChatTurn = {
  role: "user" | "assistant";
  text: string;
  cards?: MandyCard[];
  attachments?: MandyAttachmentCard[];
  /** Working filler such as "Still on it…". Dropped when the real answer arrives. */
  filler?: boolean;
};

export const MANDY_CHIPS = [
  { id: "brief", label: "Morning brief", prompt: "Give me the morning brief" },
  { id: "holes", label: "No Open Holes", prompt: "Show No Open Holes" },
  { id: "cash", label: "Cash on hand", prompt: "What is cash on hand?" },
  { id: "client", label: "Find a client", prompt: "Find a client" },
  { id: "quote", label: "Draft a quote", prompt: "Draft a quote" },
] as const;
