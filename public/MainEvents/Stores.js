import {ipcMain} from 'electron'
import * as fs from 'fs'
import {getStoresPath, getStoriesPath, getTmpPath, initTmpPath} from './Helpers/AppPaths.js'
import {requestJsonOrXml} from './Helpers/Request.js'
import runProcess from './Processes/RunProcess.js'
import * as path from 'path'
import {createPathDirectories, rmDirectory, rmFile} from './Helpers/Files.js'
import {stripHtmlTags} from './Helpers/Strings.js'
import {BUILDING_PREFIX, removeBuildingDirs} from './Helpers/Stories.js'
import {absCoverUrl, absDownloadCover, absGetItem, absItemToStorePayload} from './Helpers/Audiobookshelf.js'
import {absVault, ensureAbsUnlocked, readAbsToken} from './Helpers/AbsVaultMain.js'

// The API key lives in the vault only, never in stores.json
const cleanAbs = (store) => {
  if (!store.abs) {
    return store
  }
  const {baseUrl, itemId} = store.abs
  return {...store, abs: {baseUrl, itemId}}
}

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

// Saved Audiobookshelf keys for the servers of an audio list (sent to StoreBuild via env, not argv).
// Only asks for the passphrase when the pack really uses a server with a saved key.
const absTokensForAudioList = async (audioList) => {
  const origins = [...audioListOrigins(audioList)].filter((o) => absVault.has(o))
  origins.length && await ensureAbsUnlocked()
  return origins.reduce((acc, o) => {
    const token = absVault.get(o)
    return token === null ? acc : {...acc, [o]: token}
  }, {})
}

const checkStore = (store) => {
  return typeof store === 'object' && store !== null &&
    typeof store.name === 'string' && store.name !== '' &&
    typeof store.url === 'string' && store.url !== ''
}

