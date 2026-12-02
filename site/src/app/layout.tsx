import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Globeyear",
  description: "Guess the year of a world map.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  );
}
