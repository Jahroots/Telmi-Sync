import {useLocale} from '../Locale/LocaleHooks.js'
import {useTaskQueue} from './TaskQueueHooks.js'
import TaskProcessing from '../Modal/Templates/ModalTasksVisualizer/TaskProcessing.js'
import TaskWaiting from '../Modal/Templates/ModalTasksVisualizer/TaskWaiting.js'
import TaskError from '../Modal/Templates/ModalTasksVisualizer/TaskError.js'
import TaskFinished from './TaskFinished.js'
import ButtonIconXMark from '../Buttons/Icons/ButtonIconXMark.js'
import ButtonIconTextGeneric from '../Buttons/IconsTexts/ButtonIconTextGeneric.js'

import styles from './TaskQueuePanel.module.scss'

// Not a modal: the user keeps working while packs are built.
function TaskQueuePanel() {
  const
    {getLocale} = useLocale(),
    {queue, preparing, closePanel, cancel, clearFinished} = useTaskQueue(),
    {running, waiting, finished} = queue

  return <div className={styles.panel}>
    <div className={styles.header}>
      <h2 className={styles.title}>{getLocale('build-queue')}</h2>
      <div className={styles.actions}>
        {
          finished.length > 0 &&
          <ButtonIconTextGeneric text={getLocale('build-queue-clear')}
                                 icon={''}
                                 rounded={true}
                                 onClick={clearFinished}/>
        }
        <ButtonIconXMark title={getLocale('close')} onClick={closePanel}/>
      </div>
    </div>
    <ul>
      {running !== null && <TaskProcessing key={'running-' + running.id}
                                           task={running.title}
                                           message={running.message}
                                           current={running.current}
                                           total={running.total}
                                           onCancelTask={() => cancel(running.id)}/>}
      {waiting.map((j) => <TaskWaiting key={'waiting-' + j.id} task={j.title} onCancelTask={() => cancel(j.id)}/>)}
      {finished.map((j) => j.status === 'error' ?
        <TaskError key={'finished-' + j.id} task={j.title} message={j.message || 'error'}/> :
        <TaskFinished key={'finished-' + j.id} task={j.title} status={j.status}/>
      )}
    </ul>
    {preparing && <p className={styles.empty}>{getLocale('build-queue-preparing')}</p>}
    {!preparing && running === null && !waiting.length && !finished.length && <p className={styles.empty}>{getLocale('build-queue-empty')}</p>}
  </div>
}

export default TaskQueuePanel
