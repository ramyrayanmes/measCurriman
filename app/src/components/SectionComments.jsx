import { useEffect, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useToast } from '../toastContext'

export default function SectionComments({ versionId, sectionKey, userId, canComment }) {
  const toast = useToast()
  const [comments, setComments] = useState(null)
  const [error, setError] = useState(null)
  const [body, setBody] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let cancelled = false
    supabase.from('curriculum_section_comments')
      .select('id, body, created_at, profiles:author_id(full_name)')
      .eq('version_id', versionId).eq('section_key', sectionKey)
      .order('created_at', { ascending: true })
      .then(({ data, error }) => {
        if (!cancelled) {
          setError(error?.message ?? null)
          setComments(data)
        }
      })
    return () => { cancelled = true }
  }, [versionId, sectionKey])

  async function add(e) {
    e.preventDefault()
    setSaving(true)
    const { data, error } = await supabase.from('curriculum_section_comments')
      .insert({ version_id: versionId, section_key: sectionKey, author_id: userId, body: body.trim() })
      .select('id, body, created_at, profiles:author_id(full_name)').single()
    setSaving(false)
    if (error) { toast(error.message, 'error'); return }
    setComments(current => [...(current ?? []), data])
    setBody('')
  }

  return (
    <div className="comments-box">
      <strong>Section feedback</strong>
      {error && <p className="error">{error}</p>}
      {!error && comments === null && <p className="muted">Loading…</p>}
      {comments?.map(comment => (
        <div className="comment" key={comment.id}>
          <div className="muted">{comment.profiles?.full_name || 'Unknown user'} • {new Date(comment.created_at).toLocaleString()}</div>
          <div>{comment.body}</div>
        </div>
      ))}
      {canComment && <form className="inline-form" onSubmit={add}>
        <input aria-label="Section feedback" value={body} onChange={e => setBody(e.target.value)} placeholder="Add feedback for this section…" />
        <button className="btn btn-ghost btn-sm" disabled={saving || comments === null || !!error || !body.trim()}>Add</button>
      </form>}
    </div>
  )
}
