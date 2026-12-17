import type { Metadata, Viewport } from "next";
import { IBM_Plex_Sans_Arabic, Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const plexArabic = IBM_Plex_Sans_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "700"],
  variable: "--font-plex-arabic",
  display: "swap",
});

export const metadata: Metadata = {
  title: "One Product Store Builder",
  description: "Turn one product into a high-converting store in Arabic or English.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * Direction is set per page on a wrapping element (see <LocaleRoot>), because
 * the builder UI and each storefront can be in different languages.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${inter.variable} ${plexArabic.variable} h-full antialiased`} suppressHydrationWarning>
      <body className="min-h-full bg-white text-zinc-900">{children}</body>
    </html>
  );
}
