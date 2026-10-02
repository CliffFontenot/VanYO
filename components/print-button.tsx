"use client";

export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="no-print mt-4 inline-flex h-12 w-full items-center justify-center rounded-xl bg-pine text-base font-semibold text-paper hover:bg-pine-deep print:hidden"
    >
      Printează
    </button>
  );
}
