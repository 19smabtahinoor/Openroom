import { AudioLines, Check, Clock, ExternalLink, FileText, Lock, MonitorUp, PenLine } from 'lucide-react';
import { PAYWALL, PRO_PERIOD, PRO_PRICE, PRO_URL } from '../lib/pro';
import { ProBadge } from './Pro';

const FEATURES = [
  { icon: Clock, title: 'No time limit', text: 'A room stays open for as long as someone is in it. No 40- or 60-minute cutoff, on any plan.' },
  { icon: Lock, title: 'Private by design', text: 'Audio and video go straight between participants, encrypted. Nothing is recorded on our servers.' },
  { icon: AudioLines, title: 'AI noise cancellation', text: 'Fans, keyboards and street noise are removed on your device before anyone hears them.' },
  { icon: MonitorUp, title: 'Share, record, caption', text: 'Present a screen or a tab with its sound, record to your own computer, and turn on live captions.' },
  { icon: PenLine, title: 'Shared whiteboard', text: 'Sketch an idea while you talk. Everyone sees each stroke as it’s drawn, and you can save it as an image.', pro: true },
  { icon: FileText, title: 'AI meeting notes', text: 'A live transcript of the call, then a summary with the decisions and action items, written by Google Gemini.', pro: true },
];

export function Features() {
  return (
    <section className="hx-band" id="features" aria-labelledby="features-title">
      <div className="hx-band-head">
        <h2 id="features-title">Everything a meeting needs, in a browser tab</h2>
        <p>Open a link and talk. There's nothing to install, for you or for the people you invite.</p>
      </div>
      <ul className="hx-features">
        {FEATURES.map((f) => (
          <li key={f.title}>
            <span className="hx-feature-icon">
              <f.icon size={20} />
            </span>
            <h3>
              {f.title}
              {f.pro && PAYWALL && <ProBadge />}
            </h3>
            <p>{f.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

const FREE = ['Unlimited meetings of any length', 'HD video, screen sharing and chat', 'AI noise cancellation', 'Live captions and local recording'];
const PRO = ['Shared whiteboard for the whole call', 'AI meeting notes and summaries', 'One Pro member unlocks both for everyone in the meeting'];

/** Free and Pro side by side. `proUntil` (ms or Infinity) when the signed-in person has Pro. */
export function Pricing({ onStart, proUntil = 0, signedIn }) {
  const active = proUntil > Date.now();
  const until =
    proUntil === Infinity ? 'with no end date' : `until ${new Date(proUntil - 1).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}`;
  return (
    <section className="hx-band" id="pricing" aria-labelledby="pricing-title">
      <div className="hx-band-head">
        <h2 id="pricing-title">Free for every call. Pro when you want more.</h2>
        <p>Calls are free and stay free. Pro adds the tools that help a meeting get somewhere.</p>
      </div>
      <div className="hx-plans">
        <article className="hx-plan">
          <h3>Free</h3>
          <p className="hx-plan-price">
            <strong>৳0</strong>
            <span>forever</span>
          </p>
          <ul>
            {FREE.map((x) => (
              <li key={x}>
                <Check size={17} /> {x}
              </li>
            ))}
          </ul>
          <button className="hx-plan-btn ghost" onClick={onStart}>
            Start a meeting
          </button>
        </article>

        <article className="hx-plan pro">
          <h3>
            Pro {active && <span className="hx-plan-yours">Your plan</span>}
          </h3>
          <p className="hx-plan-price">
            <strong>{PRO_PRICE}</strong>
            <span>per {PRO_PERIOD}</span>
          </p>
          <p className="hx-plan-lead">Everything in Free, plus:</p>
          <ul>
            {PRO.map((x) => (
              <li key={x}>
                <Check size={17} /> {x}
              </li>
            ))}
          </ul>
          <a className="hx-plan-btn" href={PRO_URL} target="_blank" rel="noreferrer">
            {active ? 'Renew Pro' : 'Get Pro'} <ExternalLink size={15} />
          </a>
          <p className="hx-plan-fine">
            {active
              ? `You have Pro ${until}.`
              : signedIn
                ? 'When you pay, enter the email you sign in with. Pro is switched on for your account once the payment is confirmed.'
                : 'Sign in with Google, then use that email when you pay. Pro is switched on once the payment is confirmed.'}
          </p>
        </article>
      </div>
    </section>
  );
}
