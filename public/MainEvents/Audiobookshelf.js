import {ipcMain} from 'electron'
import {absGetItems, absGetLibraries} from './Helpers/Audiobookshelf.js'
import {
  absVault,
  bindAbsWindow,
  cancelAbsUnlock,
  ensureAbsUnlocked,
  readAbsToken,
  submitAbsPassphrase
} from './Helpers/AbsVaultMain.js'

// The API key never goes back to the renderer: it is read from the vault here, in the main process.
function mainEventAudiobookshelf(mainWindow) {
  bindAbsWindow(mainWindow)

  const
    reply = (channel, promise) => promise
      .then((data) => mainWindow.webContents.send(channel, {data}))
      .catch((e) => mainWindow.webContents.send(channel, {error: e.message})),

    getToken = async (baseUrl) => {
      const token = await readAbsToken(baseUrl)
      if (token === null) {
        throw new Error('abs-token-missing')
      }
      return token
    },

    sendStatus = (baseUrl) => mainWindow.webContents.send(
      'abs-status-data',
      {hasToken: absVault.has(baseUrl), mode: absVault.mode()}
    )

  ipcMain.on('abs-status-get', (event, baseUrl) => sendStatus(baseUrl))

  ipcMain.on('abs-forget', (event, baseUrl) => {
    try {
      absVault.forget(baseUrl)
    } catch (ignored) {
      // not a valid URL
    }
    sendStatus(baseUrl)
  })

  // token omitted => reuse the saved one; a given token is saved only once the server accepted it
  ipcMain.on('abs-connect', (event, {baseUrl, token}) => reply('abs-libraries-data', (async () => {
    const libraries = await absGetLibraries(baseUrl, token || await getToken(baseUrl))
    if (token) {
      await ensureAbsUnlocked()
      absVault.save(baseUrl, token)
    }
    sendStatus(baseUrl)
    return libraries
  })()))

  ipcMain.on('abs-items-get', (event, {baseUrl, libraryId}) => reply('abs-items-data', (async () => absGetItems(baseUrl, await getToken(baseUrl), libraryId))()))

  // passphrase dialog (passphrase mode only)
  ipcMain.on('abs-unlock', (event, passphrase) => {
    try {
      submitAbsPassphrase(passphrase)
      mainWindow.webContents.send('abs-unlock-result', {ok: true})
    } catch (e) {
      mainWindow.webContents.send('abs-unlock-result', {error: e.message})
    }
  })
  ipcMain.on('abs-unlock-cancel', () => cancelAbsUnlock())
  ipcMain.on('abs-vault-reset', () => {
    absVault.reset()
    mainWindow.webContents.send('abs-unlock-result', {reset: true})
  })
}

export default mainEventAudiobookshelf
