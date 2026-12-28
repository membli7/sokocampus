import "./globals.css";
import "@soko/ui/styles.css";
export const viewport = { themeColor: "#104b38" };
export const metadata = {
  icons: { apple: "/campus-192.png" },
  title: "SokoCampus | Campus cooperative",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
