import type { Metadata, Viewport } from "next";
import { AuthProvider } from "@/modules/core/auth-context";
import { ServiceWorkerRegister } from "@/modules/core/components/ServiceWorkerRegister";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "StudentPulse",
    template: "%s | StudentPulse",
  },
  description:
    "Updates, places, inter-campus transport fares, and student voice for EBSU. Unofficial student app.",
  applicationName: "StudentPulse",
};

export const viewport: Viewport = {
  themeColor: "#262C6B",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full">
      <body className="min-h-full bg-[var(--bg)] text-[var(--text)] antialiased">
        <AuthProvider>
          {children}
          <ServiceWorkerRegister />
        </AuthProvider>
      </body>
    </html>
  );
}
