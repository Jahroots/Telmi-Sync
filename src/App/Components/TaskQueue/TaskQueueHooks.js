import {useContext} from 'react'
import TaskQueueContext from './TaskQueueContext.js'

const useTaskQueue = () => {
  const context = useContext(TaskQueueContext)
  if (context === null) {
    throw new Error('useTaskQueue must be used inside TaskQueueProvider')
  }
  return context
}

export {useTaskQueue}