function mainEventStores(mainWindow) {
  removeBuildingDirs(getStoriesPath()) // leftovers of a build interrupted by a crash

  ipcMain.on(
    'stores-get',
    async () => {
      const storesPath = getStoresPath('stores.json')
      const defaultStores = [
        {
          name: 'Telmi Interactive',
          url: 'https://gist.githubusercontent.com/DantSu/49ed776755f3a01c995e78e3fd1cb79f/raw/telmi-interactive.json',
          deletable: false
        },
        {
          name: 'Litteratureaudio.com',
          url: 'https://gist.githubusercontent.com/DantSu/c6a58c2d0f3b4dc01ed6cdeed6b93ebb/raw/litteratureaudio.json',
          deletable: false
        }
      ]

      if (!fs.existsSync(storesPath)) {
        fs.writeFileSync(storesPath, JSON.stringify({stores: defaultStores}))
      }

      const jsonStores = JSON.parse(fs.readFileSync(storesPath).toString('utf8'))

      // migration: move API keys saved in clear by earlier versions into the vault.
      // The file is cleaned only once they are saved (passphrase dialog cancelled => retried next time).
      const legacyStores = jsonStores.stores.filter((s) => s.abs && s.abs.token !== undefined)
      if (legacyStores.length) {
        try {
          await ensureAbsUnlocked()
          legacyStores.forEach((s) => absVault.save(s.abs.baseUrl, s.abs.token))
          jsonStores.stores = jsonStores.stores.map(cleanAbs)
          fs.writeFileSync(storesPath, JSON.stringify({stores: jsonStores.stores}))
        } catch (e) {
          console.log(e.toString())
        }
      }

      if (!defaultStores.filter((store) => jsonStores.stores.find((s) => store.url === s.url) === undefined).length) {
        return mainWindow.webContents.send('stores-data', jsonStores.stores.map(cleanAbs))
      }

      const newStores = [
        ...defaultStores,
        ...jsonStores.stores.filter((store) => defaultStores.find((s) => store.url === s.url) === undefined).map((store) => ({
          ...store,
          deletable: true
        }))
      ]
      fs.writeFileSync(storesPath, JSON.stringify({stores: newStores}))
      mainWindow.webContents.send('stores-data', newStores.map(cleanAbs))
    }
  )

  ipcMain.on(
    'store-add',
    async (event, rawStore) => {
      const store = typeof rawStore === 'object' && rawStore !== null ? cleanAbs(rawStore) : rawStore
      if (checkStore(store)) {
        const
          storesPath = getStoresPath('stores.json'),
          storesContent = fs.existsSync(storesPath) ? JSON.parse(fs.readFileSync(storesPath).toString('utf8')) : {}

        if (storesContent.stores.find((s) => s.url === store.url) === undefined) {
          fs.writeFileSync(
            storesPath,
            JSON.stringify({
              stores: [
                ...storesContent.stores,
                store
              ]
            })
          )
          ipcMain.emit('stores-get')
        }
      }
    }
  )
  ipcMain.on(
    'store-update',
    async (event, store) => {
      if (checkStore(store)) {
        const storesPath = getStoresPath('stores.json')

        if (fs.existsSync(storesPath)) {
          fs.writeFileSync(
            storesPath,
            JSON.stringify({
              stores: JSON
                .parse(fs.readFileSync(storesPath).toString('utf8'))
                .stores
                .map((s) => s.url !== store.url ? s : cleanAbs(store))
            })
          )
        }
      }
    }
  )
  ipcMain.on(
    'store-delete',
    async (event, store) => {
      if (checkStore(store)) {
        const storesPath = getStoresPath('stores.json')

        if (fs.existsSync(storesPath)) {
          fs.writeFileSync(
            storesPath,
            JSON.stringify({
              stores: JSON
                .parse(fs.readFileSync(storesPath).toString('utf8'))
                .stores
                .filter((s) => s.url !== store.url)
            })
          )
        }

        ipcMain.emit('stores-get')
      }
    }
  )

  const
    findThumb = (v) => {
      if (typeof v.thumbs === 'object' && v.thumbs !== null) {
        return v.thumbs.medium
      }
      if (typeof v.smallThumbUrl === 'string') {
        return v.smallThumbUrl
      }
      return null
    },
    getFirstArrayElement = (arr) => Array.isArray(arr) && arr.length > 0 ? arr[0] : undefined,
    getItuneImageHref = (arr) => {
      if (!Array.isArray(arr)) {
        return null
      }
      return (arr.find((img) => img.$ !== undefined && img.$.href !== undefined) || {'$': {}}).$.href || null
    }

  ipcMain.on(
    'store-remote-get',
    async (event, store) => {
      if (checkStore(store) && store.abs) {
        // Audiobookshelf library item, exposed like an RSS feed
        let token = null, problem = 'abs-token-missing'
        try {
          token = await readAbsToken(store.abs.baseUrl)
        } catch (e) {
          problem = e.message === 'abs-vault-locked' ? e.message : problem // locked: the passphrase dialog was cancelled
        }
        if (token === null) {
          return mainWindow.webContents.send('error-warning', {title: 'abs-warning-title', message: problem})
        }
        absGetItem(store.abs.baseUrl, token, store.abs.itemId)
          .then(async (item) => {
            const coversPath = getTmpPath('abs-covers')
            createPathDirectories(coversPath)
            const cover = await absDownloadCover(
              store.abs.baseUrl,
              token,
              item.id,
              path.join(coversPath, item.id.replace(/[^A-Za-z0-9_-]/g, '') + '.jpg')
            ).catch(() => absCoverUrl(store.abs.baseUrl, item.id)) // build still works (header auth), only the preview is missing
            mainWindow.webContents.send('store-remote-data', absItemToStorePayload(item, store.abs.baseUrl, cover))
          })
          .catch((e) => console.log(e.toString()))
      } else if (checkStore(store)) {
        requestJsonOrXml(store.url, {})
          .then((response) => {
            if (response.rss !== undefined) {
              const
                channel = getFirstArrayElement(response.rss.channel)

              if (channel === undefined || channel.item === undefined || channel.item.length === 0) {
                return mainWindow.webContents.send('store-remote-data', [])
              }

              const
                copyright = getFirstArrayElement(channel.copyright) || '',
                imageUrl = getFirstArrayElement((getFirstArrayElement(channel.image) || {}).url) || getItuneImageHref(channel['itunes:image']) || getItuneImageHref(channel.item[0]['itunes:image'])

              if (imageUrl === undefined) {
                return mainWindow.webContents.send('store-remote-data', [])
              }

              mainWindow.webContents.send(
                'store-remote-data',
                {
                  audioList: true,
                  store: {
                    title: getFirstArrayElement(channel.title) || 'Unknow title',
                    copyright: copyright,
                    description: stripHtmlTags(getFirstArrayElement(channel.description)) || '',
                    cover: imageUrl
                  },
                  banner: {
                    image: imageUrl,
                    background: '#2e144b',
                    link: getFirstArrayElement(channel.link)
                  },
                  data: channel.item.reduce(
                    (acc, v) => {
                      const episodeType = getFirstArrayElement(v['itunes:episodeType'])

                      if (episodeType === 'trailer' || v.enclosure === undefined) {
                        return acc
                      }

                      const downloadUrl = v.enclosure.find((encl) => encl.$.type.startsWith('audio/'))

                      if (downloadUrl === undefined) {
                        return acc
                      }

                      return [
                        ...acc,
                        {
                          title: getFirstArrayElement(v.title) || '',
                          age: 0,
                          category: getFirstArrayElement(v.category) || '',
                          description: getFirstArrayElement(v.description) || '',
                          image: getItuneImageHref(v['itunes:image']) || imageUrl,
                          download: downloadUrl.$.url,
                          download_count: 0,
                          author: getFirstArrayElement(v['itunes:author']) || getFirstArrayElement(v.author) || copyright,
                          voice: copyright,
                          designer: copyright,
                          publisher: copyright,
                          license: copyright,
                          awards: [],
                          created_at: getFirstArrayElement(v.pubDate) || '1970-01-01T00:00:00.000Z',
                          updated_at: getFirstArrayElement(v.pubDate) || '1970-01-01T00:00:00.000Z',
                          uuid: '',
                          version: 0
                        }]
                    },
                    []
                  )
                }
              )
            } else {
              mainWindow.webContents.send(
                'store-remote-data',
                {
                  ...response,
                  audioList: false,
                  data: response.data.map((v) => ({
                    title: v.title,
                    age: v.age,
                    category: v.category,
                    description: v.description,
                    image: findThumb(v),
                    download: v.download || v.downloadUrl,
                    download_count: v.download_count || 0,
                    author: v.author || '',
                    voice: v.voice || '',
                    designer: v.designer || '',
                    publisher: v.publisher || '',
                    license: v.license || '',
                    awards: v.awards || [],
                    created_at: v.created_at || '1970-01-01T00:00:00.000Z',
                    updated_at: v.updated_at || '1970-01-01T00:00:00.000Z',
                    uuid: v.uuid || '',
                    version: v.version || 0
                  }))
                }
              )
            }
          })
          .catch((e) => {
            console.log(e.toString())
          })
      }
    }
  )

  let downloadTaskRunning = null
  const runDownload = (stories) => {
    if (!stories.length) {
      downloadTaskRunning = null
      mainWindow.webContents.send('store-download-task', '', '', 0, 0)
      return ipcMain.emit('local-stories-get')
    }

    const story = stories.shift()
    mainWindow.webContents.send('store-download-task', story.title, 'initialize', 0, 1)
    mainWindow.webContents.send('store-download-waiting', stories)

    downloadTaskRunning = runProcess(
      mainWindow,
      path.join('Store', 'StoreDownload.js'),
      [story.download],
      () => {
      },
      (message, current, total) => {
        mainWindow.webContents.send('store-download-task', story.title, message, current, total)
      },
      (error) => {
        mainWindow.webContents.send('store-download-error', story.title, error)
      },
      () => runDownload(stories)
    )
  }
  ipcMain.on('store-download', async (event, stories) => runDownload(stories))
  ipcMain.on(
    'store-download-cancel',
    async () => {
      if (downloadTaskRunning !== null) {
        downloadTaskRunning.process.kill()
      }
    }
  )


  let buildTaskRunning = null, buildSeq = 0
  ipcMain.on('store-build', async (event, audioList) => {
    mainWindow.webContents.send('store-build-task', audioList.title, 'initialize', 0, 1)
    mainWindow.webContents.send('store-build-waiting', [])

    let absTokens
    try {
      absTokens = await absTokensForAudioList(audioList)
    } catch (e) {
      // passphrase dialog cancelled: the downloads would fail with 401
      mainWindow.webContents.send('error-warning', {title: 'abs-warning-title', message: 'abs-vault-locked'})
      return mainWindow.webContents.send('store-build-task', '', '', 0, 0)
    }

    const
      pathJson = path.join(initTmpPath('store'), 'store-builder.json'),
      stagingName = BUILDING_PREFIX + (++buildSeq)
    let succeeded = false

    rmFile(pathJson)
    fs.writeFileSync(pathJson, JSON.stringify(audioList))

    buildTaskRunning = runProcess(
      mainWindow,
      path.join('Store', 'StoreBuild.js'),
      [pathJson, stagingName],
      () => {
        succeeded = true
      },
      (message, current, total) => {
        mainWindow.webContents.send('store-build-task', audioList.title, message, current, total)
      },
      (error) => {
        mainWindow.webContents.send('store-build-error', audioList.title, error)
      },
      () => {
        buildTaskRunning = null
        rmFile(pathJson)
        succeeded || rmDirectory(getStoriesPath(stagingName)) // cancelled or failed: no half-built pack left
        mainWindow.webContents.send('store-build-task', '', '', 0, 0)
        ipcMain.emit('local-stories-get')
      },
      {ABS_TOKENS: JSON.stringify(absTokens)}
    )
  })

  ipcMain.on(
    'store-build-cancel',
    async () => {
      if (buildTaskRunning !== null) {
        buildTaskRunning.process.kill()
      }
    }
  )
}

export default mainEventStores
