import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'

const source = await readFile(new URL('./index.ts', import.meta.url), 'utf8')
const script = stripTypeScriptTypes(source.replace(/^import .*;\r?$/gm, ''), { mode: 'strip' })

async function runReport({ hasCourses, sendError, closeError }) {
  const rows = {
    courses: hasCourses ? [{ id: 'course', name: 'Course', stage: 'middle' }] : [],
    course_assignments: hasCourses ? [{ user_id: 'teacher', course_id: 'course', kind: 'teacher' }] : [],
    profiles: [{ id: 'teacher', email: 'teacher@example.test', active: true }],
    weekly_plans: [],
    curriculum_versions: [],
  }
  const query = table => {
    const builder = {
      select: () => builder, eq: () => builder, is: () => builder,
      order: () => builder, lte: () => builder, gte: () => builder, lt: () => builder,
      single: async () => ({ data: { role: 'admin', email: 'admin@example.test', active: true }, error: null }),
      range: async () => ({ data: rows[table], error: null }),
    }
    return builder
  }
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: 'admin' } }, error: null }) },
    from: query,
  }
  let handler
  let clients = 0
  let closes = 0
  const errors = []
  class SMTPClient {
    constructor() { clients++ }
    async send() { if (sendError) throw new Error('SMTP connection failed') }
    async close() {
      closes++
      if (closeError) throw new TypeError("Cannot read properties of undefined (reading 'close')")
    }
  }
  runInNewContext(script, {
    Deno: { env: { get: () => 'test' }, serve: fn => { handler = fn } },
    createClient: () => supabase,
    SMTPClient,
    isCourseInReviewScope: () => true,
    teacherCompliance: reports => reports,
    Response,
    console: { error: (...args) => errors.push(args) },
  })
  const response = await handler({
    method: 'POST',
    headers: new Headers({ Authorization: 'Bearer test' }),
    json: async () => ({ mode: 'test', week_start: '2026-12-13' }),
  })
  return { response, body: await response.json(), clients, closes, errors }
}

test('a report with no recipients does not create or close an SMTP client', async () => {
  const result = await runReport({ hasCourses: false, closeError: true })
  assert.equal(result.response.status, 200)
  assert.deepEqual(result.body.emails, [])
  assert.equal(result.clients, 0)
  assert.equal(result.closes, 0)
})

test('an SMTP cleanup error does not hide the original delivery failure', async () => {
  const result = await runReport({ hasCourses: true, sendError: true, closeError: true })
  assert.equal(result.response.status, 200)
  assert.equal(result.body.emails[0].status, 'failed')
  assert.match(result.body.emails[0].error, /SMTP connection failed/)
  assert.equal(result.closes, 1)
  assert.equal(result.errors.length, 2)
})

test('successful deliveries remain visible if SMTP cleanup fails', async () => {
  const result = await runReport({ hasCourses: true, closeError: true })
  assert.equal(result.response.status, 200)
  assert.equal(result.body.emails[0].status, 'sent')
  assert.equal(result.closes, 1)
  assert.equal(result.errors.length, 1)
})
