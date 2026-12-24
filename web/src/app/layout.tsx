import type { Metadata, Viewport } from "next";
import "@fontsource-variable/instrument-sans";
import "./globals.css";

export const metadata: Metadata = {
  title: "Dayloop",
  description:
    "Plans your tasks into your working hours and writes them to Google Calendar",
  manifest: "/manifest.webmanifest",
  // See also robots.ts.
  robots: { index: false, follow: false },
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
    { media: "(prefers-color-scheme: light)", color: "#FFFFFF" },
    { media: "(prefers-color-scheme: dark)", color: "#16181D" },
  ],
};

// Only what every page shares. The app itself, with its tabs and its state,
// is in (app)/layout.tsx; the signed-out pages are in (auth)/layout.tsx.
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
