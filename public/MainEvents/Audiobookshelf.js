import {ipcMain} from 'electron'
import {absGetItems, absGetLibraries} from './Helpers/Audiobookshelf.js'

function mainEventAudiobookshelf(mainWindow) {
  const reply = (channel, promise) => promise
    .then((data) => mainWindow.webContents.send(channel, {data}))
    .catch((e) => mainWindow.webContents.send(channel, {error: e.toString()}))

  ipcMain.on('abs-libraries-get', (event, {baseUrl, token}) => reply('abs-libraries-data', absGetLibraries(baseUrl, token)))
  ipcMain.on('abs-items-get', (event, {baseUrl, token, libraryId}) => reply('abs-items-data', absGetItems(baseUrl, token, libraryId)))
}

export default mainEventAudiobookshelf
