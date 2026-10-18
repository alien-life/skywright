import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SkyboxGen",
  description: "Prompt -> six coherent cube faces -> seamless equirectangular skybox",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full">
      <body className="h-full font-sans text-sm antialiased">{children}</body>
    </html>
  );
}
