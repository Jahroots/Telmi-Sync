import { useCallback, useState } from 'react'
import { useTelmiOS } from '../../../Components/TelmiOS/TelmiOSHooks.js'
import { useTaskQueue } from '../../../Components/TaskQueue/TaskQueueHooks.js'

import StoriesTable from './StoriesTable.js'
import TelmiOSLayout from '../TelmiOS/TelmiOSLayout.js'

import styles from '../Synchronize.module.scss'

const {ipcRenderer} = window.require('electron')

function StoriesTelmiOSContent ({selectedLocalStories, setSelectedLocalStories}) {
  const
    {enqueueTransfer} = useTaskQueue(),
    telmiOS = useTelmiOS(),
    [selectedTelmiOSStories, setSelectedTelmiOSStories] = useState([]),
    onDelete = useCallback(
      (stories) => ipcRenderer.send('telmios-stories-delete', telmiOS, stories),
      [telmiOS]
    ),
    onTransfer = useCallback(
      () => {
        enqueueTransfer(telmiOS, selectedLocalStories)
        setSelectedLocalStories([])
      },
      [telmiOS, setSelectedLocalStories, selectedLocalStories, enqueueTransfer]
    )

  return <TelmiOSLayout telmiOS={telmiOS}
                        onTransfer={selectedLocalStories.length ? onTransfer : undefined}>
    <StoriesTable id="stories-telmios"
                  className={styles.telmiOSTable}
                  stories={telmiOS.stories}
                  onDelete={onDelete}
                  setSelectedStories={setSelectedTelmiOSStories}
                  selectedStories={selectedTelmiOSStories}/>
  </TelmiOSLayout>
}

export default StoriesTelmiOSContent
