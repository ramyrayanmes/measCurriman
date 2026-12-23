// src/components/LessonPeriodForm.jsx
import { useState } from 'react'
import { supabase } from '../supabaseClient'
import { useToast } from '../toastContext'
import { LESSON_PLAN_PROMPT } from '../lessonPlanPrompt'

const BLOOMS = [
  { value: 1, label: 'Remembering' },
  { value: 2, label: 'Understanding' },
  { value: 3, label: 'Applying' },
  { value: 4, label: 'Analyzing' },
  { value: 5, label: 'Evaluating' },
  { value: 6, label: 'Creating' },
]

export default function LessonPeriodForm({ weeklyPlanId, existing, initialPeriod, onSaved, onCancel }) {
  const toast = useToast()
  const source = existing ?? initialPeriod
  const [classSection, setClassSection] = useState(source?.class_section ?? '')
  const [lessonDate, setLessonDate] = useState(source?.lesson_date ?? '')
  const [learningObjectives, setLearningObjectives] = useState(source?.learning_objectives ?? '')
  const [description, setDescription] = useState(source?.description_of_lesson ?? '')
  const [bookPages, setBookPages] = useState(source?.book_pages ?? '')
  const [bloomsLevels, setBloomsLevels] = useState(source?.blooms_levels ?? [])
  const [materials, setMaterials] = useState(source?.materials_resources ?? '')
  const [differentiation, setDifferentiation] = useState(source?.differentiation ?? '')
  const [reflection, setReflection] = useState(existing?.reflection ?? '')
  const [classwork, setClasswork] = useState(source?.classwork ?? '')
  const [homework, setHomework] = useState(source?.homework ?? '')
  const [includeReflection, setIncludeReflection] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  function toggleBloom(value) {
    setBloomsLevels(prev => prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value])
  }

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(LESSON_PLAN_PROMPT)
      toast('Lesson-planning prompt copied')
    } catch (error) {
      toast(`Could not copy the prompt: ${error.message}. Select the text and copy it manually.`, 'error')
    }
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    setError(null)

    const payload = {
      weekly_plan_id: weeklyPlanId,
      class_section: classSection,
      lesson_date: lessonDate || null,
      learning_objectives: learningObjectives,
      description_of_lesson: description,
      book_pages: bookPages,
      blooms_levels: bloomsLevels,
      materials_resources: materials,
      differentiation,
      reflection,
      classwork,
      homework,
    }

    const { error } = existing
      ? await supabase.from('lesson_periods').update(payload).eq('id', existing.id)
      : await supabase.from('lesson_periods').insert(payload)

    setSaving(false)
    if (error) { setError(error.message); toast(error.message, 'error'); return }
    toast('Class period saved')
    onSaved()
  }

  return (
    <form onSubmit={handleSubmit} className="curriculum-form period-form">
      {!existing && (
        <details>
          <summary>AI lesson-planning prompt</summary>
          <p className="muted">Copy and adapt this prompt for your preferred AI tool. Do not include student names or other sensitive information.</p>
          <pre className="lesson-prompt">{LESSON_PLAN_PROMPT}</pre>
          <button type="button" className="btn btn-ghost btn-sm" onClick={copyPrompt}>Copy prompt</button>
        </details>
      )}
      <label>
        Class / Section
        <input value={classSection} onChange={e => setClassSection(e.target.value)} placeholder="e.g. Grade 3B" />
      </label>
      <label>
        Date
        <input type="date" value={lessonDate} onChange={e => setLessonDate(e.target.value)} />
      </label>
      <label>
        Learning Objectives
        <textarea rows={3} value={learningObjectives} onChange={e => setLearningObjectives(e.target.value)} />
      </label>
      <label>
        Lesson Title
        <textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} />
      </label>
      <label>
        Book & Pages
        <input value={bookPages} onChange={e => setBookPages(e.target.value)} />
      </label>

      <div>
        <span className="field-label">Bloom's Taxonomy (select all that apply)</span>
        <div className="subject-checkboxes">
          {BLOOMS.map(b => (
            <label key={b.value} className="checkbox-pill">
              <input type="checkbox" checked={bloomsLevels.includes(b.value)} onChange={() => toggleBloom(b.value)} />
              {b.value}. {b.label}
            </label>
          ))}
        </div>
      </div>

      <label>
        Materials/Resources Used
        <textarea rows={2} value={materials} onChange={e => setMaterials(e.target.value)} />
      </label>
      <label>
        Differentiation
        <textarea rows={2} value={differentiation} onChange={e => setDifferentiation(e.target.value)} />
      </label>
      <label>
        Reflection
        <textarea rows={2} value={reflection} onChange={e => setReflection(e.target.value)} />
      </label>
      {initialPeriod && <label className="checkbox-pill"><input type="checkbox" checked={includeReflection} onChange={e => { setIncludeReflection(e.target.checked); setReflection(e.target.checked ? initialPeriod.reflection ?? '' : '') }} /> Include original reflection</label>}
      <label>
        Classwork
        <textarea rows={2} value={classwork} onChange={e => setClasswork(e.target.value)} />
      </label>
      <label>
        Homework
        <textarea rows={2} value={homework} onChange={e => setHomework(e.target.value)} />
      </label>

      {error && <p className="error">{error}</p>}

      <div className="form-actions">
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : existing ? 'Save period' : 'Add period'}</button>
        <button type="button" onClick={onCancel} className="btn btn-ghost">Cancel</button>
      </div>
    </form>
  )
}
