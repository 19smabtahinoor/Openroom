import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { hueFor, initials } from '../lib/utils';
import { useDismiss } from '../hooks/misc';

/** Openroom mark: an open ring (a room with its door ajar). Dark on light backgrounds, white on dark. */
export function LogoMark({ size = 40, tone = 'dark' }) {
  const tile = tone === 'light' ? '#ffffff' : '#111111';
  const ink = tone === 'light' ? '#111111' : '#ffffff';
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className="logo-mark">
      <rect x="1" y="1" width="46" height="46" rx="14" fill={tile} />
      <path d="M32.4 31.1A11 11 0 1 1 32.4 16.9" fill="none" stroke={ink} strokeWidth="5" strokeLinecap="round" />
      <circle cx="35" cy="24" r="3.2" fill={ink} />
    </svg>
  );
}

export function Logo({ size = 40, withText = true, dark = false }) {
  return (
    <span className={`logo ${dark ? 'dark' : ''}`}>
      <LogoMark size={size} tone={dark ? 'light' : 'dark'} />
      {withText && <span className="logo-text">Openroom</span>}
    </span>
  );
}

export function Avatar({ name, src, size = 40, className = '' }) {
  const [broken, setBroken] = useState(false);
  const hue = hueFor(name);
  const style = { width: size, height: size, fontSize: size * 0.42, background: `hsl(${hue} 26% 28%)`, color: `hsl(${hue} 55% 88%)` };
  if (src && !broken) {
    return (
      <img
        className={`avatar ${className}`}
        style={style}
        src={src}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
      />
    );
  }
  return (
    <span className={`avatar ${className}`} style={style} aria-hidden="true">
      {initials(name)}
    </span>
  );
}

/** Renders a single video track. */
export function TrackVideo({ track, stream, mirror, fit = 'cover', className = '' }) {
  const ref = useRef(null);
  const src = useMemo(() => stream || (track ? new MediaStream([track]) : null), [track, stream]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== src) v.srcObject = src;
    v.play?.().catch(() => {});
  }, [src]);
  return (
    <video
      ref={ref}
      className={`track-video ${mirror ? 'mirror' : ''} ${className}`}
      style={{ objectFit: fit }}
      autoPlay
      playsInline
      muted
    />
  );
}

/** Plays a remote participant's audio on the chosen speaker. */
export function RemoteAudio({ stream, sinkId, onBlocked }) {
  const ref = useRef(null);
  const onBlockedRef = useRef(onBlocked);
  onBlockedRef.current = onBlocked;
  const audioStream = useMemo(() => {
    const t = stream?.getAudioTracks() || [];
    return t.length ? new MediaStream(t) : null;
  }, [stream]);
  useEffect(() => {
    const a = ref.current;
    if (!a) return;
    a.srcObject = audioStream;
    const play = () => {
      if (!audioStream) {
        onBlockedRef.current?.(false);
        return;
      }
      const started = a.play?.();
      started?.then(() => onBlockedRef.current?.(false)).catch((e) => {
        if (e?.name === 'NotAllowedError') onBlockedRef.current?.(true);
      });
    };
    play();
    window.addEventListener('openroom:enable-audio', play);
    return () => window.removeEventListener('openroom:enable-audio', play);
  }, [audioStream]);
  useEffect(() => {
    if (sinkId && ref.current?.setSinkId) ref.current.setSinkId(sinkId).catch(() => {});
  }, [sinkId, audioStream]);
  return <audio ref={ref} autoPlay playsInline />;
}

export function Popover({ open, onClose, children, className = '', placement = 'top' }) {
  const ref = useRef(null);
  useDismiss(ref, open, onClose);
  if (!open) return null;
  return (
    <div ref={ref} className={`popover popover-${placement} ${className}`} role="menu">
      {children}
    </div>
  );
}

export function MenuItem({ icon: Icon, children, onClick, checked, danger, disabled, hint }) {
  return (
    <button
      type="button"
      className={`menu-item ${danger ? 'danger' : ''}`}
      onClick={onClick}
      disabled={disabled}
      role="menuitem"
    >
      {checked !== undefined ? (
        <span className="menu-check">{checked && <Check size={18} />}</span>
      ) : (
        Icon && <Icon size={20} className="menu-icon" />
      )}
      <span className="menu-label">
        {children}
        {hint && <small>{hint}</small>}
      </span>
    </button>
  );
}

export function Switch({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? 'on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-thumb">{checked && <Check size={12} strokeWidth={3} />}</span>
    </button>
  );
}

export function Dialog({ open, onClose, title, children, className = '', dark }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`dialog ${dark ? 'dark' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="dialog-head">
          <h2>{title}</h2>
          {onClose && (
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <X size={22} />
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Tooltip({ label, children }) {
  return (
    <span className="tt" data-tip={label}>
      {children}
    </span>
  );
}

/** Small transient notification stack. */
export function useToasts() {
  const [toasts, setToasts] = useState([]);
  const dismiss = useCallback((id) => setToasts((l) => l.filter((x) => x.id !== id)), []);
  const push = useCallback((t) => {
    const id = Math.random().toString(36).slice(2);
    const toast = { id, timeout: 5000, ...(typeof t === 'string' ? { text: t } : t) };
    setToasts((l) => [...l.slice(-3), toast]);
    if (toast.timeout) setTimeout(() => setToasts((l) => l.filter((x) => x.id !== id)), toast.timeout);
    return id;
  }, []);
  return { toasts, push, dismiss };
}

export function Toasts({ toasts, dismiss, dark }) {
  return (
    <div className={`toasts ${dark ? 'dark' : ''}`} aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast">
          {t.icon && <span className="toast-icon">{t.icon}</span>}
          <div className="toast-body">
            {t.title && <strong>{t.title}</strong>}
            <span>{t.text}</span>
          </div>
          {t.actions?.map((a) => (
            <button
              key={a.label}
              className="toast-action"
              onClick={() => {
                a.onClick();
                dismiss(t.id);
              }}
            >
              {a.label}
            </button>
          ))}
          <button className="toast-close" onClick={() => dismiss(t.id)} aria-label="Dismiss">
            <X size={18} />
          </button>
        </div>
      ))}
    </div>
  );
}
