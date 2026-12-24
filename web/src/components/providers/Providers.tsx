"use client";

import { ReactNode } from "react";
import { ComposerProvider } from "@/contexts/ComposerContext";
import { StateProvider } from "@/contexts/StateContext";
import { UiProvider } from "@/contexts/UiContext";

interface ProvidersProps {
  children: ReactNode;
}

export function Providers({ children }: ProvidersProps) {
  return (
    <StateProvider>
      <UiProvider>
        <ComposerProvider>{children}</ComposerProvider>
      </UiProvider>
    </StateProvider>
  );
}
