import { AddButton } from "@/components/nav/AddButton";
import { BottomNav } from "@/components/nav/BottomNav";
import { LegacyHash } from "@/components/providers/LegacyHash";
import { Providers } from "@/components/providers/Providers";
import { Sheets } from "@/components/providers/Sheets";
import { Toast } from "@/components/ui/Toast";

/** The app, for someone who is signed in: the tabs, the + button and the state they draw from. */
export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Providers>
      <main id="view" aria-live="polite">
        {children}
      </main>
      <BottomNav />
      <AddButton />
      <Sheets />
      <Toast />
      <LegacyHash />
    </Providers>
  );
}
