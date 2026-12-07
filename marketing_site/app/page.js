import styles from './page.module.css';

const domain = process.env.NEXT_PUBLIC_BASE_DOMAIN || 'restroscans.com';

export default function Page() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <span className={styles.brand}>RestroScans</span>
      </header>
      <section className={styles.hero}>
        <p className={styles.kicker}>QR menus for restaurants</p>
        <h1>Guests scan. The menu opens.</h1>
        <p>
          Each restaurant has its own address. Guests open the menu on their phone,
          and the team updates it from the staff panel.
        </p>
      </section>
      <section className={styles.grid}>
        <article>
          <h2>Menu</h2>
          <p>A QR code opens the restaurant menu. Photos, prices, and details stay on that page.</p>
        </article>
        <article>
          <h2>Staff panel</h2>
          <p>The restaurant team signs in on the same site to keep the menu up to date.</p>
        </article>
        <article>
          <h2>Plans</h2>
          <p>A restaurant starts with the menu. Ordering and other tools can be added later.</p>
        </article>
      </section>
      <footer className={styles.footer}>{domain}</footer>
    </main>
  );
}
