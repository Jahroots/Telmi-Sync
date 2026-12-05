import * as fs from 'fs'
import * as path from 'path'

import { getProcessParams } from '../Helpers/ProcessParams.js'
import { createPathDirectories, isDirectory, rmDirectory } from '../../Helpers/Files.js'

// The story is copied into a staging folder (stagingName) next to its final place, and renamed once complete:
// the Miyoo never holds a half-copied story (readStories deletes those), and a transfer that fails or is
// cancelled leaves the previously transferred version untouched.
function main (dstStoriesPath, srcStoryPath, stagingName) {
  process.stdout.write('*initialize*0*1*')

  if (!fs.existsSync(srcStoryPath)) {
    return process.stderr.write('story-not-found')
  }

  const
    dstStoryPath = path.join(dstStoriesPath, path.basename(srcStoryPath)),
    workPath = stagingName ? path.join(dstStoriesPath, stagingName) : dstStoryPath

  try {
    rmDirectory(workPath)
    createPathDirectories(path.join(workPath, 'images'))
    createPathDirectories(path.join(workPath, 'audios'))

    const files = fs.readdirSync(srcStoryPath, {encoding: 'utf8', recursive: true})

    let i = 0
    for (const file of files) {
      process.stdout.write('*transferring-files*' + (i++) + '*' + files.length + '*')

      const
        srcFile = path.join(srcStoryPath, file),
        dstFile = path.join(workPath, file)

      if (isDirectory(srcFile)) {
        createPathDirectories(dstFile)
        continue
      }

      fs.copyFileSync(srcFile, dstFile)
    }

    if (workPath !== dstStoryPath) {
      rmDirectory(dstStoryPath)
      fs.renameSync(workPath, dstStoryPath)
    }
  } catch (e) {
    workPath !== dstStoryPath && rmDirectory(workPath)
    return process.stderr.write(e.toString())
  }

  process.stdout.write('success')
}

const _params_ = getProcessParams()

if (_params_.length === 0) {
  process.stderr.write('no-file')
} else {
  main(_params_[0], _params_[1], _params_[2])
}
