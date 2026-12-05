// Run: node public/MainEvents/Helpers/Stories.check.js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {BUILDING_PREFIX, generateDirNameStory, readStories, removeBuildingDirs} from './Stories.js'

const
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'stories-')),
  makeStory = (metadata) => {
    const dir = generateDirNameStory(metadata.title, metadata.uuid, metadata.age, metadata.category)
    fs.mkdirSync(path.join(root, dir, 'audios'), {recursive: true})
    fs.mkdirSync(path.join(root, dir, 'images'))
    ;['nodes.json', 'title.mp3', 'title.png'].forEach((f) => fs.writeFileSync(path.join(root, dir, f), ''))
    fs.writeFileSync(path.join(root, dir, 'metadata.json'), JSON.stringify({image: 'cover.png', version: 0, ...metadata}))
    return dir
  }

const complete = makeStory({title: 'Complete', uuid: 'u-1', age: 3, category: 'Cat'})
// a real story whose category starts with a dot is NOT a build folder
const dotted = makeStory({title: 'Dotted', uuid: 'u-2', age: 3, category: '.x'})
assert.ok(dotted.startsWith('.') && !dotted.startsWith(BUILDING_PREFIX))

// a pack under construction: no metadata.json yet (this is what readStories used to delete)
const building = BUILDING_PREFIX + '7'
fs.mkdirSync(path.join(root, building, 'audios'), {recursive: true})
fs.writeFileSync(path.join(root, building, 'audios', 's0.mp3'), 'partial')

const list = readStories(root)
assert.deepEqual(list.stories.map((s) => s.directory).sort(), [complete, dotted].sort())
assert.deepEqual(list.error, [], 'a build folder is neither a story nor an error')
assert.ok(fs.existsSync(path.join(root, building, 'audios', 's0.mp3')), 'readStories must not delete a pack being built')

// leftovers of an interrupted build are purged, nothing else
removeBuildingDirs(root)
assert.ok(!fs.existsSync(path.join(root, building)))
assert.ok(fs.existsSync(path.join(root, complete)) && fs.existsSync(path.join(root, dotted)))
removeBuildingDirs(path.join(root, 'does-not-exist')) // no crash

fs.rmSync(root, {recursive: true})
console.log('Stories checks OK')
