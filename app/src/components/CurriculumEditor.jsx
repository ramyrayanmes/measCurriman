// src/components/CurriculumEditor.jsx
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import ListEditor from './ListEditor'
import TableEditor from './TableEditor'
import VersionsPanel from './VersionsPanel'
import CurriculumImport from './CurriculumImport'
import PlanDownloadButtons from './PlanDownloadButtons'
import SectionComments from './SectionComments'
import { useToast } from '../toastContext'
import { fetchAll } from '../supabasePagination'
import {
  GRADING_COLS, OUTLINE_COLS, normalizeCurriculum, toStorable,
} from '../curriculumModel'

const AUTOSAVE_MS = 1500

export default function CurriculumEditor(props) {
  const { course, userId, canEdit, initialVersionId } = props
  const toast = useToast()
  const [reloadTick, setReloadTick] = useState(0)
  const [state, setState] = useState({ loading: true })
  const [mode, setMode] = useState(initialVersionId ? 'versions' : 'official')
  const [viewing, setViewing] = useState(null)
  const [copyOwner, setCopyOwner] = useState(userId)
  const [drafts, setDrafts] = useState([])
  const beforeLeave = props.curriculumSave

  // Opened from a notification: show that version (falls back to the list if it is gone).
  useEffect(() => {
    if (!initialVersionId) return
    let cancelled = false
    supabase.from('curriculum_versions')
      .select('id, version_number, name, content, author_id, change_note, change_summary, created_at, profiles:author_id(full_name)')
      .eq('id', initialVersionId).maybeSingle()
      .then(({ data }) => { if (!cancelled && data) setViewing(data) })
    return () => { cancelled = true }
  }, [initialVersionId])

  useEffect(() => {
    let cancelled = false
    const copyQuery = canEdit
      ? supabase.from('curriculum_working_copies')
          .select('content, based_on, updated_at, revision')
          .eq('user_id', copyOwner).eq('course_id', course.id).maybeSingle()
      : Promise.resolve({ data: null })
    const officialQuery = supabase.from('official_versions')
      .select('version_id, curriculum_versions(content, version_number, name, created_at)')
      .eq('course_id', course.id).maybeSingle()

    Promise.all([copyQuery, officialQuery]).then(([copy, official]) => {
      if (cancelled) return
      const error = copy.error || official.error
      setState({
        loading: false,
        error: error?.message,
        copy: copy.data,
        official: official.data
          ? { id: official.data.version_id, ...official.data.curriculum_versions }
          : null,
      })
    })
    return () => { cancelled = true }
  }, [course.id, copyOwner, canEdit, reloadTick])

  useEffect(() => {
    if (!props.isAdmin) return
    let cancelled = false
    fetchAll(() => supabase.from('curriculum_working_copies')
      .select('user_id, profiles:user_id(full_name,email)')
      .eq('course_id', course.id).order('user_id'))
      .then(rows => { if (!cancelled) setDrafts(rows) })
      .catch(error => { if (!cancelled) toast(error.message, 'error') })
    return () => { cancelled = true }
  }, [course.id, props.isAdmin, reloadTick, toast])

  const reload = () => { setState({ loading: true }); setReloadTick(t => t + 1) }

  async function leaveEditor() {
    return props.leaveCurriculum()
  }

  async function switchMode(next) {
    if (next === mode && !viewing) return
    if (!await leaveEditor()) return
    setViewing(null)
    setMode(next)
    if (next !== 'versions') reload()
  }

  // Replaces the user's private working copy with a saved version and opens the editor.
  async function replaceWorkingCopyFromVersion(version) {
    if (!await leaveEditor()) return
    const current = await supabase.from('curriculum_working_copies')
      .select('revision').eq('user_id', userId).eq('course_id', course.id).maybeSingle()
    if (current.error) { toast(current.error.message, 'error'); return }
    if (!window.confirm('Replace your working copy with this version?')) return
    const { error } = await supabase.rpc('save_curriculum_working_copy', {
      p_owner: userId, p_course: course.id, p_content: version.content,
      p_based_on: version.id, p_revision: current.data?.revision ?? null,
    })
    if (error) { toast(error.message, 'error'); return }
    toast('Working copy replaced')
    setCopyOwner(userId)
    setViewing(null)
    setMode('edit')
    reload()
  }

  const toolbar = (
    <div className="cv-mode-bar">
      <button className={`tab${mode === 'official' ? ' active' : ''}`} onClick={() => switchMode('official')}>
        📘 Official curriculum
      </button>
      {canEdit && <button className={`tab${mode === 'edit' && !viewing ? ' active' : ''}`} onClick={() => switchMode('edit')}>
        ✏️ {copyOwner === userId ? 'My working copy' : 'Teacher working copy'}
      </button>}
      <button className={`tab${mode === 'versions' ? ' active' : ''}`} onClick={() => switchMode('versions')}>
        🕐 Versions
      </button>
    </div>
  )

  const defaults = {
    department: props.department.name,
    grade: props.grade?.name ?? props.course.name ?? '',
  }

  if (mode === 'versions') {
    return (
      <div>
        {toolbar}
        {viewing ? (
          <div>
            <button className="btn btn-ghost btn-sm" onClick={async () => { if (await leaveEditor()) setViewing(null) }}>← Back to versions</button>
            <ReviewView
              key={viewing.id}
              {...props}
              snapshot={viewing}
              onView={setViewing}
            />
          </div>
        ) : (
          <VersionsPanel
            course={course}
            userId={userId}
            isAdmin={props.isAdmin}
            isAuditor={props.isAuditor}
            reviewer={props.reviewer}
            canDecideReview={props.canDecideReview}
            canEdit={canEdit}
            defaults={defaults}
            onView={setViewing}
            onUse={replaceWorkingCopyFromVersion}
          />
        )}
      </div>
    )
  }

  if (state.loading) return <div className="card"><p className="muted">Loading curriculum…</p></div>
  if (state.error) return <div className="card"><p className="error">{state.error}</p></div>

  return (
    <div>
      {toolbar}
      {mode === 'official' && state.official && canEdit && !course.archived_at && (
        <button className="btn btn-ghost btn-sm" onClick={() => replaceWorkingCopyFromVersion(state.official)}>
          Use official as my working copy
        </button>
      )}
      {mode === 'edit' && props.isAdmin && (
        <label className="fg">Working copy owner
          <select value={copyOwner} onChange={async e => {
            const next = e.target.value
            if (!await leaveEditor()) return
            setCopyOwner(next)
            reload()
          }}>
            <option value={userId}>My working copy</option>
            {drafts.filter(d => d.user_id !== userId).map(d => (
              <option key={d.user_id} value={d.user_id}>{d.profiles?.full_name || d.profiles?.email || d.user_id}</option>
            ))}
          </select>
        </label>
      )}
      <div className={mode === 'official' ? 'official-curriculum' : undefined}>
        <EditorBody
          key={`${course.id}-${copyOwner}-${mode}-${reloadTick}`}
          {...props}
          canEdit={mode === 'edit' && canEdit}
          copyOwner={copyOwner}
          copy={mode === 'edit' ? state.copy : null}
          official={state.official}
          beforeLeave={beforeLeave}
          onReset={reload}
        />
      </div>
    </div>
  )
}

