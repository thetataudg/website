import type { Metadata } from "next";
import { Jersey_15, Silkscreen } from "next/font/google";
import { inter } from "../fonts";
import { siteUrl } from "@/lib/siteUrl";
import styles from "./minecraft.module.css";

/// Buttons, labels and chat.
const pixel = Jersey_15({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-pixel",
  weight: "400",
});
/// The title and section headings.
const block = Silkscreen({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-block",
  weight: "700",
});

const DESCRIPTION = "The Theta Tau Delta Gamma Minecraft server. Whitelist yourself and join.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: "Theta Tau Minecraft",
  description: DESCRIPTION,
  alternates: { canonical: "/minecraft" },
  openGraph: { title: "Theta Tau Minecraft", description: DESCRIPTION, url: "/minecraft" },
  icons: { icon: "/favicon.ico", shortcut: "/favicon.ico" },
};

export default function MinecraftLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${styles.page} ${pixel.variable} ${block.variable} ${inter.variable} ${inter.className}`}>
      {children}
    </div>
  );
}
