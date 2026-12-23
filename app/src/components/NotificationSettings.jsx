import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useToast } from '../toastContext'

export default function NotificationSettings() {
  const [enabled, setEnabled] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const toast = useToast()

  useEffect(() => {
    let cancelled = false
    supabase.from('notification_settings').select('automatic_enabled').eq('id', true).single()
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message)
        else setEnabled(data.automatic_enabled)
      })
    return () => { cancelled = true }
  }, [])

  async function change(value) {
    if (!value && !window.confirm('Pause all automatic notifications and emails, including review notices, reminders, scheduled reports and auditor download emails? Manual reports remain available.')) return
    setBusy(true)
    const { data, error } = await supabase.from('notification_settings')
      .update({ automatic_enabled: value }).eq('id', true).select('automatic_enabled').single()
    setBusy(false)
    if (error) { setError(error.message); toast(error.message, 'error'); return }
    setEnabled(data.automatic_enabled)
    setError(null)
    toast(value ? 'Automatic notifications enabled' : 'Automatic notifications paused')
  }

  return (
    <div className="card">
      <h3>Automatic notifications</h3>
      <p className="muted">Pause automatic reminders, review notifications, scheduled reports and auditor download emails during holidays. Manual reports still work; auditor downloads remain logged. Notifications missed while paused are not replayed.</p>
      {error && <p className="error">{error}</p>}
      {enabled === null ? !error && <p className="muted">Loading…</p> : (
        <label className="checkbox-pill"><input type="checkbox" checked={enabled} disabled={busy} onChange={e => change(e.target.checked)} /> Automatic notifications enabled</label>
      )}
    </div>
  )
}
