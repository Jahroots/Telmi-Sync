// Run: node public/MainEvents/Processes/Stories/StoryTransfer.check.js  (runs the real script on temp folders)
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {BUILDING_PREFIX, generateDirNameStory, readStories} from '../../Helpers/Stories.js'

const
  script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'StoryTransfer.js'),
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'story-transfer-')),
  src = path.join(root, 'local'),
  sd = path.join(root, 'sd-Stories'),
  staging = BUILDING_PREFIX + '1',
  run = (srcStory, stagingName = staging) => spawnSync(
    process.execPath,
    [script, '[electron]' + sd, '[electron]' + srcStory, '[electron]' + stagingName],
    {encoding: 'utf8'}
  ),
  makeStory = (parent, metadata, extra = {}) => {
    const dir = generateDirNameStory(metadata.title, metadata.uuid, metadata.age, metadata.category)
    fs.mkdirSync(path.join(parent, dir, 'audios'), {recursive: true})
    fs.mkdirSync(path.join(parent, dir, 'images'))
    for (const f of ['nodes.json', 'title.mp3', 'title.png', 'audios/a.mp3', 'images/i.png']) {
      fs.writeFileSync(path.join(parent, dir, f), extra[f] || 'v1')
    }
    fs.writeFileSync(path.join(parent, dir, 'metadata.json'), JSON.stringify({image: 'cover.png', version: 0, ...metadata}))
    return path.join(parent, dir)
  },
  leftovers = () => fs.readdirSync(sd).filter((d) => d.startsWith(BUILDING_PREFIX)),
  meta = {title: 'Conte', uuid: 'u-1', age: 3, category: 'Cat'}

fs.mkdirSync(src)
fs.mkdirSync(sd)

// 1. complete transfer: final folder is a valid story, no staging left, progress then success on stdout
const story = makeStory(src, meta)
let r = run(story)
assert.equal(r.stderr, '')
assert.ok(r.stdout.includes('*transferring-files*') && r.stdout.endsWith('success'))
assert.deepEqual(readStories(sd).stories.map((s) => s.title), ['Conte'], 'a story readStories accepts, so nothing is missing')
assert.deepEqual(leftovers(), [])
assert.equal(fs.readFileSync(path.join(sd, path.basename(story), 'audios', 'a.mp3'), 'utf8'), 'v1')

// 2. sending a newer version replaces the old one (and drops files it no longer has)
fs.writeFileSync(path.join(sd, path.basename(story), 'old-only.txt'), 'x')
fs.writeFileSync(path.join(story, 'audios', 'a.mp3'), 'v2')
r = run(story)
assert.ok(r.stdout.endsWith('success'))
assert.equal(fs.readFileSync(path.join(sd, path.basename(story), 'audios', 'a.mp3'), 'utf8'), 'v2')
assert.ok(!fs.existsSync(path.join(sd, path.basename(story), 'old-only.txt')))
assert.deepEqual(leftovers(), [])

// 3. while a copy is in progress, the staging folder is not a story and survives readStories
fs.mkdirSync(path.join(sd, staging, 'audios'), {recursive: true})
fs.writeFileSync(path.join(sd, staging, 'audios', 'partial.mp3'), 'p')
assert.ok(!readStories(sd).stories.some((s) => s.directory.startsWith(BUILDING_PREFIX)))
assert.ok(fs.existsSync(path.join(sd, staging, 'audios', 'partial.mp3')), 'readStories must not delete a transfer in progress')
fs.rmSync(path.join(sd, staging), {recursive: true})

// 4. a failure in the middle keeps the previous version intact and leaves no staging
const broken = makeStory(src, {...meta, uuid: 'u-2', title: 'Casse'})
fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(broken, 'audios', 'dangling.mp3')) // copyFileSync will throw
const before = makeStory(sd, {...meta, uuid: 'u-2', title: 'Casse'}, {'audios/a.mp3': 'PREVIOUS'})
r = run(broken)
assert.ok(r.stderr.length > 0 && !r.stdout.endsWith('success'), 'the error is reported')
assert.equal(fs.readFileSync(path.join(before, 'audios', 'a.mp3'), 'utf8'), 'PREVIOUS', 'the previous version survives a failed transfer')
assert.deepEqual(leftovers(), [])

// 5. missing source: reported, nothing created or removed
r = run(path.join(src, 'nope'))
assert.equal(r.stderr, 'story-not-found')
assert.deepEqual(leftovers(), [])
assert.ok(fs.existsSync(before))

fs.rmSync(root, {recursive: true})
console.log('StoryTransfer checks OK')
