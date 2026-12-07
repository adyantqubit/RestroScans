import './globals.css';

export const metadata = {
  title: 'RestroScans',
  description: 'QR menus for restaurants. Guests scan, and the menu opens.',
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
