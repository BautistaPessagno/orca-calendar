// The texts: which language Orca's locale picks, the fallback to English, plurals, and that every
// key the code uses exists in every language.
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { afterEach, test } from 'node:test'
import activate, { deactivate } from '../worker.mjs'
import { createSampleBackend, createSampleTasks } from '../backends/sample.mjs'
import { STRINGS, currentLanguage, setLocale, t } from '../shared/i18n.mjs'
import { MESSAGES } from '../src/errors.mjs'
import { fakeSecrets, fakeSettings, fakeStorage } from './fakes.mjs'
import { hasChrome, runPanel } from './helpers/panel-page.mjs'

afterEach(() => setLocale('en-US'))

const root = new URL('../', import.meta.url)
const read = (path) => readFileSync(new URL(path, root), 'utf8')
const modules = (dir) => readdirSync(new URL(dir, root), { recursive: true }).filter((f) => f.endsWith('.mjs')).map((f) => `${dir}${f}`)
const sources = ['worker.mjs', 'panel/index.html', ...['backends/', 'panel/', 'shared/', 'src/'].flatMap(modules)].filter((f) => f !== 'shared/i18n.mjs').map(read)

const forms = (entry) => (typeof entry === 'string' ? [entry] : Object.values(entry))
const placeholders = (entry) => [...new Set(forms(entry).flatMap((text) => text.match(/\{\w+\}/g) ?? []))].sort()

test('any Spanish locale shows Spanish, everything else English', () => {
  for (const tag of ['es', 'es-AR', 'es-ES', 'es-419', 'ES-mx']) {
    setLocale(tag)
    assert.equal(currentLanguage(), 'es', tag)
    assert.equal(t('join.button'), 'Unirse')
  }
  for (const tag of ['en', 'en-GB', 'pt-BR', 'est', 'zh-Hant', '', 'not a locale', undefined, null]) {
    setLocale(tag)
    assert.equal(currentLanguage(), 'en', String(tag))
    assert.equal(t('join.button'), 'Join')
  }
})

test('dates use the exact locale, and es-ES for a bare "es"', () => {
  assert.equal(setLocale('es-AR'), 'es-AR')
  assert.equal(setLocale('es'), 'es-ES')
  assert.equal(setLocale('fr-CA'), 'fr-CA')
  assert.equal(setLocale(undefined), undefined)
  assert.equal(setLocale('not a locale'), undefined)
})

test('a missing key falls back to English', () => {
  const kept = STRINGS.es['join.button']
  delete STRINGS.es['join.button']
  try {
    setLocale('es-ES')
    assert.equal(t('join.button'), 'Join')
    assert.equal(t('view.done'), 'Listo')
  } finally {
    STRINGS.es['join.button'] = kept
  }
})

test('plurals, and names put in as they are', () => {
  setLocale('es')
  assert.equal(t('event.guests', { n: 1 }), '1 invitado')
  assert.equal(t('event.guests', { n: 0 }), '0 invitados')
  assert.equal(t('event.guests', { n: 3 }), '3 invitados')
  assert.equal(t('calendars.shown', { shown: 0, n: 1 }), '0 de 1 calendario')
  assert.match(t('tasks.listsFailed', { n: 1, lists: '“A”' }), /^No se pudo leer la lista de tareas “A”\./)
  assert.match(t('tasks.listsFailed', { n: 2, lists: '“A”, “B”' }), /^No se pudieron leer las listas de tareas “A”, “B”\./)
  assert.equal(t('status.now', { title: '$& {duration}' }), '$& {duration} ahora')
  setLocale('en')
  assert.match(t('tasks.listsFailed', { n: 1, lists: '“A”' }), /^Couldn’t read the task list “A”\./)
  assert.match(t('tasks.listsFailed', { n: 2, lists: '“A”, “B”' }), /^Couldn’t read the task lists “A”, “B”\./)
})

