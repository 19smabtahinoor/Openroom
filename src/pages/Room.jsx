import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { closeSignal, warmSignal } from '../lib/signal';
import { useLocalMedia } from '../hooks/useLocalMedia';
import { useAuthUser } from '../lib/auth';
import { SIGNAL_URL } from '../lib/config';
import Lobby from './Lobby';
import Meeting from './Meeting';
import { StatusScreen } from './StatusScreen';
import { addRecent, DEFAULT_ICE, getClientId, getStoredName, isValidCode, setStoredName } from '../lib/utils';

export default function Room() {
  const params = useParams();
  const code = (params.code || '').toLowerCase();
  const navigate = useNavigate();
  const media = useLocalMedia();
  const auth = useAuthUser();
  const avatar = auth.user?.imageUrl || '';
  const [phase, setPhase] = useState(isValidCode(code) ? 'lobby' : 'invalid');
  const [name, setName] = useState(getStoredName());
  const [socket, setSocket] = useState(null);
  const [peek, setPeek] = useState(null);
  const [joinData, setJoinData] = useState(null);
  const [joinError, setJoinError] = useState('');
  const [iceServers, setIceServers] = useState(DEFAULT_ICE);
  const iceReady = useRef(Promise.resolve());
  const [connected, setConnected] = useState(false);
  // 'ok' | 'slow' (still trying) | 'down' (gave up waiting; it keeps retrying)
  const [link, setLink] = useState('ok');
  const [attempt, setAttempt] = useState(0);
  const presentOnJoin = useRef(false);

  useEffect(() => {
    document.title = `Openroom - ${code}`;
  }, [code]);

  // Signed-in users join with their account name.
  useEffect(() => {
    if (auth.user?.name) setName(auth.user.name);
  }, [auth.user?.name]);

  useEffect(() => {
    iceReady.current = fetch(`${SIGNAL_URL}/api/ice`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.iceServers?.length) setIceServers(d.iceServers);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const s = warmSignal();
    s.on('lobby:admitted', (d) => {
      setJoinData(d);
      setPhase('meeting');
    });
    const up = () => {
      setConnected(true);
      setLink('ok');
    };
    s.on('connect', up);
    s.on('resumed', up);
    // The server forgot us while we were waiting to be let in: ask again.
    s.on('connect', () => setPhase((p) => (p === 'waiting' ? 'lobby' : p)));
    s.on('disconnect', () => setConnected(false));
    s.on('lobby:denied', () => setPhase((p) => (p === 'waiting' ? 'denied' : p)));
    setSocket(s);
    if (s.connected) up();
    return () => closeSignal(s);
  }, []);

  // Don't leave people looking at "Connecting…" forever.
  useEffect(() => {
    if (connected) return;
    setLink('ok');
    const slow = setTimeout(() => setLink('slow'), 6000);
    const down = setTimeout(() => setLink('down'), 60000);
    return () => {
      clearTimeout(slow);
      clearTimeout(down);
    };
  }, [connected, attempt]);

  const retryConnect = () => {
    socket?.disconnect().connect();
    setAttempt((a) => a + 1);
  };

  // Show who's already in the call while you're in the lobby.
  useEffect(() => {
    if (!socket || phase !== 'lobby') return;
    const run = () => socket.connected && socket.emit('room:peek', code, setPeek);
    run();
    socket.on('connect', run);
    const t = setInterval(run, 3000);
    return () => {
      clearInterval(t);
      socket.off('connect', run);
    };
  }, [socket, phase, code]);

  const join = useCallback(
    async (present = false) => {
      const n = name.trim();
      if (!n || !socket) return;
      setStoredName(n);
      setJoinError('');
      presentOnJoin.current = present;
      setPhase('joining');
      await iceReady.current;
      const token = await auth.getToken().catch(() => null);
      socket.emit(
        'room:join',
        { code, name: n, avatar, token, clientId: getClientId(), audio: media.micOn, video: media.camOn },
        (res) => {
          if (res?.error) {
            setJoinError(
              res.code === 'auth'
                ? 'Guest access is not enabled on this server yet. Update the server to allow joining by name, or sign in with Google.'
                : res.error,
            );
            setPhase('lobby');
          } else if (res?.status === 'waiting') {
            setPhase('waiting');
          } else if (res?.status === 'joined') {
            setJoinData(res);
            setPhase('meeting');
          }
        },
      );
    },
    [name, avatar, auth, socket, code, media.micOn, media.camOn],
  );

  const leave = useCallback(
    (reason = 'left') => {
      socket?.emit('room:leave');
      media.release();
      addRecent(code);
      setJoinData(null);
      setPhase(reason);
    },
    [socket, media, code],
  );

  const backToLobby = () => {
    setPhase('lobby');
    media.start();
  };

  if (phase === 'invalid') {
    return (
      <StatusScreen
        title="Check your meeting code"
        text={`"${params.code}" isn't a valid meeting code. Codes look like abc-defg-hij.`}
        primary={{ label: 'Return to home screen', onClick: () => navigate('/') }}
      />
    );
  }

  if (phase === 'meeting' && joinData) {
    return (
      <Meeting
        socket={socket}
        code={code}
        join={joinData}
        media={media}
        name={name.trim()}
        avatar={avatar}
        getToken={auth.getToken}
        iceServers={iceServers}
        startPresenting={presentOnJoin.current}
        onLeave={leave}
      />
    );
  }

  if (phase === 'waiting') {
    return (
      <StatusScreen
        spinner
        title="Asking to be let in…"
        text="You'll join the call when someone lets you in"
        primary={{
          label: 'Cancel',
          onClick: () => {
            socket?.emit('room:leave');
            setPhase('lobby');
          },
        }}
      />
    );
  }

  if (phase === 'denied') {
    return (
      <StatusScreen
        title="You can't join this call"
        text="Someone in the call denied your request to join"
        primary={{ label: 'Return to home screen', onClick: () => navigate('/') }}
        secondary={{ label: 'Try again', onClick: backToLobby }}
      />
    );
  }

  if (phase === 'left' || phase === 'removed' || phase === 'ended') {
    const copy = {
      left: ['You left the meeting', ''],
      removed: ["You've been removed from the meeting", 'The host removed you from this call'],
      ended: ['The meeting has ended', 'The host ended the meeting for everyone'],
    }[phase];
    return (
      <StatusScreen
        title={copy[0]}
        text={copy[1]}
        countdown={60}
        onCountdownEnd={() => navigate('/')}
        primary={phase === 'left' ? { label: 'Rejoin', onClick: backToLobby, outline: true } : null}
        secondary={{ label: 'Return to home screen', onClick: () => navigate('/'), filled: true }}
      />
    );
  }

  return (
    <Lobby
      code={code}
      media={media}
      name={name}
      setName={setName}
      peek={peek}
      connected={connected}
      link={link}
      onRetry={retryConnect}
      joining={phase === 'joining'}
      error={joinError}
      onJoin={join}
    />
  );
}
