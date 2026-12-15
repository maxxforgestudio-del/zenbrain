import type { Metadata, Viewport } from "next";
import { Pacifico, Quicksand } from "next/font/google";
import "./globals.css";

const sans = Quicksand({ variable: "--font-sans-q", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const script = Pacifico({ variable: "--font-script", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = {
  title: "ZenBrain",
  description: "A pink-cloud second brain for you and all your AIs",
  appleWebApp: { capable: true, title: "ZenBrain", statusBarStyle: "black-translucent" },
};
export const viewport: Viewport = { themeColor: "#2a0f35", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${script.variable} h-full antialiased`}>
      <body className="h-full">{children}</body>
    </html>
  );
}
