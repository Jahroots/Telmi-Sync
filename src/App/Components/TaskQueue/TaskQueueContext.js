import {createContext} from 'react'

// No default value on purpose: a consumer outside TaskQueueProvider must fail loudly, not silently do nothing
const TaskQueueContext = createContext(null)

export default TaskQueueContext
