import {useMemo, useState} from 'react'
import {useElectronEmitter, useElectronListener} from '../Electron/Hooks/UseElectronEvent.js'
import TaskQueueContext from './TaskQueueContext.js'
import TaskQueuePanel from './TaskQueuePanel.js'

const {ipcRenderer} = window.require('electron')

// Pack builds run one after the other in the main process; this holds its latest snapshot.
function TaskQueueProvider({children}) {
  const
    [queue, setQueue] = useState({running: null, waiting: [], finished: []}),
    [panelOpen, setPanelOpen] = useState(false),
    [preparing, setPreparing] = useState(false),
    value = useMemo(
      () => ({
        queue,
        isActive: queue.running !== null || queue.waiting.length > 0,
        panelOpen,
        preparing,
        togglePanel: () => setPanelOpen((open) => !open),
        closePanel: () => setPanelOpen(false),
        enqueue: (audioList) => {
          ipcRenderer.send('store-build-enqueue', audioList)
          setPreparing(true)
          setPanelOpen(true)
        },
        enqueueAbs: (baseUrl, itemIds) => {
          ipcRenderer.send('abs-build-enqueue', {baseUrl, itemIds})
          setPreparing(true)
          setPanelOpen(true)
        },
        cancel: (id) => ipcRenderer.send('store-build-cancel', id),
        clearFinished: () => ipcRenderer.send('store-build-clear')
      }),
      [queue, panelOpen, preparing]
    )

  // the main process always sends a snapshot once it has handled an enqueue (success or not)
  useElectronListener(
    'store-build-queue-data',
    (snapshot) => {
      setQueue(snapshot)
      setPreparing(false)
    },
    []
  )
  useElectronEmitter('store-build-queue-get', [])

  return <TaskQueueContext.Provider value={value}>
    {children}
    {panelOpen && <TaskQueuePanel/>}
  </TaskQueueContext.Provider>
}

export default TaskQueueProvider
