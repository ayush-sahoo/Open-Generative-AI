'use client';
import { useEffect, useRef, useState } from 'react';

const field = { width: '100%', padding: 8, background: '#111', color: '#eee', border: '1px solid #333', borderRadius: 6, marginBottom: 10 };

export default function DirectorClient() {
  const [code, setCode] = useState('');
  const [me, setMe] = useState(null); // { credits, label, jobs }
  const [brief, setBrief] = useState('A 30-second cinematic cyberpunk rain chase in Mumbai');
  const [style, setStyle] = useState('teal-and-orange grade, neon Devanagari signs, volumetric rain');
  const [sound, setSound] = useState('tense synth music, rain, distant horns, Hindi dialogue');
  const [captions, setCaptions] = useState('Mumbai. 2087.\nThey never stop.\nRUN.');
  const [aspect, setAspect] = useState('9:16');
  const [err, setErr] = useState('');
  const [playing, setPlaying] = useState(null); // { id, url }
  const timer = useRef(null);

  const hdr = (c = code) => ({ 'Content-Type': 'application/json', 'x-invite-code': c });

  async function refresh(c = code) {
    const res = await fetch('/api/director', { headers: hdr(c) });
    const data = await res.json();
    if (!res.ok) { setMe(null); throw new Error(data.error || 'Request failed'); }
    setMe(data);
    return data;
  }

  async function signIn(c) {
    setErr('');
    try { await refresh(c); localStorage.setItem('director_code', c); setCode(c); } catch (e) { setErr(e.message); }
  }

  useEffect(() => {
    const saved = localStorage.getItem('director_code');
    if (saved) signIn(saved);
    return () => clearInterval(timer.current);
  }, []);

  // Poll while any job is running.
  useEffect(() => {
    clearInterval(timer.current);
    if (me?.jobs?.some((j) => j.status === 'running')) timer.current = setInterval(() => refresh().catch(() => {}), 3000);
    return () => clearInterval(timer.current);
  }, [me, code]);

  function signOut() { localStorage.removeItem('director_code'); setCode(''); setMe(null); setPlaying(null); }

  async function start() {
    setErr('');
    const lines = captions.split('\n').filter(Boolean);
    const res = await fetch('/api/director', {
      method: 'POST', headers: hdr(),
      body: JSON.stringify({ brief, style, sound, aspect, captions: lines, shots: Math.max(1, lines.length || 3) }),
    });
    const data = await res.json();
    if (!res.ok) return setErr(data.error || 'Failed to start');
    refresh();
  }

  async function play(id) {
    const res = await fetch(`/api/director?id=${id}&download=1`, { headers: { 'x-invite-code': code } });
    if (!res.ok) return setErr('Could not load video');
    if (playing?.url) URL.revokeObjectURL(playing.url);
    setPlaying({ id, url: URL.createObjectURL(await res.blob()) });
  }

  const wrap = { maxWidth: 720, margin: '40px auto', padding: 16, color: '#eee', fontFamily: 'system-ui' };

  if (!me) {
    return (
      <main style={wrap}>
        <h1>Video Director</h1>
        <p style={{ opacity: 0.7 }}>Invite-only. Enter your invite code.</p>
        <input style={field} placeholder="DIR-XXXXXXXXXXXX" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && signIn(code.trim())} />
        <button onClick={() => signIn(code.trim())} style={{ padding: '10px 18px' }}>Enter</button>
        {err && <p style={{ color: '#f66' }}>{err}</p>}
      </main>
    );
  }

  const running = me.jobs.some((j) => j.status === 'running');
  const shots = Math.max(1, captions.split('\n').filter(Boolean).length || 3);
  return (
    <main style={wrap}>
      <h1>Video Director</h1>
      <p style={{ opacity: 0.7 }}>
        {me.label ? `${me.label} · ` : ''}<b>{me.credits}</b> credits (1 per clip) · <a href="#" onClick={(e) => { e.preventDefault(); signOut(); }} style={{ color: '#6cf' }}>sign out</a>
      </p>
      <label>Brief<textarea style={field} rows={2} value={brief} onChange={(e) => setBrief(e.target.value)} /></label>
      <label>Visual style<input style={field} value={style} onChange={(e) => setStyle(e.target.value)} /></label>
      <label>Sound direction<input style={field} value={sound} onChange={(e) => setSound(e.target.value)} /></label>
      <label>Captions (one line per shot — sets the clip count)<textarea style={field} rows={4} value={captions} onChange={(e) => setCaptions(e.target.value)} /></label>
      <label>Aspect <select style={field} value={aspect} onChange={(e) => setAspect(e.target.value)}><option>9:16</option><option>16:9</option><option>1:1</option></select></label>
      <button onClick={start} disabled={running || me.credits < shots} style={{ padding: '10px 18px' }}>
        {running ? 'Generating…' : `Generate (${shots} credit${shots > 1 ? 's' : ''})`}
      </button>
      {err && <p style={{ color: '#f66' }}>{err}</p>}

      {playing && <video src={playing.url} controls autoPlay style={{ width: '100%', marginTop: 16 }} />}
      {playing && <p><a href={playing.url} download="film.mp4" style={{ color: '#6cf' }}>Download MP4</a></p>}

      <h2 style={{ marginTop: 28 }}>Your videos</h2>
      {me.jobs.length === 0 && <p style={{ opacity: 0.6 }}>Nothing yet.</p>}
      {me.jobs.map((j) => (
        <div key={j.id} style={{ background: '#111', padding: 10, borderRadius: 6, marginBottom: 8 }}>
          <div><b>{j.status}</b> · {j.cost} credit{j.cost > 1 ? 's' : ''} · {new Date(j.createdAt).toLocaleString()}</div>
          <div style={{ opacity: 0.8 }}>{j.brief}</div>
          {j.status === 'running' && <pre style={{ whiteSpace: 'pre-wrap', margin: '6px 0 0' }}>{j.logs.slice(-3).join('\n')}</pre>}
          {j.status === 'failed' && <div style={{ color: '#f88' }}>{j.error} (credits refunded)</div>}
          {j.status === 'done' && <button onClick={() => play(j.id)} style={{ marginTop: 6 }}>Watch</button>}
        </div>
      ))}
    </main>
  );
}
