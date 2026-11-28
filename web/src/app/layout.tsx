import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AddButton } from "@/components/nav/AddButton";
import { BottomNav } from "@/components/nav/BottomNav";
import { LegacyHash } from "@/components/providers/LegacyHash";
import { Providers } from "@/components/providers/Providers";
import { Sheets } from "@/components/providers/Sheets";
import { Toast } from "@/components/ui/Toast";

export const metadata: Metadata = {
  title: "Dayloop",
  description:
    "Plans your tasks into your working hours and writes them to Google Calendar",
  manifest: "/manifest.webmanifest",
  icons: {
    icon: { url: "/icon.svg", type: "image/svg+xml" },
    apple: "/icon-180.png",
  },
  // Lets the app open full screen from an iPhone home screen.
  appleWebApp: {
    capable: true,
    title: "Dayloop",
    statusBarStyle: "default",
  },
  other: {
    // Next writes the newer "mobile-web-app-capable". Older iOS reads only this one.
    "apple-mobile-web-app-capable": "yes",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#EEF1EC" },
    { media: "(prefers-color-scheme: dark)", color: "#121A18" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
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
      </body>
    </html>
  );
}
