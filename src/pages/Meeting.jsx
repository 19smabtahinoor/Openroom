import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Circle, Disc, PenLine, Sparkles, WifiOff } from 'lucide-react';
import { Mesh } from '../lib/mesh';
import { chime, copyText, getClientId, meetingLink } from '../lib/utils';
import { captionsSupported, useSpeechCaptions, useTrackLevel, useWakeLock } from '../hooks/misc';
import { Avatar, Dialog, RemoteAudio, Toasts, useToasts } from '../components/ui';
import { Stage } from '../components/Stage';
import ControlBar from '../components/ControlBar';
import { ChatPanel, HostPanel, InfoPanel, PeoplePanel } from '../components/Panels';
import { SettingsDialog } from '../components/Devices';
import { MiniWindow, miniWindowSupported, openMiniWindow } from '../components/MiniWindow';
import { canPickFile, recordingSupported, startRecording } from '../lib/recorder';
import Whiteboard from '../components/Whiteboard';
import NotesPanel from '../components/NotesPanel';
import { ProDialog } from '../components/Pro';
import { SIGNAL_URL } from '../lib/config';

const toMap = (list) => Object.fromEntries(list.map((p) => [p.id, p]));
const REMOTE_SPEAKING = 0.02;
const LOCAL_SPEAKING = 0.06;

const LAYOUTS = [
  { id: 'auto', title: 'Auto', sub: 'Let Openroom choose the layout' },
  { id: 'tiled', title: 'Tiled', sub: 'Everyone in an equal grid' },
  { id: 'spotlight', title: 'Spotlight', sub: 'Show only the active speaker or pinned person' },
  { id: 'sidebar', title: 'Sidebar', sub: 'Active speaker large, everyone else on the side' },
];

