"use client";

import { createContext, useContext, type ReactNode } from "react";

const OperatorNameContext = createContext("");

export function OperatorNameProvider({
  value,
  children,
}: {
  value: string;
  children: ReactNode;
}) {
  return <OperatorNameContext.Provider value={value}>{children}</OperatorNameContext.Provider>;
}

export function useOperatorName(): string {
  return useContext(OperatorNameContext);
}