function ReviewView({ snapshot, onView, ...props }) {
  const toast = useToast()
  const [review, setReview] = useState(undefined)
  const [officialId, setOfficialId] = useState(undefined)
  const [error, setError] = useState(null)
  const [editing, setEditing] = useState(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([
      supabase.from('curriculum_reviews').select('status').eq('version_id', snapshot.id).maybeSingle(),
      supabase.from('official_versions').select('version_id').eq('course_id', props.course.id).maybeSingle(),
    ]).then(([reviewResult, officialResult]) => {
        if (!cancelled) {
          setReview(reviewResult.data)
          setOfficialId(officialResult.data?.version_id ?? null)
          setError((reviewResult.error || officialResult.error)?.message ?? null)
        }
      })
    return () => { cancelled = true }
  }, [snapshot.id, props.course.id])

  async function decide(decision) {
    const note = window.prompt(decision === 'returned' ? 'Explain what should be changed (required):' : 'Optional approval comment:', '')
    if (note === null) return
    if (decision === 'returned' && !note.trim()) { toast('A return comment is required', 'error'); return }
    const { error } = await supabase.rpc('decide_curriculum_review', {
      p_version: snapshot.id, p_decision: decision, p_note: note.trim() || null,
    })
    if (error) toast(error.message, 'error')
    else { toast(decision === 'approved' ? 'Review approved' : 'Version returned for changes'); setReview({ status: decision }) }
  }

  async function setOfficial() {
    if (!window.confirm(`Make "${snapshot.name}" the Current Official version?`)) return
    const { error } = await supabase.rpc('set_official_version', { p_version: snapshot.id })
    if (error) toast(error.message, 'error')
    else { setOfficialId(snapshot.id); toast(`"${snapshot.name}" is now the Current Official version`) }
  }

  async function saved(id) {
    const { data, error } = await supabase.from('curriculum_versions')
      .select('id, version_number, name, content, author_id, change_note, change_summary, created_at, profiles:author_id(full_name)')
      .eq('id', id).single()
    if (error) { toast(`Version saved, but could not be opened: ${error.message}`, 'error'); return }
    onView(data)
  }

  const pending = review?.status === 'pending'
  return <>
    {error && <p className="error">{error}</p>}
    {!editing && !props.course.archived_at && <div className="tbl-actions">
      {props.canDecideReview && pending && <>
        <button className="btn btn-primary btn-sm" onClick={() => decide('approved')}>Approve review</button>
        <button className="btn btn-ghost btn-sm" onClick={() => decide('returned')}>Return for changes</button>
        <button className="btn btn-ghost btn-sm" onClick={() => setEditing(true)}>Edit submitted version</button>
      </>}
      {props.isAdmin && review?.status === 'approved' && officialId !== undefined && officialId !== snapshot.id &&
        <button className="btn btn-primary btn-sm" onClick={setOfficial}>★ Set as Official</button>}
    </div>}
    <EditorBody {...props} snapshot={snapshot} copy={null} official={null}
      beforeLeave={props.curriculumSave} reviewEditing={editing} review={review}
      onReviewSaved={saved} />
  </>
}

