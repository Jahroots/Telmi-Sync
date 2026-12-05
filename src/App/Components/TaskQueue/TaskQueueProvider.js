import {useMemo, useState} from 'react'
import {useElectronEmitter, useElectronListener} from '../Electron/Hooks/UseElectronEvent.js'
import TaskQueueContext from './TaskQueueContext.js'
import TaskQueuePanel from './TaskQueuePanel.js'

const
  {ipcRenderer} = window.require('electron'),
  emptyQueue = {running: null, waiting: [], finished: []},
  // only what the main process needs to find the card: the full object carries the story lists
  trimDevice = (device) => device ? {drive: device.drive, telmiOS: device.telmiOS} : null,
  isQueueActive = (queue) => queue.running !== null || queue.waiting.length > 0

// Two queues run in the main process, each one task at a time: pack builds ('build') and story transfers to
// the Miyoo ('transfer'). This holds their latest snapshots and the panel state.
function TaskQueueProvider({children}) {
  const
    [build, setBuild] = useState(emptyQueue),
    [transfer, setTransfer] = useState(emptyQueue),
    [panelOpen, setPanelOpen] = useState(false),
    [preparing, setPreparing] = useState(false),
    value = useMemo(
      () => ({
        build,
        transfer,
        isActive: isQueueActive(build) || isQueueActive(transfer),
        isTransferActive: isQueueActive(transfer),
        hasResults: build.finished.length > 0 || transfer.finished.length > 0,
        panelOpen,
        preparing,
        togglePanel: () => setPanelOpen((open) => !open),
        closePanel: () => setPanelOpen(false),
        enqueue: (audioList) => {
          ipcRenderer.send('store-build-enqueue', audioList)
          setPreparing(true)
          setPanelOpen(true)
        },
        // transferTo (optional): the detected Miyoo, to send each pack to once it is built
        enqueueAbs: (baseUrl, itemIds, transferTo) => {
          ipcRenderer.send('abs-build-enqueue', {baseUrl, itemIds, transferTo: trimDevice(transferTo)})
          setPreparing(true)
          setPanelOpen(true)
        },
        enqueueTransfer: (device, stories) => {
          ipcRenderer.send('stories-transfer-enqueue', trimDevice(device), stories)
          setPanelOpen(true)
        },
        cancel: (kind, id) => ipcRenderer.send(kind === 'build' ? 'store-build-cancel' : 'stories-transfer-cancel', id),
        clearFinished: () => {
          ipcRenderer.send('store-build-clear')
          ipcRenderer.send('stories-transfer-clear')
        }
      }),
      [build, transfer, panelOpen, preparing]
    )

  // the main process always sends a snapshot once it has handled an enqueue (success or not)
  useElectronListener(
    'store-build-queue-data',
    (snapshot) => {
      setBuild(snapshot)
      setPreparing(false)
    },
    []
  )
  useElectronListener('stories-transfer-queue-data', (snapshot) => setTransfer(snapshot), [])
  useElectronEmitter('store-build-queue-get', [])
  useElectronEmitter('stories-transfer-queue-get', [])

  return <TaskQueueContext.Provider value={value}>
    {children}
    {panelOpen && <TaskQueuePanel/>}
  </TaskQueueContext.Provider>
}

export default TaskQueueProvider
