import "./globals.css";
import "@soko/ui/styles.css";
export const metadata = { title: "SokoCampus | Campus cooperative" };
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
