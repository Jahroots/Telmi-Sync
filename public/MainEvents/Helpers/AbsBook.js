import * as path from 'path'
import {getTmpPath} from './AppPaths.js'
import {createPathDirectories} from './Files.js'
import {absCoverUrl, absDownloadCover, absGetItem, absItemToStorePayload} from './Audiobookshelf.js'

// Audiobookshelf library item -> store payload (same shape as an RSS feed). The cover goes to the tmp folder
// (downloaded with the Bearer key, reused when already there) and is exposed as a file:// URL.
const loadAbsBookPayload = async (baseUrl, token, itemId) => {
  const
    item = await absGetItem(baseUrl, token, itemId),
    coversPath = getTmpPath('abs-covers')

  createPathDirectories(coversPath)

  const cover = await absDownloadCover(
    baseUrl,
    token,
    item.id,
    path.join(coversPath, item.id.replace(/[^A-Za-z0-9_-]/g, '') + '.jpg')
  ).catch(() => absCoverUrl(baseUrl, item.id)) // a build still works (header auth), only the preview is missing

  return absItemToStorePayload(item, baseUrl, cover)
}

export {loadAbsBookPayload}
