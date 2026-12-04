import { Check, ExternalLink, Sparkles } from 'lucide-react';
import { Dialog } from './ui';
import { PRO_PERIOD, PRO_PRICE, PRO_URL } from '../lib/pro';

export const PRO_FEATURES = [
  { title: 'AI meeting notes', sub: 'A live transcript, then a summary with decisions and action items, written by Google Gemini' },
  { title: 'Shared whiteboard', sub: 'Sketch and explain together, live, with everyone in the call' },
  { title: 'Everything in Free', sub: 'Unlimited meeting length, HD video, noise cancellation, recording' },
];

export function ProBadge({ className = '' }) {
  return <span className={`pro-badge ${className}`}>Pro</span>;
}

/** What Pro adds, and the way to buy it. `reason` says what the person just tried to do. */
export function ProDialog({ open, onClose, reason, signedIn = true }) {
  return (
    <Dialog open={open} onClose={onClose} title="Openroom Pro" dark className="pro-dialog">
      {reason && <p className="pro-reason">{reason}</p>}
      <div className="pro-price">
        <strong>{PRO_PRICE}</strong>
        <span>per {PRO_PERIOD}</span>
      </div>
      <ul className="pro-list">
        {PRO_FEATURES.map((f) => (
          <li key={f.title}>
            <Check size={18} />
            <span>
              <strong>{f.title}</strong>
              <small>{f.sub}</small>
            </span>
          </li>
        ))}
      </ul>
      <a className="pro-buy" href={PRO_URL} target="_blank" rel="noreferrer">
        <Sparkles size={18} /> Get Pro for {PRO_PRICE}
        <ExternalLink size={15} />
      </a>
      <p className="pro-fine">
        {signedIn
          ? 'When you pay, enter the email address you sign in to Openroom with. Pro is switched on for that account once the payment is confirmed. Then rejoin the meeting to use it.'
          : 'Sign in with Google first. When you pay, enter that same email address so Pro can be switched on for your account.'}{' '}
        In a meeting, one Pro member is enough: everyone in the call can use the whiteboard and read the notes.
      </p>
    </Dialog>
  );
}
