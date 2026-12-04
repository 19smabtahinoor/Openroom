import { useLayoutEffect, useRef, useState } from 'react';
import { Hand, MicOff, Pin, PinOff, Volume2, WifiOff } from 'lucide-react';
import { TrackVideo } from './ui';
import { hueFor, initials } from '../lib/utils';

function useSize(ref) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Pick the column count that gives the largest 16:9 tiles. */
function bestGrid(n, W, H, gap = 8) {
  let best = { cols: 1, w: 0, h: 0 };
  if (!W || !H) return best;
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    let w = (W - gap * (cols - 1)) / cols;
    let h = (w * 9) / 16;
    if (h * rows + gap * (rows - 1) > H) {
      h = (H - gap * (rows - 1)) / rows;
      w = (h * 16) / 9;
    }
    if (w > best.w) best = { cols, w: Math.floor(w), h: Math.floor(h) };
  }
  return best;
}

function SpeakingBars({ level }) {
  const l = Math.min(1, Math.max(0.15, level * 2.5));
  return (
    <span className="bars" style={{ '--l': l }}>
      <i />
      <i />
      <i />
    </span>
  );
}

export function Tile({ p, pinned, onPin, canPin, className = '', style, isHost }) {
  const hue = hueFor(p.name);
  const hasVideo = p.isSelf ? !!p.videoTrack : (p.video || p.presenting) && (p.stream?.getVideoTracks().length ?? 0) > 0;
  const connecting = !p.isSelf && p.conn && p.conn !== 'connected';
  const label = p.isSelf ? (p.presenting ? 'You (presenting)' : p.sharingAudio ? 'You (sharing audio)' : p.name) : p.presenting ? `${p.name} (presenting)` : p.sharingAudio ? `${p.name} (sharing audio)` : p.name;
  return (
    <div
      className={`tile ${p.speaking ? 'speaking' : ''} ${className}`}
      style={{ ...style, '--h': hue }}
      data-self={p.isSelf || undefined}
    >
      {hasVideo ? (
        <TrackVideo
          track={p.isSelf ? p.videoTrack : undefined}
          stream={p.isSelf ? undefined : p.stream}
          mirror={p.isSelf && !p.presenting}
          fit={p.presenting ? 'contain' : 'cover'}
        />
      ) : (
        <div className="tile-avatar">
          <span className={`tile-avatar-circle ${p.speaking ? 'talking' : ''}`} style={{ background: `hsl(${hue} 52% 42%)` }}>
            {p.avatar ? <img src={p.avatar} alt="" referrerPolicy="no-referrer" /> : initials(p.name)}
          </span>
        </div>
      )}

      {p.rec && (
        <span className="tile-rec" title="Recording">
          <i /> REC
        </span>
      )}
      {p.hand && (
        <span className="tile-hand" title="Hand raised">
          <Hand size={16} />
        </span>
      )}
      <span className="tile-status">
        {!p.audio ? (
          <span className="mic-off-badge" title="Muted">
            <MicOff size={15} />
          </span>
        ) : p.speaking ? (
          <span className="speak-badge">
            <SpeakingBars level={p.level || 0} />
          </span>
        ) : null}
      </span>
      {connecting && (
        <span className="tile-conn">
          {p.conn === 'failed' || p.conn === 'disconnected' ? <WifiOff size={14} /> : <span className="mini-spinner" />}
          {p.conn === 'failed' ? 'Connection failed' : p.conn === 'disconnected' ? 'Reconnecting…' : 'Connecting…'}
        </span>
      )}
      <span className="tile-name">
        {pinned && <Pin size={13} />}
        {p.sharingAudio && <Volume2 size={13} aria-label="Sharing audio" />}
        {label}
        {isHost && <em className="host-tag">Host</em>}
      </span>
      {canPin && (
        <div className="tile-hover">
          <button className="tile-pin" onClick={() => onPin(p.id)} aria-label={pinned ? 'Unpin' : 'Pin to main screen'} title={pinned ? 'Unpin' : 'Pin'}>
            {pinned ? <PinOff size={22} /> : <Pin size={22} />}
          </button>
        </div>
      )}
    </div>
  );
}

export function Stage({ tiles, pinnedId, onPin, layout, activeSpeaker, hostId, feature, children }) {
  const ref = useRef(null);
  const size = useSize(ref);
  const self = tiles.find((t) => t.isSelf);
  const others = tiles.filter((t) => !t.isSelf);
  const presenter = others.find((t) => t.presenting) || (self?.presenting ? self : null);
  const canPin = tiles.length > 1;

  let featuredId = pinnedId && tiles.some((t) => t.id === pinnedId) ? pinnedId : null;
  if (!featuredId && layout !== 'tiled') featuredId = presenter?.id || null;
  if (!featuredId && (layout === 'spotlight' || layout === 'sidebar') && tiles.length > 1) {
    featuredId = (activeSpeaker && others.some((o) => o.id === activeSpeaker) ? activeSpeaker : others[0]?.id) || null;
  }

  const tile = (p, extra = {}) => (
    <Tile key={p.id} p={p} pinned={pinnedId === p.id} onPin={onPin} canPin={canPin} isHost={p.id === hostId} {...extra} />
  );

  let body;
  if (feature) {
    // Something shared (the whiteboard) takes the main area; people move to the side.
    body =
      layout === 'spotlight' ? (
        <div className="stage-main only">{feature}</div>
      ) : (
        <div className="stage-split">
          <div className="stage-main">{feature}</div>
          <div className="stage-side">{tiles.map((p) => tile(p, { className: 'side' }))}</div>
        </div>
      );
  } else if (featuredId && tiles.length > 1) {
    const main = tiles.find((t) => t.id === featuredId);
    const rest = tiles.filter((t) => t.id !== featuredId);
    body =
      layout === 'spotlight' ? (
        <div className="stage-main only">{tile(main, { className: 'fill' })}</div>
      ) : (
        <div className="stage-split">
          <div className="stage-main">{tile(main, { className: 'fill' })}</div>
          <div className="stage-side">{rest.map((p) => tile(p, { className: 'side' }))}</div>
        </div>
      );
  } else if (tiles.length === 2 && layout === 'auto') {
    body = (
      <div className="stage-main only">
        {tile(others[0], { className: 'fill' })}
        {tile(self, { className: 'pip' })}
      </div>
    );
  } else {
    const g = bestGrid(tiles.length, size.w, size.h);
    body = (
      <div className="stage-grid">
        {tiles.map((p) => tile(p, { style: { width: g.w, height: g.h } }))}
      </div>
    );
  }

  return (
    <div className="stage" ref={ref}>
      {body}
      {children}
    </div>
  );
}
