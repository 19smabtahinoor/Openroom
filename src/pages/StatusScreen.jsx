import { useEffect, useState } from 'react';
import { Logo } from '../components/ui';

export function StatusScreen({ title, text, primary, secondary, spinner, countdown, onCountdownEnd }) {
  const [left, setLeft] = useState(countdown || 0);
  useEffect(() => {
    if (!countdown) return;
    setLeft(countdown);
    const t = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [countdown]);
  useEffect(() => {
    if (countdown && left === 0) onCountdownEnd?.();
  }, [left, countdown, onCountdownEnd]);

  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <div className="status-screen">
      <header className="lobby-top">
        <Logo size={36} />
      </header>
      {countdown ? (
        <div className="countdown">
          <svg width="44" height="44" viewBox="0 0 44 44">
            <circle cx="22" cy="22" r={r} fill="none" stroke="#e8eaed" strokeWidth="4" />
            <circle
              cx="22"
              cy="22"
              r={r}
              fill="none"
              stroke="#1a73e8"
              strokeWidth="4"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - left / countdown)}
              transform="rotate(-90 22 22)"
              style={{ transition: 'stroke-dashoffset 1s linear' }}
            />
            <text x="22" y="27" textAnchor="middle" fontSize="13" fill="#3c4043">
              {left}
            </text>
          </svg>
          <span>Returning to home screen</span>
        </div>
      ) : null}
      <div className="status-card">
        {spinner && <div className="spinner" />}
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        <div className="status-actions">
          {primary && (
            <button className={primary.outline ? 'btn-outline' : 'btn-primary'} onClick={primary.onClick}>
              {primary.label}
            </button>
          )}
          {secondary && (
            <button className={secondary.filled ? 'btn-primary' : 'btn-text'} onClick={secondary.onClick}>
              {secondary.label}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
