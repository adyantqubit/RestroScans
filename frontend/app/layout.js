import '../src/index.css';

export const metadata = {
  title: 'RestroScans',
  description: 'See the restaurant menu. Make your order.',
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
