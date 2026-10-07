"use client";

export function PrintButton({ label = "Printează" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand text-base font-semibold text-white hover:bg-brand-deep print:hidden"
    >
      {label}
    </button>
  );
}
