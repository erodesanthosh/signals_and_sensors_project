import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SP22 | AM & FM Modulation-Demodulation Workbench",
  description:
    "Project SP22 (Team 25f2100084): Real-time client-side DSP workbench for AM (DSB-FC, DSB-SC, SSB-Hilbert) and FM modulation-demodulation, spectrum analysis, and SNR metrics.",
};

export const viewport: Viewport = {
  themeColor: "#06090f",
  colorScheme: "dark",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full bg-[#06090f] antialiased`}
      style={{ colorScheme: "dark", backgroundColor: "#06090f" }}
    >
      <body className="min-h-full flex flex-col bg-[#06090f] text-slate-100 selection:bg-sky-500/30 selection:text-sky-100">
        {children}
      </body>
    </html>
  );
}
