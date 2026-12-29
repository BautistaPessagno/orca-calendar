// The error every backend throws, with a `kind` the panel turns into a state and a sentence it
// shows as is, in the language of the moment.
import { t } from '../shared/i18n.mjs'

export const MESSAGES = Object.freeze({
  get needsSetup() { return t('error.needsSetup') },
  get unauthenticated() { return t('error.unauthenticated') },
  get rateLimited() { return t('error.rateLimited') },
  get offline() { return t('error.offline') },
  get blocked() { return t('error.blocked') },
  get macOnly() { return t('error.macOnly') },
  get noAccess() { return t('error.noAccess') },
  get notAsked() { return t('error.notAsked') },
  get restricted() { return t('error.restricted') },
  get timeout() { return t('error.timeout') }
})

export class CalendarError extends Error {
  constructor(kind, message, extra) {
    super(message)
    this.kind = kind
    if (extra) Object.assign(this, extra)
  }
}

export const toCalendarError = (error) =>
  error instanceof CalendarError ? error : new CalendarError('error', t('error.unreadableDetail', { detail: String(error?.message ?? error).trim() }))
