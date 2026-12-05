import {ipcMain} from 'electron'
import {getTelmiOSStoriesPath} from './Helpers/TelmiOSPath.js'
import {deleteStories} from './Helpers/StoriesProcess.js'
import {readStories} from './Helpers/Stories.js'

function mainEventTelmiOSStoriesReader(mainWindow) {
  ipcMain.on(
    'telmios-stories-get',
    async (event, telmiDevice) => {
      if(telmiDevice === null) {
        mainWindow.webContents.send('telmios-stories-data',[])
        return
      }
      const list = readStories(getTelmiOSStoriesPath(telmiDevice.drive))
      list.error.forEach((d) => mainWindow.webContents.send('error-warning', {title: 'story-corrupted', message: 'External drive : ' + telmiDevice.drive + ' | Story : ' + d}))
      mainWindow.webContents.send('telmios-stories-data', list.stories)
    }
  )

  ipcMain.on(
    'telmios-stories-delete',
    async (event, telmiDevice, stories) => {
      if (telmiDevice !== null) {
        deleteStories(
          mainWindow,
          stories.map((s) => s.path),
          () => {
            ipcMain.emit('telmios-stories-get', event, telmiDevice)
            ipcMain.emit('telmios-diskusage', event, telmiDevice)
          }
        )
      }
    }
  )
}

export default mainEventTelmiOSStoriesReader
