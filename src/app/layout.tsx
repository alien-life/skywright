import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// Jost (SIL Open Font License, see fonts/jost-LICENSE.txt), served from this app: no font CDN.
const jost = localFont({ src: "./fonts/jost.woff2", variable: "--font-jost", weight: "100 900", display: "swap" });

export const metadata: Metadata = {
  title: "SkyboxGen",
  description: "Describe a place and get a seamless 360° skybox, ready for Roblox, Unity or Unreal.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`h-full ${jost.variable}`}>
      <body className="min-h-full font-sans text-base antialiased">{children}</body>
    </html>
  );
}
