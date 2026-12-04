import { Link } from 'react-router-dom';
import { Coffee } from 'lucide-react';
import { Logo } from './ui';

const ANCODE = 'https://www.ancode.space';
const SUPPORT = 'https://www.supportkori.com/smabtahinoor';

/** Footer for the home and legal pages: who makes Openroom, legal links, support. */
export function SiteFooter() {
  return (
    <footer className="hx-foot">
      <div className="hx-foot-brand">
        <Logo size={20} dark withText={false} />
        <span>
          Openroom is an{' '}
          <a href={ANCODE} target="_blank" rel="noreferrer">
            AnCode
          </a>{' '}
          product
        </span>
      </div>
      <nav className="hx-foot-links" aria-label="Legal">
        <Link to="/privacy">Privacy</Link>
        <Link to="/terms">Terms</Link>
      </nav>
      <a className="hx-coffee" href={SUPPORT} target="_blank" rel="noreferrer">
        <Coffee size={16} aria-hidden="true" /> Buy me a coffee
      </a>
    </footer>
  );
}
