import { TopBar } from "@/components/nav/TopBar";
import { LegacyHash } from "@/components/providers/LegacyHash";
import { Providers } from "@/components/providers/Providers";
import { Sheets } from "@/components/providers/Sheets";
import { PushKeeper } from "@/components/providers/PushKeeper";
import { Toast } from "@/components/ui/Toast";

/** The app, for someone who is signed in: the top bar, the page and the state they draw from. */
export default function AppLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <Providers>
      <TopBar />
      <main id="view">{children}</main>
      <Sheets />
      <Toast />
      <LegacyHash />
      <PushKeeper />
    </Providers>
  );
}
