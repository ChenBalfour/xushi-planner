import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "叙时",
  description: "安排学校截止事项、实习日程和自主学习。",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
