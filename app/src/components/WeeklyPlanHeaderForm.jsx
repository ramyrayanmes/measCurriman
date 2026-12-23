// src/components/WeeklyPlanHeaderForm.jsx
import { useState } from 'react'
import { supabase } from '../supabaseClient'
import { useToast } from '../toastContext'

export default function WeeklyPlanHeaderForm({ courseId, defaultGradeLevel, existing, duplicate, userId, onSaved, onCancel }) {
  const toast = useToast()
  const [semester, setSemester] = useState(existing?.semester ?? duplicate?.semester ?? 1)
  const [weekNumber, setWeekNumber] = useState(existing?.week_number ?? (duplicate ? duplicate.week_number + 1 : ''))
  const [dateFrom, setDateFrom] = useState(existing?.date_from ?? '')
  const [dateTo, setDateTo] = useState(existing?.date_to ?? '')
  const [gradeLevel, setGradeLevel] = useState(existing?.grade_level ?? duplicate?.grade_level ?? defaultGradeLevel ?? '')
  const [includeReflection, setIncludeReflection] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  async function handleSubmit(e) {
    e.preventDefault()
    if (dateTo < dateFrom) {
      setError('The end date must be on or after the start date.')
      return
    }
    setSaving(true)
    setError(null)

    const payload = {
      course_id: courseId,
      teacher_id: existing?.teacher_id ?? userId,
      semester: Number(semester),
      week_number: Number(weekNumber),
      date_from: dateFrom,
      date_to: dateTo,
      grade_level: gradeLevel,
    }

    const result = duplicate
      ? await supabase.rpc('duplicate_weekly_plan', {
          p_source: duplicate.id, p_semester: Number(semester), p_week: Number(weekNumber),
          p_date_from: dateFrom, p_date_to: dateTo, p_grade_level: gradeLevel,
          p_include_reflection: includeReflection,
        }).single()
      : existing
        ? await supabase.from('weekly_plans').update(payload).eq('id', existing.id).select().single()
        : await supabase.from('weekly_plans').insert(payload).select().single()

    setSaving(false)
    if (result.error) { setError(result.error.message); toast(result.error.message, 'error'); return }
    toast('Weekly plan saved')
    onSaved(result.data)
  }

  return (
    <form onSubmit={handleSubmit} className="curriculum-form">
      <label>
        Semester
        <select value={semester} onChange={e => setSemester(e.target.value)}>
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </label>
      <label>
        Week Number
        <input type="number" min="1" value={weekNumber} onChange={e => setWeekNumber(e.target.value)} required />
      </label>
      <label>
        Date From
        <input type="date" value={dateFrom} onChange={e => setDateFrom(e.target.value)} required />
      </label>
      <label>
        Date To
        <input type="date" value={dateTo} onChange={e => setDateTo(e.target.value)} required />
      </label>
      <label>
        Grade Level
        <input value={gradeLevel} onChange={e => setGradeLevel(e.target.value)} />
      </label>
      {duplicate && <label className="checkbox-pill"><input type="checkbox" checked={includeReflection} onChange={e => setIncludeReflection(e.target.checked)} /> Include reflections from the original periods</label>}

      {error && <p className="error">{error}</p>}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : existing ? 'Save week details' : duplicate ? 'Duplicate week' : 'Create week'}</button>
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
      </div>
    </form>
  )
}
