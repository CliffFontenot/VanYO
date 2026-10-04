export const WAITLIST_NOTICES = {
  ok: {
    tone: "ok",
    text: "Te-am notat. Te anunțăm când apare o cursă pe această rută.",
  },
  contact: { tone: "error", text: "Scrie un număr de telefon sau un e-mail." },
  phone: { tone: "error", text: "Numărul de telefon nu este valid." },
  email: { tone: "error", text: "E-mailul nu este valid." },
  consent: { tone: "error", text: "Bifează acordul ca să te putem contacta." },
  note: { tone: "error", text: "Mesajul poate avea cel mult 500 de caractere." },
  rate: { tone: "error", text: "Prea multe înscrieri într-o oră. Încearcă mai târziu." },
  fail: { tone: "error", text: "Nu am putut salva înscrierea. Încearcă din nou." },
} as const;

export type WaitlistNoticeCode = keyof typeof WAITLIST_NOTICES;

export type WaitlistEntryView = {
  id: string;
  phone: string | null;
  email: string | null;
  note: string | null;
  createdLabel: string;
};

export type WaitlistRouteGroup = {
  key: string;
  routeLabel: string;
  countLabel: string;
  entries: WaitlistEntryView[];
};

export type ManualWaitlistEntry = WaitlistEntryView & {
  routeLabel: string;
};

export type ManualWaitlistGroup = {
  localityId: string;
  localityLabel: string;
  entries: ManualWaitlistEntry[];
};
