import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EnsureRider } from "@/components/ensure-rider";
import { ReceiptSheet } from "@/components/receipt-sheet";
import { readReceipt } from "@/lib/receipt";

export const metadata: Metadata = {
  title: "Confirmare de plată",
  robots: { index: false, follow: false },
};

export default async function ReceiptPage(props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const receipt = await readReceipt(id);
  if (!receipt) {
    notFound();
  }
  return (
    <>
      <EnsureRider paymentId={receipt.id} />
      <ReceiptSheet receipt={receipt} />
    </>
  );
}