export function EditorBody({ course, department, grade, userId, canEdit, isAuditor, copy, official, snapshot, onReset, beforeLeave, copyOwner = userId, reviewEditing = false, review, canDecideReview, reviewer, isAdmin, onReviewSaved }) {
  const toast = useToast()
  const readOnly = (Boolean(snapshot) && !reviewEditing) || (!snapshot && !canEdit) || Boolean(course.archived_at)
  const defaults = { department: department.name, grade: grade?.name ?? course.name ?? '' }

  const [content, setContent] = useState(() =>
    normalizeCurriculum(snapshot?.content ?? copy?.content ?? official?.content, defaults)
  )
  const [status, setStatus] = useState(copy ? 'saved' : 'idle')
  const [savedAt, setSavedAt] = useState(copy?.updated_at ?? null)
  const [open, setOpen] = useState(() => new Set([1]))
  const [versionForm, setVersionForm] = useState(null)
  const [versionName, setVersionName] = useState('')
  const [versionNote, setVersionNote] = useState('')
  const [savingVersion, setSavingVersion] = useState(false)

  const latest = useRef(content)
  const dirty = useRef(false)
  const timer = useRef(null)
  const revision = useRef(copy?.revision ?? null)
  const saving = useRef(null)

  async function save() {
    if (reviewEditing) return !dirty.current
    if (saving.current) {
      const ok = await saving.current
      return ok && (!dirty.current || save())
    }
    if (!dirty.current) return true
    saving.current = (async () => {
      while (dirty.current) {
        dirty.current = false
        setStatus('saving')
        const { data, error } = await supabase.rpc('save_curriculum_working_copy', {
          p_owner: copyOwner, p_course: course.id, p_content: toStorable(latest.current),
          p_based_on: copy?.based_on ?? official?.id ?? null, p_revision: revision.current,
        }).single()
        if (error) {
          dirty.current = true
          setStatus('error')
          toast(error.message, 'error')
          return false
        }
        revision.current = data.revision
        setSavedAt(data.updated_at)
      }
      setStatus('saved')
      return true
    })().finally(() => { saving.current = null })
    const result = await saving.current
    return result && (!dirty.current || save())
  }

  const saveRef = useRef(save)
  useEffect(() => { saveRef.current = save })

  useEffect(() => {
    if (readOnly || !beforeLeave) return
    const flush = () => { clearTimeout(timer.current); return saveRef.current() }
    flush.discard = () => { clearTimeout(timer.current); dirty.current = false }
    beforeLeave.current = flush
    const warn = event => {
      if (dirty.current || saving.current) { event.preventDefault(); event.returnValue = '' }
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      clearTimeout(timer.current)
      if (beforeLeave.current === flush) beforeLeave.current = null
      window.removeEventListener('beforeunload', warn)
      if (dirty.current && !reviewEditing) saveRef.current()
    }
  }, [beforeLeave, readOnly, reviewEditing])

  const update = useCallback(patch => {
    const next = { ...latest.current, ...patch(latest.current) }
    latest.current = next
    dirty.current = true
    setContent(next)
    setStatus('dirty')
    clearTimeout(timer.current)
    if (!reviewEditing) timer.current = setTimeout(saveRef.current, AUTOSAVE_MS)
  }, [reviewEditing])

  const setMeta = (key, value) => update(c => ({ meta: { ...c.meta, [key]: value } }))
  const setField = (section, key, value) => update(c => ({ [section]: { ...c[section], [key]: value } }))

  async function resetToOfficial() {
    const msg = official
      ? 'Discard your working copy and start again from the Current Official version?'
      : 'Discard your working copy and start from a blank template?'
    if (!window.confirm(msg)) return
    clearTimeout(timer.current)
    if (saving.current && !await saving.current) return
    const { error } = await supabase.rpc('reset_curriculum_working_copy', {
      p_owner: copyOwner, p_course: course.id, p_revision: revision.current,
    })
    if (error) { toast(error.message, 'error'); return }
    dirty.current = false
    toast('Working copy reset')
    onReset()
  }

  const toggle = n => setOpen(prev => {
    const next = new Set(prev)
    if (next.has(n)) next.delete(n); else next.add(n)
    return next
  })

  const c = content
  const list = (section, key = 'items') => (
    <ListEditor
      items={c[section][key]}
      readOnly={readOnly}
      onChange={items => setField(section, key, items)}
    />
  )
  const text = (label, section, key, extra) => (
    <div className="fg">
      <label>{label}</label>
      <textarea
        value={c[section][key]}
        disabled={readOnly}
        style={extra}
        onChange={e => setField(section, key, e.target.value)}
      />
    </div>
  )
  const textInput = (label, section, key) => (
    <div className="fg">
      <label>{label}</label>
      <input type="text" value={c[section][key]} disabled={readOnly}
        onChange={e => setField(section, key, e.target.value)} />
    </div>
  )

  const sections = [
    ['Course Description', text('Description', 'courseDescription', 'text')],
    ['Course Objectives', <>
      {text('Introduction', 'courseObjectives', 'intro')}
      <div className="fg"><label>Items</label>{list('courseObjectives')}</div>
    </>],
    ['Learning Outcomes', <>
      {text('Introduction', 'learningOutcomes', 'intro')}
      <div className="fg"><label>Items</label>{list('learningOutcomes')}</div>
    </>],
    ['Course Materials & Resources', <div className="fg">{list('courseMaterials')}</div>],
    ['Course Content', <>
      {textInput('Semester 1 Title', 'courseContent', 'semesterOneTitle')}
      <div className="fg"><label>Semester 1 Content</label>{list('courseContent', 'semesterOneItems')}</div>
      {textInput('Semester 2 Title', 'courseContent', 'semesterTwoTitle')}
      <div className="fg"><label>Semester 2 Content</label>{list('courseContent', 'semesterTwoItems')}</div>
    </>],
    ['Teaching Methods', <div className="fg">{list('teachingMethods')}</div>],
    ['List of Projects', <div className="fg">{list('projects')}</div>],
    ['List of Trips', <div className="fg">{list('trips')}</div>],
    ['List of Internships & Events', <div className="fg">{list('internships')}</div>],
    ['Grading Criteria', (
      <TableEditor columns={GRADING_COLS} rows={c.gradingCriteria.rows} readOnly={readOnly}
        onChange={rows => setField('gradingCriteria', 'rows', rows)} />
    )],
    ['Curriculum Outline — Semester 1', (
      <TableEditor columns={OUTLINE_COLS} rows={c.curriculumOutlineSemesterOne.rows} readOnly={readOnly}
        onChange={rows => setField('curriculumOutlineSemesterOne', 'rows', rows)} />
    )],
    ['Curriculum Outline — Semester 2', (
      <TableEditor columns={OUTLINE_COLS} rows={c.curriculumOutlineSemesterTwo.rows} readOnly={readOnly}
        onChange={rows => setField('curriculumOutlineSemesterTwo', 'rows', rows)} />
    )],
    ['Notes & Changes', text('Notes', 'notes', 'text', { minHeight: 100 })],
  ]

  const metaFields = [
    ['school', 'School', true],
    ['department', 'Department', true],
    ['grade', 'Grade', true],
    ['creditHours', 'Credit Hrs', false],
    ['hoursPerWeek', 'Annual Instruction Hrs', false],
    ['academicYear', 'Academic Year', false],
  ]

  // Used by the Word import: replaces the content and saves it straight away.
  function applyImported(next) {
    latest.current = next
    dirty.current = true
    setContent(next)
    setStatus('dirty')
    clearTimeout(timer.current)
    return saveRef.current()
  }

  async function saveVersion(e) {
    e.preventDefault()
    if (!versionName.trim()) return
    setSavingVersion(true)
    clearTimeout(timer.current)
    if (revision.current === null) dirty.current = true
    if (!await saveRef.current()) { setSavingVersion(false); return }
    const { data: versionId, error } = await supabase.rpc('save_curriculum_copy_version', {
      p_course: course.id, p_owner: copyOwner, p_revision: revision.current,
      p_name: versionName.trim(), p_note: versionNote.trim() || null,
    })
    if (error) { setSavingVersion(false); toast(error.message, 'error'); return }
    if (versionForm === 'submit') {
      const { error: submitError } = await supabase.rpc('submit_curriculum_review', { p_version: versionId })
      if (submitError) {
        toast(`Version saved, but submission failed: ${submitError.message}. Submit it from Versions.`, 'error')
      } else {
        toast(`Version "${versionName.trim()}" submitted for review`)
      }
    } else {
      toast(`Version "${versionName.trim()}" saved`)
    }
    setSavingVersion(false)
    setVersionForm(null)
    setVersionName('')
    setVersionNote('')
  }

  async function saveReviewVersion(e) {
    e.preventDefault()
    if (!versionName.trim()) return
    setSavingVersion(true)
    const { data, error } = await supabase.rpc('save_reviewed_curriculum', {
      p_version: snapshot.id, p_content: toStorable(latest.current),
      p_name: versionName.trim(), p_note: versionNote.trim() || null,
    })
    setSavingVersion(false)
    if (error) { toast(error.message, 'error'); return }
    dirty.current = false
    toast('Reviewer-edited version saved and submitted for review')
    await onReviewSaved(data)
  }

  const officialLabel = official
    ? `v${official.version_number}${official.name ? ` — ${official.name}` : ''}`
    : null

  return (
    <div>
      {snapshot && (
        <div className="readonly-banner cv-banner">
          <span>👁 {reviewEditing ? 'Editing a new revision of' : 'Viewing'} version v{snapshot.version_number} — {snapshot.name}.</span>
          <span className="cv-actions">
            <PlanDownloadButtons table="curriculum_versions" recordId={snapshot.id} isAuditor={isAuditor} />
          </span>
        </div>
      )}
      {readOnly && !snapshot && !course.archived_at && !official && (
        <div className="readonly-banner cv-banner">
          <span>👁 No official version has been set yet.</span>
        </div>
      )}
      {readOnly && !snapshot && official && <div className="cv-actions">
        <PlanDownloadButtons table="curriculum_versions" recordId={official.id} isAuditor={isAuditor} />
      </div>}

      {reviewEditing && <form className="card version-form" onSubmit={saveReviewVersion}>
        <h3>Save reviewer-edited version</h3>
        <p className="muted">The original remains in history. This revision will be submitted for review.</p>
        <label>Version name <input value={versionName} onChange={e => setVersionName(e.target.value)} required /></label>
        <label>Note (optional) <textarea value={versionNote} onChange={e => setVersionNote(e.target.value)} /></label>
        <button className="btn btn-primary btn-sm" disabled={savingVersion || !versionName.trim()}>{savingVersion ? 'Saving…' : 'Save revision'}</button>
      </form>}
      {!readOnly && !reviewEditing && (
        <div className="cv-timestamp">
          <span className="ts-label">Working copy:</span>
          <span className={`save-status save-${status}`}>
            {status === 'saving' && 'Saving…'}
            {status === 'dirty' && 'Unsaved changes'}
            {status === 'error' && 'Save failed. Keep or copy your edits before reloading.'}
            {(status === 'saved' || status === 'idle') && (savedAt
              ? `Saved ${new Date(savedAt).toLocaleString()}`
              : 'Not yet saved')}
          </span>
          <span className="ts-meta">
            {copyOwner !== userId ? 'Editing teacher working copy' : copy ? 'Visible to you and administrators' : official ? `Started from official ${officialLabel}` : 'Blank template'}
          </span>
          <span className="cv-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={savingVersion} onClick={() => setVersionForm(v => v === 'save' ? null : 'save')}>
              💾 Save as version
            </button>
            <button type="button" className="btn btn-primary btn-sm" disabled={savingVersion} onClick={() => setVersionForm(v => v === 'submit' ? null : 'submit')}>
              Submit for review
            </button>
            <CurriculumImport defaults={defaults} getCurrent={() => latest.current} onApply={applyImported} />
            {copyOwner === userId && <PlanDownloadButtons
              table="curriculum_working" recordId={course.id} isAuditor={false}
              beforeDownload={async () => { if (!await saveRef.current()) throw new Error('Working copy could not be saved') }}
            />}
            {copyOwner === userId && <button type="button" className="btn btn-ghost btn-sm" onClick={resetToOfficial}>
              ↺ {official ? 'Reset to official' : 'Start over'}
            </button>}
          </span>
        </div>
      )}

      {!readOnly && versionForm && (
        <form className="card version-form" onSubmit={saveVersion}>
          <h3>{versionForm === 'submit' ? 'Submit working copy for review' : 'Save as a named version'}</h3>
          <p className="muted">
            A saved version cannot be edited. Submit it for review; an administrator can publish it after approval.
          </p>
          <div className="fg">
            <label>Version name</label>
            <input type="text" value={versionName} required autoFocus
              placeholder="e.g. Fall 2026 revision" onChange={e => setVersionName(e.target.value)} />
          </div>
          <div className="fg">
            <label>Note (optional) — what did you change and why?</label>
            <textarea value={versionNote} onChange={e => setVersionNote(e.target.value)} />
          </div>
          <div className="tbl-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={savingVersion} onClick={() => setVersionForm(null)}>Cancel</button>
            <button className="btn btn-primary btn-sm" disabled={savingVersion || !versionName.trim()}>
              {savingVersion ? 'Saving…' : versionForm === 'submit' ? 'Save and submit' : 'Save version'}
            </button>
          </div>
        </form>
      )}

      <div className="meta-card">
        {metaFields.map(([key, label, locked]) => (
          <div className="meta-field" key={key}>
            <label>{label}</label>
            <input type="text" value={c.meta[key]} disabled={readOnly || locked}
              onChange={e => setMeta(key, e.target.value)} />
          </div>
        ))}
      </div>
      {snapshot && review && (reviewer || isAdmin || snapshot.author_id === userId) &&
        <SectionComments versionId={snapshot.id} sectionKey="meta" userId={userId} canComment={canDecideReview && review.status === 'pending' && !course.archived_at} />}

      {sections.map(([title, body], i) => {
        const n = i + 1
        const sectionKey = ['courseDescription', 'courseObjectives', 'learningOutcomes', 'courseMaterials', 'courseContent', 'teachingMethods', 'projects', 'trips', 'internships', 'gradingCriteria', 'curriculumOutlineSemesterOne', 'curriculumOutlineSemesterTwo', 'notes'][i]
        const isOpen = open.has(n)
        return (
          <div className="section-card" key={n}>
            <div className={`section-head${isOpen ? ' open' : ''}`} onClick={() => toggle(n)}>
              <div className="section-title"><span className="section-num">{n}</span>{title}</div>
              <svg className="section-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                <path d="M6 9l6 6 6-6" />
              </svg>
            </div>
            {isOpen && <div className="section-body open">
              {body}
              {snapshot && review && (reviewer || isAdmin || snapshot.author_id === userId) &&
                <SectionComments versionId={snapshot.id} sectionKey={sectionKey} userId={userId} canComment={canDecideReview && review.status === 'pending' && !course.archived_at} />}
            </div>}
          </div>
        )
      })}
    </div>
  )
}