export default function Meeting({ socket, code, join, media, name, avatar, getToken, iceServers, startPresenting, onLeave }) {
  const [selfId, setSelfId] = useState(join.self.id);
  const [peers, setPeers] = useState(() => toMap(join.peers));
  const [hostId, setHostId] = useState(join.hostId);
  const [settings, setSettings] = useState(join.settings);
  const [messages, setMessages] = useState(join.messages || []);
  const [waiting, setWaiting] = useState(join.waiting || []);
  const [createdAt, setCreatedAt] = useState(join.createdAt);
  const [streams, setStreams] = useState({});
  const [conn, setConn] = useState({});
  const [blockedAudio, setBlockedAudio] = useState({});
  const [levels, setLevels] = useState({});
  const [activeSpeaker, setActiveSpeaker] = useState(null);
  const [panel, setPanel] = useState(null);
  const [pinnedId, setPinnedId] = useState(null);
  const [layout, setLayout] = useState('auto');
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [screenTrack, setScreenTrack] = useState(null);
  const [screenAudioTrack, setScreenAudioTrack] = useState(null);
  const [hand, setHand] = useState(false);
  const [ccOn, setCcOn] = useState(false);
  const [captions, setCaptions] = useState({});
  const [reactions, setReactions] = useState([]);
  const [reactionsOpen, setReactionsOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [online, setOnline] = useState(true);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(!!document.fullscreenElement);
  const [pipWin, setPipWin] = useState(null);
  const [rec, setRec] = useState(null); // active recording
  const [recOpen, setRecOpen] = useState(false);
  const [saveToFile, setSaveToFile] = useState(true);
  const [selfPro, setSelfPro] = useState(!!join.self.pro);
  const [board, setBoard] = useState(join.board || { open: false });
  const [boardHidden, setBoardHidden] = useState(false);
  const [notes, setNotes] = useState(join.notes || { on: false });
  const [noteLines, setNoteLines] = useState([]);
  const [summary, setSummary] = useState(null);
  const [writing, setWriting] = useState(false);
  const [notesError, setNotesError] = useState('');
  const [proReason, setProReason] = useState(null); // shows the Pro dialog
  const { toasts, push, dismiss } = useToasts();
  const meshRef = useRef(null);
  const warnedPeers = useRef(new Set());
  const isHost = hostId === selfId;
  const localLevel = useTrackLevel(media.audioTrack, media.micOn);

  const myState = {
    audio: media.micOn || !!screenAudioTrack,
    video: media.camOn && !!media.videoTrack,
    hand,
    presenting: !!screenTrack,
    cc: ccOn,
    rec: !!rec,
    sharingAudio: !!screenAudioTrack,
  };

  // Always-current values for socket handlers registered once.
  const latest = useRef({});
  latest.current = { panel, peers, selfId, hostId, media, settings, screenTrack, screenAudioTrack, waiting, myState, onLeave, name, avatar, getToken, streams, board, notes };

  useWakeLock(true);

  useEffect(() => {
    if (media.micSilent) {
      push({
        text: "Your microphone isn't picking up any sound, so others can't hear you. Check that it isn't muted, or choose another microphone in Settings.",
        timeout: 12000,
      });
    }
  }, [media.micSilent, push]);

  /* ----------------------------------------------------------- connection */

  const applyJoin = useCallback(
    (data) => {
      const mesh = meshRef.current;
      mesh.reset();
      setSelfId(data.self.id);
      setSelfPro(!!data.self.pro);
      setBoard(data.board || { open: false });
      setNotes(data.notes || { on: false });
      setPeers(toMap(data.peers));
      setHostId(data.hostId);
      setSettings(data.settings);
      setMessages(data.messages || []);
      setWaiting(data.waiting || []);
      setCreatedAt(data.createdAt);
      setConn({});
      for (const p of data.peers) mesh.create(p.id, true);
    },
    [],
  );

  useEffect(() => {
    const mesh = new Mesh(socket, iceServers, {
      onStreams: setStreams,
      onConnState: (id, s) => {
        setConn((c) => ({ ...c, [id]: s }));
        if (s === 'failed' && !warnedPeers.current.has(id)) {
          warnedPeers.current.add(id);
          const hasTurn = iceServers.some((server) =>
            (Array.isArray(server.urls) ? server.urls : [server.urls]).some((url) => /^turns?:/i.test(url)),
          );
          push(
            hasTurn
              ? 'A participant could not connect. Try another network or check the TURN relay.'
              : 'A participant could not connect. This server has no TURN relay for restricted networks.',
          );
        }
      },
    });
    const { media: m } = latest.current;
    mesh.setTrack('audio', m.audioTrack);
    mesh.setTrack('video', m.videoTrack);
    meshRef.current = mesh;
    for (const p of join.peers) mesh.create(p.id, true);
    return () => mesh.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    meshRef.current?.setTrack('audio', media.audioTrack);
  }, [media.audioTrack]);
  useEffect(() => {
    if (!screenAudioTrack) {
      meshRef.current?.setTrack('audio', media.audioTrack);
      return;
    }
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      push('Audio sharing is not supported in this browser');
      setScreenAudioTrack(null);
      return;
    }

    const context = new AudioContextClass();
    const destination = context.createMediaStreamDestination();
    for (const track of [media.audioTrack, screenAudioTrack]) {
      if (!track) continue;
      context.createMediaStreamSource(new MediaStream([track])).connect(destination);
    }
    context.resume().catch(() => {});
    meshRef.current?.setTrack('audio', destination.stream.getAudioTracks()[0]);
    return () => {
      meshRef.current?.setTrack('audio', media.audioTrack);
      context.close().catch(() => {});
    };
  }, [screenAudioTrack, media.audioTrack, push]);
  useEffect(() => {
    meshRef.current?.setTrack('video', screenTrack || media.videoTrack);
  }, [media.videoTrack, screenTrack]);

  const stateKey = JSON.stringify(myState);
  useEffect(() => {
    socket.emit('state', myState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateKey, socket]);

  useEffect(() => {
    const L = () => latest.current;
    const nameOf = (id) => L().peers[id]?.name || 'Someone';

    const handlers = {
      'peer:joined': (p) => {
        setPeers((m) => ({ ...m, [p.id]: p }));
        push({ text: `${p.name} joined`, timeout: 3000 });
      },
      'peer:left': ({ id }) => {
        if (L().peers[id]) push({ text: `${nameOf(id)} left`, timeout: 3000 });
        meshRef.current?.remove(id);
        setPeers((m) => {
          if (!m[id]) return m;
          const n = { ...m };
          delete n[id];
          return n;
        });
        setConn((c) => {
          const n = { ...c };
          delete n[id];
          return n;
        });
        setBlockedAudio((m) => {
          const n = { ...m };
          delete n[id];
          return n;
        });
        setPinnedId((x) => (x === id ? null : x));
      },
      'peer:state': ({ id, patch }) => {
        if (id === L().selfId) {
          if (patch.hand === false && L().myState.hand) {
            setHand(false);
            push('The host lowered your hand');
          }
          return;
        }
        const prev = L().peers[id];
        if (prev && patch.hand && !prev.hand) push({ icon: '✋', text: `${prev.name} raised a hand`, timeout: 5000 });
        if (prev && patch.rec && !prev.rec) push({ icon: <Circle size={14} fill="#ea4335" color="#ea4335" />, text: `${prev.name} started recording this meeting`, timeout: 8000 });
        if (prev && patch.rec === false && prev.rec) push({ text: `${prev.name} stopped recording`, timeout: 4000 });
        setPeers((m) => (m[id] ? { ...m, [id]: { ...m[id], ...patch } } : m));
      },
      'host:changed': ({ hostId: h }) => {
        setHostId(h);
        if (h === L().selfId) push("You're now the host");
      },
      settings: (s) => setSettings(s),
      chat: (msg) => {
        setMessages((l) => [...l, msg].slice(-500));
        if (msg.from !== L().selfId && L().panel !== 'chat') {
          setUnread((u) => u + 1);
          push({
            title: msg.name,
            text: msg.text.length > 120 ? `${msg.text.slice(0, 120)}…` : msg.text,
            timeout: 5000,
            actions: [{ label: 'Open', onClick: () => setPanel('chat') }],
          });
        }
      },
      reaction: (r) => {
        const item = { ...r, x: 6 + Math.random() * 18, drift: Math.random() * 40 - 20 };
        setReactions((l) => [...l.slice(-40), item]);
        setTimeout(() => setReactions((l) => l.filter((x) => x.id !== r.id)), 4000);
      },
      caption: (c) => setCaptions((m) => ({ ...m, [c.from]: { text: c.text, ts: Date.now() } })),
      board: (b) => {
        const was = L().board;
        setBoard(b);
        if (b.open && !was.open) {
          setBoardHidden(false);
          if (b.by !== L().selfId) push({ icon: <PenLine size={18} />, text: `${b.name} opened the whiteboard`, timeout: 4000 });
        } else if (!b.open && was.open && b.name && b.name !== L().name) {
          push({ text: `${b.name} closed the whiteboard`, timeout: 3000 });
        }
      },
      'wb:clear': ({ name: who, from }) => {
        if (from !== L().selfId) push({ text: `${who} cleared the whiteboard`, timeout: 3000 });
      },
      notes: (n) => {
        const was = L().notes;
        setNotes(n);
        if (n.on && !was.on) {
          push({
            icon: <Sparkles size={18} />,
            title: n.by === L().selfId ? 'AI notes are on' : `${n.name} turned on AI notes`,
            text: 'What everyone says is now transcribed, and can be summarized by AI.',
            timeout: 9000,
            actions: L().panel === 'notes' ? [] : [{ label: 'Open', onClick: () => setPanel('notes') }],
          });
        } else if (!n.on && was.on) {
          push({ text: `${n.name === L().name ? 'You' : n.name} turned off AI notes`, timeout: 4000 });
        }
      },
      'notes:line': (line) => setNoteLines((l) => (l.some((x) => x.id === line.id) ? l : [...l, line].slice(-4000))),
      'notes:summary': (s) => {
        setSummary(s);
        setWriting(false);
        if (L().panel !== 'notes') {
          push({ icon: <Sparkles size={18} />, text: 'The meeting notes are ready', timeout: 8000, actions: [{ label: 'Open', onClick: () => setPanel('notes') }] });
        }
      },
      'lobby:update': (list) => {
        const known = new Set(L().waiting.map((w) => w.id));
        const fresh = list.filter((w) => !known.has(w.id));
        setWaiting(list);
        if (fresh.length) {
          chime();
          for (const w of fresh) {
            push({
              icon: <Avatar name={w.name} src={w.avatar} size={32} />,
              title: 'Someone wants to join this call',
              text: w.name,
              timeout: 20000,
              actions: [
                { label: 'Deny', onClick: () => socket.emit('host:admit', { id: w.id, allow: false }) },
                { label: 'Admit', onClick: () => socket.emit('host:admit', { id: w.id, allow: true }) },
              ],
            });
          }
        }
      },
      'force:mute': ({ by }) => {
        L().media.setMic(false);
        push(`${by} muted you`);
      },
      removed: () => L().onLeave('removed'),
      ended: () => L().onLeave('ended'),
      disconnect: () => setOnline(false),
      // Back after a network drop, as the same participant: catch up on what
      // changed and repair any peer connections we missed.
      resumed: (res) => {
        setOnline(true);
        if (res?.status !== 'resumed') return;
        const mesh = meshRef.current;
        const fresh = toMap(res.peers);
        for (const id of Object.keys(L().peers)) if (!fresh[id]) mesh.remove(id);
        setPeers(fresh);
        setHostId(res.hostId);
        setSettings(res.settings);
        setSelfPro(!!res.self.pro);
        setBoard(res.board || { open: false });
        setNotes(res.notes || { on: false });
        setWaiting(res.waiting || []);
        if (res.messages?.length) {
          setMessages((l) => {
            const have = new Set(l.map((m) => m.id));
            return [...l, ...res.messages.filter((m) => !have.has(m.id))].sort((a, b) => a.ts - b.ts).slice(-500);
          });
        }
        for (const p of res.peers) {
          if (mesh.peers.has(p.id)) continue;
          // Whoever joined later makes the offer.
          if (p.joinedAt > res.self.joinedAt) mesh.send(p.id, { resync: true });
          else mesh.create(p.id, true);
        }
        socket.emit('state', L().myState);
      },
      connect: async () => {
        // Socket came back after a network drop: rejoin and rebuild every peer connection.
        const st = L().myState;
        const token = await L().getToken?.().catch(() => null);
        socket.emit(
          'room:join',
          { code, name: L().name, avatar: L().avatar, token, clientId: getClientId(), audio: st.audio, video: st.video, rejoin: true },
          (res) => {
            setOnline(true);
            if (res?.status === 'joined') {
              applyJoin(res);
              socket.emit('state', L().myState);
            } else if (res?.code === 'auth') {
              L().onLeave('left');
            } else if (res?.status === 'waiting') {
              push('Reconnected. Waiting for the host to let you back in…');
            }
          },
        );
      },
    };
    for (const [ev, fn] of Object.entries(handlers)) socket.on(ev, fn);
    return () => {
      for (const [ev, fn] of Object.entries(handlers)) socket.off(ev, fn);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, code, applyJoin]);

  // Who is talking? Remote levels come from RTP stats, local from an analyser.
  useEffect(() => {
    let lastSpeaker = null;
    const t = setInterval(() => {
      const lv = meshRef.current?.getAudioLevels() || {};
      setLevels(lv);
      let best = null;
      let bestLv = 0.05;
      for (const [id, v] of Object.entries(lv)) {
        if (v > bestLv && latest.current.peers[id]?.audio) {
          best = id;
          bestLv = v;
        }
      }
      if (best && best !== lastSpeaker) {
        lastSpeaker = best;
        setActiveSpeaker(best);
      }
    }, 250);
    return () => clearInterval(t);
  }, []);

  /* ------------------------------------------------------------- captions */

  // One speech recognizer serves both live captions and the AI-notes transcript.
  const anyoneWantsCc = ccOn || Object.values(peers).some((p) => p.cc);
  const ccRef = useRef(anyoneWantsCc);
  ccRef.current = anyoneWantsCc;
  useSpeechCaptions(media.micOn && (anyoneWantsCc || notes.on) && captionsSupported(), (text, final) => {
    if (ccRef.current) {
      socket.emit('caption', { text, final });
      setCaptions((m) => ({ ...m, [latest.current.selfId]: { text, ts: Date.now() } }));
    }
    if (final && latest.current.notes.on) socket.emit('notes:line', text);
  });
  useEffect(() => {
    const t = setInterval(() => {
      setCaptions((m) => {
        const now = Date.now();
        const entries = Object.entries(m).filter(([, c]) => now - c.ts < 6000);
        return entries.length === Object.keys(m).length ? m : Object.fromEntries(entries);
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  /* -------------------------------------------------------------- actions */

  const canUseMic = isHost || settings.mic;
  const canUseCam = isHost || settings.video;
  const canShare = isHost || settings.screenshare;
  const canChat = isHost || settings.chat;
  const canReact = isHost || settings.reactions;
  const canBoard = isHost || settings.whiteboard !== false;
  const canNotes = isHost || settings.notes !== false;

  /* ---------------------------------------------- whiteboard and notes */

  const showPro = useCallback((reason) => setProReason(reason), []);

  const openBoard = useCallback(() => {
    if (latest.current.board.open) return setBoardHidden(false);
    socket.emit('wb:open', null, (res) => {
      if (res?.error === 'pro') showPro('Opening the whiteboard is part of Openroom Pro.');
      else if (res?.error === 'off') push('The host turned off the whiteboard');
      else if (res?.ok) setBoardHidden(false);
    });
  }, [socket, push, showPro]);

  const setNotesOn = useCallback(
    (on) =>
      socket.emit('notes:set', on, (res) => {
        if (res?.error === 'pro') showPro('Turning on AI notes is part of Openroom Pro.');
        else if (res?.error === 'off') push('The host turned off AI notes');
      }),
    [socket, push, showPro],
  );

  const loadNotes = useCallback(() => {
    socket.emit('notes:get', null, (res) => {
      if (!res) return;
      setNoteLines(res.lines || []);
      if (res.summary) setSummary(res.summary);
    });
  }, [socket]);

  const writeSummary = useCallback(async () => {
    const s = socket.session;
    if (!s) return;
    setWriting(true);
    setNotesError('');
    try {
      const r = await fetch(`${SIGNAL_URL}/api/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: s.code, pid: s.pid, key: s.key }),
      });
      const body = await r.json().catch(() => ({}));
      if (r.ok) {
        setSummary(body);
        socket.emit('notes:summary'); // everyone else gets it too
      } else if (r.status === 402) {
        showPro('Writing a summary with AI is part of Openroom Pro.');
      } else {
        setNotesError(body.error || "Couldn't write the summary. Please try again.");
      }
    } catch {
      setNotesError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setWriting(false);
    }
  }, [socket, showPro]);

  const toggleMic = useCallback(() => {
    const { media: m } = latest.current;
    if (!m.micOn && !canUseMic) return push('The host turned off microphones for everyone');
    m.toggleMic();
  }, [canUseMic, push]);

  const toggleCam = useCallback(() => {
    const { media: m } = latest.current;
    if (!m.camOn && !canUseCam) return push('The host turned off video for everyone');
    m.toggleCam();
  }, [canUseCam, push]);

  const stopShare = useCallback(() => {
    latest.current.screenTrack?.stop();
    latest.current.screenAudioTrack?.stop();
    setScreenTrack(null);
    setScreenAudioTrack(null);
  }, []);

  const startShare = useCallback(async (mode = 'screen-audio') => {
    if (!canShare) return push('The host turned off screen sharing');
    if (!navigator.mediaDevices?.getDisplayMedia) return push("Screen sharing isn't supported on this device");
    try {
      const audioOnly = mode === 'audio-only';
      const s = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30 } },
        audio: mode !== 'screen-only',
      });
      const t = s.getVideoTracks()[0];
      const audioTrack = s.getAudioTracks()[0] || null;
      if (audioOnly) t?.stop();
      if (audioOnly && !audioTrack) {
        s.getTracks().forEach((track) => track.stop());
        push('This source does not provide shareable audio. Choose a browser tab with audio enabled.');
        return;
      }
      if (t && !audioOnly) {
        t.contentHint = 'detail';
        t.addEventListener('ended', stopShare, { once: true });
      }
      if (audioTrack) audioTrack.addEventListener('ended', () => setScreenAudioTrack((cur) => (cur === audioTrack ? null : cur)), { once: true });
      latest.current.screenTrack?.stop();
      latest.current.screenAudioTrack?.stop();
      setScreenTrack(audioOnly ? null : t);
      setScreenAudioTrack(audioTrack);
      if (mode === 'screen-audio' && !audioTrack) push('This source did not share audio. Choose a browser tab and enable Share tab audio.');
      setPinnedId(null);
    } catch (e) {
      if (e?.name !== 'NotAllowedError') push('Could not start presenting');
    }
  }, [canShare, push, stopShare]);

  // Present right away if the user chose "Present" in the lobby.
  useEffect(() => {
    if (startPresenting) startShare();
    return () => {
      latest.current.screenTrack?.stop();
      latest.current.screenAudioTrack?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enforce host restrictions locally.
  useEffect(() => {
    if (isHost) return;
    const m = latest.current.media;
    if (!settings.mic && m.micOn) {
      m.setMic(false);
      push('The host turned off microphones for everyone');
    }
    if (!settings.video && m.camOn) {
      m.setCam(false);
      push('The host turned off video for everyone');
    }
    if (!settings.screenshare && (latest.current.screenTrack || latest.current.screenAudioTrack)) {
      stopShare();
      push('The host turned off screen sharing');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.mic, settings.video, settings.screenshare, isHost]);

  const copyLink = useCallback(async () => {
    await copyText(meetingLink(code));
    push('Meeting link copied to clipboard');
  }, [code, push]);

  const openPanel = useCallback((p) => {
    setPanel((cur) => (cur === p ? null : p));
    if (p === 'chat') setUnread(0);
  }, []);

  useEffect(() => {
    if (panel === 'chat') setUnread(0);
  }, [panel, messages.length]);

  const togglePin = useCallback((id) => setPinnedId((cur) => (cur === id ? null : id)), []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  useEffect(() => {
    const on = () => setFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);

  const host = useMemo(
    () => ({
      admit: (id, allow) => socket.emit('host:admit', { id, allow }),
      mute: (id) => socket.emit('host:mute', id),
      remove: (id) => socket.emit('host:remove', id),
      transfer: (id) => socket.emit('host:transfer', id),
      lowerHands: () => socket.emit('host:lower-hands'),
    }),
    [socket],
  );

  const peerCount = Object.keys(peers).length;
  const onLeaveClick = () => {
    if (isHost && peerCount > 0) setLeaveOpen((o) => !o);
    else onLeave('left');
  };

  /* ------------------------------------------------- mini window (PiP) */

  const pipRef = useRef(null);
  pipRef.current = pipWin;
  const openPip = useCallback(async () => {
    if (!miniWindowSupported() || pipRef.current) return;
    try {
      const w = await openMiniWindow();
      w.addEventListener('pagehide', () => setPipWin(null), { once: true });
      setPipWin(w);
    } catch (e) {
      console.warn('[pip]', e);
    }
  }, []);
  // Close it when leaving the meeting.
  useEffect(() => () => pipRef.current?.close(), []);
  // Chrome can open it on its own when you switch tabs during a call.
  useEffect(() => {
    if (!miniWindowSupported() || !navigator.mediaSession?.setActionHandler) return;
    try {
      navigator.mediaSession.setActionHandler('enterpictureinpicture', openPip);
    } catch {
      return;
    }
    return () => {
      try {
        navigator.mediaSession.setActionHandler('enterpictureinpicture', null);
      } catch {
        /* not supported */
      }
    };
  }, [openPip]);

  /* ------------------------------------------------------------ recording */

  const recRef = useRef(null);
  recRef.current = rec;
  const voiceTracks = () => [
    latest.current.media.audioTrack,
    latest.current.screenAudioTrack,
    ...Object.values(latest.current.streams || {}).flatMap((s) => s?.getAudioTracks() || []),
  ];
  const beginRecording = async () => {
    setRecOpen(false);
    try {
      const r = await startRecording({
        code,
        saveToFile,
        audioTracks: voiceTracks(),
        onStop: ({ savedAs }) => {
          setRec(null);
          push(savedAs === 'file' ? 'Recording saved to your computer' : 'Recording downloaded to your computer');
        },
      });
      setRec(r);
      push({ icon: <Circle size={14} fill="#ea4335" color="#ea4335" />, text: 'Recording started. Everyone in the call can see it.', timeout: 5000 });
    } catch (e) {
      if (e?.name !== 'AbortError' && e?.name !== 'NotAllowedError') push(`Couldn't start recording: ${e?.message || 'unknown error'}`);
    }
  };
  const stopRecording = () => recRef.current?.stop();
  // Keep everyone's voice in the recording as people come and go.
  useEffect(() => {
    rec?.setAudioTracks(voiceTracks());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, streams, media.audioTrack, screenAudioTrack]);
  // Leaving the meeting finishes and saves the recording.
  useEffect(() => () => recRef.current?.stop(), []);

  /* ------------------------------------------------------------ shortcuts */

  useEffect(() => {
    let ptt = false;
    const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName) || e.target?.isContentEditable;
    const down = (e) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'd') {
        e.preventDefault();
        toggleMic();
      } else if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'e') {
        e.preventDefault();
        toggleCam();
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'h') {
        e.preventDefault();
        setHand((h) => !h);
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'c') {
        e.preventDefault();
        openPanel('chat');
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'n') {
        e.preventDefault();
        openPanel('notes');
      } else if ((e.ctrlKey || e.metaKey) && e.altKey && k === 'p') {
        e.preventDefault();
        openPanel('people');
      } else if (e.code === 'Space' && !e.repeat && !typing(e) && !latest.current.media.micOn && canUseMic) {
        // Hold space to talk while muted.
        if (document.activeElement?.tagName === 'BUTTON') return;
        e.preventDefault();
        ptt = true;
        latest.current.media.setMic(true);
      }
    };
    const up = (e) => {
      if (e.code === 'Space' && ptt) {
        ptt = false;
        latest.current.media.setMic(false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [toggleMic, toggleCam, openPanel, canUseMic]);

  /* -------------------------------------------------------------- render */

  const selfTile = {
    id: selfId,
    name,
    avatar,
    isSelf: true,
    audio: media.micOn || !!screenAudioTrack,
    video: !!(screenTrack || media.videoTrack),
    presenting: !!screenTrack,
    sharingAudio: !!screenAudioTrack,
    rec: !!rec,
    hand,
    videoTrack: screenTrack || media.videoTrack,
    level: localLevel,
    speaking: media.micOn && localLevel > LOCAL_SPEAKING,
  };
  const remoteTiles = Object.values(peers)
    .sort((a, b) => a.joinedAt - b.joinedAt)
    .map((p) => {
      const lv = levels[p.id] || 0;
      return { ...p, stream: streams[p.id], conn: conn[p.id] || 'new', level: lv, speaking: p.audio && lv > REMOTE_SPEAKING };
    });
  const tiles = [selfTile, ...remoteTiles];
  const names = useMemo(() => {
    const m = Object.fromEntries(Object.values(peers).map((p) => [p.id, p.name]));
    m[selfId] = name;
    return m;
  }, [peers, selfId, name]);

  const captionLines = ccOn
    ? Object.entries(captions)
        .sort((a, b) => a[1].ts - b[1].ts)
        .slice(-2)
        .map(([id, c]) => ({ id, name: id === selfId ? 'You' : peers[id]?.name || '', text: c.text }))
    : [];

  return (
    <div className="meeting">
      {!online && (
        <div className="offline-banner">
          <WifiOff size={18} /> You're offline. Trying to reconnect…
        </div>
      )}

      <div className="meeting-body">
        <Stage
          tiles={tiles}
          pinnedId={pinnedId}
          onPin={togglePin}
          layout={layout}
          activeSpeaker={activeSpeaker}
          hostId={hostId}
          feature={
            board.open && !boardHidden ? (
              <Whiteboard
                socket={socket}
                code={code}
                selfId={selfId}
                names={names}
                openedBy={board.by}
                canDraw={canBoard}
                canClose={isHost || board.by === selfId}
                onHide={() => setBoardHidden(true)}
                onClose={() => socket.emit('wb:close')}
                push={push}
              />
            ) : null
          }
        >
          {board.open && boardHidden && (
            <button className="stage-pill" onClick={() => setBoardHidden(false)}>
              <PenLine size={16} /> The whiteboard is open <span>Show</span>
            </button>
          )}
          {captionLines.length > 0 && (
            <div className="captions">
              {captionLines.map((l) => (
                <p key={l.id}>
                  <strong>{l.name}</strong> {l.text}
                </p>
              ))}
            </div>
          )}
          {isHost && waiting.length > 0 && panel !== 'people' && (
            <button className="admit-banner" onClick={() => openPanel('people')}>
              {waiting.length === 1 ? `${waiting[0].name} wants to join` : `${waiting.length} people want to join`}
              <span>View</span>
            </button>
          )}
          <div className="reactions-layer" aria-hidden="true">
            {reactions.map((r) => (
              <div key={r.id} className="float-reaction" style={{ left: `${r.x}%`, '--drift': `${r.drift}px` }}>
                <span className="fr-emoji">{r.emoji}</span>
                <span className="fr-name">{r.from === selfId ? 'You' : r.name}</span>
              </div>
            ))}
          </div>
        </Stage>

        {panel === 'chat' && (
          <ChatPanel
            messages={messages}
            selfId={selfId}
            onSend={(t) => socket.emit('chat', t)}
            onClose={() => setPanel(null)}
            canChat={canChat}
            isHost={isHost}
            chatEnabled={settings.chat}
            onToggleChat={(v) => socket.emit('host:settings', { chat: v })}
          />
        )}
        {panel === 'people' && (
          <PeoplePanel
            people={tiles}
            selfId={selfId}
            hostId={hostId}
            isHost={isHost}
            pinnedId={pinnedId}
            waiting={waiting}
            onClose={() => setPanel(null)}
            onCopy={copyLink}
            onPin={togglePin}
            host={host}
          />
        )}
        {panel === 'notes' && (
          <NotesPanel
            code={code}
            notes={notes}
            lines={noteLines}
            summary={summary}
            selfId={selfId}
            selfPro={selfPro}
            canToggle={canNotes}
            supported={captionsSupported()}
            micOn={media.micOn}
            writing={writing}
            error={notesError}
            onToggle={setNotesOn}
            onWrite={writeSummary}
            onLoad={loadNotes}
            onClose={() => setPanel(null)}
            onPro={showPro}
          />
        )}
        {panel === 'info' && <InfoPanel code={code} createdAt={createdAt} onClose={() => setPanel(null)} onCopy={copyLink} />}
        {panel === 'host' && isHost && (
          <HostPanel
            settings={settings}
            onChange={(patch) => socket.emit('host:settings', patch)}
            onClose={() => setPanel(null)}
            onEnd={() => socket.emit('host:end')}
          />
        )}
      </div>

      <ControlBar
        code={code}
        media={media}
        onToggleMic={toggleMic}
        onToggleCam={toggleCam}
        ccOn={ccOn}
        ccSupported={captionsSupported()}
        onToggleCc={() => setCcOn((v) => !v)}
        reactionsOpen={reactionsOpen}
        onToggleReactions={() => setReactionsOpen((v) => !v)}
        canReact={canReact}
        onReact={(e) => socket.emit('reaction', e)}
        presenting={!!screenTrack}
        sharingAudio={!!screenAudioTrack}
        onStartShare={startShare}
        onStartShareSilent={() => startShare('screen-only')}
        onStartAudioOnly={() => startShare('audio-only')}
        onStopShare={stopShare}
        hand={hand}
        onToggleHand={() => setHand((h) => !h)}
        onLayout={() => setLayoutOpen(true)}
        fullscreen={fullscreen}
        onFullscreen={toggleFullscreen}
        onCopy={copyLink}
        onSettings={() => setSettingsOpen(true)}
        pipSupported={miniWindowSupported()}
        pipOpen={!!pipWin}
        onPip={() => (pipWin ? pipWin.close() : openPip())}
        recSupported={recordingSupported()}
        recording={rec}
        othersRecording={remoteTiles.filter((p) => p.rec).map((p) => p.name)}
        onRecord={() => (rec ? stopRecording() : setRecOpen(true))}
        onLeaveClick={onLeaveClick}
        leaveOpen={leaveOpen}
        onLeaveClose={() => setLeaveOpen(false)}
        onJustLeave={() => onLeave('left')}
        onEndForAll={() => socket.emit('host:end')}
        panel={panel}
        onPanel={openPanel}
        peopleCount={tiles.length}
        unread={unread}
        isHost={isHost}
        boardOpen={board.open && !boardHidden}
        onBoard={() => (board.open && !boardHidden ? setBoardHidden(true) : openBoard())}
        notesOn={notes.on}
        selfPro={selfPro}
      />

      {Object.values(blockedAudio).some(Boolean) && (
        <button className="meeting-audio-unlock" onClick={() => window.dispatchEvent(new Event('openroom:enable-audio'))}>
          Tap to enable call audio
        </button>
      )}
      {remoteTiles.map((p) => (
        <RemoteAudio
          key={p.id}
          stream={p.stream}
          sinkId={media.selected.audiooutput}
          onBlocked={(blocked) => setBlockedAudio((m) => (m[p.id] === blocked ? m : { ...m, [p.id]: blocked }))}
        />
      ))}

      <Dialog open={layoutOpen} onClose={() => setLayoutOpen(false)} title="Change layout" dark>
        <div className="layout-options">
          {LAYOUTS.map((l) => (
            <label key={l.id} className={`layout-option ${layout === l.id ? 'active' : ''}`}>
              <input type="radio" name="layout" checked={layout === l.id} onChange={() => setLayout(l.id)} />
              <span>
                <strong>{l.title}</strong>
                <small>{l.sub}</small>
              </span>
              <LayoutIcon id={l.id} />
            </label>
          ))}
        </div>
      </Dialog>

      <ProDialog open={!!proReason} onClose={() => setProReason(null)} reason={proReason} />

      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} media={media} dark />

      <Dialog open={recOpen} onClose={() => setRecOpen(false)} title="Record this meeting" dark>
        <div className="rec-dialog">
          <p>
            The recording is saved on this computer. Nothing is uploaded. Everyone in the call will see that you're
            recording, so ask for their permission first.
          </p>
          {canPickFile() && (
            <div className="rec-options" role="radiogroup" aria-label="How to save">
              <label className={`rec-option ${saveToFile ? 'active' : ''}`}>
                <input type="radio" name="rec-save" checked={saveToFile} onChange={() => setSaveToFile(true)} />
                <span>
                  <strong>Save to a file as it records</strong>
                  <small>Choose where to save it first. Best for long meetings.</small>
                </span>
              </label>
              <label className={`rec-option ${!saveToFile ? 'active' : ''}`}>
                <input type="radio" name="rec-save" checked={!saveToFile} onChange={() => setSaveToFile(false)} />
                <span>
                  <strong>Download when I stop</strong>
                  <small>Good for short recordings.</small>
                </span>
              </label>
            </div>
          )}
          <p className="rec-tip">
            <Disc size={16} />
            <span>
              Next, choose <strong>This tab</strong> to record the meeting as you see it, or pick another tab, window or
              screen.
            </span>
          </p>
          <div className="dialog-actions">
            <button className="btn-text" onClick={() => setRecOpen(false)}>
              Cancel
            </button>
            <button className="rec-start" onClick={beginRecording}>
              <Circle size={12} fill="currentColor" /> Start recording
            </button>
          </div>
        </div>
      </Dialog>

      {pipWin && (
        <MiniWindow
          win={pipWin}
          code={code}
          tiles={tiles}
          activeSpeaker={activeSpeaker}
          pinnedId={pinnedId}
          hostId={hostId}
          recording={!!rec || remoteTiles.some((p) => p.rec)}
          c={{
            micOn: media.micOn,
            camOn: media.camOn,
            canUseMic,
            canUseCam,
            presenting: !!screenTrack,
            hand,
            onToggleMic: toggleMic,
            onToggleCam: toggleCam,
            onStartShare: startShare,
            onStopShare: stopShare,
            onToggleHand: () => setHand((h) => !h),
            onLeave: () => onLeave('left'),
          }}
        />
      )}
      <Toasts toasts={toasts} dismiss={dismiss} dark />
    </div>
  );
}

function LayoutIcon({ id }) {
  const s = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.6 };
  return (
    <svg width="56" height="36" viewBox="0 0 56 36" className="layout-icon" aria-hidden="true">
      {id === 'tiled' && [0, 1, 2, 3].map((i) => <rect key={i} x={2 + (i % 2) * 27} y={2 + Math.floor(i / 2) * 17} width="25" height="15" rx="2" {...s} />)}
      {id === 'spotlight' && <rect x="2" y="2" width="52" height="32" rx="3" {...s} />}
      {id === 'sidebar' && (
        <>
          <rect x="2" y="2" width="36" height="32" rx="3" {...s} />
          <rect x="41" y="2" width="13" height="9" rx="2" {...s} />
          <rect x="41" y="13.5" width="13" height="9" rx="2" {...s} />
          <rect x="41" y="25" width="13" height="9" rx="2" {...s} />
        </>
      )}
      {id === 'auto' && (
        <>
          <rect x="2" y="2" width="52" height="32" rx="3" {...s} />
          <rect x="38" y="22" width="13" height="9" rx="2" {...s} />
        </>
      )}
    </svg>
  );
}
