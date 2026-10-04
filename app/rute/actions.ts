"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { clientIp } from "@/lib/drive-access";
import { todayInBucharest } from "@/lib/format";
import { pairByIds } from "@/lib/places";
import { loadPairDepartures, pairEnds } from "@/lib/route-page";
import { normalizeRomanianPhone } from "@/lib/phone-ro";
import { signUpForRoute, type WaitlistNoticeCode } from "@/lib/waitlist";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const NOTE_MAX = 500;

export async function joinRouteWaitlist(formData: FormData): Promise<void> {
  const pair = pairByIds(read(formData, "from"), read(formData, "to"));
  const back = pair ? `/rute/${pair.slug}` : "/rute";

  if (read(formData, "company_url").trim()) {
    redirect(pair ? `${back}?anunt=ok` : "/rute");
  }
  if (!pair) {
    redirect("/rute?anunt=fail");
  }
  const ends = pairEnds(pair);
  const trips = ends ? await loadPairDepartures(ends.from, ends.to, todayInBucharest()) : [];
  if (trips.length > 0) {
    redirect(back);
  }

  const phoneRaw = read(formData, "phone").trim();
  const emailRaw = read(formData, "email").trim();
  if (!phoneRaw && !emailRaw) {
    redirect(`${back}?anunt=contact`);
  }

  let phone: string | null = null;
  if (phoneRaw) {
    phone = normalizeRomanianPhone(phoneRaw);
    if (!phone) {
      redirect(`${back}?anunt=phone`);
    }
  }

  let email: string | null = null;
  if (emailRaw) {
    email = emailRaw.toLowerCase();
    if (email.length > 120 || !EMAIL.test(email)) {
      redirect(`${back}?anunt=email`);
    }
  }

  const note = cleanNote(read(formData, "note"));
  if (note === "too-long") {
    redirect(`${back}?anunt=note`);
  }
  if (read(formData, "consent") !== "yes") {
    redirect(`${back}?anunt=consent`);
  }

  let code: WaitlistNoticeCode = "fail";
  try {
    const saved = await signUpForRoute({
      fromId: pair.from.id,
      toId: pair.to.id,
      phone,
      email,
      note,
      ip: await clientIp(),
    });
    code = saved;
  } catch (error) {
    unstable_rethrow(error);
    console.error("[waitlist] signup failed");
  }
  redirect(`${back}?anunt=${code}`);
}

function read(formData: FormData, key: string): string {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function cleanNote(raw: string): string | null | "too-long" {
  const text = raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (!text) {
    return null;
  }
  if (text.length > NOTE_MAX) {
    return "too-long";
  }
  return text;
}
