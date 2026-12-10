'use client';
import { useState, useRef } from 'react';

export default function DirectorClient() {
  const [brief, setBrief] = useState('A 30-second cinematic cyberpunk rain chase in Mumbai');
  const [style, setStyle] = useState('teal-and-orange grade, neon Devanagari signs, volumetric rain');
  const [sound, setSound] = useState('tense synth music, rain, distant horns, Hindi dialogue');
  const [captions, setCaptions] = useState('Mumbai. 2087.\nThey never stop.\nRUN.');
  const [aspect, setAspect] = useState('9:16');
  const [token, setToken] = useState('');
  const [job, setJob] = useState(null);
  const [err, setErr] = useState('');
  const timer = useRef(null);

  const headers = { 'Content-Type': 'application/json', ...(token ? { 'x-director-token': token } : {}) };

  async function start() {
    setErr(''); setJob(null);
    const lines = captions.split('\n').filter(Boolean);
    const res = await fetch('/api/director', {
      method: 'POST', headers,
      body: JSON.stringify({ brief, style, sound, aspect, captions: lines, shots: Math.max(1, lines.length || 3) }),
    });
    const data = await res.json();
    if (!res.ok) return setErr(data.error || 'Failed to start');
    poll(data.id);
  }

  function poll(id) {
    clearInterval(timer.current);
    timer.current = setInterval(async () => {
      const res = await fetch(`/api/director?id=${id}`, { headers });
      const data = await res.json();
      setJob(data);
      if (data.status !== 'running') clearInterval(timer.current);
    }, 3000);
  }

  const running = job?.status === 'running';
  const field = { width: '100%', padding: 8, background: '#111', color: '#eee', border: '1px solid #333', borderRadius: 6 };
  return (
    <main style={{ maxWidth: 720, margin: '40px auto', padding: 16, color: '#eee', fontFamily: 'system-ui' }}>
      <h1>Video Director</h1>
      <p style={{ opacity: 0.7 }}>Brief → keyframes → Seedance clips → stitched, captioned MP4. Uses your MuAPI credits.</p>
      <label>Brief<textarea style={field} rows={2} value={brief} onChange={(e) => setBrief(e.target.value)} /></label>
      <label>Visual style<input style={field} value={style} onChange={(e) => setStyle(e.target.value)} /></label>
      <label>Sound direction<input style={field} value={sound} onChange={(e) => setSound(e.target.value)} /></label>
      <label>Captions (one line per shot — sets the shot count)<textarea style={field} rows={4} value={captions} onChange={(e) => setCaptions(e.target.value)} /></label>
      <label>Aspect <select style={field} value={aspect} onChange={(e) => setAspect(e.target.value)}><option>9:16</option><option>16:9</option><option>1:1</option></select></label>
      <label>Access token (if DIRECTOR_TOKEN is set)<input style={field} type="password" value={token} onChange={(e) => setToken(e.target.value)} /></label>
      <button onClick={start} disabled={running} style={{ marginTop: 12, padding: '10px 18px' }}>{running ? 'Generating…' : 'Generate video'}</button>
      {err && <p style={{ color: '#f66' }}>{err}</p>}
      {job && <pre style={{ background: '#111', padding: 12, whiteSpace: 'pre-wrap' }}>{job.logs.join('\n')}</pre>}
      {job?.status === 'done' && (
        <>
          <video src={`/api/director?id=${job.id}&download=1`} controls style={{ width: '100%', marginTop: 12 }} />
          <p><a href={`/api/director?id=${job.id}&download=1`} download="film.mp4" style={{ color: '#6cf' }}>Download MP4</a></p>
        </>
      )}
    </main>
  );
}