test('every key the code uses is in every language, and no key is left over', () => {
  const used = new Set(['accepted', 'tentative', 'declined', 'needsAction'].map((r) => `count.${r}`))
  for (const source of sources) {
    for (const [, first] of source.matchAll(/\bt\(([^(){}]*)/g)) for (const [, key] of first.matchAll(/'(\w+(?:\.\w+)+)'/g)) used.add(key)
  }
  assert.ok(used.size > 150, `found only ${used.size} keys`)
  for (const [language, strings] of Object.entries(STRINGS)) assert.deepEqual(Object.keys(strings).sort(), [...used].sort(), language)
})

test('every language fills in the same placeholders', () => {
  for (const [language, strings] of Object.entries(STRINGS)) {
    for (const [key, entry] of Object.entries(strings)) assert.deepEqual(placeholders(entry), placeholders(STRINGS.en[key]), `${language}: ${key}`)
  }
})

function startWorker(storage) {
  const now = () => Date.parse('2026-11-11T10:11:00Z') // The next sample meeting starts in 29 min.
  const handlers = new Map()
  const calls = []
  activate(
    {
      panels: { handle: (name, fn) => void handlers.set(name, fn), post() {} },
      settings: fakeSettings({ backend: 'sample', notifyMinutes: 60 }),
      storage,
      secrets: fakeSecrets(),
      host: { call: async (method, params) => (calls.push({ method, ...params }), { ok: true }) }
    },
    { now, backends: { sample: createSampleBackend({ now }), google: null, eventkit: null }, taskSources: { sample: createSampleTasks({ now }) } }
  )
  return { request: (name, input) => handlers.get(name)(input), last: (method) => calls.filter((c) => c.method === method).at(-1) }
}
const settle = () => new Promise((r) => setTimeout(r, 20))

test('the worker speaks the panel’s language, and still does after a restart', async () => {
  const storage = fakeStorage()
  let worker = startWorker(storage)
  assert.ok((await worker.request('agenda.get')).events.some((e) => e.title === 'Release week'))
  await settle()
  assert.match(worker.last('statusBar.update').text, / now$/)

  assert.ok((await worker.request('agenda.get', { locale: 'es-AR' })).events.some((e) => e.title === 'Semana de lanzamiento'))
  await settle()
  assert.match(worker.last('statusBar.update').text, / ahora$/)
  assert.match(worker.last('statusBar.update').tooltip, / · termina en \d+ min$/)
  await assert.rejects(worker.request('event.respond', { response: 'x' }), /Responde sí, quizá o no/)
  deactivate()

  setLocale(undefined)
  storage.values.notified = {}
  worker = startWorker(storage)
  await settle()
  assert.match(worker.last('statusBar.update').text, / ahora$/)
  assert.match(worker.last('notifications.show').title, / en 29 min$/)
  deactivate()
})

test('the panel in Spanish, telling the worker its locale once', { skip: hasChrome ? false : 'needs Google Chrome' }, async () => {
  setLocale('es-MX')
  const snapshot = { backend: 'google', status: 'needs-setup', message: MESSAGES.needsSetup, events: [], calendars: [], days: 3, capabilities: {} }
  const out = await runPanel({
    locale: 'es-MX',
    responses: { 'agenda.get': snapshot },
    script: `
      post('agenda.changed')
      await wait(200)
      done({
        inputs: calls.filter((c) => c.name === 'agenda.get').map((c) => c.input),
        lang: document.documentElement.lang,
        refresh: document.getElementById('refresh').getAttribute('aria-label'),
        heading: document.querySelector('h2').textContent,
        link: document.querySelector('.steps li button').dataset.url
      })`
  })
  assert.deepEqual(out, {
    inputs: [{ refresh: false, locale: 'es-MX' }, { refresh: false }],
    lang: 'es',
    refresh: 'Actualizar',
    heading: 'Conectar Google Calendar',
    link: 'https://console.cloud.google.com/projectcreate'
  })
})
