import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Đặt phòng khách sạn | Hệ thống quản lý khách sạn",
  description:
    "Trang đặt phòng khách sạn trực tuyến. Kiểm tra phòng trống, xem giá và đặt phòng nhanh chóng.",
  openGraph: {
    title: "Đặt phòng khách sạn",
    description: "Website đặt phòng trực tuyến",
    type: "website",
    locale: "vi_VN",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi" className="scroll-smooth" suppressHydrationWarning>
      <body className={`${inter.variable} font-sans antialiased`} suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
}
