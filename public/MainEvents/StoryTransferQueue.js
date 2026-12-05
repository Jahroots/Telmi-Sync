import {ipcMain} from 'electron'
import * as path from 'path'
import {getTelmiOSStoriesPath} from './Helpers/TelmiOSPath.js'
import {BUILDING_PREFIX, removeBuildingDirs} from './Helpers/Stories.js'
import {rmDirectory} from './Helpers/Files.js'
import {createTaskQueue} from './Helpers/TaskQueue.js'
import runProcess from './Processes/RunProcess.js'

// Sends stories to the Miyoo one at a time (one card): each is copied into a staging folder and renamed when
// complete. Independent from the pack build queue: a pack can be built while another story is being sent.
// Returns {enqueue(device, stories)} so a finished build can queue its own transfer.
function mainEventStoryTransferQueue(mainWindow) {
  const
    start = (job, {progress, done}) => {
      const
        dstStoriesPath = getTelmiOSStoriesPath(job.device.drive),
        stagingName = BUILDING_PREFIX + job.id
      let succeeded = false, error = null

      // jobs are sequential: any staging folder here is a leftover (e.g. card removed in the middle of a copy)
      removeBuildingDirs(dstStoriesPath)

      const task = runProcess(
        mainWindow,
        path.join('Stories', 'StoryTransfer.js'),
        [dstStoriesPath, job.story.path, stagingName],
        () => {
          succeeded = true
        },
        progress,
        (message) => {
          error = message || 'error'
        },
        () => {
          try {
            succeeded || rmDirectory(path.join(dstStoriesPath, stagingName)) // cancelled or failed: nothing half-copied
          } catch (e) {
            // card gone: the leftover is purged by the next transfer
          } finally {
            ipcMain.emit('telmios-stories-get', {}, job.device)
            ipcMain.emit('telmios-diskusage', {}, job.device)
            done({status: succeeded ? 'done' : 'error', message: error})
          }
        }
      )

      return {cancel: () => task.process.kill()}
    },

    sendSnapshot = () => mainWindow.webContents.send('stories-transfer-queue-data', queue.snapshot()),

    queue = createTaskQueue({
      start,
      onChange: (snapshot) => mainWindow.webContents.send('stories-transfer-queue-data', snapshot)
    }),

    enqueue = (device, stories) => {
      if (device === null || device === undefined || !Array.isArray(stories)) {
        return
      }
      stories.forEach((story) => queue.enqueue({
        key: device.drive + '|' + story.path,
        title: story.title,
        device,
        story: {title: story.title, path: story.path}
      }))
      sendSnapshot()
    }

  ipcMain.on('stories-transfer-queue-get', () => sendSnapshot())
  ipcMain.on('stories-transfer-enqueue', (event, device, stories) => enqueue(device, stories))
  ipcMain.on('stories-transfer-cancel', (event, id) => queue.cancel(id))
  ipcMain.on('stories-transfer-clear', () => queue.clearFinished())

  return {enqueue}
}

export default mainEventStoryTransferQueue
