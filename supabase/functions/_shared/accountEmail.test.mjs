import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { accountSetupUrl, sendPasswordSetup } from './accountEmail.ts'

afterEach(() => { delete globalThis.Deno })

test('requires a secure app URL and preserves existing parameters', () => {
  globalThis.Deno = { env: { get: () => undefined } }
  assert.throws(accountSetupUrl, /APP_URL/)
  globalThis.Deno.env.get = () => 'http://example.test'
  assert.throws(accountSetupUrl, /HTTPS/)
  globalThis.Deno.env.get = () => 'https://example.test/app?source=mail'
  assert.equal(accountSetupUrl(), 'https://example.test/app?source=mail&account_setup=1')
})

test('requests a recovery link and surfaces delivery-request errors', async () => {
  let request
  const client = { auth: { resetPasswordForEmail: async (email, options) => {
    request = { email, options }
    return { error: null }
  } } }
  await sendPasswordSetup(client, 'person@example.test', 'https://example.test/?account_setup=1')
  assert.deepEqual(request, { email: 'person@example.test', options: { redirectTo: 'https://example.test/?account_setup=1' } })
  client.auth.resetPasswordForEmail = async () => ({ error: new Error('SMTP unavailable') })
  await assert.rejects(sendPasswordSetup(client, 'person@example.test', 'https://example.test/'), /SMTP unavailable/)
})
