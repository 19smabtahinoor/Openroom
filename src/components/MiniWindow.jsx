import { createPortal } from 'react-dom';
import { Hand, Maximize2, Mic, MicOff, MonitorUp, MonitorX, PhoneOff, Video, VideoOff } from 'lucide-react';
import { Tile } from './Stage';

/*
 * A small always-on-top window with the call, like Meet's: keep seeing and
 * hearing everyone while you work in another tab or app. Uses Chrome's
 * Document Picture-in-Picture; the window's contents are rendered into it
 * from this page with a React portal, so it stays live.
 */

export const miniWindowSupported = () => typeof window !== 'undefined' && 'documentPictureInPicture' in window;

export async function openMiniWindow() {
  const pip = await window.documentPictureInPicture.requestWindow({ width: 360, height: 560 });
  const doc = pip.document;
  // Bring this page's styles along.
  for (const node of document.querySelectorAll('style, link[rel="stylesheet"]')) {
    if (node.tagName === 'LINK') {
      const l = doc.createElement('link');
      l.rel = 'stylesheet';
      l.href = node.href; // absolute URL
      doc.head.append(l);
    } else {
      doc.head.append(node.cloneNode(true));
    }
  }
  doc.title = 'Openroom';
  doc.documentElement.className = document.documentElement.className;
  doc.body.className = 'mini-body';
  return pip;
}

function pickFeatured(tiles, activeSpeaker, pinnedId) {
  const remote = tiles.filter((t) => !t.isSelf);
  return (
    tiles.find((t) => t.id === pinnedId) ||
    remote.find((t) => t.presenting) ||
    tiles.find((t) => t.isSelf && t.presenting) ||
    remote.find((t) => t.id === activeSpeaker) ||
    remote[0] ||
    tiles[0]
  );
}

export function MiniWindow({ win, code, tiles, activeSpeaker, pinnedId, hostId, recording, c }) {
  const featured = pickFeatured(tiles, activeSpeaker, pinnedId);
  const others = tiles.filter((t) => t.id !== featured?.id).slice(0, 3);
  const extra = tiles.length - 1 - others.length;

  const backToTab = () => {
    window.focus();
    win.close();
  };

  return createPortal(
    <div className="mini">
      <header className="mini-head">
        <span className="mini-title">
          {recording && <i className="mini-rec" title="Recording" />}
          Openroom <span>{code}</span>
        </span>
        <button className="mini-icon" onClick={backToTab} aria-label="Back to the meeting tab" title="Back to tab">
          <Maximize2 size={16} />
        </button>
      </header>

      <div className="mini-stage">
        {featured && <Tile p={featured} className="mini-main" isHost={featured.id === hostId} />}
        {others.length > 0 && (
          <div className="mini-strip">
            {others.map((t) => (
              <Tile key={t.id} p={t} className="mini-small" />
            ))}
            {extra > 0 && <div className="mini-more">+{extra}</div>}
          </div>
        )}
      </div>

      <footer className="mini-bar">
        <button
          className={`mini-btn ${c.micOn ? '' : 'off'}`}
          onClick={c.onToggleMic}
          disabled={!c.canUseMic}
          aria-label={c.micOn ? 'Turn off microphone' : 'Turn on microphone'}
        >
          {c.micOn ? <Mic size={20} /> : <MicOff size={20} />}
        </button>
        <button
          className={`mini-btn ${c.camOn ? '' : 'off'}`}
          onClick={c.onToggleCam}
          disabled={!c.canUseCam}
          aria-label={c.camOn ? 'Turn off camera' : 'Turn on camera'}
        >
          {c.camOn ? <Video size={20} /> : <VideoOff size={20} />}
        </button>
        <button
          className={`mini-btn ${c.presenting ? 'on' : ''}`}
          onClick={c.presenting ? c.onStopShare : c.onStartShare}
          aria-label={c.presenting ? 'Stop presenting' : 'Present now'}
        >
          {c.presenting ? <MonitorX size={20} /> : <MonitorUp size={20} />}
        </button>
        <button className={`mini-btn ${c.hand ? 'on' : ''}`} onClick={c.onToggleHand} aria-label={c.hand ? 'Lower hand' : 'Raise hand'}>
          <Hand size={20} />
        </button>
        <button className="mini-btn leave" onClick={c.onLeave} aria-label="Leave call">
          <PhoneOff size={20} />
        </button>
      </footer>
    </div>,
    win.document.body,
  );
}
