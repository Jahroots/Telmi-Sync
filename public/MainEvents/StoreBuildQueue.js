import {ipcMain} from 'electron'
import * as fs from 'fs'
import * as path from 'path'
import {getStoriesPath, initTmpPath} from './Helpers/AppPaths.js'
import {BUILDING_PREFIX, generateDirNameStory, removeBuildingDirs} from './Helpers/Stories.js'
import {rmDirectory, rmFile} from './Helpers/Files.js'
import {absVault, ensureAbsUnlocked, readAbsToken} from './Helpers/AbsVaultMain.js'
import {absPayloadToAudioList} from './Helpers/Audiobookshelf.js'
import {loadAbsBookPayload} from './Helpers/AbsBook.js'
import {createTaskQueue} from './Helpers/TaskQueue.js'
import runProcess from './Processes/RunProcess.js'

// origins of the downloads of an audio list
const audioListOrigins = (audioList, origins = new Set()) => {
  audioList.audio.forEach((a) => {
    if (Array.isArray(a.audio)) {
      return audioListOrigins(a, origins)
    }
    [a.download, a.image].forEach((u) => {
      try {
        origins.add(new URL(u).origin)
      } catch (ignored) {
        // not a URL
      }
    })
  })
  return origins
}

// Saved Audiobookshelf keys for the servers of an audio list, handed to StoreBuild through its environment.
// Asked when the pack is queued (the user is there to type the passphrase), then kept in memory by the job.
const absTokensForAudioList = async (audioList) => {
  const origins = [...audioListOrigins(audioList)].filter((o) => absVault.has(o))
  origins.length && await ensureAbsUnlocked()
  return origins.reduce((acc, o) => {
    const token = absVault.get(o)
    return token === null ? acc : {...acc, [o]: token}
  }, {})
}

// transfers: the story transfer queue ({enqueue(device, stories)}), used when a book asked to be sent when ready
function mainEventStoreBuildQueue(mainWindow, transfers) {
  removeBuildingDirs(getStoriesPath()) // leftovers of a build interrupted by a crash or a quit

  const
    warn = (message) => mainWindow.webContents.send('error-warning', {title: 'abs-warning-title', message}),

    start = (job, {progress, done}) => {
      const
        pathJson = path.join(initTmpPath('store'), 'store-builder.json'),
        stagingName = BUILDING_PREFIX + job.id
      let succeeded = false, error = null

      fs.writeFileSync(pathJson, JSON.stringify(job.audioList))

      const task = runProcess(
        mainWindow,
        path.join('Store', 'StoreBuild.js'),
        [pathJson, stagingName],
        () => {
          succeeded = true
        },
        progress,
        (message) => {
          error = message || 'error'
        },
        () => {
          rmFile(pathJson)
          succeeded || rmDirectory(getStoriesPath(stagingName)) // cancelled or failed: no half-built pack left
          succeeded && ipcMain.emit('local-stories-get')
          // built for the Miyoo: queue the transfer of the finished pack (only if it really is there)
          if (succeeded && job.thenTransfer && fs.existsSync(job.thenTransfer.story.path)) {
            transfers.enqueue(job.thenTransfer.device, [job.thenTransfer.story])
          }
          done({status: succeeded ? 'done' : 'error', message: error})
        },
        {ABS_TOKENS: JSON.stringify(job.tokens)}
      )

      return {cancel: () => task.process.kill()}
    },

    queue = createTaskQueue({
      start,
      onChange: (snapshot) => mainWindow.webContents.send('store-build-queue-data', snapshot)
    })

  // the renderer shows "preparing" until it gets a snapshot: always send one when an enqueue is handled
  const sendSnapshot = () => mainWindow.webContents.send('store-build-queue-data', queue.snapshot())

  ipcMain.on('store-build-queue-get', () => sendSnapshot())
  ipcMain.on('store-build-cancel', (event, id) => queue.cancel(id))
  ipcMain.on('store-build-clear', () => queue.clearFinished())

  // pack with its metadata form filled by the user
  ipcMain.on('store-build-enqueue', async (event, audioList) => {
    try {
      queue.enqueue({title: audioList.title, audioList, tokens: await absTokensForAudioList(audioList)})
    } catch (e) {
      warn('abs-vault-locked') // passphrase dialog cancelled: the downloads would fail with 401
    }
    sendSnapshot()
  })

  // several Audiobookshelf books at once, default metadata, Audiobookshelf chapter order
  // transferTo (optional): the Miyoo to send each pack to once it is built
  ipcMain.on('abs-build-enqueue', async (event, {baseUrl, itemIds, transferTo}) => {
    let token = null
    try {
      token = await readAbsToken(baseUrl)
    } catch (e) {
      warn(e.message === 'abs-vault-locked' ? e.message : 'abs-token-missing')
      return sendSnapshot()
    }
    if (token === null) {
      warn('abs-token-missing')
      return sendSnapshot()
    }

    const origin = new URL(baseUrl).origin
    for (const [index, itemId] of itemIds.entries()) {
      try {
        const audioList = absPayloadToAudioList(await loadAbsBookPayload(baseUrl, token, itemId))
        // choosing the uuid here gives the name of the final folder, which the transfer needs
        audioList.uuid = 'fffffd-' + Date.now().toString(16) + index.toString(16)
        queue.enqueue({
          key: 'abs://' + origin + '/' + itemId,
          title: audioList.title,
          audioList,
          tokens: {[origin]: token},
          thenTransfer: transferTo ? {
            device: transferTo,
            story: {
              title: audioList.title,
              path: getStoriesPath(generateDirNameStory(audioList.title, audioList.uuid, audioList.age, audioList.category))
            }
          } : undefined
        })
      } catch (e) {
        mainWindow.webContents.send('error-warning', {title: 'abs-warning-title', message: e.message})
      }
    }
    sendSnapshot()
  })
}

export default mainEventStoreBuildQueue
