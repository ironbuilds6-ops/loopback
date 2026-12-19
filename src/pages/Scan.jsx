import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, fnErrorMessage } from '../lib/supabase'
import { compressImage } from '../lib/image'
import { evaluate } from '../lib/decision'
import Trace from '../components/Trace'

const STAGES = {
  idle: '',
  uploading: 'Uploading photo…',
  identifying: 'Identifying the items…',
  saving: 'Working out the best next step for each…',
}

// Built-in photos so anyone can try the app without e-waste to hand.
const SAMPLES = [
  { id: 'phone', src: '/samples/swollen-phone.jpg', label: 'Cracked phone with a swollen battery' },
  { id: 'pile', src: '/samples/pile-bin.jpg', label: 'A bin of mixed dead devices' },
  { id: 'laptop', src: '/samples/broken-laptop.jpg', label: 'Laptop with a cracked screen' },
]

export default function Scan() {
  const nav = useNavigate()
  const camera = useRef(null)
  const gallery = useRef(null)
  const [file, setFile] = useState(null)
  const [sample, setSample] = useState(null)
  const [preview, setPreview] = useState(null)
  const [stage, setStage] = useState('idle')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!file) { setPreview(null); return }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function pickSample(s) {
    setError('')
    try {
      const res = await fetch(s.src)
      if (!res.ok) throw new Error('Could not load the sample photo.')
      const blob = await res.blob()
      setFile(new File([blob], `${s.id}.jpg`, { type: 'image/jpeg' }))
      setSample(s.id)
    } catch (e) {
      setError(e.message)
    }
  }

  function clearPhoto() {
    setFile(null)
    setSample(null)
    if (camera.current) camera.current.value = ''
    if (gallery.current) gallery.current.value = ''
  }

  async function run() {
    setError('')
    try {
      const { data: userData } = await supabase.auth.getUser()
      const uid = userData?.user?.id
      if (!uid) throw new Error('Please reload the page and try again.')

      setStage('uploading')
      const blob = await compressImage(file)
      const path = `${uid}/${crypto.randomUUID()}.jpg`
      const { error: upErr } = await supabase.storage.from('device-images').upload(path, blob, { contentType: 'image/jpeg' })
      if (upErr) throw new Error(`Upload failed: ${upErr.message}`)

      setStage('identifying')
      const { data, error: fnErr } = await supabase.functions.invoke('identify-device', { body: { image_path: path } })
      if (fnErr) throw new Error(await fnErrorMessage(fnErr))
      const items = data?.items?.length ? data.items : data?.identification ? [data.identification] : []
      if (!items.length) throw new Error('No electronic items found in this photo. Try a clearer photo with the items spread out.')

      setStage('saving')
      const scanId = crypto.randomUUID()
      const rows = items.map((it) => {
        const qty = it.quantity || 1
        const totalKg = Math.round((it.est_weight_kg || 0.3) * qty * 100) / 100
        const ev = evaluate({
          deviceType: it.device_type,
          condition: it.condition,
          ageYears: it.age_estimate_years,
          hazards: it.hazards,
          weightKg: totalKg,
          quantity: qty,
        })
        return {
          scan_id: scanId,
          image_path: path,
          // sample: true keeps built-in photos out of the accuracy numbers
          ai_output: { ...it, meta: data.meta, ...(sample ? { sample: true } : {}) },
          device_type: it.device_type,
          brand: it.brand,
          model_guess: it.model_guess,
          condition: it.condition,
          hazards: it.hazards,
          decision: ev.decision,
          decision_score: ev.scores[ev.decision],
          decision_explanation: { factors: ev.factors, scores: ev.scores, safetyOverride: ev.safetyOverride },
          est_weight_kg: totalKg,
          est_value_inr: ev.estValueInr,
          status: 'decided',
        }
      })
      const { data: saved, error: insErr } = await supabase.from('devices').insert(rows).select('id')
      if (insErr) throw new Error(`Could not save: ${insErr.message}`)
      nav(saved.length === 1 ? `/device/${saved[0].id}` : `/scan/${scanId}`)
    } catch (e) {
      setError(e.message)
      setStage('idle')
    }
  }

  const busy = stage !== 'idle'
  return (
    <section className="narrow">
      <Trace current={0} />
      <h1>Scan your e-waste</h1>
      <p className="lede">Take one clear photo. It can show a single device or a pile: spread the items apart so each one is visible. We'll identify up to 8 kinds of item at once.</p>

      {/* Two inputs: one opens the camera, the other opens the photo gallery or file picker. */}
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => { setFile(e.target.files?.[0] ?? null); setSample(null); setError('') }}
      />
      <input
        ref={gallery}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => { setFile(e.target.files?.[0] ?? null); setSample(null); setError('') }}
      />

      {preview ? (
        <img src={preview} alt="Selected items" className="preview" />
      ) : (
        <div className="picker">
          <button type="button" className="dropzone" onClick={() => camera.current?.click()}>
            <strong>Take a photo</strong>
            <span>Opens your camera</span>
          </button>
          <button type="button" className="dropzone alt" onClick={() => gallery.current?.click()}>
            <strong>Choose from gallery</strong>
            <span>JPG, PNG, or WebP</span>
          </button>
        </div>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {busy && <p className="note" role="status">{STAGES[stage]}</p>}

      <div className="row">
        {preview && <button className="btn" onClick={clearPhoto} disabled={busy}>Choose another photo</button>}
        <button className="btn primary" onClick={run} disabled={!file || busy}>{busy ? 'Working…' : 'Identify the items'}</button>
      </div>

      {!preview && (
        <section className="samples" aria-labelledby="samples-title">
          <h2 id="samples-title">No dead devices handy? Try a sample photo</h2>
          <p className="fine">Tap one, then press Identify. These are AI-generated images made for demonstration, not photos of real devices.</p>
          <div className="sample-grid">
            {sample === null && SAMPLES.map((s) => (
              <button key={s.id} type="button" className="sample-btn" onClick={() => pickSample(s)} disabled={busy}>
                <img src={s.src} alt="" loading="lazy" />
                <span>{s.label}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="fine">Photos are sent to Google's Gemini API for identification. Don't include faces, documents, or screens with personal data.</p>
    </section>
  )
}
