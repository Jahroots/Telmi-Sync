import {safeStorage} from 'electron'
import {getParametersPath} from './AppPaths.js'
import {createAbsVault} from './AbsVault.js'

const
  absVault = createAbsVault(safeStorage, () => getParametersPath('abs-tokens.json'), process.platform)

let
  mainWindow = null,
  pending = null // {promise, resolve, reject} while the passphrase dialog is open

const
  bindAbsWindow = (window) => {
    mainWindow = window
  },

  // Resolves once the vault is usable. In passphrase mode it opens the dialog in the renderer (once per
  // session, shared by concurrent callers); rejects with 'abs-vault-locked' if the user cancels.
  ensureAbsUnlocked = () => {
    if (absVault.isUnlocked()) {
      return Promise.resolve()
    }
    if (pending === null) {
      pending = {}
      pending.promise = new Promise((resolve, reject) => Object.assign(pending, {resolve, reject}))
      mainWindow.webContents.send('abs-passphrase-request', {initialize: !absVault.isInitialized()})
    }
    return pending.promise
  },

  // throws the vault errors as-is (wrong/short passphrase) so the dialog can display them
  submitAbsPassphrase = (passphrase) => {
    absVault.unlock(passphrase)
    if (pending !== null) {
      pending.resolve()
      pending = null
    }
  },

  cancelAbsUnlock = () => {
    if (pending !== null) {
      pending.reject(new Error('abs-vault-locked'))
      pending = null
    }
  },

  // saved key for a server, or null when none ('abs-vault-locked' if the user refuses to unlock)
  readAbsToken = async (baseUrl) => {
    if (!absVault.has(baseUrl)) {
      return null
    }
    await ensureAbsUnlocked()
    return absVault.get(baseUrl)
  }

export {absVault, bindAbsWindow, ensureAbsUnlocked, submitAbsPassphrase, cancelAbsUnlock, readAbsToken}
